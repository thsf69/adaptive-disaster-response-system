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
import "./lab.css";
const colors = ["#60edd1", "#b8a3ff", "#ffcf7c"];
const num = (n: number) => n.toLocaleString("en-US");
const pct = (n: number, total: number) =>
  total ? ((100 * n) / total).toFixed(1) + "%" : "—";
const options = {
  hazard: ["Flood", "Wildfire", "Earthquake", "Compound"],
  severity: [1, 2, 3],
  population: [600, 1200, 1800],
  beds: [220, 340, 480],
  slow: [0, 10, 25, 50],
  teams: [0, 1, 3, 5],
  outage: [-1, 0, 1, 2, 3],
  seed: [42, 73, 99, 121, 181],
  intake: [12, 24, 36, 60],
  bridge: [-1, 2, 5, 9],
  wind: [-1, 0, 1],
};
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
];
const label = (k: string, v: number | string) =>
  k === "bridge"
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
function exportCSV(c: Settings, data: Trial[]) {
  const rows = data.map((d) => ({ ...c, ...d }));
  const text = [
    Object.keys(rows[0]).join(","),
    ...rows.map((r) => Object.values(r).join(",")),
  ].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  a.download = "relay-v4-" + c.hazard + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 500);
}
function Batch({ cfg }: { cfg: Settings }) {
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
            ...summary(simulate({ ...cfg, seed }, policy)),
          });
        set([...data]);
      }
      start(false);
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [busy, cfg]);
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
        positions. Each policy faces the same hazard and population per seed.
        Figures show mean ± sample standard deviation.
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
          <button onClick={() => exportCSV(cfg, rows)}>
            Download 30 runs · CSV
          </button>
        </>
      )}
    </section>
  );
}
export default function Lab() {
  const [cfg, set] = useState(defaults),
    [focus, select] = useState(-1),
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
    magnify(1);
    rotate(14);
    recenter((v) => v + 1);
    flat(false);
  }
  const runs = useMemo(() => policies.map((p) => simulate(cfg, p)), [cfg]);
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
  function seek(v: number) {
    play(false);
    time(v);
  }
  return (
    <main className="lab">
      <header>
        <b>
          <span className="logo">◈</span> Relay <em>4.1</em>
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
              set(defaults);
              seek(0);
              choose(0);
              fit();
              select(-1);
              layers(true);
              flat(false);
              show(false);
              rate(1);
            }}
          >
            Reset
          </button>
          <button onClick={() => exportCSV(cfg, totals)}>↓ Results CSV</button>
        </div>
      </div>
      <section className="controls">
        {(Object.keys(options) as (keyof Settings)[]).map((k, i) => (
          <label key={k}>
            {labels[i]}
            <select
              disabled={k === "wind" && cfg.hazard !== "Wildfire"}
              value={cfg[k]}
              onChange={(e) => {
                play(false);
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
      </section>
      <div className="layout">
        <section className={wide ? "scene wide" : "scene"}>
          <h2>
            <span>
              Port Meridian <small> / CITY VIEW</small>
            </span>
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
          <div className="stage">
            <Waterfront
              zoom={zoom}
              focus={focus}
              select={select}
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
            <div className="zoomnav">
              <button
                aria-label="Zoom in"
                disabled={zoom >= 4}
                onClick={() => magnify(Math.min(4, zoom + 0.5))}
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
              Drag to pan · Select a junction for road conditions · Red and
              white vehicles are response crews.
            </p>
          )}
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
        </section>
        <aside>
          <section>
            <h2>
              Residents <small>TURN {t}</small>
            </h2>
            <div className="big">
              {num(f.sheltered)} <span>/ {num(cfg.population)} sheltered</span>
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
          <section>
            <h2>
              Shelter intake <small>{cfg.intake} / SITE / TURN</small>
            </h2>
            {f.used.map((n, i) => (
              <div className="site" key={i}>
                Site {"ABCD"[i]}{" "}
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
          </section>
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
          Response crews <small>TURN {t}</small>
        </h2>
        {f.vehicles.length === 0 ? (
          <p>Crews disabled for this run.</p>
        ) : (
          <div className="fleet">
            {f.vehicles.map(({ node, to, job }, i) => (
              <button
                key={i}
                onClick={() => {
                  seek(t);
                  select(node);
                  document
                    .querySelector(".stage")
                    ?.scrollIntoView({ block: "center" });
                }}
              >
                <b>
                  Unit {i + 1} · J{node + 1}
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
            Each dot tracks one resident. Slower walkers rest for one turn after
            moving. Residents leave at turns 0–3. Distance uses street length.
            Opposing streams reduce road capacity. Crews travel to busy roads
            before adding capacity. Reactive adds current hazard and traffic
            costs. Forecast uses a two-turn trend instead of current risk. All
            three obey actual closures. Intake halts prevent new arrivals from
            turn 5 onward. Reset starts at turn zero.
          </p>
        </details>
      </section>
      <Batch key={JSON.stringify(cfg)} cfg={cfg} />
      <footer>
        Research simulation · Fictional city and hazard dynamics · For
        experiments only, never emergency guidance.
      </footer>
    </main>
  );
}
