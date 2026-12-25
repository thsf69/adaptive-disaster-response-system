import { useState, useMemo, useEffect } from "react";
import {
  BrainCircuit,
  Route,
  Download,
  ChartSpline,
  Network,
  MapPin,
  FlaskConical,
  RadioTower,
  Play,
  Check,
  Flag,
  Clock3,
  ScanLine,
  UsersRound,
} from "lucide-react";
import Planner from "./command.worker?worker&inline";
import {
  type Benchmark,
  type Trial,
  type Goal,
  measures,
  goals,
  higher,
  compare,
  compareTeams,
  pairCount,
  predictRoads,
  trialCsv,
  verify,
} from "./intelligence.ts";
import {
  type Settings,
  type Run,
  type Policy,
  type Plan,
  policies,
  sites,
  nodes,
  xOf,
  zOf,
  turns,
} from "./model.ts";
import { unaided, overload } from "./crews.ts";
import { dispatchNames } from "./config";
import { street } from "./planning";
import { tick } from "./command";
import { download } from "./report";

type Props = {
  cfg: Settings;
  policy: Policy;
  run: Run;
  plan: Plan;
  t: number;
  seek: (t: number) => void;
  replay: (p: Policy, d: number) => void;
  inspect: (id: number) => void;
};
const fmt = (v: number) =>
  v.toLocaleString("en-US", { maximumFractionDigits: 1 });
const change = (v: number) => (v > 0 ? "+" : "") + fmt(v);
const probability = (v: number) =>
  Math.min(99.9, Math.max(0.1, v * 100)).toFixed(1) + "%";
const location = (n: number) => [42 + xOf(n) * 58, 33 + zOf(n) * 45];
const heat = (v: number) =>
  v >= 0.75
    ? "#ff8b73"
    : v >= 0.5
      ? "#ffcb70"
      : v >= 0.3
        ? "#7bcbff"
        : "#496175";
const titles: Record<Goal, string> = {
  sheltered: "Most sheltered",
  queueTurns: "Fewest queue turns",
  exposure: "Lowest exposure",
  slowSheltered: "Most slower walkers sheltered",
  bonus: "Most extra crossings",
};

function Evidence({
  run,
  t,
  seek,
}: {
  run: Run;
  t: number;
  seek: Props["seek"];
}) {
  const audit = useMemo(() => verify(run), [run]);
  const max = Math.max(
    4,
    ...audit.series.flatMap((s) => [s.expected, s.observed]),
  );
  const x = (n: number) => 22 + ((n - 1) * 610) / 28,
    y = (n: number) => 146 - (123 * n) / max;
  const path = (k: "expected" | "observed") =>
    audit.series.map((s) => x(s.t) + "," + y(s[k])).join(" ");
  return (
    <section className="quality14">
      <div className="title14">
        <h2>
          <ChartSpline />
          Forecast accuracy
        </h2>
        <span>Full replay · T01–T29</span>
      </div>
      <p>
        Each forecast counts roads expected to exceed their walking capacity on
        the next turn. Select a point to review that forecast.
      </p>
      <div className="chartKeys14">
        <span>
          <i />
          Expected
        </span>
        <span>
          <i />
          Observed
        </span>
      </div>
      <svg
        className="chart14"
        viewBox="0 0 655 174"
        role="img"
        aria-label="Next-turn overload predictions and observed counts over the replay"
      >
        <defs>
          <linearGradient id="forecast14" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#4de8c7" stopOpacity=".21" />
            <stop offset="100%" stopColor="#4de8c7" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((d) => (
          <g key={d}>
            <path
              d={`M22 ${y(max * d)} H632`}
              stroke="#30404f"
              strokeDasharray="4 4"
            />
            <text x="0" y={y(max * d) - 4}>
              {Math.round(max * d)}
            </text>
          </g>
        ))}
        <polygon
          points={"22,146 " + path("expected") + " 632,146"}
          fill="url(#forecast14)"
        />
        <polyline
          fill="none"
          stroke="#63e3c7"
          strokeWidth="2.8"
          points={path("expected")}
        />
        <polyline
          fill="none"
          stroke="#ffcb70"
          strokeWidth="2.5"
          strokeDasharray="6 4"
          points={path("observed")}
        />
        {audit.series.map((s, i) => (
          <g key={i}>
            {i % 7 === 0 && (
              <text x={x(s.t)} y="168" textAnchor="middle">
                {tick(s.t)}
              </text>
            )}
            {i === t && (
              <>
                <path d={`M${x(s.t)} 9V146`} stroke="#f4fbff" />
                <circle r="4" cx={x(s.t)} cy={y(s.expected)} fill="#63e3c7" />
                <circle r="4" cx={x(s.t)} cy={y(s.observed)} fill="#ffcb70" />
              </>
            )}
            <rect
              x={x(s.t) - 10}
              width="21"
              height="151"
              fill="transparent"
              cursor="pointer"
              onClick={() => seek(i)}
            >
              <title>
                {tick(s.t)} · {fmt(s.expected)} expected · {s.observed} observed
              </title>
            </rect>
          </g>
        ))}
      </svg>
      <div className="score14">
        <div>
          <small>Model Brier score</small>
          <strong>{audit.brier?.toFixed(4) ?? "—"}</strong>
        </div>
        <div>
          <small>Persistence</small>
          <strong>{audit.persistence?.toFixed(4) ?? "—"}</strong>
        </div>
        <div>
          <small>Correct alerts</small>
          <strong>
            {audit.alerts ? audit.correct + " / " + audit.alerts : "—"}
          </strong>
        </div>
      </div>
      <p>
        Lower Brier scores mean smaller probability errors. Persistence repeats
        the current overload state. Alerts start at 50%. This run contains{" "}
        {fmt(audit.events)} overloads in {fmt(audit.total)} forecasts on open
        roads.
      </p>
    </section>
  );
}

function Pressure({ run, t, cfg, seek, inspect, policy }: Props) {
  const f = run.frames[t],
    valid = t < turns - 1;
  const signals = useMemo(
    () => predictRoads(f, run.frames[t - 1]),
    [f, run, t],
  );
  const lookup = new Map(signals.map((s) => [s.k, s]));
  const [focus, set] = useState<number | null>(null),
    [reveal, show] = useState(false);
  const current =
    (focus === null ? undefined : lookup.get(focus)) ?? signals[0];
  const next = valid && current ? run.frames[t + 1].roads[current.k] : null;
  const spots = signals.slice(0, 5);
  const selected = focus !== null && lookup.has(focus);
  const assigned = f.vehicles.findIndex((c) => c.job === current?.k);
  return (
    <>
      <div className="labSub14">
        <h2>
          <RadioTower />
          Next-turn road demand
        </h2>
        <span>
          {policy} · {dispatchNames[cfg.dispatch]} · Seed {cfg.seed}
        </span>
      </div>
      <div className="two14">
        <section className="predict14">
          <div className="title14">
            <h2>
              <Network />
              Overload probability
            </h2>
            <span>
              {valid ? tick(t) + " to " + tick(t + 1) : "End of replay"}
            </span>
          </div>
          <svg
            className="pressureMap14"
            viewBox="0 0 740 389"
            role="group"
            aria-label="Probability of demand exceeding road capacity"
          >
            <defs>
              <pattern
                id="blocks14"
                width="15"
                height="13"
                patternUnits="userSpaceOnUse"
              >
                <rect width="12" height="10" rx="1.7" fill="#1b2c3b" />
              </pattern>
              <pattern
                id="waves14"
                width="60"
                height="9"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M0 5q10 -4 20 0t20 0"
                  stroke="#3082ae"
                  opacity=".5"
                  fill="none"
                />
              </pattern>
            </defs>
            <rect width="740" height="389" fill="url(#blocks14)" />
            <rect y="176" width="740" height="34" fill="#123f60" />
            <rect y="176" width="740" height="34" fill="url(#waves14)" />
            {f.grid.pairs.map(([a, b], k) => {
              const [x, y] = location(a),
                [u, v] = location(b),
                s = lookup.get(k),
                active = s && s === current,
                d = `M${x} ${y}L${u} ${v}`;
              const color = s
                ? heat(s.probability)
                : f.roads[k].limit
                  ? "#475766"
                  : "#937893";
              return (
                <g
                  key={k}
                  onClick={() => s && set(k)}
                  style={{ cursor: s ? "pointer" : "default" }}
                >
                  <title>
                    {street(f.roads[k].id)} ·{" "}
                    {s
                      ? probability(s.probability)
                      : f.roads[k].reason || "No forecast"}
                  </title>
                  {active && (
                    <path
                      d={d}
                      stroke="#e9fcff"
                      strokeWidth="13"
                      strokeLinecap="round"
                    />
                  )}
                  <path d={d} stroke="#10202b" strokeWidth={s ? 10 : 6} />
                  <path
                    d={d}
                    stroke={color}
                    strokeWidth={s ? 3 + s.probability * 5 : 3}
                    strokeLinecap="round"
                    strokeDasharray={f.roads[k].limit ? undefined : "4 5"}
                  />
                  <path d={d} stroke="transparent" strokeWidth="18" />
                </g>
              );
            })}
            <g pointerEvents="none">
              {nodes.map((n) => (
                <circle
                  key={n}
                  r="3.5"
                  cx={location(n)[0]}
                  cy={location(n)[1]}
                  fill="#9db3c4"
                  stroke="#142531"
                />
              ))}
              {sites.map((n, i) => (
                <g key={n} transform={"translate(" + location(n) + ")"}>
                  <rect
                    x="-13"
                    y="-13"
                    width="26"
                    height="26"
                    rx="6"
                    fill="#9be9d7"
                    stroke="#12242e"
                    strokeWidth="2"
                  />
                  <text
                    y="5"
                    textAnchor="middle"
                    fontSize="15"
                    fontWeight="800"
                    fill="#0b2926"
                  >
                    {"ABCD"[i]}
                  </text>
                </g>
              ))}
            </g>
            {spots.map((s, i) => {
              const [a, b] = f.grid.pairs[s.k].map(location);
              return (
                <g
                  key={s.k}
                  cursor="pointer"
                  transform={`translate(${(a[0] + b[0]) / 2} ${(a[1] + b[1]) / 2})`}
                  onClick={() => set(s.k)}
                >
                  <circle
                    r="12"
                    fill={s === current ? "#ffffff" : heat(s.probability)}
                    stroke="#0c1a22"
                    strokeWidth={2}
                  />
                  <text
                    y="4.8"
                    textAnchor="middle"
                    fontWeight="800"
                    fill="#101f2a"
                    fontSize={14}
                  >
                    {i + 1}
                  </text>
                </g>
              );
            })}
          </svg>
          <div className="key14">
            {[
              [0, "Under 30%"],
              [0.3, "30–49%"],
              [0.5, "50–74%"],
              [0.75, "75% and up"],
            ].map(([n, label]) => (
              <span key={label}>
                <i style={{ background: heat(+n) }} />
                {label}
              </span>
            ))}
            <span>Dashed · closed</span>
          </div>
          <div className="time14">
            <b>{tick(t)}</b>
            <input
              type="range"
              aria-label="Forecast turn"
              min="0"
              max={turns}
              value={t}
              onChange={(e) => {
                set(null);
                seek(+e.target.value);
              }}
            />
            <span>T30</span>
          </div>
        </section>
        <section className="roads14">
          <div className="title14">
            <h2>
              <ScanLine />
              Road watch
            </h2>
            <span>{signals.length} forecasts</span>
          </div>
          {!current ? (
            <div className="empty14">
              <p>
                {valid
                  ? "No open roads to score."
                  : "T29 is the last movement turn. Choose T28 or earlier for a next-turn forecast."}
              </p>
              <button onClick={() => seek(4)}>Return to T04</button>
            </div>
          ) : (
            <>
              <div className="spotList14">
                {spots.map((s, i) => (
                  <button
                    key={s.k}
                    aria-pressed={s === current}
                    onClick={() => set(s.k)}
                  >
                    <span>{i + 1}</span>
                    <b>{street(s.id)}</b>
                    <i>
                      <em
                        style={{
                          width: s.probability * 100 + "%",
                          background: heat(s.probability),
                        }}
                      />
                    </i>
                    <strong>{probability(s.probability)}</strong>
                  </button>
                ))}
              </div>
              <div className="selected14">
                <label>
                  Inspect road
                  <select
                    aria-label="Forecast road"
                    value={current.k}
                    onChange={(e) => set(+e.target.value)}
                  >
                    {f.roads.map(
                      (r, k) =>
                        lookup.has(k) && (
                          <option key={r.id} value={k}>
                            {street(r.id)} ·{" "}
                            {probability(lookup.get(k)!.probability)}
                          </option>
                        ),
                    )}
                  </select>
                </label>
                {selected && (
                  <button onClick={() => set(null)}>Top road</button>
                )}
              </div>
              <p>
                {tick(t)} · {current.requests} requests for {current.slots}{" "}
                unstaffed slots.{" "}
                {assigned < 0
                  ? "No crew assigned."
                  : "Crew " +
                    (assigned + 1) +
                    (current.staffed ? " adds 9 slots." : " is approaching.")}
              </p>
              {reveal && next && (
                <div className="actual14" role="status">
                  {tick(t + 1)} · {next.demand} requests for {unaided(next)}{" "}
                  unstaffed slots ·{" "}
                  {next.reason ||
                    (overload(next)
                      ? overload(next) + " over capacity"
                      : "Within capacity")}
                </div>
              )}
              <div className="roadButtons14">
                <button onClick={() => show(!reveal)}>
                  {reveal ? "Hide outcome" : "Reveal outcome"}
                </button>
                <button onClick={() => inspect(current.id)}>
                  <MapPin />
                  Road plan
                </button>
              </div>
            </>
          )}
        </section>
      </div>
      <div className="two14">
        <Evidence
          run={run}
          t={t}
          seek={(n) => {
            set(null);
            seek(n);
          }}
        />
        <section className="crew14">
          <div className="title14">
            <h2>
              <UsersRound />
              Road crews
            </h2>
            <span>
              {tick(t)} · {dispatchNames[cfg.dispatch]}
            </span>
          </div>
          {!f.vehicles.length && (
            <p>Enable road crews in Settings to test dispatch strategies.</p>
          )}
          {f.vehicles.map((c, i) => {
            const r = f.roads[c.job],
              s = lookup.get(c.job);
            return (
              <button
                key={i}
                aria-label={"Inspect crew " + (i + 1)}
                disabled={!s}
                onClick={() => {
                  set(c.job);
                  document
                    .querySelector(".labSub14")
                    ?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                <b>Crew {i + 1}</b>
                <span>
                  {r ? street(r.id) : "Standby"}
                  <small>
                    {r
                      ? c.node === c.to
                        ? "Staffing · +9 slots"
                        : "Moving to J" + (c.to + 1)
                      : "At J" + (c.node + 1)}
                  </small>
                </span>
                <strong>{s ? probability(s.probability) : "—"}</strong>
              </button>
            );
          })}
          <p>
            Probabilities describe walking demand above capacity before crew
            support. Each crew can add nine slots only at a road endpoint. Crew
            MAPPO can also travel toward a predicted bottleneck before it forms.
          </p>
        </section>
      </div>
    </>
  );
}

type Results = ReturnType<typeof compare>;
function Matrix({
  table,
  goal,
  selected,
  choose,
  replay,
  seed,
  exportRows,
}: {
  table: Results;
  goal: Goal;
  selected: number | null;
  choose: (n: number | null) => void;
  replay: Props["replay"];
  seed: number;
  exportRows: () => void;
}) {
  const { cells, active, best, worst, ties } = table;
  const row = selected === null ? best : cells[selected],
    count = row.rows.length;
  const span = worst.means[goal] - best.means[goal];
  return (
    <div className="two14">
      <section className="matrix14">
        <div className="title14">
          <h2>
            <FlaskConical />
            Routing and dispatch
          </h2>
          <button onClick={exportRows}>
            <Download />
            Trial CSV
          </button>
        </div>
        <p>
          {count === 1
            ? "Seed " + seed
            : "Means across " + count + " matched seeds"}{" "}
          · {measures[goal]} · {higher(goal) ? "Higher" : "Lower"} is better
        </p>
        <div className="heat14">
          <small>Routing</small>
          {dispatchNames.map((name) => (
            <small key={name}>{name}</small>
          ))}
          {policies.map((p, i) => (
            <div key={p}>
              <b>{p}</b>
              {dispatchNames.map((name, d) => {
                const cell = cells[i * dispatchNames.length + d],
                  v = cell.means[goal],
                  winner = v === best.means[goal];
                const intensity = span ? (v - best.means[goal]) / span : 0;
                return (
                  <button
                    key={name}
                    aria-label={p + " with " + name}
                    aria-pressed={cell.id === row.id}
                    onClick={() => choose(cell.id)}
                    style={{
                      background: `rgba(58,212,178,${0.045 + 0.29 * (1 - intensity)})`,
                    }}
                    title={
                      p +
                      " · " +
                      name +
                      (winner ? " · Top score" : "") +
                      (cell.id === active.id ? " · Current" : "")
                    }
                  >
                    {winner && <Flag />}
                    {fmt(v)}
                    {cell.id === active.id && <Check />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="matrixHint14">
          <span>
            <Flag />
            {ties > 1 ? ties + " tied" : "Best score"}
          </span>
          <span>
            <Check />
            Current
          </span>
          <span>Select a cell to see all outcomes.</span>
        </div>
      </section>
      <section className="delta14">
        <div className="title14">
          <span className="overline14">
            {row.means[goal] === best.means[goal]
              ? "Top result"
              : "Selected result"}
          </span>
          <span>
            {count === 1
              ? row.wins
                ? "1 win"
                : row.losses
                  ? "1 loss"
                  : "1 tie"
              : `Wins ${row.wins} · Ties ${count - row.wins - row.losses} · Losses ${row.losses}`}
          </span>
        </div>
        <h2>
          {row.policy} · {row.name}
        </h2>
        <p>
          Compared with {active.policy} · {active.name} on{" "}
          {count === 1 ? "one seed" : count + " seeds"}. Wins use{" "}
          {measures[goal].toLowerCase()}.
        </p>
        <div className="stats14">
          <span>Measure</span>
          <span>Current</span>
          <span>Selected</span>
          <span>Change</span>
          {goals.map((k) => {
            const delta = row.means[k] - active.means[k];
            return (
              <div key={k}>
                <span>{measures[k]}</span>
                <span>{fmt(active.means[k])}</span>
                <b>{fmt(row.means[k])}</b>
                <strong
                  className={
                    !delta ? "" : higher(k) === delta > 0 ? "good14" : "bad14"
                  }
                >
                  {change(delta)}
                </strong>
              </div>
            );
          })}
        </div>
        <button
          className="mint7"
          onClick={() => replay(row.policy, row.dispatch)}
        >
          <Play />
          Replay with seed {seed}
        </button>
        <p>
          Extra crossings count walkers who used slots added by road crews. The
          replay keeps your network, orders and closures.
        </p>
      </section>
    </div>
  );
}

export function Learning(props: Props) {
  const { cfg, policy, plan, replay } = props;
  const [count, size] = useState(1),
    [goal, objective] = useState<Goal>("queueTurns"),
    [selected, choose] = useState<number | null>(null);
  const [rows, record] = useState<Trial[]>([]),
    [busy, work] = useState(false),
    [problem, error] = useState("");
  const request = useMemo<Benchmark>(
    () => ({ kind: "crews", cfg, plan, count }),
    [cfg, plan, count],
  );
  const total = count * pairCount;
  const table = useMemo(
    () => (rows.length === total ? compare(request, rows, policy, goal) : null),
    [rows, total, request, goal, policy],
  );
  function reset() {
    work(false);
    record([]);
    choose(null);
    error("");
  }
  useEffect(() => {
    if (!busy) return;
    let stopped = false,
      worker: Worker | undefined,
      timer = 0;
    const batch: Trial[] = [];
    function collect(row: Trial) {
      if (stopped) return;
      batch.push(row);
      record(batch.slice());
      if (batch.length === total) work(false);
    }
    function local() {
      if (stopped) return;
      worker?.terminate();
      batch.length = 0;
      record([]);
      const it = compareTeams(request);
      function next() {
        if (stopped) return;
        try {
          const item = it.next();
          if (!item.done) {
            collect(item.value);
            if (batch.length < total) timer = window.setTimeout(next, 8);
          }
        } catch {
          work(false);
          record([]);
          error("Comparison interrupted. Try fewer residents or seeds.");
        }
      }
      timer = window.setTimeout(next, 10);
    }
    try {
      worker = new Planner();
      worker.onmessage = (e) => collect(e.data);
      worker.onerror = (e) => {
        e.preventDefault();
        local();
      };
      worker.postMessage(request);
    } catch {
      local();
    }
    return () => {
      stopped = true;
      worker?.terminate();
      clearTimeout(timer);
    };
  }, [busy, request, total]);
  return (
    <div className="lab14">
      <section className="compare14">
        <div className="intro14">
          <BrainCircuit />
          <div>
            <h2>Compare 15 combinations</h2>
            <p>5 routing methods · 3 crew policies</p>
          </div>
        </div>
        <label>
          Rank by
          <select
            aria-label="AI objective"
            value={goal}
            onChange={(e) => {
              choose(null);
              objective(e.target.value as Goal);
            }}
          >
            {goals.map((k) => (
              <option key={k} value={k}>
                {titles[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Matched seeds
          <select
            value={count}
            aria-label="AI seeds"
            disabled={busy}
            onChange={(e) => {
              reset();
              size(+e.target.value);
            }}
          >
            {[1, 3, 5, 10].map((n) => (
              <option key={n} value={n}>
                {n === 1
                  ? "Current · " + cfg.seed
                  : n + " seeds · " + cfg.seed + "–" + (cfg.seed + n - 1)}
              </option>
            ))}
          </select>
        </label>
        <button
          className={busy || table ? "" : "mint7"}
          disabled={!cfg.teams}
          onClick={() => {
            reset();
            if (!busy && !table) work(true);
          }}
        >
          {busy
            ? "Cancel comparison"
            : table
              ? "Clear results"
              : "Run " + total + " trials"}
        </button>
      </section>
      {(busy || problem || !cfg.teams) && (
        <div className="notice14" role="status">
          {busy ? (
            <>
              <Clock3 />
              Simulating {rows.length} of {total} trials{" "}
              <progress value={rows.length} max={total} />
            </>
          ) : (
            problem ||
            "Enable road crews in Settings to compare dispatch. Road forecasts remain available."
          )}
        </div>
      )}
      {table && (
        <Matrix
          {...{ table, selected, goal, choose, replay, seed: cfg.seed }}
          exportRows={() =>
            download(
              "Relay-v17-crew-trials.csv",
              "text/csv",
              trialCsv(request, rows),
            )
          }
        />
      )}
      <Pressure {...props} />
      <details>
        <summary>How the models work</summary>
        <p>
          Greedy dispatch starts with the biggest current shortfall. Q-learning
          chooses a rule for ranking available jobs. Crew MAPPO uses a policy
          shared across crews and trained with a centralized value model. Crews
          reserve distinct roads. They can travel to open roads with predicted
          overload probability of at least 30%, as well as roads already over
          capacity.
        </p>
        <p>
          Logistic regression estimates next-turn overload using recent
          requests, incoming route choices, capacity and risk. Estimates are
          made before staffing and scored against the next replay turn. The last
          forecast starts at T28. Estimated road counts sum the individual
          probabilities. Training, evaluation and replay populations are
          separate by default.
        </p>
        <p>
          Each comparison holds the city, fleet, hazards and plan fixed and
          varies the routing and crew policies on identical seeds. The lab
          reports the observed sample only. Changing the objective reranks the
          trials. All locations and results are synthetic.
        </p>
      </details>
    </div>
  );
}
