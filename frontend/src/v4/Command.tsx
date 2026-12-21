import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Download,
  Flag,
  RadioTower,
  Route,
  Sparkles,
  Timer,
  UsersRound,
  Zap,
} from "lucide-react";
import Planner from "./command.worker?worker&inline";
import {
  audit,
  briefing,
  goals,
  maximize,
  rank,
  tick,
  title,
  trials,
  type Option,
  type Request,
  type Result,
  type Sample,
} from "./command.ts";
import { criteria, type Criterion } from "./analysis";
import {
  sites,
  turns,
  xOf,
  zOf,
  type Plan,
  type Policy,
  type Run,
  type Settings,
} from "./model";
import { siteName } from "./planning";
import { studyVersion } from "./planning";
import { download } from "./report";
import "./command.css";

type Props = {
  cfg: Settings;
  policy: Policy;
  plan: Plan;
  t: number;
  run: Run;
  seek: (t: number) => void;
  apply: (o: Option) => void;
  inspect: (n: number) => void;
};
type Brief = ReturnType<typeof briefing>;
const pct = (n: number) => Math.round(100 * n) + "%";
const num = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 1 });
const signed = (n: number) => (n > 0 ? "+" : "") + num(n);
const objective = {
  sheltered: "Most sheltered",
  exposure: "Least exposure",
  queueTurns: "Fewest queue turns",
  slowSheltered: "Most slower residents sheltered",
};

const point = (n: number) => [41 + 55 * xOf(n), 28 + 45 * zOf(n)];

function Watch({
  brief,
  t,
  run,
  inspect,
  plan,
}: Pick<Props, "t" | "run" | "inspect" | "plan"> & { brief: Brief }) {
  const { horizon, cells, missions } = brief;
  const [focus, select] = useState<number | null>(null);
  const featured = [...cells].sort(
    (a, b) => b.outside * b.forecast - a.outside * a.forecast,
  )[0];
  const current = cells[focus ?? featured.node];
  const f = run.frames[t];
  const shade = (r: number) =>
    r >= 0.84 ? "#ff7878" : r >= 0.5 ? "#ffbf6a" : "#54dec2";
  return (
    <div className="panes12">
      <section className="watch12">
        <h2>
          <RadioTower /> {horizon ? "Risk forecast" : "Observed risk"}{" "}
          <small>
            {tick(t)}
            {horizon ? " → " + tick(t + horizon) : ""}
          </small>
        </h2>
        <div className="map12">
          <svg viewBox="0 0 705 380" aria-hidden="true">
            <defs>
              <pattern
                id="block12"
                width="16"
                height="16"
                patternUnits="userSpaceOnUse"
              >
                <rect
                  x="1"
                  y="1"
                  width="12"
                  height="11"
                  rx="2"
                  fill="#1c2c38"
                />
              </pattern>
            </defs>
            <rect width="705" height="380" fill="url(#block12)" />
            <path
              d="M-5 167 Q99 180 205 170 T430 170 T712 173 V208 Q584 195 460 205 T230 206 T-5 202Z"
              fill="#104267"
            />
            <path
              d="M-5 184 Q99 197 205 187 T430 187 T712 190"
              stroke="#3692bd"
              strokeDasharray="12 8"
              fill="none"
            />
            {f.grid.pairs.map(([a, b], i) => {
              const [x, y] = point(a),
                [u, v] = point(b);
              return (
                <line
                  key={i}
                  x1={x}
                  y1={y}
                  x2={u}
                  y2={v}
                  stroke={f.roads[i].limit ? "#536976" : "#fd8579"}
                  strokeDasharray={f.roads[i].limit ? "" : "6 4"}
                  strokeWidth="2.4"
                />
              );
            })}
            {cells.map((c) => {
              const [x, y] = point(c.node),
                color = shade(c.forecast),
                site = sites.indexOf(c.node),
                selected = current.node === c.node,
                target = missions.some((m) => m.target === c.node);
              return (
                <g key={c.node} transform={"translate(" + x + "," + y + ")"}>
                  <circle
                    r={Math.min(21, 6 + Math.sqrt(c.outside) * 2.1)}
                    fill={color}
                    opacity={c.outside ? 0.22 : 0.035}
                  />
                  {site >= 0 ? (
                    <>
                      <rect
                        x="-12"
                        y="-12"
                        width="24"
                        height="24"
                        rx="6"
                        fill="#cffbf2"
                      />
                      <text
                        y="5"
                        fill="#102e32"
                        fontSize="15"
                        textAnchor="middle"
                        fontWeight="700"
                      >
                        {"ABCD"[site]}
                      </text>
                    </>
                  ) : (
                    <circle
                      r={Math.min(11, 3 + Math.sqrt(c.outside))}
                      stroke={color}
                      fill={c.outside ? color : "#0b141f"}
                      strokeWidth="1.75"
                    />
                  )}
                  {(target || selected) && (
                    <circle
                      r={selected ? 17 : 14}
                      fill="none"
                      stroke={selected ? "white" : "#b2afff"}
                      strokeWidth="2.6"
                      strokeDasharray={selected ? "" : "4 3"}
                    />
                  )}
                </g>
              );
            })}
          </svg>
          {cells.map((c) => {
            const [x, y] = point(c.node);
            return (
              <button
                key={c.node}
                tabIndex={c.node === current.node ? 0 : -1}
                aria-label={
                  "Junction " + (c.node + 1) + ", risk " + pct(c.forecast)
                }
                title={"J" + (c.node + 1) + " · " + pct(c.forecast)}
                style={{ left: pctPrecise(x / 705), top: pctPrecise(y / 380) }}
                onClick={() => select(c.node)}
                onKeyDown={(e) => {
                  const dx = (
                    {
                      ArrowLeft: -1,
                      ArrowRight: 1,
                      ArrowUp: -12,
                      ArrowDown: 12,
                    } as Record<string, number>
                  )[e.key];
                  if (dx) {
                    e.preventDefault();
                    const n = c.node + dx;
                    if (
                      n < 0 ||
                      n >= 96 ||
                      (Math.abs(dx) === 1 &&
                        Math.floor(n / 12) !== Math.floor(c.node / 12))
                    )
                      return;
                    select(n);
                    (
                      e.currentTarget.parentElement!.querySelectorAll("button")[
                        n
                      ] as HTMLButtonElement
                    ).focus();
                  }
                }}
              />
            );
          })}
        </div>
        <div className="key12">
          <span>● Below 50%</span>
          <span>● 50–83%</span>
          <span>● 84%+</span>
          <span>◌ Dispatch target</span>
        </div>
        <div className="cell12">
          <b>J{current.node + 1}</b>
          <span>
            {num(current.outside)} on foot · {current.cutOff} cut off
          </span>
          <span>
            Risk {pct(current.risk)}
            {horizon ? " → " + pct(current.forecast) : ""}
          </span>
          <button onClick={() => inspect(current.node)}>
            Inspect <ArrowUpRight />
          </button>
        </div>
        <p>
          Dots grow with the current ground population. Dashed roads are closed
          now.{" "}
          {horizon
            ? "The learned forecast uses the last two hazard observations. It excludes smoke."
            : "Fewer than two turns remain. The planner uses current risk."}
        </p>
      </section>
      <section className="shortlist12">
        <h2>
          <Route />
          Dispatch shortlist <small>{missions.length} options</small>
        </h2>
        <p>
          Available units are matched to current demand and projected risk.
          Select a row to locate the target on the map.
        </p>
        {missions.map((m) => (
          <button
            key={m.order.role}
            onClick={() => select(m.target)}
            aria-pressed={current.node === m.target}
          >
            <span>
              <b>
                {m.order.role} {m.order.number} → J{m.order.node + 1}
              </b>
              <small>
                {m.order.role === "Engine"
                  ? "Fire at J" + (m.target + 1)
                  : m.need +
                    (m.order.role === "Helicopter"
                      ? " ready and cut off"
                      : m.order.role === "Ambulance"
                        ? " slower solo residents"
                        : " solo residents")}{" "}
                · {m.distance} {m.distance === 1 ? "step" : "steps"} away
              </small>
            </span>
            <strong>
              {pct(m.forecast)}
              <small>risk</small>
            </strong>
            <ChevronRight />
          </button>
        ))}
        {!missions.length && (
          <div className="quiet12">
            {t === turns
              ? "The replay is complete. Select an earlier turn."
              : "No eligible dispatch fits this window. Assigned vehicles and existing orders stay in place."}
          </div>
        )}
        <div className="note12">
          <UsersRound />
          <div>
            <b>
              {plan.team < 0
                ? "One intake team available"
                : siteName(plan.team) + " team retained"}
            </b>
            <p>
              {plan.team < 0
                ? "The search tests eligible sites with up to 12 extra admissions per turn."
                : "The existing team placement and start turn stay fixed."}
            </p>
          </div>
        </div>
        <details>
          <summary>How the search works</summary>
          <p>
            The planner scores eligible targets by forecast risk, current risk,
            demand and travel distance. It tests at most one order per vehicle
            type, a joint dispatch to distinct targets, and compatible intake
            placements. Orders last up to five turns. Simulated results
            determine the ranking. Other plans may perform better.
          </p>
        </details>
      </section>
    </div>
  );
}
const pctPrecise = (n: number) => n * 100 + "%";

function Gains({
  item,
  baseline,
  t,
}: {
  item: Result;
  baseline: Result;
  t: number;
}) {
  const values = item.series.map((n, i) => n - baseline.series[i]);
  const high = Math.max(1, ...values.map(Math.abs));
  const [hover, pointTo] = useState<number | null>(null);
  const at = hover ?? turns;
  return (
    <div className="gains12">
      <div>
        <b>Sheltered difference</b>
        <span>
          {tick(at)} · {signed(values[at])} residents
        </span>
      </div>
      <div className="bars12" onMouseLeave={() => pointTo(null)}>
        {values.map((v, i) => (
          <button
            key={i}
            aria-label={tick(i) + " sheltered difference " + signed(v)}
            onFocus={() => pointTo(i)}
            onBlur={() => pointTo(null)}
            onMouseEnter={() => pointTo(i)}
            onClick={() => pointTo(i)}
            className={i === t ? "start" : i === at ? "at" : ""}
          >
            <i
              style={{
                height: pctPrecise((Math.abs(v) / high) * 0.46),
                [v >= 0 ? "bottom" : "top"]: "50%",
                background: v < 0 ? "#ff9e80" : "#58e1c2",
              }}
            />
            {i % 5 === 0 && <small>{i}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}

function Findings({
  request,
  ranked,
  goal,
  t,
  apply,
  selected,
  pick,
}: {
  request: Request;
  ranked: Result[];
  goal: Criterion;
  t: number;
  apply: Props["apply"];
  selected: number | null;
  pick: (i: number) => void;
}) {
  const first = ranked[0],
    base = ranked.find((x) => !x.option.id)!,
    item = ranked.find((x) => x.option.id === selected) ?? first;
  const o = item.option,
    top = item === first,
    delta = (k: Criterion) => item.means[k] - base.means[k],
    count = request.count;
  const difference = delta(goal);
  const explain = !o.id
    ? top
      ? "No tested change improves this objective. Keep the current plan."
      : "This is the unchanged plan used as the reference for every trial."
    : difference === 0
      ? "This option ties the current plan on the selected objective."
      : num(Math.abs(difference)) +
        " " +
        (difference > 0 ? "more " : "fewer ") +
        {
          sheltered: "residents sheltered",
          exposure: "person-turns of exposure",
          queueTurns: "person-turns waiting",
          slowSheltered: "slower residents sheltered",
        }[goal] +
        " than the current plan" +
        (count > 1 ? " on average." : ".");
  function save() {
    download(
      "Relay-v15-command.json",
      "application/json",
      JSON.stringify(
        {
          version: studyVersion(o.plan, request.cfg),
          cfg: request.cfg,
          policy: request.policy,
          turn: t,
          plan: o.plan,
        },
        null,
        2,
      ),
    );
  }
  return (
    <div className="findings12">
      <section className="proposal12">
        <div className="tag12">
          <Sparkles />
          {top ? "Recommended" : "Selected"} · {objective[goal]}{" "}
          <span>
            {ranked.length} plans · {count} {count === 1 ? "seed" : "seeds"}
          </span>
        </div>
        <h2>{title(o)}</h2>
        <p>
          {explain}{" "}
          {o.id > 0 && count > 1 && (
            <>
              {item.wins} wins, {count - item.wins - item.losses} ties and{" "}
              {item.losses} losses across matched seeds.
            </>
          )}
        </p>
        <div className="numbers12">
          {goals.map((k) => {
            const d = delta(k);
            return (
              <div key={k}>
                <span>{criteria[k]}</span>
                <b>{num(item.means[k])}</b>
                <small
                  className={
                    Math.abs(d) < 0.00001
                      ? ""
                      : d > 0 === maximize(k)
                        ? "good"
                        : "bad"
                  }
                >
                  {signed(d)} vs current
                </small>
              </div>
            );
          })}
        </div>
        <div className="split12">
          <div>
            <b>Action schedule</b>
            {o.team >= 0 && (
              <p>
                {tick(t)}–T29 · Add the intake team at {siteName(o.team)}.
              </p>
            )}
            {o.missions.map((m) => (
              <p key={m.order.role}>
                {tick(m.order.from)}–{tick(m.order.until - 1)} · {m.order.role}{" "}
                {m.order.number} to J{m.order.node + 1}
                {m.order.role === "Engine"
                  ? " for fire at J" + (m.target + 1)
                  : " for " + m.need + " eligible residents"}
                .
              </p>
            ))}
            {!o.id && <p>Continue existing orders and automatic dispatch.</p>}
            <p>
              All prior commitments stay in place. No action changes turns
              before {tick(t)}.
            </p>
          </div>
          <Gains item={item} baseline={base} t={t} />
        </div>
        <div className="actions12">
          <button className="mint7" disabled={!o.id} onClick={() => apply(o)}>
            {o.id ? "Apply to simulation" : "Current plan"}
            <ArrowRight />
          </button>
          <button onClick={save}>
            <Download />
            Save selected plan
          </button>
          {!top && (
            <button onClick={() => pick(first.option.id)}>
              Return to recommendation
            </button>
          )}
        </div>
      </section>
      <section className="list12">
        <h2>
          <Flag />
          Ranked plans <small>Turn 30{count > 1 ? " · means" : ""}</small>
          <button
            onClick={() =>
              download(
                "Relay-v15-comparison.csv",
                "text/csv",
                audit(request, ranked, goal, t),
              )
            }
          >
            <Download />
            Trial CSV
          </button>
        </h2>
        <p>
          Choose a plan to inspect its tradeoffs. Ties favor fewer edits, then
          generation order. Only simulated options are compared.
        </p>
        <div className="rows12">
          <div>
            <span>Plan</span>
            {goals.map((k) => (
              <span key={k}>{criteria[k]}</span>
            ))}
          </div>
          {ranked.map((r, i) => (
            <button
              key={r.option.id}
              onClick={() => pick(r.option.id)}
              aria-pressed={r === item}
            >
              <span>
                <i>{i + 1}</i>
                {title(r.option)}
                {r === item && <Check />}
              </span>
              {goals.map((k) => (
                <span key={k} className={goal === k ? "focus" : ""}>
                  <small>{criteria[k]}</small>
                  {num(r.means[k])}
                </span>
              ))}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

export function Command(props: Props) {
  const { cfg, policy, run, t, plan, seek } = props;
  const [count, size] = useState(1),
    [goal, setGoal] = useState<Criterion>("sheltered");
  const brief = useMemo(() => briefing(run, t, plan, cfg), [run, t, plan, cfg]);
  const request = useMemo(
    () => ({ cfg, policy, count, options: brief.options }),
    [cfg, policy, count, brief],
  );
  const [samples, record] = useState<Sample[]>([]),
    [busy, work] = useState(false),
    [selected, pick] = useState<number | null>(null),
    [failure, error] = useState("");
  const total = brief.options.length * count,
    done = samples.length === total;
  const ranked = useMemo(
    () => (done ? rank(request, samples, goal) : []),
    [done, request, samples, goal],
  );
  function clear() {
    work(false);
    record([]);
    pick(null);
    error("");
  }
  useEffect(() => {
    if (!busy) return;
    let closed = false,
      worker: Worker | undefined,
      timer = 0;
    let batch: Sample[] = [];
    function collect(s: Sample) {
      if (closed) return;
      batch.push(s);
      record([...batch]);
      if (batch.length === total) work(false);
    }
    function local() {
      if (closed) return;
      worker?.terminate();
      batch = [];
      record([]);
      const it = trials(request);
      function next() {
        if (closed) return;
        try {
          const x = it.next();
          if (!x.done) {
            collect(x.value);
            if (batch.length < total) timer = window.setTimeout(next, 12);
          }
        } catch {
          error("The comparison could not finish. Try a smaller population.");
          work(false);
          record([]);
        }
      }
      timer = window.setTimeout(next, 10);
    }
    try {
      worker = new Planner();
      worker.onmessage = ({ data }) => collect(data);
      worker.onerror = (e) => {
        e.preventDefault();
        local();
      };
      worker.postMessage(request);
    } catch {
      local();
    }
    return () => {
      closed = true;
      worker?.terminate();
      clearTimeout(timer);
    };
  }, [busy, request, total]);
  return (
    <div className="command12">
      <section className="setup12">
        <label>
          Start turn <b>{tick(t)}</b>
          <input
            type="range"
            aria-label="Planning turn"
            min={0}
            max={turns}
            value={t}
            disabled={busy}
            onChange={(e) => {
              clear();
              seek(+e.target.value);
            }}
          />
        </label>
        <label>
          Objective
          <select
            aria-label="Command objective"
            value={goal}
            onChange={(e) => {
              pick(null);
              setGoal(e.target.value as Criterion);
            }}
          >
            {goals.map((k) => (
              <option key={k} value={k}>
                {objective[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Matched seeds
          <select
            aria-label="Matched seeds"
            disabled={busy}
            value={count}
            onChange={(e) => {
              clear();
              size(+e.target.value);
            }}
          >
            {[1, 3, 5].map((n) => (
              <option key={n} value={n}>
                {n === 1
                  ? "Current seed · " + cfg.seed
                  : n + " seeds · " + cfg.seed + "–" + (cfg.seed + n - 1)}
              </option>
            ))}
          </select>
        </label>
        <button
          className={busy ? "" : "mint7"}
          disabled={brief.options.length < 2}
          onClick={() => {
            clear();
            if (!busy && !done) work(true);
          }}
        >
          {busy ? (
            "Cancel search"
          ) : done ? (
            "Clear comparison"
          ) : (
            <>
              <Zap />
              Compare {brief.options.length} plans
            </>
          )}
        </button>
      </section>
      <div className="hint12" role="status">
        <Timer />
        {failure ||
          (busy
            ? "Simulating " + samples.length + " of " + total + " runs…"
            : t === turns
              ? "Replay complete. Choose an earlier turn to plan a response."
              : total === count
                ? "No eligible changes at this turn. Choose another turn or adjust existing orders."
                : done
                  ? "Comparison complete. Rerank instantly by changing the objective."
                  : "Test " +
                    total +
                    " runs through T30 using " +
                    policy +
                    " routing. Existing orders, closures and generator placement stay fixed.")}
        {busy && <progress value={samples.length} max={total} />}
      </div>
      {done && (
        <Findings
          {...{ request, ranked, goal, t, selected, pick }}
          apply={props.apply}
        />
      )}
      <Watch {...props} brief={brief} />
    </div>
  );
}
