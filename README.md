# Adaptive Disaster Response System
## Multi-agent disaster simulation and intelligent evacuation optimization

Relay is a synthetic-city research lab. Compare routing policies as hazards grow and residents compete for limited road and shelter capacity. All locations, time steps, hazards and population counts are fictional. Never use this for emergency guidance.

## V4.1 · Port Meridian

Port Meridian is a fictional waterfront district rendered locally in Three.js. The 96 junctions and 163 street segments share their coordinates with the routing model. Only three bridges cross the river. Buildings, moored boats, parked cars and surrounding neighborhoods provide visual context. They do not generate simulated traffic or change road capacity.

**Explore the city.** Choose Expand, zoom in with + and drag the district. Select a junction or a crew card to see local risk, connections and current pedestrian flow. Fit restores the camera. Escape closes expanded view. The red and white vehicles represent simulated road crews. Hide flow removes the pedestrian and open-road flow markers. Without WebGL2 a simplified canvas map supports playback, rotation and the overhead view.

**Run a stress test.** Try 1,800 residents and compare 12 versus 60 intake slots per site per turn. Keep all other settings fixed. Compare intake queues and road queues, then close the central bridge and repeat. Changing settings recomputes all 30 turns. The bridge closure lasts the entire run, while a selected intake halt starts on turn 5.

### Evacuation studio

Open the dashboard and press **Run**. The initial view is turn 4 of a compound flood and earthquake. Use the slider to inspect turn 7, when the simulated aftershock arrives. Switch between 3D and overhead views, rotate the city and compare the three routing policies. Choose an intake halt to stop new admissions at one shelter from turn 5 onward. Residents already sheltered stay in place.

V4.1 runs entirely in TypeScript in the browser, including when served by FastAPI. It needs no external data or API keys. The **V3 lab** link retains the original Mesa server, archive, manual road closures and offline replay. The models have different assumptions and their results are not interchangeable.

### Model

- Each resident has an ID, a seeded starting junction, a departure turn from 0 to 3, a mobility class and a queue history. The slower walker setting is a sampling probability. Slower walkers rest for one turn after a move. At each turn residents compete for temporary bed reservations by descending local risk, road wait and then ascending ID.
- Homes are sampled more densely in the west and south. Each local road shares 15 slots between directions, an avenue 24 and a bridge 13. At endpoint risk 0.48, capacity drops to 55% rounded down. At 0.84 the road closes. Competing requests in both directions reduce remaining capacity by 20% rounded down.
- Each turn, crews are matched to bottlenecks by excess demand and route cost. They move at most one open road per turn on a separate vehicle channel. A crew already at a bottleneck endpoint can add nine crossing slots for that turn. Crews may be reassigned in the next turn. Intake throughput caps new admissions separately from beds. Residents denied admission wait before their final crossing.
- Flood intensity follows a synthetic riverbank elevation pattern, peaks at turn 17 and then falls. Fire spread can shift west or east and is attenuated across the river. Earthquake intensity decays between shocks. Compound takes the maximum of flood and earthquake intensity. Overlays are illustrative, without physical units.
- Distance routing minimizes street length. Reactive adds four times peak endpoint risk and prior pedestrian flow divided by base capacity. Forecast replaces current risk with two-turn trend estimates clipped to [0,1]. These are deterministic routing heuristics. Even though distances vary, a move always takes one step. No empirical travel times, machine learning or real hazard forecasts are used.
- White and purple markers track individuals and can overlap. Building geometry is decorative. Motion interpolates positions for display. The forecast overlay changes hazard shading only. Counts describe the start of the displayed turn, and next moves refer to the upcoming transition.
- Exposure is unsheltered person-turns at risk ≥ 0.5. Queue turns sum residents delayed by roads or shelter intake. These metrics do not estimate injury or survival.

### Reproducible experiments

Select **Run 10 seeds** for matched runs from the selected seed through seed + 9. Each seed changes the population, with identical people and hazards across policies. The batch reports means and sample standard deviations and offers a raw CSV. Results CSV exports the three current single-seed summaries. Missing 90% milestones are blank in CSV.

With the default compound scenario, 1,200 residents, 340 beds per site, three crews and seeds 42–51, these are the 30-turn means.

| Policy | Sheltered | Exposure | Queue turns |
| --- | ---: | ---: | ---: |
| Forecast | 1139.7 | 625.9 | 1193.5 |
| Reactive | 1139.3 | 623.7 | 1085.7 |
| Distance | 1110.1 | 847.9 | 1516.2 |

Forecast and Reactive differed by less than one resident on average. Reactive had the lowest mean exposure and fewest queue turns. The ten samples do not establish a universal winner. These findings apply only to this synthetic experiment.

### Build and test V4

With Node 24, run `npm ci`, `node --test model.test.mjs` and `npm run build` in frontend. From the project root run `python standalone.py Relay-v4.1.html` to produce one portable file with both labs. Open it directly. For browser checks install Python Playwright and Chromium, then run `python check_v4.py` and `python check_dashboard.py`. Set CHROMIUM for a custom executable. Each script also accepts a server URL.

### Start locally

With Docker Compose, run `docker compose up --build` and visit http://localhost:8000. In the V3 lab, PostgreSQL stores snapshots when you click Archive. Stop with `docker compose down`. The database volume persists. The included credentials are for a local demo only. Keep this unauthenticated service local.

For a Python-only demo use Python 3.12 and the included compiled dashboard.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn backend.main:app
```

On Windows use `py -3.12 -m venv .venv` and activate with `.venv\Scripts\Activate.ps1`. Open http://127.0.0.1:8000. Export JSON works without a database. To enable archiving set DATABASE_URL to a writable PostgreSQL database before starting the server. Inspect snapshots with `SELECT id, config, result->>'evacuated' FROM runs ORDER BY id DESC;`.

## V3 lab reference

Choose **V3 lab** or open `/#v3` to use these original features.

### Reproduce a comparison

The dashboard opens at turn 5 of the high-severity flood with seed 42, 480 beds per site and three road crews. The chart compares both policies. Switch the map between Adaptive and Distance, or drag the timeline to inspect any turn. The table always covers the entire run. Reset restores the defaults at turn zero.

Choose **Close road** and select the street directly below shelter A. The closure starts at the displayed turn and applies in both directions for the chosen duration. Move to turn 10 to see a five-turn closure expire. Remove deletes the event from the entire scenario, including past turns. Hazard rules can independently keep a road closed. Up to 24 incidents can be scheduled.

Change crew count, seed, intensity or beds to recompute both policies at the same turn with the same incidents. CSV contains turn-by-turn totals. JSON includes the config and both full timelines. Archive saves the displayed policy and turn only.

### Read the results

- Isolated people have no route to a shelter accepting arrivals, even ignoring its remaining bed count. Others without an assignment lack reachable unreserved beds.
- Queued is the projected number of routed people held by first-road capacity in the next movement phase. It overlaps with routed. The final frame still shows this hypothetical queue.
- Exposure counts one person-turn per unsheltered person starting a completed turn at risk ≥ 0.5. It measures cumulative presence in affected cells, with no health or casualty interpretation.
- The default scenario gives the following outcomes. Adaptive reaches 90% at turn 9 versus 12 for Distance. Cumulative exposure is 186 versus 189 person-turns in this scenario.

| Policy | Sheltered at 5 | At 10 | At 30 |
| --- | ---: | ---: | ---: |
| Adaptive | 900 | 1683 | 1690 |
| Distance | 749 | 1361 | 1690 |

These are measured outcomes for one synthetic population of 1695. Five remain outside at the horizon. No general improvement is guaranteed.

### How it works

Seven rule-based Mesa agents exchange data through one City model in backend/engine.py. Disaster updates intensity. Risk computes a flood band or radial wildfire. Traffic closes roads touching risk ≥ 0.8 and limits remaining roads to 12 or 24 people per turn. Coordinator prioritizes high-risk origins and invokes Shelter to calculate free places, Planner to reserve them for this turn and Resources to add 12 throughput on up to the selected number of overloaded roads (zero to eight, default three). Coordinator moves each group at most one edge, sharing capacity in both directions. The next turn recalculates all reservations.

Planner runs NetworkX Dijkstra from each available shelter. Adaptive edge cost equals 1 + 5 × peak endpoint risk + last turn's traffic / 20. Distance uses unit cost. Both obey closures and capacity. The greedy planner can split groups, reroute them or leave them waiting. It has no forecast or global optimality guarantee. Occupants already admitted remain sheltered. The model omits physical hazard dynamics, injuries and individual mobility differences.

At each turn total = evacuated + assigned + unassigned. Assigned counts people with a route who have yet to arrive. Road queues can delay them. Unassigned includes people with no accessible bed. The dashboard displays upcoming routes and crew allocations.

### Development

- In frontend with Node 24 run `npm ci` then `npm run build` after changes. Restart FastAPI. Alternatively run `npm run dev` alongside the backend.
- Run `python -m pytest -q`. Set TEST_DATABASE_URL to a disposable PostgreSQL database to include the archive integration test, which writes a row.
- FastAPI schema at /docs. POST /api/simulate or /api/archive with e.g. `{"hazard":"wildfire","tick":7,"severity":3,"seed":42,"capacity":480,"policy":"adaptive"}`. Archive replays and saves the specified turn.
- Connect to /ws, send the same JSON, read one frame and send the text next for each following frame until turn 30. Connections own separate cities.

### Version 3 developer notes

POST /api/compare computes both complete runs from turn zero. It accepts the same scenario as /api/simulate. For example, use `{"teams":2,"closures":[{"a":0,"b":1,"start":5,"end":10}]}`. Junction ID is 8 × x + y. Only neighbors are valid. Start is inclusive and end exclusive. The dashboard uses this endpoint over HTTP. The single-policy WebSocket remains available for streaming clients.

For the offline HTML, run `python generate_inputs.py` after hazard or population changes, rebuild frontend, then run `python standalone.py Relay-v4.1.html` at the repository root. Open that file directly. TypeScript computes routes and movement locally using the bundled Python-generated population and risk fields. PostgreSQL archiving requires the server.

Optional browser test after building the standalone file and installing Playwright with Chromium: run `python check_dashboard.py` for offline parity or `python check_dashboard.py http://127.0.0.1:8000` for the running server. Set CHROMIUM to use a local browser binary.
