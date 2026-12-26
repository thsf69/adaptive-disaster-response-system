import os
from pathlib import Path

import psycopg
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from psycopg.types.json import Jsonb
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool

from .engine import City, Scenario, simulate
from .operations import VERSION, Telemetry
from .operations import router as operations
from .rooms import router as room_router
from .storage import RUNS
from .studies import router

app = FastAPI(title="Adaptive Disaster Response System", version=VERSION)
app.add_middleware(Telemetry)
app.include_router(operations)
app.include_router(router)
app.include_router(room_router)


@app.post("/api/simulate")
def run(s: Scenario):
    return simulate(s)


@app.post("/api/compare")
def compare(s: Scenario):
    """Replay both policies from turn zero with identical interventions."""
    result = {}
    for policy in ("adaptive", "distance"):
        city = City(s.model_copy(update={"policy": policy, "tick": 0}))
        frames = [city.snapshot()]
        for _ in range(30):
            city.step()
            frames.append(city.snapshot())
        result[policy] = frames
    return result


@app.websocket("/ws")
async def stream(ws: WebSocket):
    await ws.accept()
    try:
        cfg = Scenario.model_validate(await ws.receive_json())
        city = City(cfg)
        for tick in range(31):
            if tick:
                if tick > cfg.tick and await ws.receive_text() != "next":
                    await ws.close(code=1008)
                    return
                await run_in_threadpool(city.step)
            if tick >= cfg.tick:
                await ws.send_json(city.snapshot())
    except (ValidationError, ValueError):
        await ws.close(code=1008)
    except WebSocketDisconnect:
        return
    else:
        await ws.close()


@app.post("/api/archive")
def archive(s: Scenario):
    url = os.getenv("DATABASE_URL")
    if not url:
        raise HTTPException(503, "PostgreSQL is disabled")
    result = simulate(s)
    try:
        with psycopg.connect(url, connect_timeout=4) as db:
            db.execute(RUNS)
            row = db.execute(
                "INSERT INTO runs(config,result) VALUES (%s,%s) RETURNING id",
                (Jsonb(s.model_dump()), Jsonb(result)),
            ).fetchone()
            return {"id": row[0]}
    except psycopg.Error:
        raise HTTPException(503, "Archive unavailable")


dist = Path(__file__).resolve().parents[1] / "frontend" / "dist"
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True))
