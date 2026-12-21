"""V7 study archive validation, with an optional disposable database."""

import json
import os
from pathlib import Path

import psycopg
import pytest
from fastapi.testclient import TestClient

from backend.main import app

client = TestClient(app)
api = "/api/studies"


@pytest.fixture
def example():
    return json.loads(
        (
            Path(__file__).resolve().parents[1] / "examples" / "urban-response.json"
        ).read_text()
    )


def test_without_postgres(monkeypatch, example):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert client.get(api).status_code == 503
    assert client.post(api, json=example).status_code == 503


@pytest.mark.parametrize(
    "path,value",
    [
        (("cfg", "families"), 75),
        (("cfg", "buses"), 0),
        (("cfg", "hazard"), "unknown"),
        (("turn",), 31),
        (("turn",), True),
        (("plan", "orders", 0, "role"), "Truck"),
        (("plan", "orders", 0, "node"), 96),
        (("plan", "closures", 0, "edge"), 163),
        (("plan", "closures", 0, "until"), 4),
    ],
)
def test_reject_malformed_input(example, path, value):
    entry = example
    for key in path[:-1]:
        entry = entry[key]
    entry[path[-1]] = value
    assert client.post(api, json=example).status_code == 422


@pytest.mark.parametrize("kind", ["orders", "closures"])
def test_overlapping_intervals(example, kind):
    example["plan"][kind] *= 2
    assert client.post(api, json=example).status_code == 422


@pytest.mark.skipif(not os.getenv("TEST_DATABASE_URL"), reason="Needs test PostgreSQL")
@pytest.mark.parametrize("version", [7, 8, 9, 11, 13, 14, 15])
def test_round_trip(monkeypatch, example, version):
    if version >= 8:
        example.update(version=version, policy="Balanced")
        example["cfg"].update(priority=1, crowd=2, busPolicy=2)
    if version >= 9:
        example["cfg"].update(
            city=3, aircraft=2, population=10000, traffic=144, beds=2800, intake=160
        )
        example["plan"]["orders"][0].update(role="Helicopter", number=2)
    if version >= 11:
        example["cfg"].update(infrastructure=1, awareness=1, backup=3)
    if version == 15:
        example["plan"]["crisis"] = dict(
            event="Aftershock",
            start=4,
            area=1,
            channels=2,
            energy=6,
            rule="Longest outage",
        )
    if version >= 14:
        example["cfg"]["dispatch"] = 2
    if version >= 13:
        example["plan"]["network"] = [
            {"edge": 0, "capacity": 0},
            {"edge": 169, "capacity": 24},
        ]
        example["plan"]["closures"][0]["edge"] = 169
    url = os.environ["TEST_DATABASE_URL"]
    monkeypatch.setenv("DATABASE_URL", url)
    saved = client.post(api, json=example)
    assert saved.status_code == 201
    identifier = saved.json()["id"]
    try:
        result = client.get(api).json()
        assert len(result) <= 25
        assert next(r["study"] for r in result if r["id"] == identifier) == example
    finally:
        with psycopg.connect(url) as db:
            db.execute("DELETE FROM relay_studies WHERE id=%s", (identifier,))


def test_v8_profile(monkeypatch, example):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    example.update(version=8, policy="Balanced")
    assert client.post(api, json=example).status_code == 422
    example["cfg"].update(crowd=1, priority=0, busPolicy=2)
    assert client.post(api, json=example).status_code == 503
    example["cfg"]["crowd"] = 3
    assert client.post(api, json=example).status_code == 422
    example["cfg"]["crowd"] = 1
    example["version"] = 7
    assert client.post(api, json=example).status_code == 422


def test_v9_aircraft_and_scale(monkeypatch, example):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    example.update(version=9, policy="Balanced")
    example["cfg"].update(priority=0, crowd=1, city=2, aircraft=1)
    example["plan"]["orders"][0].update(role="Helicopter", number=2)
    assert client.post(api, json=example).status_code == 422
    example["cfg"]["aircraft"] = 2
    assert client.post(api, json=example).status_code == 503
    example["cfg"]["city"] = 4
    assert client.post(api, json=example).status_code == 422
    del example["cfg"]["city"]
    assert client.post(api, json=example).status_code == 422


@pytest.mark.parametrize(
    "patch",
    [
        {"backup": 4},
        {"infrastructure": 0},
        {"city": 0},
        {"awareness": True},
        {"infrastructure": 2},
        {"backup": -2},
        {"awareness": -1},
    ],
)
def test_service_schema(monkeypatch, patch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    study = json.loads(
        (
            Path(__file__).resolve().parents[1] / "examples" / "relay-v11.json"
        ).read_text()
    )
    study["cfg"]["backup"] = 0
    assert client.post(api, json=study).status_code == 503
    assert client.post(api, json={**study, "version": 9}).status_code == 422
    study["cfg"].update(patch)
    assert client.post(api, json=study).status_code == 422
    study["cfg"].pop("backup")
    assert client.post(api, json=study).status_code == 422


def test_network_validation(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    study = json.loads(
        (
            Path(__file__).resolve().parents[1] / "examples" / "relay-v13.json"
        ).read_text()
    )
    plan = study["plan"]
    assert client.post(api, json=study).status_code == 503
    assert client.post(api, json={**study, "version": 11}).status_code == 422
    plan["closures"] = [{"edge": 169, "from": 0, "until": 7}]
    assert client.post(api, json=study).status_code == 503
    plan["closures"][0]["edge"] = 168
    assert client.post(api, json=study).status_code == 422
    plan["closures"] = []
    duplicate = plan["network"] * 2
    for invalid in [
        [],
        duplicate,
        [{"edge": 172, "capacity": 24}],
        [{"edge": 163, "capacity": 0}],
        [{"edge": 0, "capacity": 15}],
        [{"edge": 0, "capacity": True}],
        [{"edge": 42, "capacity": 49}],
        [{"edge": 43, "capacity": 4}],
        [{"edge": 1, "capacity": 6, "unexpected": 0}],
    ]:
        plan["network"] = invalid
        assert client.post(api, json=study).status_code == 422


def test_crew_mappo_schema(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    study = json.loads(
        (
            Path(__file__).resolve().parents[1] / "examples" / "relay-v14.json"
        ).read_text()
    )
    assert client.post(api, json=study).status_code == 503
    study["version"] = 11
    assert client.post(api, json=study).status_code == 422
    study["version"] = 14
    study["plan"]["network"] = []
    assert client.post(api, json=study).status_code == 422
    del study["plan"]["network"]
    for dispatch in (0, 1, 3):
        study["cfg"]["dispatch"] = dispatch
        assert client.post(api, json=study).status_code == 422


@pytest.fixture
def cascade_plan():
    return json.loads(
        (
            Path(__file__).resolve().parents[1] / "examples" / "relay-v15.json"
        ).read_text()
    )


@pytest.mark.parametrize(
    "field,value",
    [
        ("channels", True),
        ("channels", 3),
        ("energy", 0),
        ("energy", 7),
        ("rule", "unknown"),
        ("area", 4),
        ("start", 0),
        ("start", 25),
        ("event", "Unknown"),
        ("added", 1),
    ],
)
def test_reject_invalid_cascade(cascade_plan, field, value):
    cascade_plan["plan"]["crisis"][field] = value
    assert client.post(api, json=cascade_plan).status_code == 422


def test_cascade_schema(monkeypatch, cascade_plan):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert client.post(api, json=cascade_plan).status_code == 503
    cascade_plan["version"] = 11
    assert client.post(api, json=cascade_plan).status_code == 422
    cascade_plan["version"] = 15
    cascade_plan["cfg"]["infrastructure"] = 0
    assert client.post(api, json=cascade_plan).status_code == 422
    cascade_plan["cfg"]["infrastructure"] = 1
    cascade_plan["plan"]["crisis"] = None
    assert client.post(api, json=cascade_plan).status_code == 422
    del cascade_plan["plan"]["crisis"]
    assert client.post(api, json=cascade_plan).status_code == 422
