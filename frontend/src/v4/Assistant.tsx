import { useState, useEffect, useMemo, type FormEvent } from "react";
import {
  ArrowUpRight,
  ArrowUp,
  BookOpen,
  ChartSpline,
  Download,
  FlaskConical,
  MessagesSquare,
  Search,
  Square,
} from "lucide-react";
import {
  policies,
  type Settings,
  type Plan,
  type Policy,
  type Run,
  turns,
} from "./model";
import { cities } from "./cities";
import { studyVersion } from "./planning";
import { num } from "./Panels";
import { download } from "./report";
import { type Row } from "./analysis";
import Planner from "./command.worker?worker&inline";
import { interpret } from "./questions";
import {
  explain,
  checkPairs,
  replicate,
  time,
  metricNames,
  type Citation,
  type Answer,
  type Replication,
} from "./evidence";

type Props = {
  cfg: Settings;
  policy: Policy;
  plan: Plan;
  t: number;
  replay: (index: number) => Run;
  inspect: (c: Citation) => void;
};
const colors = ["#62e5c5", "#eeb366", "#a598fe", "#64b1ff", "#f099bf"];
const labels = {
  sheltered: "Sheltered",
  exposure: "Exposure",
  queueTurns: "Queue turns",
  atRisk: "At risk",
  slowSheltered: "Slower residents sheltered",
  queued: "In queues",
  unpowered: "Offline sectors",
  closed: "Closed roads",
  stranded: "Cut off",
};
const signed = (n: number) => (n > 0 ? "+" : "") + num(n);
function EvidenceChart({
  answer,
  inspect,
}: {
  answer: Answer;
  inspect: Props["inspect"];
}) {
  const { lines, query } = answer;
  const [metric, choose] = useState(answer.graph);
  const [t, seek] = useState(answer.turn);
  const options = Array.from(
    new Set([
      answer.graph,
      "sheltered",
      "exposure",
      "queueTurns",
      "atRisk",
      "queued",
    ] as const),
  );
  const pair = lines.length === 2;
  const [difference, toggle] = useState(pair);
  const gaps = pair
    ? lines[0].points.map((p, i) => {
        const a = p[metric],
          b = lines[1].points[i][metric];
        return a === null || b === null ? null : a - b;
      })
    : [];
  const observed = difference
    ? gaps.map((d) => Math.abs(d ?? 0))
    : lines.flatMap((l) => l.points.map((p) => p[metric] ?? 0));
  const step = Math.ceil(Math.max(1, ...observed) / (difference ? 2 : 4));
  const min = difference ? -2 * step : 0;
  const ticks = Array.from({ length: 5 }, (_, i) => min + i * step);
  const title = difference
    ? lines[0].policy + " minus " + lines[1].policy
    : "Policy totals";
  const x = (i: number) => 65 + (504 * i) / turns,
    y = (n: number) => 164 - (149 * (n - min)) / (4 * step);
  return (
    <section className="chart18">
      <div className="row18">
        <h2>
          <ChartSpline />
          Replay evidence
        </h2>
        <select
          aria-label="Chart metric"
          value={metric}
          onChange={(e) => choose(e.target.value as Answer["graph"])}
        >
          {options.map((k) => (
            <option value={k} key={k}>
              {labels[k]}
            </option>
          ))}
        </select>
      </div>
      {pair && (
        <div className="row18 modes18">
          <div role="group" aria-label="Chart view">
            <button aria-pressed={difference} onClick={() => toggle(true)}>
              Difference
            </button>
            <button aria-pressed={!difference} onClick={() => toggle(false)}>
              Totals
            </button>
          </div>
          <span aria-live="polite">
            {title}{" "}
            {difference && (
              <b>
                · {time(t)} {gaps[t] === null ? "—" : signed(gaps[t]!)}
              </b>
            )}
          </span>
        </div>
      )}
      <svg
        viewBox="0 0 586 199"
        role="img"
        aria-label={labels[metric] + " over 30 turns · " + title}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          seek(
            Math.min(
              turns,
              Math.max(
                0,
                Math.round(
                  ((((e.clientX - rect.left) / rect.width) * 586 - 65) *
                    turns) /
                    504,
                ),
              ),
            ),
          );
        }}
      >
        {ticks.map((value) => (
          <g key={value}>
            <path
              d={"M55 " + y(value) + "H579"}
              stroke={value ? "#2a3845" : "#627588"}
              strokeDasharray={value ? "4 4" : "0"}
            />
            <text x="49" y={y(value) + 4} textAnchor="end">
              {Math.abs(value) >= 10000
                ? (value / 1000).toFixed(1) + "k"
                : num(value)}
            </text>
          </g>
        ))}
        {[0, 5, 10, 15, 20, 25, 30].map((k) => (
          <text key={k} x={x(k)} y="188" textAnchor="middle">
            {time(k)}
          </text>
        ))}
        <path d={"M" + x(t) + " 9 V165"} stroke="#a6b8ca" />
        {difference
          ? gaps.map((d, i) =>
              d === null || !d ? null : (
                <rect
                  key={i}
                  x={x(i) - 5.75}
                  width="11.5"
                  rx="1.5"
                  y={y(Math.max(0, d))}
                  height={Math.abs(y(d) - y(0))}
                  fill={colors[d > 0 ? 0 : 1]}
                  opacity={i === t ? 1 : 0.8}
                  stroke={i === t ? "white" : "none"}
                >
                  <title>{time(i) + " · " + signed(d)}</title>
                </rect>
              ),
            )
          : lines.map((line, i) => {
              const value = line.points[t][metric];
              return (
                <g key={line.policy}>
                  <polyline
                    points={line.points
                      .flatMap((p) =>
                        p[metric] === null
                          ? []
                          : [x(p.turn) + "," + y(p[metric]!)],
                      )
                      .join(" ")}
                    stroke={colors[i]}
                    strokeWidth="2.75"
                    strokeLinejoin="round"
                    strokeDasharray={["", "7 3", "2 4", "12 4", "7 2 2 2"][i]}
                    fill="none"
                  />
                  {value !== null && (
                    <circle
                      cx={x(t)}
                      cy={y(value)}
                      r="4.6"
                      fill={colors[i]}
                      stroke="#101822"
                      strokeWidth="2"
                    />
                  )}
                </g>
              );
            })}
      </svg>
      <div className="scrub18">
        <span>{time(t)}</span>
        <input
          type="range"
          aria-label="Evidence turn"
          min="0"
          max={turns}
          value={t}
          onChange={(e) => seek(+e.target.value)}
        />
        <button onClick={() => seek(answer.turn)}>Reset turn</button>
      </div>
      <div className="table18">
        <div>
          <span>Policy</span>
          <span>Sheltered</span>
          <span>Exposure</span>
          <span>Queue turns</span>
          <span />
        </div>
        {lines.map(({ policy, points }, i) => {
          const row = points[t];
          return (
            <button
              key={policy}
              aria-label={"Inspect " + policy + " " + time(t)}
              onClick={() =>
                inspect({
                  policy,
                  turn: t,
                  title: "Replay",
                  detail: "",
                  resident: query.id,
                })
              }
            >
              <b style={{ color: colors[i] }}>{policy}</b>
              <span>{num(row.sheltered)}</span>
              <span>{num(row.exposure)}</span>
              <span>{num(row.queueTurns)}</span>
              <ArrowUpRight />
            </button>
          );
        })}
      </div>
      <p className="read18">
        {labels[metric]} at {time(t)} ·{" "}
        {lines
          .map(
            (l) =>
              l.policy +
              " " +
              (l.points[t][metric] === null ? "—" : num(l.points[t][metric]!)),
          )
          .join(" / ")}
      </p>
      <p>
        Choose a policy row to open that replay. Exposure and queue turns count
        repeated waits or exposure across prior turns.
      </p>
    </section>
  );
}

function Repeat({
  job,
  rows,
  setRows,
  metric,
}: {
  job: Replication;
  rows: Row[];
  setRows: (a: Row[]) => void;
  metric: Answer["query"]["metric"];
}) {
  const [running, start] = useState(false),
    [progress, mark] = useState(0),
    [error, fail] = useState("");
  useEffect(() => {
    if (!running) return;
    let active = true,
      worker: Worker | undefined,
      timer: number | undefined;
    const samples: Row[] = [];
    function accept(row: Row) {
      if (!active) return;
      samples.push(row);
      mark(samples.length);
      if (samples.length === 10) {
        checkPairs(samples, job, metric);
        setRows(samples);
        start(false);
      }
    }
    function fallback() {
      if (!active || timer !== undefined) return;
      worker?.terminate();
      samples.length = 0;
      mark(0);
      const stream = replicate(job);
      function step() {
        if (!active) return;
        try {
          const item = stream.next();
          if (!item.done) {
            accept(item.value);
            if (samples.length < 10) timer = window.setTimeout(step, 0);
          }
        } catch {
          fail(
            "Could not finish all ten replays. No partial results were used.",
          );
          start(false);
        }
      }
      timer = window.setTimeout(step, 0);
    }
    try {
      worker = new Planner();
      worker.onmessage = ({ data }) => {
        if (timer === undefined) {
          try {
            accept(data);
          } catch {
            fallback();
          }
        }
      };
      worker.onerror = (e) => {
        e.preventDefault();
        fallback();
      };
      worker.postMessage(job);
    } catch {
      fallback();
    }
    return () => {
      active = false;
      worker?.terminate();
      window.clearTimeout(timer);
    };
  }, [running, job, metric, setRows]);
  const result = rows.length === 10 ? checkPairs(rows, job, metric) : null;
  return (
    <section className="repeat18">
      <div className="row18">
        <h2>
          <FlaskConical />
          Does the result hold?
        </h2>
        {!result && (
          <button
            onClick={() => {
              fail("");
              mark(0);
              start(!running);
            }}
          >
            {running ? (
              <>
                <Square />
                Cancel
              </>
            ) : (
              "Check 5 seeds"
            )}
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {result ? (
        <>
          <b>
            {job.primary} did better on {result.better} of 5 seeds ·{" "}
            {result.ties} tied
          </b>
          <p>
            Mean difference of {signed(result.mean)} {metricNames[metric]} at
            T30, {job.primary} minus {job.reference}. The paired 95% bootstrap
            interval was {signed(result.low)} to {signed(result.high)}.
          </p>
          <div className="seeds18">
            {result.delta.map(({ seed, value }) => (
              <span key={seed}>
                Seed {seed}
                <strong
                  className={
                    value * result.sign > 0 ? "plus18" : value ? "minus18" : ""
                  }
                >
                  {signed(value)}
                </strong>
              </span>
            ))}
          </div>
          <p>
            {result.low <= 0 && result.high >= 0
              ? "The interval includes zero. The direction is uncertain. "
              : ""}
            Five synthetic seeds give a small sample.
          </p>
        </>
      ) : running ? (
        <p role="status">
          <progress value={progress} max={10} /> {progress} / 10 replays
        </p>
      ) : (
        <p>
          Replay {job.primary} and {job.reference} on seeds {job.cfg.seed}–
          {job.cfg.seed + 4}. Compare {metricNames[metric]} at T30 with
          identical starting conditions within each pair.
        </p>
      )}
    </section>
  );
}
function Analysis({
  answer,
  cfg,
  plan,
  inspect,
}: {
  answer: Answer;
  cfg: Settings;
  plan: Plan;
  inspect: Props["inspect"];
}) {
  const { query: q } = answer;
  const [rows, setRows] = useState<Row[]>([]);
  const [job] = useState<Replication>({
    kind: "replicate",
    cfg,
    plan,
    primary: q.primary,
    reference: q.reference,
  });
  function save() {
    const file = {
      release: 19,
      study: {
        version: studyVersion(plan, cfg),
        cfg,
        plan,
        policy: q.primary,
        turn: answer.turn,
      },
      answer,
      replication: rows.length
        ? {
            job,
            rows,
            metric: q.metric,
            statistics: checkPairs(rows, job, q.metric),
          }
        : null,
    };
    download(
      "Relay-v19-evidence.json",
      "application/json",
      JSON.stringify(file, null, 2),
    );
  }
  return (
    <div className="grid18">
      <section className="answer18">
        <div className="row18">
          <h2>
            <MessagesSquare />
            Relay
          </h2>
          <button onClick={save}>
            <Download />
            Evidence JSON
          </button>
        </div>
        <p className="asked18">{q.question}</p>
        <div aria-live="polite">
          <h3>{answer.title}</h3>
          <p>{answer.body}</p>
        </div>
        <div className="source18">
          <BookOpen />
          Replay sources <span>Seed {cfg.seed}</span>
        </div>
        <div className="links18">
          {answer.citations.map((c, i) => (
            <button key={i} onClick={() => inspect(c)}>
              <span>{time(c.turn)}</span>
              <span>
                <b>{c.title}</b>
                {c.detail}
              </span>
              <ArrowUpRight />
            </button>
          ))}
        </div>
        <p className="limit18">
          One synthetic scenario. Differences describe recorded outcomes and
          cannot establish a real-world cause.
        </p>
      </section>
      <div className="right18">
        <EvidenceChart answer={answer} inspect={inspect} />
        {q.topic === "compare" && (q.turn ?? turns) === turns && (
          <Repeat job={job} rows={rows} setRows={setRows} metric={q.metric} />
        )}
      </div>
    </div>
  );
}

export function Assistant({ cfg, plan, policy, t, replay, inspect }: Props) {
  const [reference, select] = useState<Policy>(
    policy === "Forecast" ? "Balanced" : "Forecast",
  );
  const [query, ask] = useState("");
  const [last, show] = useState("Compare " + policy + " and " + reference);
  const [recent, remember] = useState<string[]>([]);
  const answer = useMemo(() => {
    const q = interpret(last, policy, reference, cfg.population);
    return "error" in q
      ? q
      : explain(q, cfg, (p) => replay(policies.indexOf(p)));
  }, [last, policy, reference, cfg, replay]);
  const prompts = [
    "Compare " + policy + " and " + reference,
    "Which policy has the lowest exposure?",
    "Where did queues peak?",
    "Trace resident #42 at " + time(t),
    "How full are shelters?",
    "Who lost power?",
  ];
  function submit(question: string) {
    if (!question.trim()) return;
    const trimmed = question.trim();
    show(trimmed);
    ask("");
    remember((old) =>
      [trimmed, ...old.filter((x) => x !== trimmed)].slice(0, 6),
    );
  }
  function onAsk(e: FormEvent) {
    e.preventDefault();
    submit(query);
  }
  return (
    <div className="ask18">
      <section className="composer18">
        <div className="row18">
          <h2>
            <Search />
            Ask about this replay
          </h2>
          <span>
            {cities[cfg.city].name} · {cfg.hazard} · {num(cfg.population)}{" "}
            residents · Seed {cfg.seed}
          </span>
        </div>
        <form onSubmit={onAsk}>
          <input
            aria-label="Research question"
            autoComplete="off"
            placeholder="Ask about a policy, a queue or resident #42…"
            maxLength={200}
            value={query}
            onChange={(e) => ask(e.target.value)}
          />
          <button type="submit" disabled={!query.trim()}>
            <ArrowUp />
            Ask
          </button>
        </form>
        <div className="prompts18">
          {prompts.map((question) => (
            <button key={question} onClick={() => submit(question)}>
              {question}
            </button>
          ))}
        </div>
        <div className="row18">
          <label>
            Compare {policy} with{" "}
            <select
              aria-label="Comparison policy"
              value={reference}
              onChange={(e) => {
                const newRef = e.target.value as Policy;
                select(newRef);
                submit("Compare " + policy + " and " + newRef);
              }}
            >
              {policies
                .filter((p) => p !== policy)
                .map((p) => (
                  <option key={p}>{p}</option>
                ))}
            </select>
          </label>
          {recent.length > 0 && (
            <select
              aria-label="Recent questions"
              value=""
              onChange={(e) => submit(e.target.value)}
            >
              <option value="" disabled>
                Recent questions
              </option>
              {recent.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          )}
          <details>
            <summary>How answers work</summary>
            <p>
              A local text classifier matches English questions to supported
              topics. All figures come from studio replays, with the same seed
              and plan for each policy. Mention a policy and a turn like T08 to
              narrow the question. Try closures, residents, rescue, queues,
              stranded groups, shelter beds or power. Scale trials are separate.
            </p>
          </details>
        </div>
      </section>
      {"error" in answer ? (
        <section className="error18" role="alert">
          <h2>Try a replay question</h2>
          <p>{answer.error}</p>
          <button onClick={() => ask(last)}>Edit question</button>
        </section>
      ) : (
        <Analysis
          key={JSON.stringify(answer.query)}
          cfg={cfg}
          plan={plan}
          inspect={inspect}
          answer={answer}
        />
      )}
    </div>
  );
}
