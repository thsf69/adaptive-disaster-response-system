import { useEffect, useMemo, useState } from "react";
import {
  defaults,
  policies,
  simulate,
  summary,
  turns,
  type Policy,
  type Settings,
} from "./model";
import { Waterfront } from "./Waterfront";
import { links, roadType, sites } from "./model";
import { download, report } from "./report";
import { emptyPlan, type Plan } from "./model";
import type { ViewMode } from "./mapLayers";
import { PlanPanel, DistrictPanel, StudyFile } from "./Studio";
import {
  options,
  settingsKeys as keys,
  districts,
  serializePlan,
  siteName,
  active,
  street,
} from "./planning";
import "./lab.css";
import "./studio.css";
const colors = ["#60edd1", "#b8a3ff", "#ffcf7c"];
const num = (n: number) => n.toLocaleString("en-US");
const pct = (n: number, total: number) =>
  total ? ((100 * n) / total).toFixed(1) + "%" : "—";
const labels = [
  "Scenario",
  "Severity",
  "Residents",
  "Beds / site",
  "Slower walkers",
  "Road crews",
  "Intake halt • T5",
  "Seed",
  "Intake / turn",
  "Bridge closure",
  "Fire spread",
  "Weather",
  "Ambulances",
  "Fire engines",
  "Block damage",
  "Crew dispatch",
];
const label = (k: string, v: number | string) =>
  k === "weather"
    ? ["Clear", "Showers", "Storm"][+v]
    : k === "damage"
      ? ["Off", "On"][+v]
      : k === "dispatch"
        ? ["Greedy", "Q-learning"][+v]
        : k === "bridge"
          ? { [-1]: "None", 2: "West", 5: "Central", 9: "East" }[+v]
          : k === "wind"
            ? ["West", "Calm", "East"][+v + 1]
            : k === "slow"
              ? v + "%"
              : k === "severity"
                ? ["Low", "Medium", "High"][+v - 1]
                : k === "outage"
                  ? ["None", "Site A", "Site B", "Site C", "Site D"][+v + 1]
                  : v;

type Trial = ReturnType<typeof summary> & { seed: number; policy: Policy };
function exportCSV(c: Settings, data: Trial[], plan: Plan) {
  const rows = data.map((d) => ({ ...c, ...serializePlan(plan), ...d }));
  const text = [
    Object.keys(rows[0]).join(","),
    ...rows.map((r) => Object.values(r).join(",")),
  ].join("\n");
  download("relay-v6-" + c.hazard + ".csv", "text/csv", text);
}
function Batch({ cfg, plan }: { cfg: Settings; plan: Plan }) {
  const [rows, set] = useState<Trial[]>([]),
    [busy, start] = useState(false);
  useEffect(() => {
    if (!busy) return;
    let cancelled = false;
    async function run() {
      const data: Trial[] = [];
      for (let seed = cfg.seed; seed < cfg.seed + 10; seed++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (cancelled) return;
        for (const policy of policies)
          data.push({
            policy,
            seed,
            ...summary(simulate({ ...cfg, seed }, policy, undefined, plan)),
          });
        set([...data]);
      }
      start(false);
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [busy, cfg, plan]);
  return (
    <section>
      <h2>
        Paired experiments{" "}
        <button
          disabled={busy}
          onClick={() => {
            set([]);
            start(true);
          }}
        >
          {busy ? rows.length + " / 30 runs" : "Run 10 seeds"}
        </button>
      </h2>
      <p>
        Seeds {cfg.seed}–{cfg.seed + 9} vary the residents and starting
        positions. Each policy starts with the same hazards and residents.
        Engine dispatch can change later fire intensity. Figures show mean ±
        sample standard deviation.
      </p>
      {rows.length === 30 && (
        <>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Routing</th>
                  <th>Sheltered</th>
                  <th>Exposure</th>
                  <th>Queue turns</th>
                  <th>90% reached</th>
                </tr>
              </thead>
              <tbody>
                {policies.map((p) => {
                  const r = rows.filter((d) => d.policy === p);
                  return (
                    <tr key={p}>
                      <td>{p}</td>
                      {(["sheltered", "exposure", "queueTurns"] as const).map(
                        (k) => {
                          const m = r.reduce((a, x) => a + x[k], 0) / 10,
                            sd = Math.sqrt(
                              r.reduce((a, x) => a + (x[k] - m) ** 2, 0) / 9,
                            );
                          return (
                            <td key={k}>
                              {m.toFixed(1)} ± {sd.toFixed(1)}
                            </td>
                          );
                        },
                      )}
                      <td>{r.filter((x) => x.turn90 !== null).length} / 10</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button onClick={() => exportCSV(cfg, rows, plan)}>
            Download 30 runs · CSV
          </button>
        </>
      )}
    </section>
  );
}
export default function Lab() {
  const [cfg, set] = useState(defaults),
    [plan, assign] = useState<Plan>(emptyPlan),
    [mode, view] = useState<ViewMode>("City"),
    [edge, road] = useState(0),
    [resident, trace] = useState(-1),
    [focus, select] = useState(-1),
    [track, follow] = useState(-1),
    [lighting, light] = useState(0),
    [advanced, settings] = useState(false),
    [zoom, magnify] = useState(1),
    [home, recenter] = useState(0),
    [layer, layers] = useState(true),
    [wide, expand] = useState(false),
    [t, time] = useState(4),
    [playing, play] = useState(false),
    [index, choose] = useState(0),
    [angle, rotate] = useState(14),
    [top, flat] = useState(false),
    [forecast, show] = useState(false),
    [speed, rate] = useState(1);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") expand(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  function fit() {
    follow(-1);
    magnify(1);
    rotate(14);
    recenter((v) => v + 1);
    flat(false);
  }
  const runs = useMemo(
    () => policies.map((p) => simulate(cfg, p, undefined, plan)),
    [cfg, plan],
  );
  const totals = runs.map((r, i) => ({
    seed: cfg.seed,
    policy: policies[i],
    ...summary(r),
  }));
  const run = runs[index],
    f = run.frames[t],
    duration = 950 / speed,
    slow = run.people.filter((p) => p.slow).length;
  useEffect(() => {
    if (!playing) return;
    if (t === turns) {
      play(false);
      return;
    }
    const timer = setTimeout(() => time(t + 1), duration);
    return () => clearTimeout(timer);
  }, [playing, t, duration]);
  const areas = useMemo(() => districts(run, t), [run, t]);
  function pickArea(i: number) {
    play(false);
    let best = -1,
      score = -2;
    for (const id of areas[i].ids) {
      const n = f.positions[id],
        value = n === -1 ? -1 : f.risk[n];
      if (value > score) {
        best = id;
        score = value;
      }
    }
    trace(best);
  }
  function pickRoad(i: number) {
    play(false);
    road(i);
  }
  function update(next: Plan) {
    play(false);
    assign(next);
  }
  function changeView(next: ViewMode) {
    play(false);
    view(next);
    select(-1);
    trace(-1);
    fit();
    expand(false);
    if (next === "Plan") flat(true);
  }
  const policy = policies[index];
  function seek(v: number) {
    play(false);
    time(v);
  }
  return (
    <main className="lab">
      <header>
        <b>
          <span className="logo">◈</span> Relay <em>6.0</em>
        </b>
        <span>Adaptive Disaster Response System</span>
        <small>PORT MERIDIAN　 /　 SIMULATION</small>
        <a
          href="#v3"
          onClick={(e) => {
            e.preventDefault();
            location.hash = "v3";
            location.reload();
          }}
        >
          V3 lab
        </a>
      </header>
      <div className="bar">
        <h1>Evacuation studio</h1>
        <div className="tools">
          <button
            onClick={() => {
              assign(emptyPlan);
              view("City");
              road(0);
              trace(-1);
              set(defaults);
              seek(0);
              choose(0);
              fit();
              select(-1);
              layers(true);
              flat(false);
              show(false);
              light(0);
              settings(false);
              rate(1);
            }}
          >
            Reset
          </button>
          <StudyFile
            {...{ cfg, plan, policy, t }}
            load={(study) => {
              changeView("Plan");
              set(study.cfg);
              assign(study.plan);
              choose(policies.indexOf(study.policy));
              seek(study.turn);
              road(study.plan.closures[0]?.edge ?? 0);
            }}
          />
          <button onClick={() => exportCSV(cfg, totals, plan)}>
            ↓ Results CSV
          </button>
          <button
            className="report"
            onClick={() =>
              report(
                cfg,
                runs,
                plan,
                keys.map(
                  (k, i) =>
                    labels[i] + " <strong>" + label(k, cfg[k]) + "</strong>",
                ),
              )
            }
          >
            ↓ Study report
          </button>
        </div>
      </div>
      <section className={advanced ? "controls advanced" : "controls"}>
        {keys.map((k, i) => (
          <label
            key={k}
            className={
              [
                "slow",
                "outage",
                "seed",
                "intake",
                "bridge",
                "wind",
                "damage",
                "dispatch",
              ].includes(k)
                ? "extra"
                : ""
            }
          >
            {labels[i]}
            <select
              disabled={
                ((k === "wind" || k === "engines") &&
                  cfg.hazard !== "Wildfire") ||
                (k === "dispatch" && !cfg.teams) ||
                (k === "damage" && cfg.hazard === "Flood")
              }
              value={cfg[k]}
              onChange={(e) => {
                play(false);
                if (track >= 0) fit();
                trace(-1);
                set({
                  ...cfg,
                  [k]: k === "hazard" ? e.target.value : +e.target.value,
                });
              }}
            >
              {options[k].map((v) => (
                <option value={v} key={v}>
                  {label(k, v)}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button
          className="more"
          aria-expanded={advanced}
          onClick={() => settings(!advanced)}
        >
          {advanced ? "Fewer settings −" : "All settings +"}
        </button>
      </section>
      <div className={"layout workspace-" + mode}>
        <section className={wide ? "scene wide" : "scene"}>
          <h2>
            <nav className="views" aria-label="Studio views">
              {(["City", "Plan", "Districts"] as const).map((name, i) => (
                <button
                  key={name}
                  aria-pressed={mode === name}
                  onClick={() => changeView(name)}
                >
                  {["City view", "Road plan", "Districts"][i]}
                  {name === "Plan" &&
                  (plan.team >= 0 || plan.closures.length > 0) ? (
                    <i />
                  ) : null}
                </button>
              ))}
            </nav>
            <div className="tools">
              {policies.map((p, i) => (
                <button
                  aria-pressed={index === i}
                  key={p}
                  onClick={() => {
                    play(false);
                    choose(i);
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
          </h2>
          <div className="transport">
            <button
              className="primary"
              onClick={() => {
                if (t === 30) time(0);
                play(!playing);
              }}
            >
              {playing ? "Ⅱ Pause" : t === 30 ? "↻ Replay" : "▷ Run"}
            </button>
            <button
              aria-label="Previous"
              disabled={!t}
              onClick={() => seek(t - 1)}
            >
              −
            </button>
            <b>{t} / 30</b>
            <button
              aria-label="Next"
              disabled={t === 30}
              onClick={() => seek(t + 1)}
            >
              +
            </button>
            <input
              aria-label="Turn"
              type="range"
              min={0}
              max={30}
              value={t}
              onChange={(e) => seek(+e.target.value)}
            />
            <select
              aria-label="Speed"
              value={speed}
              onChange={(e) => rate(+e.target.value)}
            >
              {[0.5, 1, 2, 4].map((s) => (
                <option value={s} key={s}>
                  {s}×
                </option>
              ))}
            </select>
          </div>
          <div className="stage">
            <Waterfront
              {...{ mode, plan, edge, areas, resident, pickRoad, pickArea }}
              night={
                lighting === 0
                  ? Math.min(1, Math.max(0, (t - 8) / 14))
                  : lighting === 2
                    ? 1
                    : 0
              }
              track={track}
              zoom={zoom}
              focus={focus}
              select={(n) => {
                if (track >= 0) fit();
                select(n);
              }}
              layer={layer}
              reset={home}
              run={run}
              t={t}
              angle={angle}
              top={top}
              forecast={forecast}
              off={cfg.outage}
              playing={playing}
              duration={duration}
            />
            {track >= 0 && (
              <button className="tracking" onClick={fit}>
                Following {f.responders[track].role}{" "}
                {track < cfg.ambulances
                  ? track + 1
                  : track - cfg.ambulances + 1}{" "}
                · {f.responders[track].status}　×
              </button>
            )}
            {mode !== "City" && (
              <div className="mapStatus">
                {mode === "Plan"
                  ? street(edge) +
                    " · " +
                    (f.roads[edge].reason || "Open") +
                    "　/　" +
                    plan.closures.filter((c) => active(c, t)).length +
                    " scheduled now"
                  : resident < 0
                    ? "Select a district"
                    : "Resident #" +
                      (resident + 1) +
                      " · " +
                      (f.positions[resident] === -1
                        ? "Sheltered"
                        : "J" + (f.positions[resident] + 1))}
              </div>
            )}
            <div className="zoomnav">
              <button
                aria-label="Zoom in"
                disabled={zoom >= 8}
                onClick={() => magnify(Math.min(8, zoom + 0.5))}
              >
                +
              </button>
              <button
                aria-label="Zoom out"
                disabled={zoom <= 1}
                onClick={() => magnify(Math.max(1, zoom - 0.5))}
              >
                −
              </button>
              <button onClick={fit}>Fit</button>
            </div>
            <div className="overlay">
              {cfg.hazard} · {forecast ? "Risk estimate +2" : "Current risk"}
            </div>
            <div className="view">
              <button onClick={() => expand(!wide)}>
                {wide ? "Exit" : "Expand"}
              </button>
              <button aria-pressed={layer} onClick={() => layers(!layer)}>
                {layer ? "Hide flow" : "Show flow"}
              </button>
              <button aria-pressed={top} onClick={() => flat(!top)}>
                {top ? "3D view" : "Top view"}
              </button>
              <button aria-pressed={forecast} onClick={() => show(!forecast)}>
                {forecast ? "Current risk" : "Forecast +2"}
              </button>
            </div>
          </div>
          <div className="key">
            <select
              className="lightmode"
              aria-label="Lighting"
              value={lighting}
              onChange={(e) => light(+e.target.value)}
            >
              <option value={0}>Day → night</option>
              <option value={1}>Daylight</option>
              <option value={2}>Night</option>
            </select>
            <span>● Standard</span>
            <span>● Slower</span>
            <span>━ Flow</span>
            <span>━ Crew</span>
            <span>┅ Closed</span>
            <span style={{ color: "#6dc9ff" }}>■ Flood</span>
            <span style={{ color: "#ff9d5e" }}>■ Fire / debris</span>
            <label>
              Rotate{" "}
              <input
                type="range"
                min="-45"
                max="45"
                value={angle}
                onChange={(e) => rotate(+e.target.value)}
              />
            </label>
          </div>
          {focus >= 0 ? (
            <div className="inspector">
              <div className="pair">
                <b>
                  Junction {focus + 1}{" "}
                  {sites.includes(focus)
                    ? "· Site " + "ABCD"[sites.indexOf(focus)]
                    : ""}
                </b>
                <button onClick={() => select(-1)}>Close</button>
              </div>
              <p>
                {f.positions.filter((n) => n === focus).length} residents · Risk{" "}
                {Math.round(f.risk[focus] * 100)}% · Two-turn estimate{" "}
                {Math.round(f.prediction[focus] * 100)}%
              </p>
              <div className="routes">
                {links.map(([a, b], k) => {
                  if (a !== focus && b !== focus) return null;
                  const r = f.roads[k];
                  return (
                    <button key={k} onClick={() => select(a === focus ? b : a)}>
                      {roadType[k]} to {(a === focus ? b : a) + 1} ·{" "}
                      {r.reason || r.flow + "/" + r.limit + " crossings"}
                      {r.crew ? " · crew" : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="hint">
              {mode === "City"
                ? "Drag to pan · Select a junction to inspect roads · Choose a vehicle below to follow it."
                : mode === "Plan"
                  ? "Yellow shows the selected road. Orange dashes mark active closures and purple dashes mark upcoming closures."
                  : "Select a district to trace a resident. The line follows the actual simulated route, including ambulance travel."}
            </p>
          )}
          <p>
            {forecast
              ? "The overlay projects two turns using the most recent change in risk. Roads and people stay at the selected turn."
              : cfg.hazard === "Compound"
                ? "Flood and earthquake overlap. An aftershock hits at turn 7."
                : cfg.hazard === "Earthquake"
                  ? "Shaking decays until the aftershock at turn 7."
                  : cfg.hazard === "Flood"
                    ? "Flooding rises through turn 17, then recedes."
                    : "Wind shifts the fire front. The river slows its spread."}
          </p>
          <div className="intakes">
            <h2>
              Shelter intake{" "}
              <small>
                {cfg.intake} / SITE / TURN{" "}
                {plan.team >= 0
                  ? " · " + siteName(plan.team) + " +12 FROM T" + plan.from
                  : ""}
              </small>
            </h2>
            {f.used.map((n, i) => (
              <div className="site" key={i}>
                Site {"ABCD"[i]}
                {f.allowance[i] > cfg.intake ? <em> +12</em> : " "}
                <span>
                  {f.risk[sites[i]] >= 0.84
                    ? "Hazard · "
                    : cfg.outage === i && t >= 5
                      ? "Halted · "
                      : ""}
                  {n} / {cfg.beds}
                </span>
                <progress value={n} max={cfg.beds} />
              </div>
            ))}
          </div>
        </section>
        <aside>
          {mode === "Plan" ? (
            <PlanPanel
              example={
                keys.every((k) => cfg[k] === defaults[k]) &&
                plan.closures.length === 0 &&
                plan.team === -1 &&
                plan.from === 0
                  ? () => {
                      seek(4);
                      choose(0);
                      road(0);
                      settings(true);
                      set({ ...defaults, intake: 12, population: 1800 });
                      assign({
                        ...emptyPlan,
                        closures: [{ edge: 0, from: 4, until: 9 }],
                      });
                    }
                  : null
              }
              {...{ cfg, plan, policy, t, update, edge, pickRoad, run, seek }}
            />
          ) : mode === "Districts" ? (
            <DistrictPanel
              {...{ areas, run, t, resident, trace, pickArea, seek }}
            />
          ) : (
            <>
              <section>
                <h2>
                  Residents <small>TURN {t}</small>
                </h2>
                <div className="big">
                  {num(f.sheltered)}{" "}
                  <span>/ {num(cfg.population)} sheltered</span>
                </div>
                <progress max={cfg.population} value={f.sheltered} />
                <div className="counts">
                  {Object.entries({
                    Outside: cfg.population - f.sheltered,
                    "At risk": f.atRisk,
                    "Closed roads": f.roads.filter((r) => !r.limit).length,
                    Exposure: num(f.exposure),
                  }).map(([name, n]) => (
                    <div key={name}>
                      {name}
                      <b>{n}</b>
                    </div>
                  ))}
                </div>
                <div className="pair">
                  Standard pace{" "}
                  <b>{pct(f.sheltered - f.slowSafe, cfg.population - slow)}</b>
                </div>
                <div className="pair">
                  Slower pace <b>{pct(f.slowSafe, slow)}</b>
                </div>
              </section>
              <section>
                <h2>
                  Field response{" "}
                  <small>
                    {label("weather", cfg.weather)} ·{" "}
                    {Math.round(f.rainfall * 100)}%
                  </small>
                </h2>
                <div className="counts">
                  <div>
                    By ambulance<b>{f.assisted}</b>
                  </div>
                  <div>
                    On board
                    <b>
                      {f.responders.reduce(
                        (n, v) => n + v.passengers.length,
                        0,
                      )}
                    </b>
                  </div>
                  <div>
                    Collapsed blocks
                    <b>{f.damage.filter((v) => v === 1).length}</b>
                  </div>
                  <div>
                    Engines spraying
                    <b>
                      {
                        f.responders.filter((v) => v.status === "Spraying")
                          .length
                      }
                    </b>
                  </div>
                </div>
                <div className="pair">
                  Debris closures
                  <b>{f.roads.filter((r) => r.reason === "Debris").length}</b>
                </div>
                <div className="pair">
                  Crew dispatch
                  <b>{cfg.teams ? label("dispatch", cfg.dispatch) : "Off"}</b>
                </div>
              </section>
              <section>
                <h2>Arrivals by policy</h2>
                <svg viewBox="0 0 320 122" aria-label="Sheltered share by turn">
                  <path
                    d="M8 10H310M8 55H310M8 100H310"
                    stroke="#36495d"
                    strokeDasharray="4 4"
                  />
                  {runs.map((r, i) => (
                    <polyline
                      key={i}
                      points={r.frames
                        .map((v) =>
                          [
                            8 + v.t * 10,
                            100 - (90 * v.sheltered) / cfg.population,
                          ].join(),
                        )
                        .join(" ")}
                      fill="none"
                      stroke={colors[i]}
                      strokeWidth={i === index ? 3 : 1.8}
                      strokeDasharray={["", "5 3", "2 4"][i]}
                    />
                  ))}
                  <path d={"M" + (8 + t * 10) + " 6v94"} stroke="white" />
                  {[0, 5, 10, 15, 20, 25, 30].map((v) => (
                    <text
                      key={v}
                      x={8 + v * 10}
                      y="118"
                      fill="#9ab3c8"
                      fontSize="11"
                      textAnchor="middle"
                    >
                      {v}
                    </text>
                  ))}
                </svg>
                {runs.map((r, i) => (
                  <div className="pair" key={i}>
                    <span style={{ color: colors[i] }}>● {policies[i]}</span>
                    <b>{num(r.frames[t].sheltered)}</b>
                  </div>
                ))}
              </section>
            </>
          )}
        </aside>
      </div>
      {t < 30 && (
        <section className="breakdown">
          <b>Next move</b>
          {Object.entries({
            "Moving or arriving": f.moving,
            "Departure or rest delay": f.delayed,
            "Road queue": f.roadQueue,
            "Intake queue": f.intakeQueue,
            Isolated: f.isolated,
            "No bed": f.noBed,
          }).map(([label, n]) => (
            <span key={label}>
              {label} <b>{n}</b>
            </span>
          ))}
        </section>
      )}
      <section className="dispatch">
        <h2>
          Response fleet <small>TURN {t}</small>
        </h2>
        {f.responders.length > 0 && (
          <div className="fleet rescues">
            {f.responders.map((v, i) => (
              <button
                key={i}
                className={v.role}
                aria-pressed={track === i}
                onClick={() => {
                  seek(t);
                  select(-1);
                  view("City");
                  trace(-1);
                  if (track === i) fit();
                  else {
                    follow(i);
                    magnify(4);
                    recenter((v) => v + 1);
                  }
                  document
                    .querySelector(".stage")
                    ?.scrollIntoView({ block: "center" });
                }}
              >
                <b>
                  {v.role} {i < cfg.ambulances ? i + 1 : i - cfg.ambulances + 1}{" "}
                  · J{v.node + 1}
                </b>
                <span>
                  {v.status}
                  {v.role === "Ambulance"
                    ? " · " + v.passengers.length + "/4"
                    : v.target >= 0
                      ? " · J" + (v.target + 1)
                      : ""}
                </span>
                <small>
                  {track === i ? "Stop following" : "Follow vehicle →"}
                </small>
              </button>
            ))}
          </div>
        )}
        {f.vehicles.length === 0 ? (
          <p>Crews disabled for this run.</p>
        ) : (
          <div className="fleet roads">
            {f.vehicles.map(({ node, to, job }, i) => (
              <button
                key={i}
                onClick={() => {
                  seek(t);
                  fit();
                  view("City");
                  trace(-1);
                  select(node);
                  document
                    .querySelector(".stage")
                    ?.scrollIntoView({ block: "center" });
                }}
              >
                <b>
                  Road crew {i + 1} · J{node + 1}
                </b>
                <span>
                  {job < 0
                    ? "Standing by"
                    : node === to
                      ? "Managing flow · +9 slots"
                      : "En route to J" + (to + 1)}
                </span>
                <small>
                  {job < 0
                    ? "No assigned road"
                    : roadType[job] +
                      " " +
                      links[job].map((x) => x + 1).join("–")}
                </small>
              </button>
            ))}
          </div>
        )}
      </section>
      <section>
        <h2>
          End of simulation <small>TURN 30</small>
        </h2>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Policy",
                  "Sheltered",
                  "Outside",
                  "90% by turn",
                  "Exposure",
                  "Queue turns",
                  "By ambulance",
                  "Collapsed blocks",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {totals.map((v, i) => (
                <tr key={i}>
                  <td style={{ color: colors[i] }}>{v.policy}</td>
                  <td>{num(v.sheltered)}</td>
                  <td>{v.outside}</td>
                  <td>{v.turn90 ?? "—"}</td>
                  <td>{num(v.exposure)}</td>
                  <td>{num(v.queueTurns)}</td>
                  <td>{v.assisted}</td>
                  <td>{v.collapsed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Exposure counts unsheltered person-turns at risk ≥ 0.5. Queue turns
          count people held back by road or intake limits each turn. A dash
          means the target was missed.
        </p>
        <details>
          <summary>How the model works</summary>
          <p>
            Each pedestrian represents one resident. Slower walkers rest for one
            turn after moving. Residents leave at turns 0–3. Distance uses
            street length. Opposing streams reduce road capacity. Crews travel
            to busy roads before adding capacity. Reactive adds current hazard
            and traffic costs. Forecast uses a two-turn trend instead of current
            risk. All three obey actual closures. Intake halts prevent new
            arrivals from turn 5 onward. Reset starts at turn zero.
          </p>
          <p>
            Ambulances collect up to four slower residents at a junction. They
            use a service lane and receive priority at intake. Riders stay
            exposed until admission. Fire engines work within one block of a
            fire and reduce its intensity from the next turn. Rain reduces road
            capacity, raises flood levels and dampens fire. The weather
            percentage shows modeled rain intensity. Lighting only changes the
            view.
          </p>
          <p>
            Shaking and fire can damage a block. Collapse leaves debris across
            its northern street. The optional Q-learning dispatcher uses a
            shared table trained on 360 synthetic runs. Its reward favors extra
            pedestrian crossings. It can increase exposure or reduce admissions.
          </p>
        </details>
      </section>
      <Batch key={JSON.stringify([cfg, plan])} cfg={cfg} plan={plan} />
      <footer>
        Research simulation · Fictional city and hazard dynamics · For
        experiments only, never emergency guidance.
      </footer>
    </main>
  );
}
