# Adaptive Disaster Response System
## Multi-agent disaster simulation and intelligent evacuation optimization

Relay is a synthetic-city research lab. Compare routing policies as hazards grow and residents compete for limited road and shelter capacity. All locations, time steps, hazards and population counts are fictional. Never use this for emergency guidance.

### Start locally

With Docker Compose, run `docker compose up --build` and visit http://localhost:8000. PostgreSQL stores snapshots when you click Archive. Stop with `docker compose down`. The database volume persists. The included credentials are for a local demo only. Keep this unauthenticated service local.

For a Python-only demo use Python 3.12 and the included compiled dashboard.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn backend.main:app
```

On Windows use `py -3.12 -m venv .venv` and activate with `.venv\Scripts\Activate.ps1`. Open http://127.0.0.1:8000. Export JSON works without a database. To enable archiving set DATABASE_URL to a writable PostgreSQL database before starting the server. Inspect snapshots with `SELECT id, config, result->>'evacuated' FROM runs ORDER BY id DESC;`.

### Reproduce a comparison

Set Flood, High, 480 beds per site and seed 42. Press Step five times. Export JSON. Switch from Adaptive to Distance and repeat. Run either scenario to turn 30 to check for stranded people. Settings changes restart the city. Select a junction to inspect routes. Try 240 beds to see the effects of limited shelter space.

| Policy | Sheltered at 5 | At 10 | At 30 |
| --- | ---: | ---: | ---: |
| Adaptive | 900 | 1683 | 1690 |
| Distance | 749 | 1361 | 1690 |

These are measured outcomes for one synthetic population of 1695. Five remain outside at the horizon. No general improvement is guaranteed.

### How it works

Seven rule-based Mesa agents exchange data through one City model in backend/engine.py. Disaster updates intensity. Risk computes a flood band or radial wildfire. Traffic closes roads touching risk ≥ 0.8 and limits remaining roads to 12 or 24 people per turn. Coordinator prioritizes high-risk origins and invokes Shelter to calculate free places, Planner to reserve them for this turn and Resources to add 12 throughput on up to three overloaded roads. Coordinator moves each group at most one edge, sharing capacity in both directions. The next turn recalculates all reservations.

Planner runs NetworkX Dijkstra from each available shelter. Adaptive edge cost equals 1 + 5 × peak endpoint risk + last turn's traffic / 20. Distance uses unit cost. Both obey closures and capacity. The greedy planner can split groups, reroute them or leave them waiting. It has no forecast or global optimality guarantee. Occupants already admitted remain sheltered. The model omits physical hazard dynamics, injuries and individual mobility differences.

At each turn total = evacuated + assigned + unassigned. Assigned counts people with a route who have yet to arrive. Road queues can delay them. Unassigned includes people with no accessible bed. The dashboard displays upcoming routes and crew allocations.

### Development

- In frontend with Node 24 run `npm ci` then `npm run build` after changes. Restart FastAPI. Alternatively run `npm run dev` alongside the backend.
- Run `python -m pytest -q`. Set TEST_DATABASE_URL to a disposable PostgreSQL database to include the archive integration test, which writes a row.
- FastAPI schema at /docs. POST /api/simulate or /api/archive with e.g. `{"hazard":"wildfire","tick":7,"severity":3,"seed":42,"capacity":480,"policy":"adaptive"}`. Archive replays and saves the specified turn.
- Connect to /ws, send the same JSON, read one frame and send the text next for each following frame until turn 30. Connections own separate cities.
