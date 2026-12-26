# Adaptive Disaster Response System

## Multi-agent disaster simulation and intelligent evacuation optimization

Relay is a synthetic-city research lab. Compare routing policies as hazards grow and residents compete for limited road and shelter capacity. All locations, time steps, hazards and population counts are fictional. Never use this for emergency guidance.

## Relay V19 · System status and release automation

Open **System status** with the pulse icon next to Reset. The dashboard checks the active studio replay across T00–T30. It recomputes resident counts from individual positions, checks admissions against shelter occupancy and bed limits, and checks recorded street flows against capacity and closures. A failure identifies the first affected turn and check. This tests internal consistency only.

- **Offline HTML** works locally. The status panel checks the replay without contacting a server. Team rooms use browser storage.
- **Private hosted app** serves the same dashboard with shared rooms on a Worker and D1. Saved runs remain in the browser.
- **FastAPI** uses SQLite for local team rooms when PostgreSQL is disabled. With PostgreSQL enabled, all three tables must be readable for the readiness check to pass.

While the panel is open, it samples readiness every 15 seconds. Use **Check now** for a manual sample or turn automatic checks off. The last 20 checks include latency and version mismatches. **Status JSON** contains the replay check and aggregate measurements. Closing the panel stops polling and clears the sample history. Server counters reset when an instance restarts. Different Worker instances can answer consecutive requests.

| Path | What it checks |
| --- | --- |
| `GET /healthz` | Process liveness and version, independent of the database |
| `GET /readyz` | Storage readiness, service version and counters. Storage failures return HTTP 503 |
| `GET /metrics` | Prometheus text with request count, 5xx count, total elapsed request time and instance uptime |

The three probes are excluded from the HTTP counters. Metrics have no URL labels, room keys or question text. Probes do not test writes. A fresh SQLite installation checks for a usable storage directory until the first room creates the file. Keep all endpoints private.

### Deploy and recover

1. Run `bash ops/deploy.sh` from a Git checkout with Python 3.12 and Docker Compose v2. It builds a revision-tagged image, waits for PostgreSQL, starts the web container and checks the dashboard and probes at `http://127.0.0.1:8000`. A failed web rollout attempts to restore the preceding local image when one was running. This leaves the database intact. Use `python ops/smoke.py` to repeat the checks.
2. Compose initializes the schema automatically. For a separate FastAPI deployment, set `DATABASE_URL` to a dedicated PostgreSQL database and run `python -m backend.storage` before starting the server. This transaction creates missing tables and checks the required columns under an advisory lock. An incompatible schema causes a rollback.
3. With matching PostgreSQL client tools on PATH, run `python -m ops.database backup relay.dump`. This checks the schema, creates a private custom-format database dump and reads its table of contents before saving. Use a new path for every backup. Store backups outside the project.
4. For a recovery drill, set `RESTORE_DATABASE_URL` to a **new empty database** and run `python -m ops.database restore relay.dump` on a trusted backup. Restore runs in one transaction and refuses a populated destination. Check the recovered schema and data before switching the service. The PostgreSQL tools do not back up D1, SQLite or browser data.

### Delivery workflow

The Relay release workflow tests a disposable PostgreSQL database, builds the UI and Worker, runs Chromium regression checks, deploys a temporary Compose stack and verifies readiness. Verified main builds retain a release archive for 14 days. Publication to the owner-only app is a separate deployment step. For local packaging after a frontend build, run `bash ops/package.sh` with a fresh `release/` path. The package includes the portable HTML, Worker, D1 migration files and checksums.

## Relay V18 · Ask Relay

Open **Ask Relay** to compare the selected routing policy with a second one. Switch between **Difference** and **Totals**, scrub the evidence chart, or select a source to open the matching replay, junction or resident. Try these questions in the default Port Meridian scenario.

| Question | Evidence |
| --- | --- |
| Compare Balanced and Forecast | Final admissions, exposure tradeoff, largest change in the gap and site breakdown |
| Which policy has the lowest exposure? | Ranking of all five policies, including ties |
| Where did queues peak? | Road and intake waits, busiest junction and next-turn increase |
| Trace resident #642 at T04 | Resident status, candidate shelter costs and recorded arrival |
| How full are shelters? | Occupied beds and intake status by site |
| Who lost power? | Sector status and cumulative outages when linked services are enabled |

A local English classifier uses weighted words and character trigrams to match examples. It combines the three nearest examples with explicit checks for policy names, turns and resident IDs. It can misunderstand unfamiliar wording. Check the sources. The assistant only analyzes studio replays. It does not access live incidents, give emergency advice or call an external language service. Scale trials stay separate.

**Check 5 seeds** repeats both policies on the selected seed and the next four. Within each pair the city, population, interventions and starting conditions match. The result uses 2,000 deterministic paired bootstrap resamples. With the initial settings, Balanced shelters 1,102 residents and Forecast shelters 1,101 at T30. Over seeds 42–46 the differences are +1, −1, +2, −8 and −2. The mean is −1.6 with a 95% bootstrap interval of −4.8 to +1.0, so this small sample leaves the direction uncertain. **Evidence JSON** includes the question, replay inputs, snapshot totals, citations and any completed matched trials.

## Roadmap after V19

One planned phase remains. **V20** covers final integration, validation, performance tuning, documentation and research packaging.

## Relay V17 · Team command room

Start with **Team → Create room**. Pick a display name and room name, then choose **Start session** to share the current studio plan as revision 1. Save your commander key before refreshing or leaving. Room keys only stay in this tab's memory. Open **Room access** to copy the appropriate key for another participant. In another tab, use **Team → Join room**, enter a callsign and paste the key. Joining replaces that tab's current studio plan, so save any local work first.

| Role | Read history and test local drafts | Publish plans | Replace guest keys and close the room |
| --- | --- | --- | --- |
| Commander | Yes | Yes | Yes |
| Planner | Yes | Yes | No |
| Observer | Yes | No | No |

### Collaborate on a drill

1. As planner, open the studio, try a routing policy or a timed closure, then return to **Team**. The map shows the latest shared plan. The draft panel lists your local changes and sheltered count. Add a revision note and choose **Publish draft**. Your private edits stay local until you publish.
2. Other visible tabs check for new revisions every three seconds. Switching back to a tab also checks for updates. **Refresh room** requests an immediate check. The shared map follows the room while the studio keeps its local draft. Use **Load latest** to adopt a revision.
3. To try concurrent editing, change the scenario in one tab while another changes the policy and publishes. **Combine edits** brings independent changes together for review before you publish. Competing edits to the same setting require a choice. Save your draft, load the latest version and reapply the edits you want. Each collection of closures, orders or network edits is treated as a unit. The merged plan must pass the usual studio validation. Combining needs the original revision in history.
4. Choose **Load copy** on an earlier revision to inspect or restore it in your draft. Publishing it creates a new revision. The room retains the latest 30 revisions including access changes, each with a full plan, timestamp, role and self-reported callsign. **History JSON** saves these records without role keys. **Save draft** exports a plan that the ordinary studio can import.
5. **Replace guest keys** revokes both guest roles and gives the commander fresh keys. Previously loaded plans and downloaded copies remain on those devices. **Close room** permanently freezes updates while allowing reads with valid keys. Leaving does not close a room.

### Where sessions run

- **Private hosted app** uses a Worker and a D1 database. Users need both site access and a room key. A key cannot grant site access. An owner-only site can be tested in multiple signed-in tabs. Access to the hosted app stays unchanged when creating a room.
- **Repository server** uses FastAPI with PostgreSQL when `DATABASE_URL` is set. Otherwise room storage defaults to SQLite at `~/.local/share/relay/rooms.db`. Set `RELAY_ROOMS_PATH` to choose a writable SQLite path. Run `python -m uvicorn backend.main:app` after building the frontend or use Docker Compose. Keep this development server on a trusted private network. It does not authenticate individual users or protect the separate study archive. Use authenticated HTTPS hosting before allowing remote access.
- **Offline HTML** offers browser practice via IndexedDB. Use tabs of the same file in one browser profile with storage enabled. Browser support for file storage varies. These rooms cannot connect to the server or another device, and local storage can be inspected and changed by anyone using that profile.

Shared rooms publish the regular studio's scenario, policy, turn, fleet orders, closures, bridge edits and applied cascade. Participants replay them locally. Scale trials, video, chat, credentials and unsaved experiments are outside the shared plan. Use fictional names and plans. Role keys work for anyone who holds them, and participants using the same role share a key. Display names do not prove identity. A rejoining commander can issue replacement guest keys if the originals are lost. There is no recovery of a lost commander key.

### Implementation and checks

`POST /api/rooms` accepts JSON actions `create`, `sync`, `publish`, `rotate` and `close`. After creation, pass the role key in `X-Relay-Key`. Writes require the last loaded revision in `base`. Conditional database writes reject stale proposals with HTTP 409. The API returns the current role from the stored key digest. A sync request with the current revision returns a null room to skip the unchanged payload.

The hosted build bundles the same controller used by practice mode. Its database migration is in `frontend/rooms/drizzle`. To extend the schema, install the separate development dependencies in `frontend/rooms` with `npm ci`, edit `db/schema.ts`, then run `npm run db:generate` there. From `frontend`, `node rooms/build.mjs ../Relay-v19.html /tmp/relay-worker.mjs` builds the standalone Worker after creating the offline HTML. Its database binding is `DB`. Keep the deployment private and apply the migration before use.

## Relay V16 · Population scale lab

Choose **Scale → Run simulation** to model 100,000 individual residents. Change **Capacity model** to **10K reference** and run again to see how much the same population depends on street and shelter capacity. The map starts with a clearly labeled preview of the city in Simulation. The replay and CSV always refer to the latest completed scale run, even while another run is pending.

- Choose 10,000, 25,000, 50,000 or 100,000 residents. The selected city, hazard, seed, routing policy, fleet, civilian traffic, orders, network edits and any applied cascade carry over. This is a density test on the same 96 junctions and four shelters. Scaling does not add neighborhoods.
- **City settings** keeps base beds, intake and street limits from Settings and Network. **10K reference** uses 2,800 beds and 160 admissions per turn per shelter with the current street capacities. **Scaled capacity** multiplies those reference resources and nominal street slots by population divided by 10,000. Street slots round to the nearest integer before damage, weather and traffic. Closed streets stay closed. The intake team's bonus, road crews, vehicles and power reserves stay fixed.
- Click a bar or use the slider to inspect T00–T30. Crowd density uses every outside resident, including passengers. The color and size scale relative to population above 1,200 residents. Walking figures sample fixed IDs to draw at most 1,800 markers. **Trace resident** accepts any ID from 1 to the displayed population. The solid path shows movement so far and the dashed path shows the rest of the recorded journey.
- A bed reservation is a claim for the current turn. Congested travelers can reserve space without reaching a shelter. This can delay others even when beds remain unoccupied. T30 has no further movement, so its outgoing queues and reservations are blank. Counts of exposure and time in queues accumulate over the 30 transitions.
- **Replay CSV** includes all 31 snapshots, the actual model inputs and plan, capacity multiplier, runtime and resident trace bytes. The comparison table retains the six most recent summaries and the latest replay in memory. Cancel keeps the preceding result. Leaving Scale or changing the scenario, policy or plan releases these trials. Ordinary studies and batch experiments retain their existing population limits and file formats. The general Export menu still targets the regular city.

### Reproduce the scale experiment

With an empty plan in Port Meridian, choose **Settings → 10,000 residents → Done** first. This selects Balanced routing, seed 42, a compound hazard, linked services, adaptive readiness, four buses, four helicopters and 144 civilian vehicles. Then open **Scale**. The smaller startup fleet gives different results.

| Population | Sheltered at T30, 10K reference | Sheltered at T30, scaled | Turns at risk, 10K reference | Turns at risk, scaled |
| ---: | ---: | ---: | ---: | ---: |
| 10,000 | 3,622 | 3,622 | 82,735 | 82,735 |
| 25,000 | 2,044 | 7,733 | 307,380 | 208,852 |
| 50,000 | 1,655 | 14,306 | 711,573 | 424,530 |
| 100,000 | 1,461 | 27,811 | 1,477,776 | 847,998 |

Scaling several resources together cannot isolate the effect of a single intervention. These synthetic, single-seed results do not estimate outcomes in a real city.

Run the same benchmark in a fresh Node 24 process from the repository root. The optional garbage collection flag enables the retained memory estimate.

```sh
node --expose-gc frontend/benchmark-scale.mjs 100000 reference
node --expose-gc frontend/benchmark-scale.mjs 100000 scaled
```

On this Linux x86-64 workspace with Node 24.24.0, three fresh processes per version ran the 100,000-resident reference scenario. Median model time fell from 4.07 s in V15 to 1.52 s in V16. Median process peak RSS fell from 487 to 364 MiB. Heap plus array buffers after garbage collection with the replay retained fell from 85 to 43 MiB. The V15 comparison used the same population override directly in the engine. Timing excludes UI rendering and worker transfer. Browser memory, hardware, load and scenario choices affect these measurements.

V16 orders walkers by risk, wait and ID using stable buckets and precomputes shelter rankings for each junction and availability mask. Separate masks for singles and pairs update on each reservation. Six one-byte fields per resident per snapshot use 18.6 MB at 100,000 residents. This is only the trace storage. The worker transfers these buffers to the replay and checks resident totals, bed occupancy, admissions and road limits on every snapshot. If workers are unavailable, the same model yields between turns.

## Relay V15 · Cascading failures and shared power

Open **Cascades** in Port Meridian. The default preview adds a cloudburst to the existing compound scenario at T04, centered on sector A's feeder. Select **First overload** to inspect the sector that lost power after its neighbor failed. Move the slider or select any timeline cell to review intake, drainage and reserve use. The preview leaves your city unchanged until you select **Apply to city**.

### Which sectors should receive power?

Select **Compare 7 rules** and preview a row. Each trial keeps the secondary event, routing, network, orders, generator and population fixed. **No reserve** measures the same disaster with shared battery dispatch disabled. This is different from removing the event entirely. To reproduce the example, load [relay-v15.json](examples/relay-v15.json) via **Export → Load plan**. The file uses Balanced routing, Greedy crews, 1,200 residents, seed 42, no fixed generator, 12 charges and one output.

| Allocation | Sheltered at T30 | Exposure | Queue turns | Outage turns | Overload trips | Charges used |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| No reserve | 1,024 | 5,607 | 2,556 | 102 | 1 | 0 |
| Most demand | 1,099 | 4,457 | 2,445 | 90 | 1 | 12 |
| Longest outage | 1,061 | 5,054 | 2,303 | 89 | 0 | 12 |
| A first | 1,114 | 4,317 | 2,686 | 90 | 1 | 12 |
| B first | 1,022 | 5,590 | 2,568 | 90 | 1 | 12 |
| C first | 1,045 | 5,018 | 2,339 | 90 | 1 | 12 |
| D first | 1,041 | 5,212 | 2,276 | 89 | 0 | 12 |

In this single synthetic replay, A first admits 90 more residents than No reserve and increases waiting by 130 person-turns. D first minimizes waiting and admits 73 fewer residents than A first. Most demand admits 75 more residents than No reserve while reducing waiting by 111 person-turns. Different scenarios can reverse the ranking.

Exposure and waiting count person-turns. One unpowered sector for one turn counts as one outage turn, so four sectors can accumulate 120 outage turns. Trips count new paired-feeder failures even when backup power covers the loss. The timeline and **Power ledger CSV** cover T00–T29. Each of the 120 ledger rows describes one sector and turn. Charge balances repeat for all four sectors in a turn. Sum only the charge-used column to count consumption.

### How the model works

- Select a sector and a start between T01 and T24. Aftershock adds three turns of localized shaking, Cloudburst adds three turns of water tracked through the runoff and drainage ledger, and Ignition starts a local fire subject to the existing spread, rain and suppression rules. A secondary event can occur with any primary hazard. Linked services are required.
- Starting at the event turn, A and B share one electrical tie and C and D share another. When an unpowered feeder has direct damage, its healthy partner carries extra load. Two consecutive turns of that transfer trip the partner on the following turn for up to three turns. A damaged or tripped partner cannot carry the extra load. Paired trips alone cannot propagate back. Direct damage takes precedence.
- The optional fixed generator gets first use of its separate eight-turn fuel allocation. The shared reserve has 6, 12 or 18 charges and one or two simultaneous outputs. Each charge covers one unpowered sector for one turn. It restores nominal intake and supports signals immediately. Drainage uses the previous turn's power. Road damage, separate signal failures and explicit intake halts still apply.
- Most demand scores each sector by the number of residents outside there plus four times its previous blocked intake count. Longest outage prioritizes consecutive unpowered turns since the event. Sector-first rules cover the named sector when needed and use demand for other outputs. The other metric and then sector ID break ties. No strategy reads future outcomes.
- **Apply to city** keeps the selected turn and response plan. Choose **Coordinate response** to test fleet orders and intake teams in that replay. To remove only the added event and shared reserve, use **Edit cascade → Remove event from city**. A V15 plan stores the six inputs under `plan.crisis`. It works with Crew MAPPO, custom bridges, saved runs, the optional PostgreSQL archive and offline imports. Studies without a secondary event keep their earlier formats.

The thresholds, grid ties, battery charges and event intensities are illustrative. This model has no operational or field validation.

## Relay V14 · AI policy lab

Open **AI lab → Run 15 trials**. The lab runs every combination of five routing methods and three road crew policies. Each cell uses the same city, hazard, population seed, fleet, network edits and orders. Pick **3**, **5** or **10** matched seeds to repeat the comparison on consecutive seeds starting with the selected one. Trials run locally in a worker with a main-thread fallback. Cancel stops the batch and discards partial results.

### Does the shortest queue help everyone?

On the default Port Meridian scenario, 1,200 residents face compound hazards with seed 42. These are three of the 15 outcomes at T30. Waiting includes road queues and shelter intake. Exposure counts person-turns outside at risk 0.5 or higher.

| Routing and crew policy | Sheltered | Slower walkers sheltered | Queue person-turns | Exposure person-turns |
| --- | ---: | ---: | ---: | ---: |
| Balanced · Greedy (current) | 1,102 | 238 | 2,562 | 655 |
| Adaptive · Crew MAPPO | 1,095 | 229 | 2,003 | 727 |
| Distance · Greedy | 1,145 | 246 | 2,072 | 1,228 |

Adaptive with Crew MAPPO minimizes waiting in this sample, with 559 fewer queue person-turns than the default. It admits seven fewer residents and increases exposure by 72 person-turns. Changing both policies together cannot isolate the crew policy's effect.

- Select **Most sheltered** to rerank the same trials. A flag marks the best score and a check marks the active combination. Select any cell to see all measures and paired wins, ties and losses against the active combination. **Extra crossings** counts walkers using slots added by crews. A resident can contribute more than once.
- **Replay with seed 42** applies the selection to the original seed and keeps the current turn and plan. **Trial CSV** exports one row per seed and combination. The multi-seed table shows means. A single replay can differ from the means.
- To restore the shortest-queue example directly, load [relay-v14.json](examples/relay-v14.json) through **Export → Load plan**. **Settings → Crew dispatch** independently switches the road crew policy. Greedy remains the default.

### Review a prediction

In the default Balanced · Greedy run, open **AI lab** at T04. Select J94–J95 and J85–J86 in **Road watch** and choose **Reveal outcome**. Both round to 99.1% predicted overload. At T05 the first has zero requests and the second has 36 requests for 13 unstaffed slots. The map numbers the five highest probabilities. Choose any open road from the list or map and open **Road plan** to schedule a closure.

The forecast target is whether walking requests next turn exceed the road's walking limit before crew support. Logistic regression uses the current snapshot, including requests, previous demand, projected second legs, opposing traffic, risk trends and capacity. It has no access to next-turn movements. T00–T28 predict T01–T29. Closed roads are omitted at prediction time. Roads that close next turn still count in the score. T30 has no movement.

The chart sums road probabilities for an expected count and plots the observed count for the same roads. The Brier score is the mean squared error between a probability and the eventual 0 or 1 outcome. Lower is better. Persistence predicts that each road's current overload state will repeat. On seed 42 the default replay scores 0.0282 against persistence at 0.0509. Of 2,966 forecasts, 166 target events occur. At a 50% alert threshold, 83 of 114 alerts are correct. The separate 30% threshold for crew staging admits more possible destinations.

### Cooperative road crews

Crew MAPPO uses multi-agent proximal policy optimization with a shared linear actor and a centralized linear critic during training. Crews with the largest immediate local shortfall get first choice, with ties broken by crew ID. Each crew chooses one reachable, unclaimed road with current excess demand or a predicted overload probability of at least 30%. With no eligible road the crew waits. At T29 only existing shortfalls qualify. A crew can travel one open edge per turn or add nine walking slots at an endpoint it already occupies. The replay uses the highest-scoring available action with frozen parameters. Ambulances and buses keep their separate rescue policy.

The shared reward credits extra walking crossings and subtracts 0.15 per traveling crew, normalized by nine times the crew count. It also subtracts road queues and half the at-risk count, normalized by population. Training uses a 0.94 discount, 0.93 advantage smoothing, a 0.8–1.2 probability ratio clip and six optimization passes per batch.

### Held-out evaluation

The demand model trained on 444,041 open-road examples from 120 replays with seeds 31000–31119. The actor trained on 320 episodes with seeds 32000–32319 in 40 batches of eight, with 14,456 decisions offering multiple actions. A separate evaluation repeats each of 48 scenarios with seeds 35000–35047 for all three crew policies. Routing is fixed within each scenario. The set varies city, hazard, population, fleet, traffic and routing. Every fifth scenario includes an added bridge. Values are per-scenario means except the Brier scores, which pool road forecasts.

| Dispatch | Sheltered | Exposure | Queue turns | Slower walkers sheltered | Extra crossings | Brier score | Persistence |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Greedy | 920.688 | 2,633.146 | 4,596.688 | 227.938 | 66.188 | 0.02463 | 0.04087 |
| Q-learning | 919.667 | 2,625.104 | 4,597.063 | 228.708 | 81.729 | 0.02475 | 0.04062 |
| Crew MAPPO | 920.604 | 2,622.229 | 4,575.979 | 229.583 | 82.125 | 0.02470 | 0.04101 |

Crew MAPPO reduces mean waiting by 20.71 person-turns compared with Greedy. Waiting falls in 22 scenarios, stays the same in 10 and rises in 16. Admissions increase in 11, tie in 24 and decrease in 13. These are descriptive results for a fixed synthetic sample. The model has no real-world validation.

From `frontend`, run `node train-crews.mjs --evaluate` to reproduce the held-out comparison using the bundled weights. Running `node train-crews.mjs` regenerates `src/v4/crewWeights.ts` from a fixed random seed. Evaluate in a fresh process and rebuild after retraining.

V14 plans identify Crew MAPPO with `cfg.dispatch = 2`. They support either the stock network or a nonempty V13-style `plan.network`. Greedy and Q-learning retain V11 files for stock streets and V13 files for custom streets. The comparison matrix is temporary. Save the selected scenario after applying it or export the trial CSV before leaving the lab.

## Relay V13 · Street network studio

Open **Network** in the default Port Meridian replay. Select **Compare 9 crossings** under the map and rank by **Exposure**. Choose **Build** beside J45–J57, or use the preselected road in the editor and choose **Build bridge**. Move the turn slider, check **Flow** and **Risk**, then open **Road plan** to schedule a temporary closure. [relay-v13.json](examples/relay-v13.json) restores the 24-slot J45–J57 crossing through **Export → Load plan**.

### What does another crossing change?

In Port Meridian with 1,200 residents, Compound hazards, Balanced routing and seed 42, each trial adds a single 24-slot bridge to the original network. The scenarios have identical starting populations and no other plan changes. Exposure and waiting are totals in person-turns. The final column counts passages on foot across the added bridge, including repeat trips.

| Network | Sheltered at T30 | Exposure | Queue turns | Walking crossings |
| --- | ---: | ---: | ---: | ---: |
| Original | 1,102 | 655 | 2,562 | — |
| J37–J49 | 1,112 | 775 | 2,486 | 2 |
| J45–J57 | 1,103 | 610 | 2,526 | 7 |

J37–J49 sheltered the most people and increased exposure by 120 person-turns. J45–J57 produced the lowest exposure and reduced waiting by 36 person-turns. Vehicle movements, route selection and responder access also change when a bridge opens. Results describe this synthetic replay only.

### Designing and comparing networks

- **Streets** shows the 163 original road segments, including three bridges, and nine additional crossing sites. Choose a segment on the map or in the road list. Zoom centers on the selection. Blue plus signs show possible crossings. A–D mark shelter locations.
- **Road editor** accepts 6–48 nominal slots per turn. Close or restore an existing road, build or remove a bridge, and undo or redo edits during the editor session. Each change starts at T00 and regenerates the entire replay. For temporary restrictions, use **Open in Road plan**. Delete timed closures on an added bridge before removing that bridge. Ridge and rail restrictions still apply.
- **Flow** shows the fraction of available walking slots used at the selected turn. **Risk** shows the greater of the two endpoint risk values. The bar chart shows walking crossings per turn. Connectivity counts junctions with a traversable street path to a site below the hazard threshold without a scheduled halt. Bed availability, queues and access to rescue vehicles are separate.
- **Impact at T30** compares the edited network against the original streets while holding the response plan fixed. Closures on unbuilt spans are omitted from the original. **Bridge comparison** tests every remaining crossing individually against the current design, including existing edits, with the same policy and seed. Rank by admissions, exposure or waiting. These trials do not estimate construction costs or search combinations of bridges.
- Added spans participate in all five routing policies, traffic, dispatch, route explanations, lifeline damage and both map renderers. With linked infrastructure enabled they share the central bridge's illustrative scour coefficient. A closure removes both directions. Capacity changes still pass through the existing weather, hazard, traffic, opposing flow and crew rules. Command comparisons retain the selected network.
- **GeoJSON** exports a synthetic FeatureCollection with all 172 two-point LineStrings. Change only `properties.capacity` and keep identifiers, endpoints, geometry and city metadata intact. Zero closes a base road or leaves a candidate unbuilt. **Import** accepts complete Relay grids for the selected city up to 256 KiB. Coordinates place the fictional grid near zero for interchange. Arbitrary geographic data and real city imports are unsupported.
- **Export → Save plan** preserves the full scenario. V13 files add `plan.network`, a list of unique `{edge, capacity}` changes. Base IDs are 0–162 and new crossings use 163–171 from west to east. Applying edits in a different order leaves these IDs unchanged. The simulator builds a dense graph for each replay and maps every scheduled closure to its stable ID. Plans with original streets and Greedy or Q-learning dispatch use the V11 format.

## Relay V12 · Emergency command center

Open **Command** at T04 in the default Port Meridian scenario. Choose **Compare 25 plans**. Select a row to inspect the action schedule and the change in shelter admissions over time. Switch **Objective** to **Fewest queue turns** to rerank the same trials. Use **Apply to simulation** to replay the selected changes, then **Undo plan** to restore your previous plan. [relay-v12.json](examples/relay-v12.json) opens the queue example directly through **Export**.

### What changes with the objective?

These results use the Compound scenario, Balanced routing, 1,200 residents, seed 42, no generator and an empty starting plan. A smaller exposure or waiting total is better. A person waiting for three turns contributes three person-turns.

| Plan from T04 | Sheltered at T30 | Exposure in person-turns | Queue turns | Slower residents sheltered |
| --- | ---: | ---: | ---: | ---: |
| Current plan | 1,102 | 655 | 2,562 | 238 |
| Most sheltered · staff Site C | 1,108 | 644 | 2,462 | 242 |
| Fewest queue turns · staff Site D and send Ambulance 1 to J13 | 1,103 | 651 | 2,374 | 235 |

Choose **5 seeds** to run the same 25 plans on seeds 42–46. The Site D combination cut waiting in all five runs, from 2,313.4 to 2,149.6 person-turns on average. Mean admissions fell from 1,103 to 1,100.8. Site C staffing improved admissions in three of five runs, averaging 1,103.4. The chart and table show means when multiple seeds are selected. **Trial CSV** includes one row per plan and seed. **Save selected plan** stores a replay for the original seed including any custom roads.

### How the planner works

1. Inspect a junction on the risk map. The shortlist uses the existing learned risk forecast four turns ahead, two turns ahead near the end of the replay, or current risk at T29 and T30. **Inspect** opens the junction in the city. No new model training is required.
2. The planner scores possible assignments for available helicopters, buses, ambulances and fire engines using forecast risk, present risk, eligible demand or fire intensity, and travel distance. It keeps at most one assignment per vehicle class and tests a combined dispatch to distinct destinations where possible. Ground distance counts open road links. Aircraft use grid distance. These are estimates and the replay determines actual movement.
3. Each dispatch choice, including no new orders, is tested with eligible intake team placements. An existing team stays assigned. New orders last up to five turns and avoid overlapping assignments. A new intake team remains through the end of the run. Closures, existing orders, generator settings and routing policy stay fixed. No new actions start at T30.
4. The simulator replays every option and the unchanged plan through T30 on identical seeds. Shortlisting uses the selected seed only. Extra seeds test those same proposals against other populations. Ranking uses mean outcomes for the chosen objective. Ties favor fewer edits, then generation order. Wins and losses compare corresponding seeds with the unchanged plan.
5. The search runs in a cancellable browser worker. Browsers that block workers run one trial at a time on the main thread. Only complete batches produce a recommendation. The planner searches a limited set of interventions and cannot establish a global optimum or predict real emergencies.

## Relay V11 · City lifelines

Open **City lifelines** beneath the evacuation totals. At T04 in Port Meridian, the quake has taken Sector B offline. Select its row to inspect the power timeline, drainage, shelter intake and signal outages. Scrub to T00 to see the initial power failure. Drainage falls on the next turn. [relay-v11.json](examples/relay-v11.json) restores this study. After importing a plan, select **City view**.

### Where does one generator help?

Choose **Generator → Compare generator placements**. Relay simulates one unprotected run and one run per sector. Change **Rank by** to compare outcomes. **Apply** assigns the generator from the start of the replay and keeps the current turn. **5 runs · CSV** saves the inputs and outcomes. A placement is a scenario setting and stays in effect when comparing other plan edits.

| Generator | Sheltered by T30 | Exposure in person-turns | Queue turns | Unpowered sector-turns |
| --- | ---: | ---: | ---: | ---: |
| None | 1,102 | 655 | 2,562 | 93 |
| A | 1,102 | 630 | 2,498 | 80 |
| B | 1,106 | 601 | 2,405 | 84 |
| C | 1,105 | 655 | 2,474 | 84 |
| D | 1,109 | 648 | 2,355 | 85 |

These are matched runs of Port Meridian, Compound, Balanced, 1,200 residents, seed 42, with an empty plan. Sector D sheltered seven more people than the baseline. Sector B reduced exposure by 54 person-turns. These rankings are specific to this scenario. The learned forecast and dispatch models retain their earlier weights.

### What changes during a replay

- **Power.** Each quadrant shares a feeder with the shelter of the same letter. Feeders A–D are at J27, J32, J65 and J57. A feeder trips at shaking ≥ 0.80, fire ≥ 0.57 or flood ≥ 0.64. The timeline records the first cause. Recovery takes three consecutive turns with all three readings below 0.48. A generator covers up to eight outage turns in one sector. Fuel is preserved when grid power returns.
- **Services.** A sector without power loses half its nominal intake, including extra staffing. Existing admissions and bed counts remain intact. Scheduled halts and unsafe sites still block admission. Unpowered signals use outage rules. A separate quake outage can affect signals on backup power. Amber shelter labels mark lost power and blue marks backup. A closed shelter stays red.
- **Water.** Powered drainage falls to 45% of its normal rate one turn after power loss. Each junction can absorb up to 0.012 per turn into soil storage capped at 0.11, or 0.045 in Ironhaven. Up to 0.003 percolates out per turn. The ledger includes both soil and surface water in storage and counts percolation as drainage. This feedback can delay power recovery.
- **Bridges.** Sustained water above 0.57 and shaking above 0.65 accumulate damage. At 35% the base crossing limit halves. At 100% the link remains closed to ground traffic for the replay. The bridge display isolates structural effects. Hazard and plan closures can also restrict the crossing.
- **Households.** Select **Households** to inspect readiness changes and open a resident in **Decisions**. Risk of at least 0.62 at home makes a household ready immediately. Risk of at least 0.18 can also trigger readiness after at least two residents and a quarter of the home population have left that junction. Pairs share their readiness time. Travel remains subject to queueing, rest, pickup eligibility, road access and intake. In the reference run, 131 residents became ready early due to local risk and 100 due to neighbors.
- **Reproducibility.** Settings → **V10 city** restores the earlier city model. **Infrastructure** switches between linked services and independent operation. **Departure behavior** controls the two readiness cues separately from crowd pressure. Meridian Classic uses independent services. The thresholds and multipliers are illustrative and have no real-world calibration.

## Explore the city

In **Evacuation studio**, set the lighting beside **Explore city** to **Dusk**, choose **Central bridge** and press **Run**. The bridge readout shows crossings against the current limit or the reason for a closure. Pause and drag the timeline to compare turns. The arrows beside the landmark selector move between locations. Select **×** to return to the overview.

- **Landmarks.** Port Meridian, Cedar Heights and Ironhaven each have five stops. The hospital, school and freight yard follow the selected city's facility locations. These stops and the riverside pitch show the simulated damage to their block. Meridian Classic has the bridge and pitch only.
- **Movement.** Walkers move in lanes, household pairs keep pace and cars slow into queues. The renderer derives intermediate positions from the replay. Seeking back to the same turn reproduces the same view at the same camera settings. Above 1,800 residents the renderer samples walking markers. Every resident still contributes to the simulation.
- **Weather and lighting.** Auto follows the replay from day to night. Day, Dusk and Night hold a lighting setting. Use **Layers** to change it from a close-up. Rain and smoke follow the scenario. The flood surface stops at the riverbanks so you can still see the channel and bridges.
- **Graphics.** WebGL2 provides perspective views, animated water and sky, detailed rooftops, entrances and street furniture. The Canvas fallback zooms to the same landmarks and supports the same status readouts and timeline. Both render stylized scenes on a shared synthetic grid.

Lighting and camera changes leave the outcomes unchanged.

## City simulation and air rescue

For the earlier air rescue example, select **Settings → V10 city → Done** with an empty plan. At turn 4, **Air rescue** shows 21 people cut off by road. Select **Inspect J18** to open Fleet with a helicopter and a destination selected. Send a manual order or leave automatic dispatch enabled. Advance the timeline to see when passengers are admitted. [relay-v9.json](examples/relay-v9.json) restores this starting point.

### Pick a city

Use the city selector above **Evacuation studio**. The three synthetic cities share a 96-junction coordinate grid, 163 original segments, three original bridges and four shelter locations. Keeping identifiers stable allows the same street edits in different scenarios. A blocked hillside or freight segment is permanently unavailable in that city. Terrain affects the model while ground geometry uses a common flat street grid. No geographic data is required.

| City | What changes | Sheltered by T30 | Peak cut off | Admitted by air |
| --- | --- | ---: | ---: | ---: |
| Port Meridian | Tidal flats, western apartments and waterfront factories | 1,119 | 53 | 14 |
| Cedar Heights | A wooded ridge, restricted crossings and a steeper drainage gradient | 1,173 | 104 | 15 |
| Ironhaven | A low basin, slower drainage and a freight corridor | 1,013 | 116 | 16 |

These runs use the V10 city preset (V9 model), seed 42, 1,200 residents, Balanced routing and no manual edits. Changing cities also changes home distributions. Air admissions are included in sheltered totals. The samples show differences between scenarios, without establishing a policy advantage.

- **Facilities** include hospitals, schools and factories. Open **Inspect facilities** to see damage and inspect the junction at the northwest corner of each block. Hospitals have greater modeled resistance. Factories have lower resistance and extra fuel in adjacent cells. These buildings have no independent treatment or student populations.
- **Water** enters through rain and overtopping along the river. Each turn includes drainage and three simultaneous downhill transfers driven by terrain plus accumulated water. Outflow is capped at available water. The ledger tracks inflow, drainage and storage before display saturation. Road closures do not block runoff.
- **Fire and smoke** spread from the previous turn, with finite fuel, directional wind, rain, surface water and fire engine suppression. Smoke drifts laterally and contributes up to 0.55 to risk. Fire and surface runoff stop at the river. The quake and rainfall schedules remain scripted. The four-turn predictor and learned dispatch policies retain their V8 weights. Their V8 accuracy estimates do not transfer to these new hazard rules.
- **Traffic** serves longer waits first, with ID as a tie breaker. A junction with three queued vehicles blocks further entry. Busy signals periodically reserve a walking phase based on previous crossing demand. Civilian traffic yields on both approaches during this phase. A signal outage takes precedence. The inspector shows waiting vehicles and current hazard levels.
- **Air rescue** counts people on the ground who have no road path to any active shelter, regardless of bed availability. Aircraft rank departure-ready groups by risk, waiting time, size and distance. They can fly one horizontal or vertical grid step per turn across closures. A helicopter carries six and boards pairs together. A manual order can send it to a junction but pickups require isolation at arrival. Air passengers remain outside and exposed until admitted using the same remaining bed and intake budgets as ground arrivals. Weather, fuel, flight safety, medical outcomes and real travel times are outside the model.
- **Cameras** in WebGL2 include **Street** at a selected junction or the central bridge and **Tour** for an orbit during replay. **Fleet → Helicopter → Ride** follows a flight. A Canvas fallback retains city selection, landmarks, rescue tracking and road planning without the perspective cameras.

### Population stress test

Select **Port Meridian → Settings → 10,000 residents → Done** with an empty plan. This preset uses 144 civilian vehicles, four buses, four helicopters, 2,800 beds and 160 nominal admissions per turn at each shelter. Linked services and adaptive readiness are enabled. Base street capacities stay fixed as population grows. All 10,000 residents are modeled individually for 30 transitions. The map displays one in six walking markers, while the counts, density layer and individual traces use the full population. Enter an ID in **Decisions** and press Enter to inspect a specific resident. Experiments and full exports compute the other policies on demand and can take longer on slower devices.

| Policy | Sheltered | Exposure in person-turns | Admitted by air |
| --- | ---: | ---: | ---: |
| Forecast | 3,478 | 70,724 | 62 |
| Reactive | 3,559 | 74,917 | 65 |
| Distance | 3,552 | 97,938 | 72 |
| Adaptive | 3,609 | 86,760 | 64 |
| Balanced | 3,622 | 82,735 | 61 |

These seed 42 results illustrate a tradeoff between admissions and exposure. Bed supply exceeds population in this example, yet congested roads and cutoffs limit arrivals. Use **Export → Results CSV** to reproduce the five summaries. All intensities, risk thresholds, traffic limits and mission rules are illustrative. The model has no operational validation.

### Explore a route

Select **Settings → V8 response → Done**, then **Simulation → Decisions**. In this legacy run at turn 4, resident #642 and their partner are at J31. The assigned path to Site B is solid teal. A dashed gold line shows an alternative. Pick Site C to compare it, expand **Score breakdown**, then advance one turn. Each explanation uses that household’s actual bed availability, route costs and decision at the displayed turn. The path shows the plan for this turn. Subsequent turns can change the assignment. **Districts** shows the journey that actually occurred.

Use **Routing objective** to try **Balanced**, **Lower exposure** or **Fewer queues**. Changing an objective switches to Balanced routing and reruns the whole scenario. The priority changes penalties, with no guarantee that the chosen outcome improves. The risk buttons show current intensity or its projected value two or four turns ahead. Use **Find a route** if the selected resident is already sheltered or has no walking assignment. [relay-v8.json](examples/relay-v8.json) restores this example.

### First study

1. Open **Simulation** and press **Run**. The studio opens at turn 4 with 1,200 residents, 72 civilian vehicles, two buses and two helicopters. Pause at the aftershock on turn 7. Click an incident to revisit it or pick a shelter to inspect its approaches.
2. Choose **Fleet**, select a blue bus and use **Ride** to follow it. Click the tracking label to return. Choose a junction and duration to give a manual order. Passengers finish their trip first. A blocked unit waits and an expired order releases the unit. An order cannot guarantee arrival.
3. Open **Road plan** to close a segment or compare intake team placements. **Districts** traces any resident from home to their last observed location. To try a ready-made plan, use **Export → Load plan** with [urban-response.json](examples/urban-response.json).
4. Open **Experiments → Run 10 seeds**. Compare the five routing policies on identical initial populations. Choose two policies and a measure to see each matched difference. Select a policy under the arrival curve to return to its replay for the selected starting seed.
5. Use **Saved runs → Save snapshot** to preserve the inputs locally. **Export** also offers portable JSON, a CSV of five summaries and a printable HTML study report. The report covers one seed. The experiment panel exports every run in its batch.

**Settings** holds 28 controls. The V8 preset selects Balanced routing, Team MAPPO and moderate crowd response. Urban V7 restores Forecast with demand dispatch and disables crowd response. **Classic V6** turns these additions off. Presets update the scenario while retaining compatible plan edits. **Reset** clears the plan and restores the V11 scenario at turn zero. Use the timeline or the left and right arrow keys to step, space to play or pause, and Escape to close the active overlay. Keyboard shortcuts leave focused controls alone.

With WebGL2, the map supports pan, zoom, overhead view, rotation, expansion, drone view and vehicle cameras. **Layers** controls walking markers and pedestrian flow, crowd density, two- and four-turn forecasts and lighting. The simpler canvas map retains playback, rotation, junction inspection, vehicle tracking and planning. Lighting changes presentation only.

### Matched routing experiments

Each batch runs 5, 10, 30 or 50 consecutive seeds, starting at the selected seed. Each policy sees the same initial population and hazards per seed. Later fire intensity can differ with engine movement. The table gives sample means and standard deviations. T90 is the first turn at which 90% are sheltered. Unreached milestones are blank in the CSV.

These means use the V8 compound scenario with 1,200 residents, seeds 42–51, 340 beds and 36 intake slots per site, showers, block damage, four ambulances, two buses, two engines and three greedy crews. All policies reached 90% in every run.

| Policy | Sheltered | Exposure | Queue turns | Slower residents sheltered | Admitted by bus |
| --- | ---: | ---: | ---: | ---: | ---: |
| Forecast | 1138.8 | 694.4 | 1680.1 | 275.4 | 111.1 |
| Reactive | 1143.0 | 689.5 | 1604.6 | 276.2 | 113.4 |
| Distance | 1119.6 | 1049.2 | 1883.2 | 267.7 | 81.0 |
| Adaptive | 1140.2 | 712.9 | 1444.0 | 274.6 | 104.0 |
| Balanced | 1143.5 | 688.2 | 1545.7 | 274.0 | 108.7 |

Balanced averaged 4.7 more admissions and 134.4 fewer queue turns than Forecast. Mean exposure fell by 6.2 person-turns, with a paired bootstrap interval of −16.3 to +3.7. Among slower walkers, mean admissions fell by 1.4. Adaptive minimized queue time in this batch. To reproduce, run `node benchmark.mjs` in `frontend`. Add `--csv` to export all 50 outcomes or `--v7` to restore the earlier inputs.

The comparison matches each candidate with the baseline on seed and resamples those differences 2,000 times with replacement. It reports the 2.5th and 97.5th percentile estimates for the mean. Intervals capture variation across sampled populations and traffic, with the same model assumptions.

### Generalization check

Run `node evaluate.mjs` to compare Balanced with Forecast across 48 additional synthetic cases, seeds 24000–24047. Twelve cases per hazard vary population, intake, weather, severity and wind with one engine. Each value below is the mean paired difference, Balanced minus Forecast. Lower exposure and queue counts are preferable. Trends differ by hazard.

| Hazard | Sheltered | Queue turns | Exposure | Slower residents sheltered |
| --- | ---: | ---: | ---: | ---: |
| Flood | −1.92 | −272.42 | +24.50 | −0.25 |
| Wildfire | −1.42 | −49.00 | −20.50 | −2.00 |
| Earthquake | −0.33 | −77.50 | −6.42 | +0.25 |
| Compound | +12.75 | −360.33 | +31.67 | +6.83 |
| All | +2.27 | −189.81 | +7.31 | +1.21 |

The increase in overall exposure is an important tradeoff. Synthetic outcomes are specific to these settings and cannot establish real emergency performance.

### V8 decision model

**Routing.** The current cost of an open street is length plus hazard and traffic penalties. Let H be the weighted mean of peak endpoint intensities now, at +2 and at +4 with weights 0.42, 0.38 and 0.20. The hazard term is `riskWeight × (H + 1.5 × max(0, H − 0.49))`. The traffic term is `trafficWeight × (min(3, prior demand / remaining capacity) + 0.1 × vehicle slots)`. Each destination also receives an intake penalty of `intakeWeight × min(4, prior intake queue / current allowance)`. The planner keeps one reverse shortest-path tree per shelter, tests reachability and reserves beds for the whole group. Scores use model units. The route display stores the actual decision and reconstructs its options from a snapshot taken before the next repair.

| Priority | Risk weight | Traffic weight | Intake weight |
| --- | ---: | ---: | ---: |
| Balanced | 4.2 | 0.76 | 0.52 |
| Lower exposure | 8 | 0.35 | 0.2 |
| Fewer queues | 2 | 1.6 | 1.15 |

**Crowd behavior.** A household’s pressure index combines 40% of its previous score with local intensity, walking density and accumulated waiting. The resulting score is capped at 100. At 45 or above, a seeded decision can add one hesitation turn, once per household. High response doubles the moderate pause probability. This is a stylized behavior rule. It is not a psychological measurement. Paired residents still move and gain admission together.

**Predictive spread.** In `frontend`, run `node train-forecast.mjs` to regenerate the ridge models and `node train-forecast.mjs --evaluate` to measure them. Training used 243 scenarios with 629,856 junction observations. An additional 81 scenarios informed model selection. At each junction, 40 features describe two recent observations, neighbor intensities, wind and rain. The fit corrects extrapolation errors for water, heat and shaking at +2 and +4. Training targets use future frames. Replay only reads current and previous observations. No forecast overrides a current closure.

The simpler two-turn trend remains in use because mean absolute error was 0.03496 versus 0.03497 for the learned model. At four turns the learned model scored 0.06403 versus 0.06906 for the trend. In the separate 48-case evaluation, four-turn mean absolute error was 0.06200 versus 0.06753. The model performed better for compound and earthquake cases and worse for flood and wildfire. This local model cannot anticipate all new ignitions or shocks.

**Team MAPPO.** The V8 dispatcher trains a shared policy for ambulance and bus pickup selection. It reserves local pickups and manual destinations before assigning empty units, then masks other claimed pickups. Candidate features include load, travel cost, risk, predicted risk, wait, shelter access and role. Engines use a separate rule combining fire, travel, pedestrian density and projected risk. Manual orders and passengers already onboard take precedence.

Run `node train-buses.mjs --team` to regenerate the weights and `node train-buses.mjs --team --evaluate` for the following comparison. Training uses 480 episodes, seeds 17000–17479, with a shared linear actor and centralized critic. The initial scores favor demand, urgency and proximity. The joint reward weights ambulance admissions twice as heavily as bus admissions, scales them by fleet size and adds terms for all admissions, exposure and waiting. Training uses the PPO settings described under the original bus policy. The 48 evaluation cases use seeds 19000–19047. Rows include the entire dispatch mode, so changes cannot be attributed solely to the learned weights.

| Dispatch mode | By bus | Sheltered | Exposure | Queue turns | By ambulance |
| --- | ---: | ---: | ---: | ---: | ---: |
| Demand | 154.46 | 1004.48 | 617.96 | 2862.25 | 89.02 |
| Bus MAPPO | 137.65 | 1004.21 | 616.15 | 2881.90 | 88.90 |
| Team MAPPO | 150.81 | 1007.81 | 613.33 | 2867.21 | 88.98 |

### Classic V6 planning study

Open **Road plan**, select **Load stress test**, then choose **Compare 5 placements**. The example is available from the default settings with an empty plan. Reset restores them. It uses Forecast routing, a compound disaster, 1,800 residents, 12 intake slots per site per turn, and a closure of J1–J2 for turns 4–8. The extra team can start at turn zero. Each candidate is evaluated on the same five population seeds, 42–46.

| Placement | Mean sheltered | Mean exposure | Mean queue turns |
| --- | ---: | ---: | ---: |
| No team | 1185.6 | 1012.0 | 10740.4 |
| Site A | 1205.0 | 1022.2 | 9347.6 |
| Site B | 1187.4 | 1011.8 | 10035.0 |
| Site C | 1204.4 | 1012.6 | 9324.4 |
| Site D | 1191.2 | 1013.4 | 9394.2 |

Site A sheltered 19.4 more people on average than no team and added 10.2 exposure person-turns. Site B had the lowest mean exposure by a small margin. Site C had the shortest overall queues. These are descriptive results for this example. Five seeds do not establish statistical significance.

The placement tool directly simulates all five choices. Select **Most sheltered** or **Least exposure**. Ties use the other metric, then fewer queue turns, then no team followed by sites A–D. The team adds 12 admission slots per turn at one location from its selected start turn. It adds no beds and cannot override a halt or hazard closure. Apply a choice to all five routing policies or download the 25 individual rows. The comparison uses the selected routing policy and keeps scheduled closures and fleet orders fixed. Switching the scenario, start, policy or closures invalidates the ranking.

**Plan impact** uses just the selected population seed and policy. It compares the whole plan, including dispatch orders, to the same scenario with no scheduled closures, manual orders or extra team. It retains the original bridge, hazard and outage settings. This baseline answers a different question from the placement comparison.

### Edit, replay and share

- Pick any street on the map or use the road list. The selected turn is the start. Close it for 1, 3, 5 or 10 turns or until the simulation ends. A scheduled closure blocks pedestrians and all responder travel in both directions. Existing hazards, bridge closures or debris can keep it closed after expiry. Use the schedule to revisit or remove an edit. Changes recompute the complete replay deterministically.
- The interface displays inclusive turn ranges. Internally each interval includes `from` and excludes `until`. Movement takes place at turns 0–29. A maximum of 24 scheduled closures is supported. Overlapping intervals on a single road are rejected. Adjacent intervals are allowed.
- **Districts** groups residents by their starting junction in six groups of four columns by four rows. Counts stay with the home district throughout travel. Risk is measured at current locations. Click a district for the highest-risk resident still outside, if any. Pick a resident by ID or click a step to jump to that turn. The route is a trace of simulated movements through admission or turn 30. The dashed section shows subsequent steps in this replay and is never used by the controller.
- **Save plan** downloads versioned JSON containing the scenario, selected turn, routing policy, closure intervals, fleet orders and intake team. A plan supports up to 24 orders per study, with conflicts checked separately for each vehicle. V15 accepts V6 through V9, V11 and V13 through V15 files up to 64 KiB. V10 saved plans in V9 format. Imported legacy plans keep linked services and adaptive readiness disabled. V6–V8 plans use Meridian Classic with aircraft disabled. The studio reads the most recent available V9, V8 or V7 browser archive until the first save in V11 format, keeping older copies intact. **Load plan** validates those fields and regenerates the replay locally. It retains the current scenario on invalid input. Camera settings and placement results are excluded. The printable study report includes the baseline, scheduled interventions and final outcomes by home district.
- Browser storage holds up to 25 snapshots for the current origin. Restore recomputes all frames with the installed simulator. Local storage availability for a standalone file varies by browser. Use JSON for long-term storage.
- A FastAPI server with `DATABASE_URL` also offers **Save to database**. `POST /api/studies` validates V7 through V9, V11 and V13 through V15 inputs and writes to `relay_studies`. `GET /api/studies` returns the 25 most recent inputs. The private static demo and standalone file store no data on this server. The local API has no user authentication. Keep it on a trusted machine.

### Model assumptions

- **Households** sample residents at each home junction. The pairing percentage controls eligibility. An unmatched resident travels alone. Pairs wait for both people to be ready and move at the slower pace. Reservations, crossings and admissions require room for both. Pairs can also travel together by helicopter.
- **Civilian traffic** consists of independent cars and motorcycles circulating between shelter junctions. They carry no members of the evacuation population. At most one vehicle enters a destination junction or uses an undirected link during a turn. Twelve signals alternate movement axes. A signal outage applies a deterministic stop-and-yield rule. A moving car removes up to three pedestrian slots and a motorcycle removes one after weather and before opposing flow. Vehicle waits count cumulative stationary vehicle-turns.
- **Cascading effects** use local shaking to disable signals for four turns after a qualifying shock and trigger delayed secondary fires at up to three locations. Suppression, water, wind and rain affect heat. These are illustrative rules.
- **Buses** collect up to 18 ready, unpaired residents at a pickup junction. The Demand dispatcher considers demand, risk and travel cost. Ambulances take slower unpaired residents. Both share bed and admission constraints. Passengers waiting onboard remain outside and exposed until admission.
- **Adaptive routing** repairs reverse shortest paths to each shelter using Lifelong Planning A* with a zero heuristic. Each cost combines street length, 3.5 times the larger of current and predicted endpoint risks, a congestion penalty capped at 3 from prior demand relative to remaining capacity, and 0.09 per slot taken by civilian traffic. A* with a straight-line lower bound routes empty response vehicles to targets. Positive costs and closures are tested against Dijkstra. Shortest paths do not guarantee a globally optimal evacuation.

- Each resident has a persistent ID, a seeded starting junction, a departure turn from 0 to 3, a mobility class and a queue history. Home weights depend on the city. Slower walkers rest for one turn after a move. Their proportion is a sampling probability. Figures can overlap in a crowd.
- Each road shares pedestrian capacity across both directions. Dry capacity is 15 on local roads, 24 on avenues and 13 on bridges. At endpoint risk 0.48 the multiplier drops to 0.55. The rain multiplier is 1 minus 0.26 times rain intensity. Round down after applying both multipliers. Opposing requests cut the result by another 20%, rounded down. Risk of at least 0.84 at either endpoint closes the road to everyone.
- In Meridian Classic, flood intensity rises along the river and recedes after turn 17. Earthquake intensity decays between shocks. Compound uses the maximum of flood, earthquake and any secondary fire or smoke risk. Wind can move a wildfire east or west. Rain follows a synthetic wave until turn 24, raising flood levels and dampening fire. These intensities have no physical units.
- Shaking, heat and, in V9 cities, sustained flooding accumulate damage on developed blocks. Each block has a fixed resistance. Visible damage starts above 28% and full collapse closes the northern road with debris for the rest of the run. This is a block-level rule with illustrative 3D geometry. It does not model structural mechanics, injuries or individual building occupancy.
- Distance minimizes street length. Reactive adds four times peak endpoint risk and prior pedestrian flow divided by base capacity. Forecast substitutes an extrapolation of the last observed risk change over two turns, clipped to [0,1]. All obey current closures. The **Forecast +2** overlay changes the hazard display without moving people into the future.
- Ambulances collect up to four departure-ready slower residents at their own junction. Riders have priority for temporary bed reservations and admission slots. Walkers then compete by descending risk, previous wait and ascending ID. At an intake halt, existing occupants stay inside. People without accessible space keep trying. Ground responders travel at most one open edge per turn on a separate service lane. Travel times are independent of edge length.
- Fire engines choose a reachable staging junction at or adjacent to a fire. A spray reduces the next turn's intensity by up to 0.42 at the target and 0.085 at each neighboring junction. Remaining suppression decays by 26% per turn. Meridian Classic uses a scripted fire front. V9 suppression also affects subsequent spread.
- Default crews respond to bottlenecks by excess demand and travel cost. A crew at a road endpoint can add nine crossing slots for the turn. Each road can have at most one crew. Dispatch is reconsidered every turn.
- Counts describe the start of the displayed turn. Planned actions describe the next transition. Exposure counts outside person-turns at risk ≥ 0.5, including riders. Queue turns sum residents delayed by roads or shelter intake. Neither is a health outcome.

### Experimental crew policy

**Settings → Crew dispatch → Q-learning** selects a small shared Q-table for road crews. Pedestrian routing, ambulance dispatch and fire engines retain their own rules. There is no online learning during replay.

From `frontend`, use Node 24 and run `node train.mjs` to regenerate `src/v4/learned.ts`. Run `node train.mjs --evaluate` in a fresh process to compare the saved policy with greedy dispatch. Rebuild the browser bundle after retraining.

- Training uses 360 fixed episodes with seeds 1000–1359. Each crew observes whether any unclaimed job is local, whether jobs outnumber crews, and whether any excess reaches nine. Actions rank bottlenecks by excess, proximity or relief per travel cost. Crews share parameters and claim different jobs in turn.
- The reward is the actual number of pedestrian crossings above the unstaffed limit, with a travel penalty of 0.2. Learning rate is 0.075, discount is 0.78 and exploration decreases from 0.85 toward 0.05. An idle interval ends the reward sequence.
- Evaluation uses 48 matched cases with seeds 2000–2047 across hazards, routing policies, weather, population and intake settings. These are means over those cases.

| Dispatch | Extra crossings | Queue turns | Sheltered | Exposure |
| --- | ---: | ---: | ---: | ---: |
| Greedy | 86.50 | 3041.23 | 923.23 | 754.04 |
| Q-learning | 118.21 | 3007.75 | 922.25 | 762.92 |

The learned crews used more extra crossing slots and reduced waiting on average. Mean admissions fell slightly and exposure rose. Greedy remains the default. These results depend on the reward, the simulator and the sampled cases.

### Experimental bus policy

Use **Settings → Rescue dispatch → Bus MAPPO** to try a shared multi-agent PPO policy for pickup selection. A linear actor scores reachable, unclaimed pickup locations from demand, distance, risk, shelter access and the share of slower residents. A central linear critic observes city conditions during training. Replays choose the largest score deterministically. Orders, boarding, passenger delivery and closures still follow the same rules.

Training uses 60 batches of eight scenarios with seeds 7000–7479. Each turn rewards bus admissions divided by ten times the fleet size and subtracts 0.001 per exposed resident. The trainer uses generalized advantage estimation, discount 0.94, lambda 0.93, six updates per batch and a clipped ratio from 0.8 to 1.2. Evaluation uses 48 separate seeds, 9000–9047, with fixed scenario combinations across all four hazards.

| Bus dispatch | By bus | Sheltered | Exposure | Queue turns |
| --- | ---: | ---: | ---: | ---: |
| Demand | 152.67 | 1005.90 | 714.42 | 3061.33 |
| MAPPO | 135.50 | 1004.50 | 700.29 | 3060.94 |

The trained policy reduced mean exposure but delivered fewer bus passengers and slightly fewer total admissions. Demand is the V7 default. In `frontend`, run `node train-buses.mjs --evaluate` to compare the saved weights or `node train-buses.mjs` to regenerate `src/v4/busWeights.ts`. Rebuild after retraining.

### Build and test V19

Use Node 24 and Python 3.12. The urban model and studio remain in `frontend/src/v4` to preserve the project layout. Python dependencies are in `requirements.txt`.

```sh
python -m pip install -r requirements.txt
cd frontend
npm ci
node --test *.test.mjs
npm run build
cd ..
python -m pytest -q
python standalone.py Relay-v19.html
```

The portable HTML embeds both labs, styles, scripts and fonts. Open it directly or serve the file statically. For the PostgreSQL integration tests, set `TEST_DATABASE_URL` to a disposable database before running pytest. The PostgreSQL tests require a role with CREATEDB and compatible pg_dump and pg_restore clients on PATH. For optional browser checks, install Python Playwright and Chromium.

```sh
python -m pip install playwright
python -m playwright install chromium
python check_status.py
python check_assistant.py
NO_WORKER=1 python check_assistant.py
python check_team.py test
python check_team.py
python check_scale.py
python check_cascades.py
python check_learning.py
python check_network.py
python check_command.py
python check_v4.py
python check_planner.py
python check_dashboard.py
```

The status and assistant checks exercise service failures, replay checks, offline mode, matched evidence, export and source navigation. The two team checks run against the in-process FastAPI app and offline practice tabs respectively. They cover all roles, publication, merge, history, revocation and closing. The remaining scripts check population scaling and cancellation, cascading failures and reserve allocation, forecasts and matched crew trials, network edits and GeoJSON, command comparisons, urban workflows, planning and V3 parity respectively. Run `NO_WORKER=1 python check_scale.py`, `NO_WORKER=1 python check_cascades.py`, `NO_WORKER=1 python check_learning.py` and `NO_WORKER=1 python check_command.py` to exercise the main-thread fallback. Set `CHROMIUM` for a custom executable or `BASIC_MAP=1` to exercise the fallback. Set `SCENE_DIR` to a directory to save screenshots of the map and landmark views during `check_v4.py`. Each script also accepts a server URL. The static version uses the local V3 replay even over HTTPS.

### Start locally

With Docker Compose, run `docker compose up --build` and visit http://localhost:8000. Use **Saved runs** in V19 or **Archive** in the V3 lab for PostgreSQL storage. Stop with `docker compose down`. The database volume persists. The included credentials are for a local demo only. Keep this unauthenticated service local.

For a Python-only demo use Python 3.12 and the included compiled dashboard.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn backend.main:app
```

On Windows use `py -3.12 -m venv .venv` and activate with `.venv\Scripts\Activate.ps1`. Open http://127.0.0.1:8000. Export JSON works without a database. To enable archiving, set DATABASE_URL and run `python -m backend.storage` before starting the server. Inspect V3 snapshots with `SELECT id, config, result->>'evacuated' FROM runs ORDER BY id DESC;`.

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

For the offline HTML, run `python generate_inputs.py` after hazard or population changes, rebuild frontend, then run `python standalone.py Relay-v19.html` at the repository root. Open that file directly. TypeScript computes routes and movement locally using the bundled Python-generated population and risk fields. PostgreSQL archiving requires the server.

Optional browser test after building the standalone file and installing Playwright with Chromium: run `python check_dashboard.py` for offline parity or `python check_dashboard.py http://127.0.0.1:8000` for the running server. Set CHROMIUM to use a local browser binary.
