"""Shared synthetic studies. A role key grants access to one room, never to the archive."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
from typing import Literal

from fastapi import APIRouter, Header, HTTPException, Response
from pydantic import Field
import psycopg

from .studies import Strict, Study

router = APIRouter(prefix="/api/rooms")
ROLES = ("Commander", "Planner", "Observer")
LIMIT = 30


class Request(Strict):
    action: Literal["create", "sync", "publish", "rotate", "close"]
    name: str = Field(default="", max_length=48)
    alias: str = Field(default="", max_length=28)
    note: str = Field(default="", max_length=160)
    base: int = Field(default=0, ge=0)
    study: Study | None = None


@contextmanager
def connection():
    """With no PostgreSQL URL, the development server uses a local SQLite file."""
    url = os.getenv("DATABASE_URL")
    if url:
        with psycopg.connect(url, connect_timeout=4) as db:
            yield lambda sql, args=(): db.execute(sql.replace("?", "%s"), args)
    else:
        path = Path(
            os.environ.get(
                "RELAY_ROOMS_PATH",
                Path.home() / ".local" / "share" / "relay" / "rooms.db",
            )
        )
        path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(path, timeout=4)
        try:
            with db:
                yield db.execute
        finally:
            db.close()


def digest(code):
    return sha256(code.encode()).hexdigest()


def issue(room_id, hashes, roles):
    keys = {role: room_id + "." + secrets.token_hex(24) for role in roles}
    hashes.update({role: digest(code) for role, code in keys.items()})
    return keys


def revision_conflict():
    raise HTTPException(
        409, "The room changed. Refresh and load the latest plan before publishing."
    )


def execute(req, authorization, sql):
    sql(
        "CREATE TABLE IF NOT EXISTS relay_rooms (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL)"
    )
    keys = {}
    if req.action == "create":
        if not req.name.strip():
            raise HTTPException(422, "Enter a room name.")
        room_id = secrets.token_hex(12)
        role = "Commander"
        hashes = {}
        keys = issue(room_id, hashes, ROLES)
        room = {"name": req.name.strip(), "revision": 0, "closed": False, "history": []}
    else:
        code = authorization
        denied = HTTPException(403, "Room key invalid or replaced.")
        if not re.fullmatch(r"[0-9a-f]{24}\.[0-9a-f]{48}", code):
            raise denied
        room_id = code.split(".")[0]
        row = sql("SELECT payload FROM relay_rooms WHERE id=?", (room_id,)).fetchone()
        if not row:
            raise denied
        state = json.loads(row[0])
        hashes = state["hashes"]
        role = next(
            (r for r, h in hashes.items() if secrets.compare_digest(h, digest(code))),
            None,
        )
        if not role:
            raise denied
        room = state["room"]
        if req.action == "sync":
            return {
                "role": role,
                "room": None if req.base == room["revision"] else room,
            }
        if role == "Observer" or (req.action != "publish" and role != "Commander"):
            raise HTTPException(403, "Your role cannot perform this action.")
        if room["closed"]:
            raise HTTPException(423, "This room is closed.")
        if room["revision"] != req.base:
            revision_conflict()
        if req.action == "rotate":
            keys = issue(room_id, hashes, ROLES[1:])
    if not req.alias.strip():
        raise HTTPException(422, "Enter a display name.")
    if req.action in ("create", "publish"):
        if not req.study or req.study.version not in (11, 13, 14, 15):
            raise HTTPException(422, "Choose a current Relay plan.")
        study = req.study.model_dump(by_alias=True, exclude_unset=True)
    else:
        study = room["history"][0]["study"]
    room["revision"] += 1
    room["closed"] = req.action == "close"
    entry = {
        "revision": room["revision"],
        "at": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
        "role": role,
        "alias": req.alias.strip(),
        "note": req.note.strip(),
        "action": req.action,
        "study": study,
    }
    room["history"] = [entry, *room["history"][: LIMIT - 1]]
    payload = json.dumps({"hashes": hashes, "room": room}, separators=(",", ":"))
    if req.action == "create":
        sql(
            "INSERT INTO relay_rooms (id,revision,payload) VALUES (?,?,?)",
            (room_id, 1, payload),
        )
    else:
        # Compare and swap even when a second writer passed the read above.
        result = sql(
            "UPDATE relay_rooms SET revision=?,payload=? WHERE id=? AND revision=?",
            (room["revision"], payload, room_id, req.base),
        )
        if result.rowcount != 1:
            revision_conflict()
    return {"room": room, "role": role, "keys": keys}


@router.post("")
def rooms(
    req: Request,
    response: Response,
    authorization: str = Header(
        default="", alias="X-Relay-Key", include_in_schema=False
    ),
):
    response.headers["Cache-Control"] = "no-store"
    try:
        with connection() as sql:
            return execute(req, authorization, sql)
    except (OSError, sqlite3.Error, psycopg.Error):
        raise HTTPException(503, "Room storage unavailable.") from None
