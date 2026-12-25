import { useEffect, useState, useMemo } from "react";
import { ChartSpline, Download, FlaskConical } from "lucide-react";
import {
  simulate,
  policies,
  type Policy,
  type Run,
  type Settings,
  type Plan,
} from "./model";
import { download } from "./report";
import { serializePlan } from "./planning";
import {
  outcome,
  paired,
  criteria,
  type Criterion,
  type Row,
} from "./analysis";
export const colors = ["#53dfc1", "#a69bff", "#f9bd76", "#5ab7ff", "#f398cc"];
const metrics = [
  "sheltered",
  "exposure",
  "queueTurns",
  "byBus",
  "trafficWait",
] as const;
type Metric = (typeof metrics)[number];
export function csv(cfg: Settings, plan: Plan, results: Row[]) {
  const rows = results.map((d) => ({ ...cfg, ...serializePlan(plan), ...d }));
  download(
    "Relay-v16-" + cfg.hazard + "-" + results.length + ".csv",
    "text/csv",
    [
      Object.keys(rows[0]).join(","),
      ...rows.map((row) => Object.values(row).join(",")),
    ].join("\n"),
  );
}
export function Curves({ runs, turn }: { runs: Run[]; turn: number }) {
  const end = runs[0].people.length;
  return (
    <svg
      className="curves7"
      viewBox="0 0 640 185"
      role="img"
      aria-label="Percent sheltered by turn"
    >
      {[0, 25, 50, 75, 100].map((n) => (
        <g key={n}>
          <path
            d={"M40 " + (156 - 1.44 * n) + "h580"}
            stroke="#294055"
            strokeDasharray="3 4"
          />
          <text x="3" y={160 - 1.44 * n}>
            {n}%
          </text>
        </g>
      ))}
      {runs.map((r, i) => (
        <polyline
          key={i}
          fill="none"
          strokeWidth="2.8"
          stroke={colors[i]}
          strokeDasharray={["", "7 3", "2 4", "11 3 2 3", "5 2 1 2"][i]}
          points={r.frames
            .map((f) =>
              [40 + (f.t * 580) / 30, 156 - (144 * f.sheltered) / end].join(
                ",",
              ),
            )
            .join(" ")}
        />
      ))}
      <path d={"M" + (40 + (turn * 580) / 30) + " 6v150"} stroke="#dae6f2" />
      {[0, 5, 10, 15, 20, 25, 30].map((n) => (
        <text textAnchor="middle" x={40 + (n * 580) / 30} y="179" key={n}>
          T{n}
        </text>
      ))}
    </svg>
  );
}
function stat(rows: Row[], key: Metric) {
  const mean = rows.reduce((n, x) => n + x[key], 0) / rows.length;
  const sd = Math.sqrt(
    rows.reduce((n, x) => n + (x[key] - mean) ** 2, 0) / (rows.length - 1),
  );
  return mean.toFixed(1) + " ± " + sd.toFixed(1);
}
function Matched({ rows }: { rows: Row[] }) {
  const [candidate, choose] = useState<Policy>("Balanced"),
    [base, reference] = useState<Policy>("Forecast"),
    [criterion, metric] = useState<Criterion>("queueTurns");
  const data = useMemo(
    () => paired(rows, candidate, base, criterion),
    [rows, candidate, base, criterion],
  );
  const max = Math.max(1, ...data.delta.map((d) => Math.abs(d.value)));
  const signed = (n: number) => (n > 0 ? "+" : "") + n.toFixed(1);
  return (
    <section className="matched7">
      <h2>Compare by seed</h2>
      <div className="row7">
        <label>
          Policy
          <select
            aria-label="Candidate policy"
            value={candidate}
            onChange={(e) => {
              if (e.target.value === base) reference(candidate);
              choose(e.target.value as Policy);
            }}
          >
            {policies.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label>
          Baseline
          <select
            aria-label="Baseline policy"
            value={base}
            onChange={(e) => {
              if (e.target.value === candidate) choose(base);
              reference(e.target.value as Policy);
            }}
          >
            {policies.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label>
          Measure
          <select
            aria-label="Comparison measure"
            value={criterion}
            onChange={(e) => metric(e.target.value as Criterion)}
          >
            {Object.entries(criteria).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="pairedStats7" aria-live="polite">
        <div>
          Mean difference<b>{signed(data.mean)}</b>
        </div>
        <div>
          95% bootstrap interval
          <b>
            {signed(data.low)} to {signed(data.high)}
          </b>
        </div>
        <div>
          Better on
          <b>
            {data.better} of {data.delta.length} seeds
          </b>
        </div>
      </div>
      <p>
        {criteria[criterion]} · {candidate} minus {base}.{" "}
        {data.sign === 1 ? "Higher" : "Lower"} is better. {data.ties} tied. Each
        bar shows one paired difference.
      </p>
      <div className="difference7">
        {data.delta.map(({ seed, value }) => (
          <div key={seed}>
            <span>Seed {seed}</span>
            <div>
              <i
                style={{
                  width: (Math.abs(value) * 50) / max + "%",
                  left: (value < 0 ? 50 + (value * 50) / max : 50) + "%",
                  background: value * data.sign > 0 ? "#56dcbe" : "#ff975f",
                }}
              />
            </div>
            <b>
              {value > 0 ? "+" : ""}
              {value}
            </b>
          </div>
        ))}
      </div>
      <p>
        Teal shows improvement and orange shows decline. The interval uses 2,000
        resamples of matched seeds. Small batches can be unstable. These
        estimates cover only this scenario.
      </p>
    </section>
  );
}

export function Research({
  cfg,
  plan,
  runs,
  t,
  review,
}: {
  cfg: Settings;
  plan: Plan;
  runs: Run[] | null;
  t: number;
  review: (i: number) => void;
}) {
  const [count, seeds] = useState(10),
    [busy, start] = useState(false),
    [rows, set] = useState<Row[]>([]);
  useEffect(() => {
    if (!busy) return;
    let i = 0,
      id = 0;
    const data: Row[] = [];
    function next() {
      const seed = cfg.seed + Math.floor(i / policies.length),
        policy = policies[i % policies.length];
      data.push(
        outcome(
          simulate({ ...cfg, seed }, policy, undefined, plan),
          policy,
          seed,
        ),
      );
      set(data.slice());
      if (++i < count * policies.length) id = window.setTimeout(next, 4);
      else start(false);
    }
    id = window.setTimeout(next, 5);
    return () => window.clearTimeout(id);
  }, [busy, count, cfg, plan]);
  if (!runs) return null;
  const totals = runs.map((r, i) => outcome(r, policies[i], cfg.seed));
  const full = rows.length === count * policies.length;
  return (
    <div className="page7 research7">
      <section>
        <h2>
          <ChartSpline />
          Sheltered over time <small>Seed {cfg.seed}</small>
        </h2>
        <Curves runs={runs} turn={t} />
        <div className="row7">
          {policies.map((p, i) => (
            <button
              key={p}
              aria-label={"Replay " + p}
              style={{ color: colors[i] }}
              onClick={() => review(i)}
            >
              ● {p} ↗
            </button>
          ))}
        </div>
      </section>
      <section>
        <h2>
          Final outcomes <small>Turn 30</small>
        </h2>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Policy",
                  "Sheltered",
                  "T90",
                  "Exposure",
                  "Queue turns",
                  "By bus",
                  "By ambulance",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {totals.map((v, i) => (
                <tr key={i}>
                  <td style={{ color: colors[i] }}>{v.policy}</td>
                  <td>{v.sheltered}</td>
                  <td>{v.turn90 ?? "—"}</td>
                  <td>{v.exposure}</td>
                  <td>{v.queueTurns}</td>
                  <td>{v.byBus}</td>
                  <td>{v.assisted}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          T90 is the first turn with 90% sheltered. A dash means the target was
          missed. Exposure counts outside person-turns at risk ≥ 0.5. Queue
          turns count waits at roads and intake.
        </p>
      </section>
      <section className="batch7">
        <h2>
          <FlaskConical />
          Matched experiments
        </h2>
        <p>
          Run all five policies with the same residents and initial hazards per
          seed. Engine response can change later fire intensity. Results show
          means and sample standard deviations.
        </p>
        <div className="row7">
          <select
            aria-label="Sample size"
            disabled={busy}
            value={count}
            onChange={(e) => {
              seeds(+e.target.value);
              set([]);
            }}
          >
            {[5, 10, 30, 50].map((n) => (
              <option key={n} value={n}>
                {n} seeds
              </option>
            ))}
          </select>
          <button
            className="mint7"
            onClick={() => {
              set([]);
              start(!busy);
            }}
          >
            {busy
              ? "Cancel · " + rows.length + " / " + count * policies.length
              : "Run " + count + " seeds"}
          </button>
          {full && (
            <button onClick={() => csv(cfg, plan, rows)}>
              <Download />
              Download {rows.length} runs · CSV
            </button>
          )}
        </div>
        {busy && <progress max={policies.length * count} value={rows.length} />}
        {full && (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Policy",
                    "Sheltered",
                    "Exposure",
                    "Queue turns",
                    "By bus",
                    "Traffic waits",
                    "90% reached",
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {policies.map((p, i) => {
                  const series = rows.filter((x) => x.policy === p);
                  return (
                    <tr key={i}>
                      <td style={{ color: colors[i] }}>{p}</td>
                      {metrics.map((k) => (
                        <td key={k}>{stat(series, k)}</td>
                      ))}
                      <td>
                        {series.filter((x) => x.turn90 !== null).length}/{count}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {full && <Matched rows={rows} />}
      <section>
        <h2>How routing works</h2>
        <p>
          Balanced combines travel distance, current risk, the two-turn trend, a
          four-turn hazard model and recent street and intake queues. Adjust its
          priorities in Decisions. A lower score wins among reachable sites with
          available beds.
        </p>
        <p>
          Forecast extrapolates the last observed risk change by two turns.
          Reactive uses present risk and previous flow. Distance minimizes
          street length. Adaptive updates shortest paths with prior pedestrian
          demand, current traffic and hazard trends. Routes respect actual
          closures.
        </p>
        <p>
          Paired residents walk together. Buses carry up to 18 independent
          residents and ambulances carry up to four slower individuals. Cars and
          motorcycles reduce street capacity. Emergency vehicles use separate
          lanes. All trips take one turn per edge.
        </p>
        <p>
          Team MAPPO scores pickup locations for ambulances and buses. All
          learned dispatchers are experimental. The synthetic crowd model can
          add one hesitation per household. Results depend on the scenario and
          assumptions.
        </p>
      </section>
    </div>
  );
}
