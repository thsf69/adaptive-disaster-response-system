import { useEffect, useMemo, useRef, useState } from "react";
import {
  Map as MapIcon,
  Undo2,
  Redo2,
  Download,
  Upload,
  Minus,
  Plus,
  Focus,
  Construction,
  RotateCcw,
  Route,
  ChartNoAxesCombined,
  Check,
  MoveHorizontal,
  CircleAlert,
  FlaskConical,
} from "lucide-react";
import {
  corridors,
  links,
  roadType,
  stockCapacity,
  sites,
  nodes,
  xOf,
  zOf,
  parks,
  simulate,
  summary,
  turns,
  type Frame,
  type Plan,
  type Policy,
  type Settings,
  type Run,
} from "./model";
import { landmark, restriction, wooded, terrain } from "./cities";
import { street } from "./planning";
import { tick } from "./command";
import { download } from "./report";
import {
  access,
  bridgeTrials,
  candidates,
  capacity,
  design,
  geoJSON,
  importNetwork,
  originalNetwork,
  replaceNetwork,
  type CrossingTrial,
} from "./network.ts";

type Props = {
  cfg: Settings;
  plan: Plan;
  run: Run;
  policy: Policy;
  t: number;
  seek: (t: number) => void;
  update: (plan: Plan) => void;
  inspect: (edge: number) => void;
};
type Layer = "Streets" | "Flow" | "Risk";
const fmt = (v: number) => v.toLocaleString("en-US");
const signed = (v: number) => (v > 0 ? "+" : "") + fmt(v);
const x = (n: number) => 47 + xOf(n) * 70,
  y = (n: number) => 37 + zOf(n) * 65;
const center = ([a, b]: number[]) => [(x(a) + x(b)) / 2, (y(a) + y(b)) / 2];
const layers: Layer[] = ["Streets", "Flow", "Risk"];
const palette = {
  shut: "#ff8378",
  extra: "#82c4ff",
  custom: "#75f6d2",
  base: "#7991a7",
  quiet: "#425565",
  light: "#6ccae5",
  heavy: "#ffbe63",
};
const summaries: [
  keyof Pick<
    ReturnType<typeof summary>,
    "sheltered" | "exposure" | "queueTurns"
  >,
  string,
][] = [
  ["sheltered", "Sheltered"],
  ["exposure", "Exposure"],
  ["queueTurns", "Queue turns"],
];
const strength = (q: number) =>
  q >= 0.75 ? palette.heavy : q >= 0.4 ? palette.light : palette.quiet;
function Parcels({ city }: { city: number }) {
  return (
    <g>
      {nodes
        .filter((n) => n % 12 !== 11 && n < 84 && !(n >= 36 && n < 48))
        .map((n) => {
          const block = n - Math.floor(n / 12),
            w = x(n + 1) - x(n) - 15,
            h = y(n + 12) - y(n) - 15;
          const kind = landmark(city, block),
            green = parks.includes(block) || wooded(city, block);
          const units = kind ? 1 : 2 + (n % 2),
            rows = kind ? 1 : 2;
          const base = green
            ? "#183d37"
            : terrain(city, n) > 0.64
              ? "#263a48"
              : "#1c2e3b";
          return (
            <g key={n} transform={`translate(${x(n) + 7.5},${y(n) + 7.5})`}>
              <rect width={w} height={h} fill={base} rx={4} />
              {green
                ? Array.from({ length: 14 }, (_, i) => (
                    <circle
                      key={i}
                      cx={4 + (((i * 19 + n) % 31) / 31) * (w - 8)}
                      cy={4 + (((i * 7 + n) % 23) / 23) * (h - 8)}
                      r={2 + (i % 3)}
                      fill={i % 2 ? "#235747" : "#296052"}
                    />
                  ))
                : Array.from({ length: units * rows }, (_, i) => {
                    const dx = w / units,
                      dy = h / rows,
                      px = (i % units) * dx + 2,
                      py = Math.floor(i / units) * dy + 2;
                    return (
                      <g key={i}>
                        <rect
                          x={px}
                          y={py}
                          width={dx - 4}
                          height={dy - 4}
                          rx="1.8"
                          fill={
                            kind
                              ? "#364b60"
                              : (n + i) % 3
                                ? "#2b4050"
                                : "#314856"
                          }
                        />
                        <path
                          d={`M${px + 2} ${py + 2}h${dx - 9}`}
                          stroke="#485d6d"
                          strokeWidth="1.4"
                        />
                      </g>
                    );
                  })}
              {kind && (
                <text
                  x={w / 2}
                  y={h / 2 + 4}
                  textAnchor="middle"
                  fill={kind === "Hospital" ? "#ffb7a9" : "#abbfcf"}
                  fontSize={kind === "Hospital" ? 20 : 10}
                  fontWeight="700"
                >
                  {kind === "Hospital"
                    ? "+"
                    : kind === "Industry"
                      ? "IND"
                      : "SCH"}
                </text>
              )}
            </g>
          );
        })}
    </g>
  );
}

function Atlas({
  f,
  city,
  edge,
  choose,
  plan,
}: {
  f: Frame;
  city: number;
  edge: number;
  choose: (e: number) => void;
  plan: Plan;
}) {
  const [layer, view] = useState<Layer>("Streets"),
    [zoom, scale] = useState(1),
    [hover, over] = useState(-1);
  const parcels = useMemo(() => <Parcels city={city} />, [city]);
  const roads = new Map(f.roads.map((r) => [r.id, r]));
  const edits = new Set(plan.network?.map((e) => e.edge));
  const [cx, cy] = center(corridors[edge]);
  const w = 885 / zoom,
    h = 538 / zoom;
  const left = Math.max(0, Math.min(885 - w, cx - w / 2)),
    top = Math.max(0, Math.min(538 - h, cy - h / 2));
  const legend =
    layer === "Streets"
      ? [
          [palette.base, "Original"],
          [palette.custom, "Edited"],
          [palette.extra, "Proposed"],
        ]
      : [
          [palette.quiet, "Under 40%"],
          [palette.light, "40–74%"],
          [palette.heavy, "75% or more"],
        ];
  return (
    <>
      <div className="atlasHead">
        <h2>
          <MapIcon />
          Street map
        </h2>
        <div className="atlasLayers">
          {layers.map((l) => (
            <button key={l} aria-pressed={layer === l} onClick={() => view(l)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className="atlasSheet">
        <svg
          className="atlasMap"
          viewBox={[left, top, w, h].join(" ")}
          role="group"
          aria-label="Synthetic street network. Select a segment or use the segment list."
        >
          <defs>
            <pattern
              id="waves13"
              width="112"
              height="15"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M0 6q17 -6 30 0t35 0m15 0q10 4 26 0"
                stroke="#49a0c0"
                strokeWidth="1.4"
                opacity=".35"
                fill="none"
              />
            </pattern>
          </defs>
          <rect width="885" height="538" fill="#101f2a" />
          <rect y="240" width="885" height="58" fill="#114b70" />
          <rect y="240" width="885" height="58" fill="url(#waves13)" />
          <path d="M0 241H885M0 297H885" stroke="#387d96" strokeWidth="3" />
          {parcels}
          {layer === "Risk" &&
            nodes.map((n) => (
              <circle
                key={n}
                cx={x(n)}
                cy={y(n)}
                r={15 + 28 * f.risk[n]}
                fill="#ff744f"
                opacity={0.42 * f.risk[n]}
              />
            ))}
          {corridors.map(([a, b], id) => {
            const r = roads.get(id),
              chosen = id === edge,
              hot = id === hover,
              modified = edits.has(id),
              [u, v] = center([a, b]);
            const value = r
              ? layer === "Flow"
                ? r.flow / Math.max(1, r.limit)
                : Math.max(f.risk[a], f.risk[b])
              : 0;
            const color = !r
              ? palette.extra
              : !r.limit
                ? palette.shut
                : layer !== "Streets"
                  ? strength(value)
                  : modified
                    ? palette.custom
                    : palette.base;
            const d = `M${x(a)} ${y(a)}L${x(b)} ${y(b)}`;
            const width = !r
              ? 2.5
              : !r.limit
                ? 3
                : layer === "Flow"
                  ? 3 + 6 * value
                  : Math.min(8, 2 + capacity(plan, id) / 7);
            return (
              <g
                key={id}
                className="atlasEdge"
                data-edge={id}
                onMouseEnter={() => over(id)}
                onMouseLeave={() => over(-1)}
                onClick={() => choose(id)}
              >
                <title>
                  {street(id)} ·{" "}
                  {!r
                    ? "Build crossing"
                    : r.reason || r.flow + " of " + r.limit + " crossings"}
                </title>
                {(chosen || hot) && (
                  <path
                    d={d}
                    stroke={chosen ? "#fff0ad" : "#d1e6f3"}
                    strokeWidth={width + 9}
                    opacity=".63"
                    strokeLinecap="round"
                  />
                )}
                <path
                  d={d}
                  stroke={r ? "#101b26" : "#143c54"}
                  strokeWidth={width + 3}
                />
                <path
                  d={d}
                  stroke={color}
                  strokeLinecap="round"
                  strokeWidth={width}
                  strokeDasharray={!r ? "4 6" : !r.limit ? "4 4" : undefined}
                />
                {r && r.limit > 0 && roadType[id] !== "Local" && (
                  <path
                    d={d}
                    stroke="#0e222f"
                    strokeWidth="1.3"
                    strokeDasharray="5 4"
                  />
                )}
                {(!r || !r.limit) && (
                  <g transform={`translate(${u},${v}) rotate(${r ? 45 : 0})`}>
                    <circle
                      r={r ? 7 : 10}
                      stroke={color}
                      strokeWidth="1.7"
                      fill="#102333"
                    />
                    <path d="M-4 0H4M0 -4V4" stroke={color} strokeWidth={2} />
                  </g>
                )}
                <path d={d} stroke="transparent" strokeWidth={19} />
              </g>
            );
          })}
          <g pointerEvents="none">
            {nodes.map((n) => (
              <circle
                key={n}
                r="3.5"
                fill="#ccd9de"
                stroke="#1b2c36"
                cx={x(n)}
                cy={y(n)}
              />
            ))}
            {sites.map((s, i) => (
              <g key={s} transform={`translate(${x(s)},${y(s)})`}>
                <rect
                  x="-14"
                  y="-14"
                  width="28"
                  height="28"
                  rx="7"
                  fill="#75f0cd"
                  stroke="#123d38"
                  strokeWidth={3}
                />
                <text
                  y={5}
                  textAnchor="middle"
                  fill="#0a362e"
                  fontWeight="800"
                  fontSize="15"
                >
                  {"ABCD"[i]}
                </text>
              </g>
            ))}
            {corridors[edge].map((n) => (
              <g key={n} transform={`translate(${x(n)},${y(n)})`}>
                <circle r="8" fill="#fff0ad" stroke="#2d2a22" strokeWidth={3} />
                <g
                  transform={`translate(${n % 12 === 11 ? -30 : 30},${n >= 84 ? -17 : 17})`}
                >
                  <rect
                    x="-20"
                    y="-10"
                    width="40"
                    height="20"
                    rx="5"
                    fill="#ffecab"
                  />
                  <text
                    y={4.5}
                    fontSize="13"
                    textAnchor="middle"
                    fontWeight="750"
                    fill="#282320"
                  >
                    J{n + 1}
                  </text>
                </g>
              </g>
            ))}
          </g>
        </svg>
        <div className="atlasTools">
          {[
            ["Zoom in", Plus, Math.min(2.5, zoom + 0.5)],
            ["Zoom out", Minus, Math.max(1, zoom - 0.5)],
            ["Fit network", Focus, 1],
          ].map(([name, Icon, z]: any) => (
            <button
              key={name}
              title={name}
              aria-label={name}
              onClick={() => scale(z)}
              disabled={zoom === z}
            >
              <Icon />
            </button>
          ))}
        </div>
      </div>
      <div className="atlasLegend">
        {[...legend, [palette.shut, "Closed"]].map(([color, label]) => (
          <span key={label}>
            <i style={{ background: color }} />
            {label}
          </span>
        ))}
        <span className="atlasHint">
          {layer === "Flow"
            ? "Used walking slots"
            : layer === "Risk"
              ? "Peak endpoint risk"
              : hover >= 0
                ? street(hover)
                : "Select a road or + to edit"}
        </span>
      </div>
    </>
  );
}

function Trials({
  cfg,
  plan,
  policy,
  run,
  select,
  build,
}: {
  cfg: Settings;
  plan: Plan;
  policy: Policy;
  run: Run;
  select: (n: number) => void;
  build: (n: number) => void;
}) {
  const count = candidates.filter((i) => !capacity(plan, i)).length;
  const [busy, start] = useState(false),
    [rows, set] = useState<CrossingTrial[]>([]),
    [goal, sort] = useState<"sheltered" | "exposure" | "queueTurns">(
      "sheltered",
    );
  const base = summary(run);
  useEffect(() => {
    if (!busy) return;
    const it = bridgeTrials(cfg, policy, plan);
    let timer = 0;
    function advance() {
      const item = it.next();
      if (item.done) {
        start(false);
        return;
      }
      set((prev) => prev.concat(item.value));
      timer = window.setTimeout(advance, 12);
    }
    timer = window.setTimeout(advance, 12);
    return () => clearTimeout(timer);
  }, [busy, cfg, policy, plan]);
  const ranked = [...rows].sort(
    (a, b) =>
      (goal === "sheltered" ? -1 : 1) * (a[goal] - b[goal]) || a.edge - b.edge,
  );
  return (
    <section className="bridgeStudy">
      <div className="bridgeIntro">
        <div>
          <h2>
            <FlaskConical />
            Bridge comparison
          </h2>
          <p>
            Test each available crossing separately with 24 slots. Each trial
            keeps your current network, response plan and seed {cfg.seed}.
          </p>
        </div>
        {rows.length === count && count > 0 && !busy ? (
          <label>
            Rank by
            <select
              aria-label="Rank bridges by"
              value={goal}
              onChange={(e) => sort(e.target.value as typeof goal)}
            >
              {summaries.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <button
            disabled={!count}
            onClick={() => {
              set([]);
              start(!busy);
            }}
          >
            <ChartNoAxesCombined />
            {busy
              ? "Cancel comparison"
              : count
                ? "Compare " + count + " crossings"
                : "All crossings built"}
          </button>
        )}
      </div>
      {busy ? (
        <div role="status">
          Simulating {rows.length} of {count} crossings…
        </div>
      ) : (
        !!rows.length && (
          <div className="atlasTable">
            <table>
              <thead>
                <tr>
                  <th>Location</th>
                  <th>On foot</th>
                  {summaries.map(([k, label]) => (
                    <th key={k}>{label}</th>
                  ))}
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th>Current network</th>
                  <td>—</td>
                  {summaries.map(([key]) => (
                    <td key={key}>{fmt(base[key])}</td>
                  ))}
                  <td />
                </tr>
                {ranked.map((r) => (
                  <tr key={r.edge}>
                    <td>
                      <button onClick={() => select(r.edge)}>
                        {street(r.edge)}
                      </button>
                    </td>
                    <td>{r.crossings}</td>
                    {summaries.map(([key]) => (
                      <td key={key}>
                        {fmt(r[key])}{" "}
                        <small
                          className={
                            r[key] === base[key]
                              ? ""
                              : (
                                    key === "sheltered"
                                      ? r[key] > base[key]
                                      : r[key] < base[key]
                                  )
                                ? "pos"
                                : "neg"
                          }
                        >
                          {signed(r[key] - base[key])}
                        </small>
                      </td>
                    ))}
                    <td>
                      <button
                        aria-label={"Build " + street(r.edge)}
                        onClick={() => build(r.edge)}
                      >
                        Build
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </section>
  );
}

export function NetworkEditor({
  cfg,
  plan,
  run,
  policy,
  t,
  seek,
  update,
  inspect,
}: Props) {
  const [edge, pick] = useState(169),
    [limit, adjust] = useState(capacity(plan, 169) || 24);
  const [past, save] = useState<Plan[]>([]),
    [future, redo] = useState<Plan[]>([]);
  const [status, say] = useState(""),
    [failed, flag] = useState(false);
  const file = useRef<HTMLInputElement>(null),
    map = useRef<HTMLElement>(null);
  const f = run.frames[t],
    network = plan.network ?? [];
  const road = f.roads.find((r) => r.id === edge),
    [a, b] = corridors[edge],
    base = stockCapacity(edge),
    now = capacity(plan, edge),
    added = edge >= links.length;
  const original = useMemo(() => originalNetwork(plan), [plan]);
  const refKey = JSON.stringify(original);
  const before = useMemo(
      () => summary(simulate(cfg, policy, undefined, original)),
      [cfg, policy, refKey],
    ),
    after = summary(run);
  const current = access(f, cfg),
    invalid = restriction(cfg.city, a, b);
  const changes = JSON.stringify([cfg, policy, plan]);
  const traffic = run.frames.map(
    (frame) => frame.roads.find((r) => r.id === edge)?.flow ?? 0,
  );
  function select(n: number, p = plan) {
    pick(n);
    adjust(capacity(p, n) || stockCapacity(n) || 24);
    say("");
    flag(false);
  }
  function commit(next: Plan, n = edge, message = "Network updated") {
    if (
      JSON.stringify(next.network ?? []) === JSON.stringify(plan.network ?? [])
    ) {
      say("This network is already active.");
      flag(false);
      return;
    }
    save([...past.slice(-39), plan]);
    redo([]);
    select(n, next);
    update(next);
    say(message + " · replay recalculated");
  }
  function handle(error: unknown) {
    flag(true);
    say(error instanceof Error ? error.message : "Check the selected network.");
  }
  function edit(n: number, value: number) {
    try {
      commit(
        design(plan, n, value),
        n,
        street(n) +
          (value
            ? " · " + value + " slots"
            : n >= links.length
              ? " removed"
              : " closed"),
      );
    } catch (e) {
      handle(e);
    }
  }
  function jump(n: number) {
    select(n);
    map.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function travel(undo: boolean) {
    const list = undo ? past : future,
      next = list.at(-1);
    if (!next) return;
    save(undo ? past.slice(0, -1) : past.concat(plan));
    redo(undo ? future.concat(plan) : future.slice(0, -1));
    select(edge, next);
    update(next);
    say(undo ? "Network edit undone" : "Network edit restored");
  }
  return (
    <div className="net13">
      <div className="atlasBar">
        <div className="atlasCount">
          <span>
            <b>{current.open}</b> open roads
          </span>
          <span>
            <b>{f.grid.spans.length}</b> bridges
          </span>
          <span>
            <b>{current.connected.size}/96</b> connected
          </span>
        </div>
        <div className="atlasFiles">
          <button
            title="Undo edit"
            aria-label="Undo network edit"
            disabled={!past.length}
            onClick={() => travel(true)}
          >
            <Undo2 />
          </button>
          <button
            title="Redo edit"
            aria-label="Redo network edit"
            disabled={!future.length}
            onClick={() => travel(false)}
          >
            <Redo2 />
          </button>
          <button onClick={() => file.current?.click()}>
            <Upload />
            Import
          </button>
          <input
            ref={file}
            aria-label="GeoJSON file"
            hidden
            type="file"
            accept=".json,.geojson,application/geo+json"
            onChange={async (e) => {
              const selected = e.target.files?.[0];
              e.target.value = "";
              if (!selected) return;
              try {
                if (selected.size > 262144)
                  throw Error("Choose a network under 256 KiB.");
                const next = importNetwork(
                  await selected.text(),
                  cfg.city,
                  plan,
                );
                commit(
                  next,
                  next.network?.[0]?.edge ?? 169,
                  "Imported network",
                );
              } catch (err) {
                handle(err);
              }
            }}
          />
          <button
            onClick={() =>
              download(
                "Relay-v13-streets.geojson",
                "application/geo+json",
                geoJSON(plan, cfg.city),
              )
            }
          >
            <Download />
            GeoJSON
          </button>
        </div>
      </div>
      <div className="atlasGrid">
        <section className="atlasCanvas" ref={map}>
          <Atlas
            f={f}
            city={cfg.city}
            edge={edge}
            choose={select}
            plan={plan}
          />
          <div className="atlasTime">
            <b>{tick(t)}</b>
            <input
              aria-label="Network turn"
              type="range"
              min="0"
              max={turns}
              value={t}
              onChange={(e) => seek(+e.target.value)}
            />
            <span>T30</span>
          </div>
          {current.isolated.length > 0 && (
            <div className="atlasWarning">
              <CircleAlert />
              {current.isolated.length} junction
              {current.isolated.length > 1 ? "s" : ""} without a street route to
              a safe site ·{" "}
              {current.isolated
                .slice(0, 5)
                .map((n) => "J" + (n + 1))
                .join(", ")}
              {current.isolated.length > 5 ? "…" : ""}
            </div>
          )}
        </section>
        <div className="atlasAside">
          <section className="atlasEdit">
            <div className="atlasHead">
              <h2>
                <Construction />
                Road editor
              </h2>
              <span className="atlasTag">
                {!road ? "Proposed bridge" : roadType[edge]}
              </span>
            </div>
            <select
              aria-label="Edit segment"
              value={edge}
              onChange={(e) => select(+e.target.value)}
            >
              {corridors.map((_, i) => (
                <option key={i} value={i}>
                  {street(i)} ·{" "}
                  {i >= links.length && !capacity(plan, i)
                    ? "Proposed"
                    : roadType[i]}
                </option>
              ))}
            </select>
            <div className="atlasRange">
              <label htmlFor="slots13">Base capacity</label>
              <b>{limit} slots / turn</b>
            </div>
            <input
              id="slots13"
              type="range"
              min={6}
              max={48}
              value={limit}
              onChange={(e) => adjust(+e.target.value)}
            />
            <p>
              {invalid
                ? invalid + " blocks this segment in this city."
                : !road
                  ? "Connect both banks for the full replay. Flooding and shaking can damage this bridge."
                  : "Base slots apply from T00. Weather, traffic, hazards and crews affect the available slots."}
            </p>
            <div className="atlasCommit">
              <button
                className="mint7"
                disabled={!!invalid || now === limit}
                onClick={() => edit(edge, limit)}
              >
                {!road ? <Plus /> : <Check />}
                {!road ? "Build bridge" : !now ? "Reopen road" : "Set capacity"}
              </button>
              {now > 0 && !added && !invalid && (
                <button onClick={() => edit(edge, 0)}>Close road</button>
              )}
              {now !== base && (
                <button onClick={() => edit(edge, base)}>
                  {added ? "Remove bridge" : "Restore"}
                </button>
              )}
            </div>
            <div className="atlasRead">
              <span>
                {tick(t)} · {road?.reason || (!road ? "Unbuilt" : "On foot")}
              </span>
              <b>
                {road
                  ? road.flow + " / " + road.limit + " slots"
                  : "No crossing"}
              </b>
            </div>
            {road && (
              <>
                <div
                  className="atlasPlot"
                  role="img"
                  aria-label={
                    "Walking crossings over time. Total " +
                    traffic.reduce((a, b) => a + b, 0)
                  }
                >
                  {traffic.map((v, i) => (
                    <i
                      key={i}
                      title={tick(i) + " · " + v}
                      style={{
                        height:
                          Math.max(5, (100 * v) / Math.max(...traffic, 1)) +
                          "%",
                        background: i === t ? "#ffe49b" : undefined,
                      }}
                    />
                  ))}
                </div>
                <button className="atlasInspect" onClick={() => inspect(edge)}>
                  <Route />
                  Open in Road plan
                </button>
              </>
            )}
            {status && (
              <div role="status" className={failed ? "neg" : "pos"}>
                {status}
              </div>
            )}
          </section>
          <section className="atlasResult">
            <h2>
              <ChartNoAxesCombined />
              Impact at T30
            </h2>
            <div className="atlasKpis">
              <span>Outcome</span>
              <span>Original</span>
              <span>Edited</span>
              <span>Change</span>
              {summaries.map(([k, label]) => {
                const delta = after[k] - before[k],
                  good = k === "sheltered" ? delta > 0 : delta < 0;
                return (
                  <div key={k}>
                    <span>{label}</span>
                    <span>{fmt(before[k])}</span>
                    <b>{fmt(after[k])}</b>
                    <b className={!delta ? "" : good ? "pos" : "neg"}>
                      {signed(delta)}
                    </b>
                  </div>
                );
              })}
            </div>
            <p>
              Same population and response plan. The original omits custom roads
              and any closures on new bridges.
            </p>
          </section>
        </div>
      </div>
      {network.length > 0 && (
        <section className="atlasHistory">
          <div className="atlasHead">
            <h2>
              <MoveHorizontal />
              Network edits · {network.length}
            </h2>
            <button
              onClick={() => {
                try {
                  commit(
                    replaceNetwork(plan, []),
                    edge,
                    "Restored original roads",
                  );
                } catch (err) {
                  handle(err);
                }
              }}
            >
              <RotateCcw />
              Restore network
            </button>
          </div>
          <div className="atlasChips">
            {network.map((e) => (
              <button key={e.edge} onClick={() => jump(e.edge)}>
                {street(e.edge)} ·{" "}
                {e.capacity ? e.capacity + " slots" : "Closed"}
              </button>
            ))}
          </div>
        </section>
      )}
      <Trials
        key={changes}
        {...{ cfg, plan, policy, run }}
        select={jump}
        build={(n) => {
          edit(n, 24);
          map.current?.scrollIntoView({ block: "start", behavior: "smooth" });
        }}
      />
      <p className="atlasFoot">
        Connected junctions have a road path to a site below the hazard
        threshold with no scheduled halt. Bed availability is measured
        separately. GeoJSON transfers only street layout and capacities on this
        synthetic grid. Use Export to save a complete replay.
      </p>
    </div>
  );
}
