import Lab from "./v4/Lab";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

import {
  compare,
  xy,
  type Point,
  type Frame,
  type Results,
  type Config,
  type Incident,
} from "./local";
const offline =
  location.protocol === "file:" ||
  !!document.querySelector('meta[name="relay-static"]');
const pos = ([x, y]: Point) => [44 + x * 62, 40 + y * 54];
const points = (p: Point[]) => p.map(pos).join(" ");
const names = ["Northgate", "Hillcrest", "West Park", "East Field"];
function MapView({
  d,
  edit,
  block,
  events,
}: {
  d: Frame;
  edit: boolean;
  block: (a: number, b: number) => void;
  events: Incident[];
}) {
  const [focus, set] = useState<number>();
  const cell = focus === undefined ? null : d.nodes[focus];
  return (
    <>
      <svg
        viewBox="0 0 770 458"

        aria-label="Synthetic street network"
      >
        <defs>
          <pattern
            id="block"
            width="62"
            height="54"
            x="44"
            y="40"
            patternUnits="userSpaceOnUse"
          >
            <rect width="62" height="54" fill="#112134" />
            <path d="M0 54V0H62" fill="none" stroke="#3c5265" strokeWidth="4" />
            <path
              fill="#20374b"
              d="M6 7h16v19H6zM26 7h29v11H26zM26 21h10v26H26zM6 30h16v17H6zM40 21h15v12H40zM40 36h15v11H40z"
            />
          </pattern>
          <radialGradient id="risk">
            <stop stopColor="#ff603d" />
            <stop offset="1" stopColor="#ff5524" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="770" height="458" fill="url(#block)" />
        {d.nodes.map(({ x, y, risk }, i) => (
          <ellipse
            key={i}
            cx={44 + x * 62}
            cy={40 + y * 54}
            rx="72"
            ry="63"
            fill="url(#risk)"
            opacity={risk * 0.85}
          />
        ))}
        {d.closed.map((p, i) => (
          <polyline
            key={i}
            points={points(p)}
            stroke="#ff806e"
            strokeDasharray="5 5"
            strokeWidth="3"
          />
        ))}
        {d.allocations.map(({ path, origin }, i) => (
          <polyline
            key={i}
            points={points(path)}
            stroke="#57e1ce"
            className="route"
            fill="none"
            strokeWidth={cell ? 4 : 2.5}
            opacity={
              cell
                ? origin.join() === [cell.x, cell.y].join()
                  ? 1
                  : 0.07
                : 0.47
            }
          />
        ))}
        {d.crews.map((p, i) => (
          <polyline
            key={i}
            points={points(p)}
            stroke="#ffd069"
            strokeWidth="5"
          />
        ))}
        {d.nodes.map(({ x, y, population: p }, i) => (
          <g
            key={i}
            transform={"translate(" + pos([x, y]) + ")"}
            style={{ cursor: "pointer" }}
            onClick={() => set(focus === i ? undefined : i)}
          >
            <circle r="18" fill="transparent" />
            {p > 0 && (
              <circle
                r={Math.min(11, 2 + Math.sqrt(p) * 0.68)}
                fill="#e8f4ff"
                stroke="#112134"
                strokeWidth="2"
              />
            )}
          </g>
        ))}
        {d.shelters.map(({ x, y }, i) => (
          <g key={i} transform={"translate(" + pos([x, y]) + ")"}>
            <rect
              x="-14"
              y="-14"
              width="28"
              height="28"
              rx="7"
              fill="#51e0c9"
              stroke="#102333"
              strokeWidth="2"
            />
            <text
              y="5"
              textAnchor="middle"
              fontWeight="bold"
              fontSize="14"
              fill="#102333"
            >
              {"ABCD"[i]}
            </text>
          </g>
        ))}
        {events
          .filter((e) => e.start <= d.tick && e.end > d.tick)
          .map((e, i) => (
            <polyline
              key={i}
              points={points([xy(e.a), xy(e.b)])}
              stroke="#ff54bc"
              strokeWidth="7"
            />
          ))}
        {edit &&
          d.nodes.flatMap((_, a) =>
            [a + 1, a + 8]
              .filter((b) => b < 96 && (b - a === 8 || a % 8 !== 7))
              .map((b) => (
                <rect
                  key={a + "-" + b}
                  className="road"
                  aria-label={"Close road " + a + "–" + b}
                  x={pos(xy(a))[0] + (b - a === 8 ? 9 : -10)}
                  y={pos(xy(a))[1] + (b - a === 8 ? -10 : 9)}
                  width={b - a === 8 ? 44 : 20}
                  height={b - a === 8 ? 20 : 36}
                  rx={6}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") block(a, b);
                  }}
                  onClick={() => block(a, b)}
                />
              )),
          )}
      </svg>
      <div className="info">
        {edit
          ? "Select a road segment to schedule a closure. Pink marks an active manual closure."
          : cell
            ? `Junction (${cell.x}, ${cell.y})   ·   ${cell.population} people   ·   Risk ${Math.round(cell.risk * 100)}%`
            : "Select a junction to isolate its routes and inspect local risk."}
      </div>
    </>
  );
}
const initial: Config = {
  hazard: "flood",
  severity: 3,
  seed: 42,
  capacity: 480,
  teams: 3,
  closures: [],
};
const fmt = (n: number) => n.toLocaleString("en-US");
function Chart({ runs, t }: { runs: Results; t: number }) {
  const a = runs.adaptive[t],
    b = runs.distance[t];
  const y = (n: number) => 108 - (100 * n) / a.total;
  return (
    <section className="chart">
      <h2>
        Sheltered over time <small>TURN {t}</small>
      </h2>
      <div className="pair">
        <em>
          ● Adaptive <b>{fmt(a.evacuated)}</b>
        </em>
        <span>
          ● Distance <b>{fmt(b.evacuated)}</b>
        </span>
      </div>
      <svg
        viewBox="0 0 330 132"
        aria-label="Shelter arrivals for both policies across 30 turns"
      >
        {[8, 58, 108].map((h) => (
          <path
            key={h}
            d={"M5 " + h + "h320"}
            stroke="#334559"
            strokeDasharray="3 4"
          />
        ))}
        {[runs.adaptive, runs.distance].map((r, i) => (
          <g key={i}>
            <polyline
              fill="none"
              stroke={i ? "#be9bff" : "#57e1ce"}
              strokeWidth="2.7"
              strokeDasharray={i ? "5 3" : undefined}
              points={r
                .map((f) => [5 + f.tick * 10.6, y(f.evacuated)].join())
                .join(" ")}
            />
            <circle
              cx={5 + t * 10.6}
              cy={y(r[t].evacuated)}
              r="4"
              fill={i ? "#be9bff" : "#57e1ce"}
            />
          </g>
        ))}
        <path d={"M" + (5 + t * 10.6) + " 0v110"} stroke="#fff" opacity=".6" />
        {[0, 5, 10, 15, 20, 25, 30].map((n) => (
          <text
            key={n}
            x={6 + n * 10.55}
            y="126"
            fill="#aabed2"
            fontSize="11"
            textAnchor="middle"
          >
            {n}
          </text>
        ))}
      </svg>
      <p>
        {a.evacuated === b.evacuated
          ? "Both policies have sheltered the same number."
          : (a.evacuated > b.evacuated ? "Adaptive" : "Distance") +
            " has sheltered " +
            fmt(Math.abs(a.evacuated - b.evacuated)) +
            " more people."}
      </p>
    </section>
  );
}
function App() {
  const [cfg, set] = useState(initial),
    [t, seek] = useState(5),
    [mode, policy] = useState<keyof Results>("adaptive"),
    [playing, play] = useState(false),
    [speed, rate] = useState(1),
    [runs, load] = useState<Results>(),
    [edit, editing] = useState(false),
    [duration, span] = useState(5),
    [status, msg] = useState(""),
    [saved, save] = useState("");
  const version = useRef(0);
  useEffect(() => {
    const stop = new AbortController();
    msg("Computing both policies…");
    load(undefined);
    async function compute() {
      try {
        let result: Results;
        if (offline) result = compare(cfg);
        else {
          const r = await fetch("/api/compare", {
            method: "POST",
            body: JSON.stringify(cfg),
            headers: { "Content-Type": "application/json" },
            signal: stop.signal,
          });
          if (!r.ok) throw Error();
          result = await r.json();
        }
        if (!stop.signal.aborted) {
          load(result);
          msg("");
        }
      } catch {
        if (!stop.signal.aborted)
          msg("Simulation unavailable. Check the server and reset.");
      }
    }
    compute();
    return () => stop.abort();
  }, [cfg]);
  useEffect(() => {
    if (playing && runs) {
      if (t === 30) {
        play(false);
        return;
      }
      const handle = setTimeout(() => seek(t + 1), 900 / speed);
      return () => clearTimeout(handle);
    }
  }, [t, playing, runs, speed]);
  function jump(n: number) {
    play(false);
    seek(n);
    save("");
    version.current++;
  }
  function update(next: Config) {
    jump(t);
    set(next);
    editing(false);
  }
  function block(a: number, b: number) {
    const event = { a, b, start: t, end: Math.min(t + duration, 31) };
    if (
      cfg.closures.some(
        (e) => e.a === a && e.b === b && e.start <= t && t < e.end,
      )
    ) {
      save("This road already has a closure. Remove it in the incident list.");
      return;
    }
    update({ ...cfg, closures: [...cfg.closures, event] });
  }
  const d = runs?.[mode][t];
  function download(csv: boolean) {
    if (!runs) return;
    const data = csv
      ? [
          "policy,turn,sheltered,routed,unassigned,isolated,no_space,queued,exposure,closed_roads",
          ...Object.entries(runs).flatMap(([p, frames]) =>
            frames.map((f) =>
              [
                p,
                f.tick,
                f.evacuated,
                f.assigned,
                f.unassigned,
                f.isolated,
                f.no_space,
                f.queued,
                f.exposure,
                f.closed.length,
              ].join(","),
            ),
          ),
        ].join("\n")
      : JSON.stringify({ config: cfg, tick: t, policy: mode, runs });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([data], { type: csv ? "text/csv" : "application/json" }),
    );
    a.download = "relay-" + cfg.hazard + (csv ? ".csv" : ".json");
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function archive() {
    const id = ++version.current;
    try {
      const r = await fetch("/api/archive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...cfg, policy: mode, tick: t }),
      });
      const data = await r.json();
      if (id === version.current)
        save(r.ok ? "Saved #" + data.id + " · turn " + t : data.detail);
    } catch {
      save("Archive unavailable");
    }
  }
  return (
    <main>
      <header>
        <b>
          <span className="logo">◈</span> Relay
        </b>
        <a
          href="./"
          onClick={(e) => {
            e.preventDefault();
            location.hash = "v13";
            location.reload();
          }}
        >
          Open V13
        </a>
        <small>{offline ? "OFFLINE MODEL" : "SIMULATION SERVER"}　/　V3</small>
      </header>
      <div className="bar">
        <h1>Evacuation lab</h1>
        <div className="tools">
          <button disabled={!runs} onClick={() => download(true)}>
            ↓ CSV
          </button>
          <button disabled={!runs} onClick={() => download(false)}>
            ↓ JSON
          </button>
          {!offline && (
            <button disabled={playing || !runs} onClick={archive}>
              Archive
            </button>
          )}
        </div>
      </div>
      <section className="controls">
        {Object.entries({
          hazard: ["flood", "wildfire"],
          severity: [1, 2, 3],
          capacity: [240, 480, 720],
          teams: [0, 1, 2, 3, 4, 5, 6, 7, 8],
          seed: [42, 73, 99],
        }).map(([k, list]) => (
          <label key={k}>
            {k === "capacity"
              ? "Beds per site"
              : k === "teams"
                ? "Road crews"
                : k}
            <select
              value={cfg[k as Exclude<keyof Config, "closures">]}
              onChange={(e) =>
                update({
                  ...cfg,
                  [k]:
                    typeof list[0] === "number"
                      ? +e.target.value
                      : e.target.value,
                })
              }
            >
              {list.map((v) => (
                <option key={v} value={v}>
                  {k === "severity" ? ["", "Low", "Medium", "High"][+v] : v}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button
          onClick={() => {
            update({ ...initial });
            seek(0);
            policy("adaptive");
            rate(1);
            span(5);
          }}
        >
          Reset
        </button>
      </section>
      {status && <p>{status}</p>}
      {saved && <p role="status">{saved}</p>}
      {d && runs && (
        <>
          <div className="stats">
            {Object.entries({
              Population: d.total,
              Sheltered: d.evacuated,
              Routed: d.assigned,
              Unassigned: d.unassigned,
              "Closed roads": d.closed.length,
            }).map(([k, v]) => (
              <section key={k}>
                {k}
                <strong>{fmt(v)}</strong>
              </section>
            ))}
          </div>
          <div className="grid">
            <section className="map">
              <h2>
                City network{" "}
                <div className="tools">
                  {(["adaptive", "distance"] as const).map((p) => (
                    <button
                      key={p}
                      aria-pressed={mode === p}
                      onClick={() => {
                        policy(p);
                        save("");
                        version.current++;
                      }}
                    >
                      {p === "adaptive" ? "Adaptive" : "Distance"}
                    </button>
                  ))}
                </div>
              </h2>
              <MapView
                d={d}
                edit={edit && t < 30}
                block={block}
                events={cfg.closures}
              />
              <div className="legend">
                ● People　<em>━ Route</em>　<span>━ Crew</span>　
                <i>┅ Closed　● Hazard</i>　
                <span className="pink">━ Incident</span>
              </div>
              <div className="transport">
                <button
                  className="primary"
                  onClick={() => {
                    if (t === 30) seek(0);
                    play(!playing);
                    editing(false);
                    save("");
                    version.current++;
                  }}
                >
                  {playing ? "Ⅱ Pause" : t === 30 ? "↻ Replay" : "▷ Run"}
                </button>
                <button
                  disabled={t === 0}
                  aria-label="Previous turn"
                  onClick={() => jump(t - 1)}
                >
                  −
                </button>
                <b>{t} / 30</b>
                <button
                  disabled={t === 30}
                  aria-label="Next turn"
                  onClick={() => {
                    jump(t + 1);
                    editing(false);
                  }}
                >
                  +
                </button>
                <input
                  aria-label="Turn"
                  type="range"
                  min="0"
                  max="30"
                  value={t}
                  onChange={(e) => {
                    jump(+e.target.value);
                    editing(false);
                  }}
                />
                <select
                  aria-label="Playback speed"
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
              <div className="transport">
                <button
                  aria-pressed={edit}
                  disabled={t === 30 || cfg.closures.length >= 24}
                  onClick={() => {
                    play(false);
                    editing(!edit);
                    save("");
                  }}
                >
                  {edit ? "Cancel" : "＋ Close road"}
                </button>
                <select
                  value={duration}
                  aria-label="Closure duration"
                  onChange={(e) => span(+e.target.value)}
                >
                  {[1, 3, 5, 10, 31].map((n) => (
                    <option key={n} value={n}>
                      {n === 31 ? "Until end" : n + " turns"}
                    </option>
                  ))}
                </select>
                <span>{cfg.closures.length} / 24 incidents</span>
              </div>
              {cfg.closures.map((e, i) => (
                <div className="event" key={i}>
                  <span className="pink">●</span> ({xy(e.a).join()}) → (
                  {xy(e.b).join()}) · {e.start}–{e.end - 1} ·{" "}
                  {t < e.start ? "Scheduled" : t >= e.end ? "Ended" : "Active"}{" "}
                  <button
                    onClick={() =>
                      update({
                        ...cfg,
                        closures: cfg.closures.filter((_, j) => i !== j),
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
            </section>
            <aside>
              <Chart runs={runs} t={t} />
              <section>
                <h2>Delay breakdown</h2>
                {Object.entries({
                  "No reachable shelter": d.isolated,
                  "No space left on reachable routes": d.no_space,
                  "Routed but queued for next move": d.queued,
                  "Exposure (person-turns)": d.exposure,
                }).map(([label, n]) => (
                  <p className="pair" key={label}>
                    {label}
                    <b>{fmt(n)}</b>
                  </p>
                ))}
                <details>
                  <summary>How to read these figures</summary>
                  <p>
                    The first two counts add up to unassigned. Queues are part
                    of routed. Exposure adds one per unsheltered person starting
                    a completed turn in a cell with risk ≥ 0.5.
                  </p>
                </details>
              </section>
              <section>
                <h2>Shelter occupancy</h2>
                {d.shelters.map(({ used, capacity }, i) => (
                  <div key={i} className="site">
                    <em>{"ABCD"[i]}</em>　{names[i]}
                    <span>
                      {used} / {capacity}
                    </span>
                    <progress max={capacity} value={used} />
                  </div>
                ))}
              </section>
            </aside>
          </div>
          <section className="results">
            <h2>
              Policy comparison <small>FULL 30 TURNS</small>
            </h2>
            <table>
              <thead>
                <tr>
                  {[
                    "Policy",
                    "50% by",
                    "90% by",
                    "Sheltered",
                    "Outside",
                    "Exposure",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(runs).map(([k, f]) => (
                  <tr key={k}>
                    <td>{k}</td>
                    {[0.5, 0.9].map((q) => (
                      <td key={q}>
                        {f.find((x) => x.evacuated >= q * x.total)?.tick ?? "—"}
                      </td>
                    ))}
                    <td>{fmt(f[30].evacuated)}</td>
                    <td>{fmt(d.total - f[30].evacuated)}</td>
                    <td>{fmt(f[30].exposure)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              Milestones show the first turn at which the target was reached. A
              dash means the run ended below target. Both policies use the same
              city, crews and incidents.
            </p>
          </section>
          <section className="results">
            <h2>
              Agent decisions <small>TURN {t}</small>
            </h2>
            <div className="agents">
              {d.agents.map((a) => (
                <p key={a.name}>
                  <em>{a.name}</em>　{a.message}
                </p>
              ))}
            </div>
          </section>
        </>
      )}
      <footer>
        Synthetic research simulation only. Settings recompute both runs at the
        selected turn. Hazard closures can persist after an incident ends.
      </footer>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  location.hash === "#v3" ? <App /> : <Lab />,
);
