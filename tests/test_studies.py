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
def test_round_trip(monkeypatch, example):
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
