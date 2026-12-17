import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

type Point = [number, number];
type Cell = { x: number; y: number; risk: number; population: number };
type Frame = {
  tick: number;
  total: number;
  assigned: number;
  unassigned: number;
  evacuated: number;
  nodes: Cell[];
  shelters: { x: number; y: number; used: number; capacity: number }[];
  agents: { name: string; message: string }[];
  allocations: { origin: Point; path: Point[]; count: number }[];
  closed: Point[][];
  crews: Point[][];
};
const pos = ([x, y]: Point) => [44 + x * 62, 40 + y * 54];
const points = (p: Point[]) => p.map(pos).join(" ");
const names = ["Northgate", "Hillcrest", "West Park", "East Field"];
function MapView({ d }: { d: Frame }) {
  const [focus, set] = useState<number>();
  const cell = focus === undefined ? null : d.nodes[focus];
  return (
    <>
      <svg
        viewBox="0 0 770 458"
        onMouseLeave={() => set(undefined)}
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
            opacity={risk * 0.9}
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
            onMouseEnter={() => set(i)}
            onClick={() => set(focus === i ? undefined : i)}
          >
            <circle r="25" fill="transparent" />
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
      </svg>
      <div className="info">
        {cell
          ? `Junction (${cell.x}, ${cell.y})   ·   ${cell.population} people   ·   Risk ${Math.round(cell.risk * 100)}%`
          : "Select a junction to isolate its routes and inspect local risk."}
      </div>
    </>
  );
}
function App() {
  const [cfg, config] = useState({
    hazard: "flood",
    severity: 2,
    policy: "adaptive",
    capacity: 480,
    seed: 42,
  });
  const [id, reset] = useState(0),
    [d, frame] = useState<Frame>(),
    [playing, play] = useState(false),
    [status, msg] = useState(""),
    [saved, save] = useState("");
  const socket = useRef<WebSocket | null>(null),
    busy = useRef(false);
  useEffect(() => {
    frame(undefined);
    play(false);
    msg("");
    save("");
    busy.current = false;
    const ws = new WebSocket(
      (location.protocol === "https:" ? "wss://" : "ws://") +
        location.host +
        "/ws",
    );
    socket.current = ws;
    ws.onopen = () => ws.send(JSON.stringify(cfg));
    ws.onmessage = (e) => {
      if (socket.current !== ws) return;
      const next = JSON.parse(e.data);
      frame(next);
      busy.current = false;
      if (next.tick === 30) play(false);
    };
    ws.onclose = (e) => {
      if (socket.current === ws && e.code !== 1000) {
        play(false);
        msg("Connection lost. Reset to reconnect.");
      }
    };
    return () => {
      socket.current = null;
      ws.close();
    };
  }, [cfg, id]);
  function step() {
    if (socket.current?.readyState === 1 && !busy.current && d && d.tick < 30) {
      busy.current = true;
      socket.current.send("next");
      save("");
    }
  }
  useEffect(() => {
    if (playing) {
      const timer = setTimeout(step, 700);
      return () => clearTimeout(timer);
    }
  }, [playing, d]);
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify({ cfg, ...d }, null, 2)], {
        type: "application/json",
      }),
    );
    a.download = "relay-" + cfg.hazard + "-" + d?.tick + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 500);
  }
  async function archive() {
    try {
      const r = await fetch("/api/archive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...cfg, tick: d?.tick }),
      });
      const j = await r.json();
      save(r.ok ? "Saved run #" + j.id : j.detail + " · Use Export JSON");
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
        <span>Adaptive Disaster Response System</span>
        <small>SYNTHETIC CITY</small>
      </header>
      <div className="bar">
        <h1>Evacuation lab</h1>
        <button disabled={!d} onClick={download}>
          ↓ Export JSON
        </button>
      </div>
      <section className="controls">
        {Object.entries({
          hazard: ["flood", "wildfire"],
          severity: [1, 2, 3],
          capacity: [240, 480, 720],
          policy: ["adaptive", "distance"],
          seed: [42, 73, 99],
        }).map(([k, list]) => (
          <label key={k}>
            {k === "capacity" ? "Beds per site" : k}
            <select
              value={cfg[k as keyof typeof cfg]}
              onChange={(e) =>
                config({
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
        <button onClick={() => reset(id + 1)}>Reset</button>
        <button disabled={!d || playing || d.tick === 30} onClick={step}>
          Step
        </button>
        <button
          className="primary"
          disabled={!d || d.tick === 30}
          onClick={() => play(!playing)}
        >
          {playing ? "Ⅱ Pause" : "▶ Run"}
        </button>
      </section>
      {status && <p role="alert">{status}</p>}
      {d && (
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
                <strong>{v.toLocaleString("en-US")}</strong>
              </section>
            ))}
          </div>
          <div className="grid">
            <section className="map">
              <h2>
                City network{" "}
                <small>
                  {playing ? "RUNNING" : d.tick === 30 ? "FINISHED" : "PAUSED"}
                  　 {d.tick} / 30
                </small>
              </h2>
              <MapView d={d} />
              <div className="legend">
                ● People　 <em>━ Route</em>　 <span>━ Crew</span>　{" "}
                <i>┅ Closed　 ● Hazard</i>
              </div>
            </section>
            <aside>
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
              <section>
                <h2>Agent decisions</h2>
                {d.agents.map((a) => (
                  <p key={a.name}>
                    <em>{a.name}</em>　{a.message}
                  </p>
                ))}
              </section>
            </aside>
          </div>
          <footer>
            Simulation only · No real emergency guidance. Changing a setting
            restarts the run. <span>{saved}</span>
            <button disabled={playing} onClick={archive}>
              Archive in PostgreSQL
            </button>
          </footer>
        </>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
