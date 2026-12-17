# Adaptive Disaster Response System
## Multi-agent disaster simulation and intelligent evacuation optimization

Relay is a synthetic-city research lab. Compare routing policies as hazards grow and residents compete for limited road and shelter capacity. All locations, time steps, hazards and population counts are fictional. Never use this for emergency guidance.

## Relay V6 · Port Meridian

Port Meridian is a fictional waterfront district with 96 junctions, 163 street segments, three river bridges and four shelters. V6 runs locally in the browser. A standalone HTML build also contains the V3 replay lab. The server adds the original V3 Mesa model and optional PostgreSQL archive.

### V6 planning study

Open **Road plan**, select **Load stress test**, then choose **Compare 5 placements**. The example is available from the default settings with an empty plan. Reset restores them. It uses Forecast routing, a compound disaster, 1,800 residents, 12 intake slots per site per turn, and a closure of J1–J2 for turns 4–8. The extra team can start at turn zero. Each candidate is evaluated on the same five population seeds, 42–46.

| Placement | Mean sheltered | Mean exposure | Mean queue turns |
| --- | ---: | ---: | ---: |
| No team | 1185.6 | 1012.0 | 10740.4 |
| Site A | 1205.0 | 1022.2 | 9347.6 |
| Site B | 1187.4 | 1011.8 | 10035.0 |
| Site C | 1204.4 | 1012.6 | 9324.4 |
| Site D | 1191.2 | 1013.4 | 9394.2 |

Site A sheltered 19.4 more people on average than no team and added 10.2 exposure person-turns. Site B had the lowest mean exposure by a small margin. Site C had the shortest overall queues. These are descriptive results for this example. Five seeds do not establish statistical significance.

The placement tool directly simulates all five choices. Select **Most sheltered** or **Least exposure**. Ties use the other metric, then fewer queue turns, then no team followed by sites A–D. The team adds 12 admission slots per turn at one location from its selected start turn. It adds no beds and cannot override a halt or hazard closure. Apply a choice to all three routing policies or download the 25 individual rows. The comparison uses the selected routing policy and keeps scheduled closures fixed. Switching the scenario, start, policy or closures invalidates the ranking.

**Plan impact** uses just the selected population seed and policy. It compares the whole plan, including scheduled closures, to the same scenario with no scheduled closures and no extra team. It retains the original bridge, hazard and outage settings. This baseline answers a different question from the placement comparison.

### Edit, replay and share

- Pick any street on the map or use the road list. The selected turn is the start. Close it for 1, 3, 5 or 10 turns or until the simulation ends. A scheduled closure blocks pedestrians and all responder travel in both directions. Existing hazards, bridge closures or debris can keep it closed after expiry. Use the schedule to revisit or remove an edit. Changes recompute the complete replay deterministically.
- The interface displays inclusive turn ranges. Internally each interval includes `from` and excludes `until`. Movement takes place at turns 0–29. A maximum of 24 scheduled closures is supported. Overlapping intervals on a single road are rejected. Adjacent intervals are allowed.
- **Districts** groups residents by their starting junction in six groups of four columns by four rows. Counts stay with the home district throughout travel. Risk is measured at current locations. Click a district for the highest-risk resident still outside, if any. Pick a resident by ID or click a step to jump to that turn. The route is a trace of simulated movements through admission or turn 30. The dashed section shows subsequent steps in this replay and is never used by the controller.
- **Save plan** downloads versioned JSON containing the scenario, selected turn, routing policy, closure intervals and intake team. **Load plan** validates those fields and regenerates the replay locally. It ignores extra fields and retains the current scenario on invalid input. Camera settings and placement results are excluded. The printable study report includes the baseline, scheduled interventions and final outcomes by home district.
- The studio and the V3 replay are available in the portable HTML. The Python backend and database archive are separate and only used by the server version of V3.

### Try the studio

1. Press **Run** to play the compound flood and earthquake from turn 4. Scrub across the aftershock at turn 7. Reset returns to turn zero.
2. Choose **Wildfire** and select an engine in **Response fleet**. Watch the vehicle approach a fire, then spray from a nearby junction. **Fit** releases the camera. Change the fire engine count to zero and compare the result using the same seed.
3. Select an ambulance to follow a pickup. **On board** includes current pickups. **By ambulance** counts completed admissions only. Riders remain in the outside population until admitted.
4. Use **All settings** to switch crew dispatch, set a bridge closure or halt one shelter's intake from turn 5. Try 1,800 residents and compare 12 versus 60 intake slots per site. Changing a setting recomputes all 30 turns at the same point in the timeline.
5. **Study report** downloads a printable HTML comparison with scenarios, arrival curves, response statistics and shelter loads. **Results CSV** exports three summaries. **Run 10 seeds** runs a separate batch and exports 30 rows.

The Three.js view supports pan, zoom, overhead view, rotation, expansion and inspection of individual junctions. Escape closes the expanded view. White vehicles with crosses are ambulances, red trucks are fire engines and amber vehicles are road crews. Select **Day → night**, **Daylight** or **Night** for lighting. Rain and lighting are separate. Lighting changes only the view. Devices without WebGL2 get a simpler canvas map with playback, rotation and vehicle tracking.

### Model assumptions

- Each resident has a persistent ID, a seeded starting junction, a departure turn from 0 to 3, a mobility class and a queue history. Homes are more concentrated in the west and south. Slower walkers rest for one turn after a move. Their proportion is a sampling probability. Figures can overlap in a crowd.
- Each road shares pedestrian capacity across both directions. Dry capacity is 15 on local roads, 24 on avenues and 13 on bridges. At endpoint risk 0.48 the multiplier drops to 0.55. The rain multiplier is 1 minus 0.26 times rain intensity. Round down after applying both multipliers. Opposing requests cut the result by another 20%, rounded down. Risk of at least 0.84 at either endpoint closes the road to everyone.
- Flood intensity rises along the river and recedes after turn 17. Earthquake intensity decays between shocks. Compound uses the larger of flood and earthquake risk. Wind can move a wildfire east or west. Rain follows a synthetic wave until turn 24, raising flood levels and dampening fire. These intensities have no physical units.
- Shaking and heat accumulate damage on developed blocks. Each block has a fixed resistance. Visible damage starts above 28% and full collapse closes the northern road with debris for the rest of the run. This is a block-level rule with illustrative 3D geometry. It does not model structural mechanics, injuries or individual building occupancy.
- Distance minimizes street length. Reactive adds four times peak endpoint risk and prior pedestrian flow divided by base capacity. Forecast substitutes an extrapolation of the last observed risk change over two turns, clipped to [0,1]. All obey current closures. The **Forecast +2** overlay changes the hazard display without moving people into the future.
- Ambulances collect up to four departure-ready slower residents at their own junction. Riders have priority for temporary bed reservations and admission slots. Walkers then compete by descending risk, previous wait and ascending ID. At an intake halt, existing occupants stay inside. People without accessible space keep trying. All responders travel at most one open edge per turn on a separate service lane. Travel times are independent of edge length.
- Fire engines choose a reachable staging junction at or adjacent to a fire. A spray reduces the next turn's intensity by up to 0.42 at the target and 0.085 at each neighboring junction. Remaining suppression decays by 26% per turn. Suppression changes the local hazard field, while the underlying wind-driven front remains scripted.
- Default crews respond to bottlenecks by excess demand and travel cost. A crew at a road endpoint can add nine crossing slots for the turn. Each road can have at most one crew. Dispatch is reconsidered every turn.
- Counts describe the start of the displayed turn. Planned actions describe the next transition. Exposure counts outside person-turns at risk ≥ 0.5, including riders. Queue turns sum residents delayed by roads or shelter intake. Neither is a health outcome.

### Experimental crew policy

**All settings → Crew dispatch → Q-learning** selects a small shared Q-table for road crews. Pedestrian routing, ambulance dispatch and fire engines retain their own rules. There is no online learning during replay.

From `frontend`, use Node 24 and run `node train.mjs` to regenerate `src/v4/learned.ts`. Run `node train.mjs --evaluate` in a fresh process to compare the saved policy with greedy dispatch. Rebuild the browser bundle after retraining.

- Training uses 360 fixed episodes with seeds 1000–1359. Each crew observes whether any unclaimed job is local, whether jobs outnumber crews, and whether any excess reaches nine. Actions rank bottlenecks by excess, proximity or relief per travel cost. Crews share parameters and claim different jobs in turn.
- The reward is the actual number of pedestrian crossings above the unstaffed limit, with a travel penalty of 0.2. Learning rate is 0.075, discount is 0.78 and exploration decreases from 0.85 toward 0.05. An idle interval ends the reward sequence.
- Evaluation uses 48 matched cases with seeds 2000–2047 across hazards, routing policies, weather, population and intake settings. These are means over those cases.

| Dispatch | Extra crossings | Queue turns | Sheltered | Exposure |
| --- | ---: | ---: | ---: | ---: |
| Greedy | 86.50 | 3041.23 | 923.23 | 754.04 |
| Q-learning | 118.21 | 3007.75 | 922.25 | 762.92 |

The learned crews used more extra crossing slots and reduced waiting on average. Mean admissions fell slightly and exposure rose. Greedy remains the default. These results depend on the reward, the simulator and the sampled cases.

### Matched routing experiments

The batch varies the population seed from the chosen seed through seed + 9. All policies start each seed with the same residents and hazards. Engine movement can change subsequent fire intensity. The UI reports means and sample standard deviations. Missing 90% milestones are blank in CSV.

Default compound scenario, 1,200 residents, 340 beds per site, 36 intake slots, showers, damage on, four ambulances, three greedy road crews, seeds 42–51, 30 turns.

| Policy | Sheltered | Exposure | Queue turns |
| --- | ---: | ---: | ---: |
| Forecast | 1140.0 | 655.6 | 1673.1 |
| Reactive | 1145.5 | 646.8 | 1591.5 |
| Distance | 1121.5 | 944.1 | 1967.8 |

Reactive had the highest mean admissions and the lowest mean exposure and waiting in this sample. All three policies reached 90% on every seed. These ten runs cannot establish a universal winner.

### Build and test V6

With Node 24, run `npm ci`, `node --test model.test.mjs planning.test.mjs` and `npm run build` in `frontend`. From the project root run `python standalone.py Relay-v6.html` to produce one portable file with both labs. Open it directly or serve that file statically. The standalone marker keeps V3 in local replay mode even over HTTPS. For the FastAPI backend, serve the regular build as described below.

For browser checks install Python Playwright and Chromium, then run `python check_v4.py`, `python check_planner.py` and `python check_dashboard.py` from the root with the standalone file present. The scripts cover the city, V6 planning workflows and V3 respectively. Set `CHROMIUM` for a custom executable, or `BASIC_MAP=1` to force the studio fallback. Each script also accepts a server URL.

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

For the offline HTML, run `python generate_inputs.py` after hazard or population changes, rebuild frontend, then run `python standalone.py Relay-v6.html` at the repository root. Open that file directly. TypeScript computes routes and movement locally using the bundled Python-generated population and risk fields. PostgreSQL archiving requires the server.

Optional browser test after building the standalone file and installing Playwright with Chromium: run `python check_dashboard.py` for offline parity or `python check_dashboard.py http://127.0.0.1:8000` for the running server. Set CHROMIUM to use a local browser binary.
