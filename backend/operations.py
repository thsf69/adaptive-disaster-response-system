"""Readiness and aggregate HTTP telemetry. No request content or identifiers."""

import os
import sqlite3
import time
from threading import Lock

import psycopg
from fastapi import APIRouter
from fastapi.responses import JSONResponse, PlainTextResponse

from .storage import check_schema, room_path

VERSION = "19.0"
router = APIRouter()
headers = {"Cache-Control": "no-store"}
probes = {"/healthz", "/readyz", "/metrics"}


class Counters:
    def __init__(self):
        self.started = time.monotonic()
        self.requests = self.failures = self.duration = 0
        self.lock = Lock()

    def record(self, status, elapsed):
        with self.lock:
            self.requests += 1
            self.failures += int(status >= 500)
            self.duration += elapsed

    def read(self):
        with self.lock:
            return {
                "uptimeSeconds": int(time.monotonic() - self.started),
                "requests": self.requests,
                "failures": self.failures,
                "durationMs": round(self.duration * 1000),
            }


counters = Counters()


class Telemetry:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] in probes:
            return await self.app(scope, receive, send)
        start = time.monotonic()
        status = 500

        async def observe(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        try:
            await self.app(scope, receive, observe)
        except Exception:
            status = 500
            raise
        finally:
            counters.record(status, time.monotonic() - start)


@router.get("/healthz")
def live():
    return JSONResponse({"status": "alive", "version": VERSION}, headers=headers)


def check_sqlite():
    path = room_path()
    # Do not create a database from a probe in local development.
    if path.exists():
        db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=2)
        try:
            db.execute("SELECT name FROM sqlite_master LIMIT 1").fetchone()
        finally:
            db.close()
        if not os.access(path, os.W_OK):
            raise OSError("Read-only file")
    parent = next(p for p in path.resolve().parents if p.exists())
    if not parent.is_dir() or not os.access(parent, os.W_OK | os.X_OK):
        raise OSError("Room directory unavailable")


@router.get("/readyz")
def ready():
    url = os.getenv("DATABASE_URL")
    ok = True
    try:
        if url:
            with psycopg.connect(
                url, connect_timeout=3, options="-c statement_timeout=2000"
            ) as db:
                check_schema(db)
        else:
            check_sqlite()
    except (psycopg.Error, sqlite3.Error, OSError, RuntimeError, StopIteration):
        ok = False
    return JSONResponse(
        {
            "version": VERSION,
            "status": "ready" if ok else "unavailable",
            "runtime": "FastAPI",
            "storage": "PostgreSQL" if url else "SQLite",
            **counters.read(),
        },
        status_code=200 if ok else 503,
        headers=headers,
    )


@router.get("/metrics", include_in_schema=False)
def metrics():
    data = counters.read()
    values = [
        ("relay_http_requests_total", "counter", data["requests"]),
        ("relay_http_failures_total", "counter", data["failures"]),
        (
            "relay_http_request_duration_seconds_total",
            "counter",
            data["durationMs"] / 1000,
        ),
        ("relay_uptime_seconds", "gauge", data["uptimeSeconds"]),
    ]
    return PlainTextResponse(
        "".join(f"# TYPE {k} {kind}\n{k} {v}\n" for k, kind, v in values),
        media_type="text/plain; version=0.0.4",
        headers=headers,
    )
