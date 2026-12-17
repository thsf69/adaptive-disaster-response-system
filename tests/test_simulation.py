import pytest
import os
import psycopg
from fastapi.testclient import TestClient
from backend.main import app
from backend.engine import Scenario, City, simulate

client = TestClient(app)


@pytest.mark.parametrize("hazard", ["flood", "wildfire"])
@pytest.mark.parametrize("policy", ["adaptive", "distance"])
@pytest.mark.parametrize("capacity", [240, 480])
def test_run(hazard, policy, capacity):
    city = City(Scenario(hazard=hazard, capacity=capacity, policy=policy))
    for t in range(31):
        d = city.snapshot()
        assert len(city.agents) == len(d["agents"]) == 7
        assert d["assigned"] + d["evacuated"] + d["unassigned"] == d["total"]
        assert sum(city.people.values()) + sum(city.used.values()) == city.total
        assert min(city.people.values()) >= 0
        assert sum(a["count"] for a in d["allocations"]) == d["assigned"]
        assert all(0 <= s["used"] <= s["capacity"] for s in d["shelters"])
        for p in city.plans:
            assert all(
                city.graph.has_edge(a, b) for a, b in zip(p["path"], p["path"][1:])
            )
        roads = city.graph
        city.step()
        for edge, count in city.flow.items():
            assert 0 <= count <= roads.edges[tuple(edge)]["limit"]
        assert sum(city.used.values()) >= d["evacuated"]


def test_determinism():
    assert simulate(Scenario()) == simulate(Scenario())


def test_socket():
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"tick": 3})
        assert (
            ws.receive_json() == client.post("/api/simulate", json={"tick": 3}).json()
        )
        ws.send_text("next")
        assert ws.receive_json()["tick"] == 4


def test_validation():
    assert client.post("/api/simulate", json={"tick": 31}).status_code == 422


def test_archive_disabled(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert client.post("/api/archive", json={}).status_code == 503


@pytest.mark.skipif(
    not os.getenv("TEST_DATABASE_URL"), reason="Needs disposable PostgreSQL"
)
def test_archive(monkeypatch):
    url = os.environ["TEST_DATABASE_URL"]
    monkeypatch.setenv("DATABASE_URL", url)
    run = client.post("/api/archive", json={"tick": 7}).json()
    with psycopg.connect(url) as db:
        assert (
            db.execute("SELECT result FROM runs WHERE id=%s", (run["id"],)).fetchone()[
                0
            ]
            == client.post("/api/simulate", json={"tick": 7}).json()
        )
