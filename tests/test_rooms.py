"""Role checks, conflict handling and replay preservation for V17."""

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import pytest
from fastapi.testclient import TestClient
from backend.main import app


def plan():
    return json.loads(
        (Path(__file__).resolve().parents[1] / "examples/relay-v15.json").read_text()
    )


def send(action, key="", status=200, **fields):
    with TestClient(app) as client:
        response = client.post(
            "/api/rooms",
            headers={"X-Relay-Key": key},
            json={"action": action, **fields},
        )
        assert response.status_code == status
        if status == 200:
            assert response.headers["cache-control"] == "no-store"
        if key:
            assert key not in response.text
        assert '"hashes"' not in response.text
        return response.json()


@pytest.fixture(params=["sqlite", "postgres"])
def room(request, monkeypatch, tmp_path):
    if request.param == "postgres":
        if not os.getenv("TEST_DATABASE_URL"):
            pytest.skip("Requires disposable PostgreSQL")
        monkeypatch.setenv("DATABASE_URL", os.environ["TEST_DATABASE_URL"])
    else:
        monkeypatch.delenv("DATABASE_URL", raising=False)
        monkeypatch.setenv("RELAY_ROOMS_PATH", str(tmp_path / "room.sqlite"))
    return send("create", name="Shared drill", alias="Lead", study=plan())


def test_read_permissions_and_history(room):
    keys = room["keys"]
    assert set(keys) == {"Commander", "Planner", "Observer"}
    assert len(set(keys.values())) == 3
    assert room["room"]["history"][0]["study"] == plan()
    assert send("sync", keys["Observer"]) == {"role": "Observer", "room": room["room"]}
    assert send("sync", keys["Planner"], base=1)["room"] is None
    send("sync", status=403)
    send("sync", "0" * 24 + "." + "1" * 48, status=403)
    for action in ["close", "rotate", "publish"]:
        send(action, keys["Observer"], 403, base=1, alias="Guest", study=plan())
        if action != "publish":
            send(action, keys["Planner"], 403, base=1, alias="Guest")
    newer = {**plan(), "turn": 14, "policy": "Adaptive"}
    updated = send(
        "publish",
        keys["Planner"],
        base=1,
        alias="South",
        study=newer,
        note="Open crossing",
    )
    assert updated["role"] == "Planner" and updated["keys"] == {}
    assert updated["room"]["revision"] == 2
    first, second = updated["room"]["history"]
    assert (
        first["alias"] == "South"
        and first["role"] == "Planner"
        and first["study"] == newer
    )
    assert second == room["room"]["history"][0]
    send("publish", keys["Commander"], 409, base=1, alias="Lead", study=plan())
    assert send("sync", keys["Commander"])["room"] == updated["room"]


def test_rotation_and_closure(room):
    keys = room["keys"]
    changed = send("rotate", keys["Commander"], base=1, alias="Lead")
    assert set(changed["keys"]) == {"Planner", "Observer"}
    for role, key in changed["keys"].items():
        send("sync", keys[role], 403)
        assert send("sync", key)["role"] == role
    close = send("close", keys["Commander"], base=2, alias="Lead")
    assert close["room"]["closed"] and close["room"]["revision"] == 3
    send(
        "publish",
        changed["keys"]["Planner"],
        423,
        study=plan(),
        base=3,
        alias="Planner",
    )
    send("rotate", keys["Commander"], 423, base=3, alias="Lead")
    assert send("sync", changed["keys"]["Observer"])["room"] == close["room"]


def test_invalid_inputs_never_advance(room):
    key = room["keys"]["Planner"]
    invalid = plan()
    invalid["plan"]["closures"] = [{"edge": 0, "from": 11, "until": 2}]
    for body in [
        {"study": invalid},
        {"study": plan(), "role": "Commander"},
        {"study": plan(), "note": "x" * 161},
        {"study": None},
    ]:
        send("publish", key, 422, base=1, alias="Test", **body)
    assert send("sync", key)["room"] == room["room"]


def test_only_one_writer_can_commit_each_revision(room):
    key = room["keys"]["Planner"]

    def write(i):
        with TestClient(app) as client:
            return client.post(
                "/api/rooms",
                headers={"X-Relay-Key": key},
                json={
                    "action": "publish",
                    "base": 1,
                    "alias": f"Agent{i}",
                    "study": {**plan(), "turn": i},
                },
            ).status_code

    with ThreadPoolExecutor(max_workers=4) as pool:
        assert sorted(pool.map(write, range(4))) == [200, 409, 409, 409]
    assert send("sync", key)["room"]["revision"] == 2
