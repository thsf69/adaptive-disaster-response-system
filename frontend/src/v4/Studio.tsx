import { useState, useRef, useEffect, useMemo } from "react";
import {
  emptyPlan,
  scenarioBase,
  extraIntake,
  turns,
  summary,
  roadType,
  simulate,
  type Plan,
  type Run,
  type Policy,
  type Settings,
} from "./model";
import {
  active,
  studyVersion,
  overlaps,
  siteName,
  street,
  rank,
  evaluate,
  sampleCount,
  closureName,
  parseStudy,
  residentPath,
  serializePlan,
  type District,
  type Placement,
  type Objective,
} from "./planning";
import { download } from "./report";

type Common = { cfg: Settings; plan: Plan; policy: Policy; t: number };
type Edit = { update: (p: Plan) => void };
const delta = (n: number) => (n > 0 ? "+" + n : n.toString());

export function StudyFile({
  cfg,
  plan,
  policy,
  t,
  load,
}: Common & { load: (study: ReturnType<typeof parseStudy>) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, warn] = useState(false);
  return (
    <>
      <button
        onClick={() =>
          download(
            "Relay-v16-plan.json",
            "application/json",
            JSON.stringify(
              { version: studyVersion(plan, cfg), cfg, policy, turn: t, plan },
              null,
              2,
            ),
          )
        }
      >
        Save plan
      </button>
      <input
        ref={input}
        type="file"
        hidden
        accept="application/json,.json"
        aria-label="Plan file"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            if (file.size > 65536) throw Error();
            const study = parseStudy(await file.text());
            load(study);
            warn(false);
          } catch {
            warn(true);
          }
        }}
      />
      <button
        onClick={() => {
          warn(false);
          input.current?.click();
        }}
      >
        Load plan
      </button>
      {error && (
        <button className="fileError" role="alert" onClick={() => warn(false)}>
          Invalid plan. Current run kept. ×
        </button>
      )}
    </>
  );
}
function Optimizer({ cfg, plan, policy, update }: Omit<Common, "t"> & Edit) {
  const [busy, start] = useState(false),
    [step, progress] = useState(0),
    [rows, set] = useState<Placement[]>([]),
    [goal, objective] = useState<Objective>("Sheltered");
  const raw = useRef<(Placement & { seed: number })[]>([]);
  useEffect(() => {
    if (!busy) return;
    raw.current = [];
    const iterator = evaluate(cfg, policy, plan);
    let timer = 0;
    function next() {
      const result = iterator.next();
      if (result.done) {
        set(result.value);
        start(false);
      } else {
        raw.current.push(result.value);
        progress(raw.current.length);
        timer = window.setTimeout(next, 5);
      }
    }
    next();
    return () => clearTimeout(timer);
  }, [busy, cfg, plan, policy]);
  const ranked = rank(rows, goal);
  function exportRuns() {
    const data = raw.current.map(({ seed, team, ...metrics }) => ({
      ...cfg,
      seed,
      policy,
      ...serializePlan({ ...plan, team }),
      ...metrics,
    }));
    download(
      "Relay-v16-placement.csv",
      "text/csv",
      [
        Object.keys(data[0]).join(","),
        ...data.map((x) => Object.values(x).join(",")),
      ].join("\n"),
    );
  }
  return (
    <section className="placement">
      <h2>
        Intake team<small>+{extraIntake} / TURN</small>
      </h2>
      <div className="twoFields">
        <label>
          Placement
          <select
            aria-label="Team placement"
            disabled={busy}
            value={plan.team}
            onChange={(e) => update({ ...plan, team: +e.target.value })}
          >
            {[-1, 0, 1, 2, 3].map((s) => (
              <option key={s} value={s}>
                {siteName(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Starts at
          <select
            aria-label="Team start"
            disabled={busy}
            value={plan.from}
            onChange={(e) => update({ ...plan, from: +e.target.value })}
          >
            {Array.from({ length: turns }, (_, i) => (
              <option key={i} value={i}>
                Turn {i}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p>
        Compare four sites and no team with {policy} routing. Seeds {cfg.seed}–
        {cfg.seed + sampleCount - 1} share your closures. The team adds intake
        slots before any power reduction, with no extra beds.
      </p>
      {rows.length === 0 ? (
        <button
          className="action6"
          onClick={() => {
            if (!busy) {
              raw.current = [];
              progress(0);
            }
            start(!busy);
          }}
        >
          {busy ? "Cancel · " + step + " / 25" : "Compare 5 placements"}
        </button>
      ) : (
        <>
          <label>
            Rank by
            <select
              aria-label="Ranking objective"
              value={goal}
              onChange={(e) => objective(e.target.value as Objective)}
            >
              <option value="Sheltered">Most sheltered</option>
              <option value="Exposure">Least exposure</option>
            </select>
          </label>
          <div className="ranking" aria-live="polite">
            <div>
              <span>Mean</span>
              <span>Sheltered</span>
              <span>Exposure</span>
              <span>Queue</span>
            </div>
            {ranked.map((r) => (
              <div key={r.team}>
                <span>{siteName(r.team)}</span>
                <span>{r.sheltered.toFixed(1)}</span>
                <span>{r.exposure.toFixed(1)}</span>
                <span>{r.queueTurns.toFixed(1)}</span>
              </div>
            ))}
          </div>
          <p>
            Totals at turn 30. Ties use the other metric, then fewer queue
            turns.
          </p>
          <button
            className="action6"
            disabled={plan.team === ranked[0].team}
            onClick={() => update({ ...plan, team: ranked[0].team })}
          >
            {plan.team === ranked[0].team ? "Selected · " : "Apply · "}
            {siteName(ranked[0].team)}
          </button>
          <button className="download6" onClick={exportRuns}>
            ↓ 25 runs · CSV
          </button>
        </>
      )}
    </section>
  );
}
export function PlanPanel({
  cfg,
  plan,
  policy,
  t,
  update,
  edge,
  pickRoad,
  example,
  run,
  seek,
}: Common &
  Edit & {
    edge: number;
    example: (() => void) | null;
    pickRoad: (k: number) => void;
    run: Run;
    seek: (t: number) => void;
  }) {
  const segment = run.frames[t].roads.find((r) => r.id === edge)!;
  const [length, duration] = useState(5);
  const base = useMemo(
      () => summary(simulate(cfg, policy, undefined, scenarioBase(plan))),
      [cfg, policy, plan.crisis],
    ),
    current = summary(run);
  const closure = { edge, from: t, until: Math.min(turns, t + length) };
  const msg =
    t >= turns
      ? "Select an earlier turn"
      : plan.closures.length >= 24
        ? "Schedule full"
        : plan.closures.some((c) => overlaps(c, closure))
          ? "Already scheduled"
          : null;
  return (
    <>
      <section className="editPanel">
        <h2>
          Road closures <small>{plan.closures.length} / 24</small>
        </h2>
        <p>
          Pick a road on the map or from the list. Move the timeline to set the
          start.
        </p>
        <label>
          Road
          <select
            aria-label="Road segment"
            value={edge}
            onChange={(e) => pickRoad(+e.target.value)}
          >
            {run.frames[t].grid.ids.map((i) => (
              <option key={i} value={i}>
                {street(i)} · {roadType[i]}
              </option>
            ))}
          </select>
        </label>
        <div className="pair" style={{ marginTop: 10 }}>
          Turn {t}{" "}
          <b>{segment.reason || "Open · " + segment.limit + " slots"}</b>
        </div>
        <div className="twoFields schedule">
          <select
            aria-label="Closure duration"
            value={length}
            onChange={(e) => duration(+e.target.value)}
          >
            {[1, 3, 5, 10, 30].map((i) => (
              <option key={i} value={i}>
                {i === 30 ? "To end" : i === 1 ? "1 turn" : i + " turns"}
              </option>
            ))}
          </select>
          <button
            className="action6"
            disabled={!!msg}
            onClick={() =>
              update({ ...plan, closures: [...plan.closures, closure] })
            }
          >
            {msg || "Close from T" + t}
          </button>
        </div>
        <div className="edits">
          {plan.closures.map((c, i) => (
            <div key={i} className={active(c, t) ? "current" : ""}>
              <button
                onClick={() => {
                  pickRoad(c.edge);
                  seek(c.from);
                }}
              >
                {closureName(c)}
              </button>
              <button
                aria-label={"Remove " + closureName(c)}
                onClick={() =>
                  update({
                    ...plan,
                    closures: plan.closures.filter((_, j) => i !== j),
                  })
                }
              >
                ×
              </button>
            </div>
          ))}
        </div>
        {example && (
          <button className="example6" onClick={example}>
            <b>Load stress test</b>
            <span>
              1,800 residents · 12 intake slots per site · J1–J2 closed on turns
              4–8
            </span>
          </button>
        )}
        {plan.closures.length > 0 && (
          <p>
            Other hazards can keep a street closed after the scheduled interval.
          </p>
        )}
      </section>
      <section className="comparison">
        <h2>
          Plan impact <small>TURN 30</small>
        </h2>
        <div className="comparisonRow">
          <span>Seed {cfg.seed}</span>
          <span>Base</span>
          <span>Plan</span>
          <span>Change</span>
        </div>
        {(["sheltered", "exposure", "queueTurns"] as const).map((key, i) => {
          const d = current[key] - base[key];
          return (
            <div className="comparisonRow" key={key}>
              <span>{["Sheltered", "Exposure", "Queue turns"][i]}</span>
              <b>{base[key]}</b>
              <b>{current[key]}</b>
              <b className={!d ? "" : (i ? d < 0 : d > 0) ? "better" : "worse"}>
                {delta(d)}
              </b>
            </div>
          );
        })}
        <p>
          Base uses the same scenario and routing without added closures,
          network edits, dispatch orders or intake support.{" "}
          {plan.crisis &&
            "The secondary event remains active in Base with no shared reserve."}
        </p>
        {(plan.closures.length > 0 ||
          plan.team >= 0 ||
          !!plan.orders?.length ||
          !!plan.network?.length ||
          !!plan.crisis) && (
          <button onClick={() => update(emptyPlan)}>Clear plan</button>
        )}
      </section>
      <Optimizer
        key={JSON.stringify([
          cfg,
          policy,
          plan.network,
          plan.crisis,
          plan.closures,
          plan.from,
          plan.orders,
        ])}
        {...{ cfg, policy, plan, update }}
      />
    </>
  );
}
export function DistrictPanel({
  areas,
  run,
  t,
  resident,
  trace,
  pickArea,
  seek,
}: {
  areas: District[];
  run: Run;
  t: number;
  resident: number;
  trace: (id: number) => void;
  pickArea: (i: number) => void;
  seek: (t: number) => void;
}) {
  const person = run.people[resident],
    route = person ? residentPath(run, resident) : null;
  const area = areas.find((row) => row.ids.includes(resident));
  const f = run.frames[t],
    node = f.positions[resident];
  return (
    <>
      <section className="neighborhood">
        <h2>
          Districts <small>TURN {t}</small>
        </h2>
        <p>
          Grouped by home district. Select a district to trace one of its
          residents.
        </p>
        <div className="districtRow headings">
          <span>Home</span>
          <span>Outside</span>
          <span>At risk</span>
          <span>Slow*</span>
        </div>
        {areas.map((r) => (
          <button
            key={r.id}
            aria-pressed={r === area}
            className="districtRow"
            onClick={() => pickArea(r.id)}
          >
            <span>{r.name}</span>
            <b>{r.outside}</b>
            <b className={r.atRisk ? "worse" : ""}>{r.atRisk}</b>
            <b>{r.slow}</b>
            <span className="districtBar">
              <i
                style={{
                  width: (100 * r.sheltered) / Math.max(1, r.total) + "%",
                }}
              />
            </span>
          </button>
        ))}
        <p>* Slower residents still outside. Bars show the share sheltered.</p>
      </section>
      {route && area && person ? (
        <section className="trace">
          <h2>
            {area.name}
            <button onClick={() => trace(-1)}>All districts</button>
          </h2>
          <label>
            Resident
            <select
              aria-label="Resident"
              value={resident}
              onChange={(e) => trace(+e.target.value)}
            >
              {area.ids.map((id) => (
                <option key={id} value={id}>
                  #{id + 1} ·{" "}
                  {f.positions[id] === -1
                    ? "Sheltered"
                    : f.riding[id] >= 0
                      ? f.responders[f.riding[id]].role
                      : f.risk[f.positions[id]] >= 0.5
                        ? "At risk"
                        : "Outside"}
                  {run.people[id].slow ? " · Slower" : ""}
                </option>
              ))}
            </select>
          </label>
          <div className="traceStatus">
            {node < 0
              ? "Sheltered at " + siteName(route.site)
              : "Junction " +
                (node + 1) +
                " · " +
                (f.riding[resident] >= 0
                  ? f.responders[f.riding[resident]].role +
                    " " +
                    f.responders[f.riding[resident]].number
                  : t < person.ready
                    ? "Awaiting departure"
                    : "Outside")}
          </div>
          <div className="pair">
            Departure ready<b>T{person.ready}</b>
          </div>
          <div className="pair">
            Admission
            <b>
              {person.arrived < 0
                ? "Outside at T30"
                : "T" + person.arrived + " · " + siteName(route.site)}
            </b>
          </div>
          <div className="pair">
            Total crossings<b>{route.moves}</b>
          </div>
          <div className="pair">
            Exposure turns<b>{route.exposure}</b>
          </div>
          <div className="pair">
            Onboard turns<b>{route.riding}</b>
          </div>
          {person.partner >= 0 && (
            <div className="pair">
              Household companion<b>#{person.partner + 1}</b>
            </div>
          )}
          <div className="journey">
            {route.path.map((n, i) =>
              i === 0 || route.path[i - 1] !== n || i === person.arrived ? (
                <button key={i} onClick={() => seek(i)} aria-pressed={t >= i}>
                  T{i} · J{n + 1}
                </button>
              ) : null,
            )}
          </div>
          <p>
            The solid line shows completed steps. Dashes show the rest of this
            simulated journey. Choose a step to replay it.
          </p>
        </section>
      ) : (
        <section>
          <h2>
            Still outside <small>TURN {t}</small>
          </h2>
          <div className="big">
            {run.people.length - f.sheltered}
            <span> / {run.people.length} residents</span>
          </div>
          <p>
            {f.atRisk} are at junctions with risk of at least 0.5. District
            selection starts with the highest current risk among residents still
            outside.
          </p>
        </section>
      )}
    </>
  );
}
