import { BrainCircuit, Waypoints, Radar, UsersRound } from "lucide-react";
import { type Run, type Policy, type Settings, turns } from "./model";
import { optionsAt, explanation } from "./decision";
import { label } from "./config";
import { siteName } from "./planning";

const pct = (x: number) => Math.round(x * 100) + "%";
const colors = ["#64e1c3", "#ffab76", "#9bafff", "#d598ff"];
const names = ["Distance", "Hazard", "Traffic", "Intake"];
const statuses = [
  "Preparing or resting",
  "Pausing under pressure",
  "No bed for the group",
  "No open route to an active shelter",
  "Moving or entering",
  "Waiting at intake",
  "Waiting for road space",
];
type Props = {
  run: Run;
  t: number;
  id: number;
  focus: number;
  policy: Policy;
  cfg: Settings;
  change: (n: number) => void;
  priority: (n: number) => void;
  alternative: number;
  compare: (n: number) => void;
  forecast: number;
  show: (n: number) => void;
  seek: (n: number) => void;
};
export function Decisions({
  run,
  t,
  id,
  focus,
  policy,
  cfg,
  change,
  priority,
  alternative,
  compare,
  forecast,
  show,
  seek,
}: Props) {
  const f = run.frames[t],
    person = run.people[id];
  const paths = optionsAt(f, id),
    [winner] = paths;
  const max = paths.at(-1)?.cost ?? 1;
  const node = id < 0 ? focus : f.positions[id];
  const vehicle = f.responders[f.riding[id]];
  const other =
    paths.find((r) => r.s === alternative && !r.selected) ?? paths[1];
  const status = !person
    ? "No resident at this junction"
    : node < 0
      ? "Sheltered at turn " + person.arrived
      : t === turns
        ? "Outside at the end of the replay"
        : vehicle
          ? "On " + vehicle.role + " " + vehicle.number + " · " + vehicle.status
          : statuses[f.outcome[id]];
  return (
    <>
      <section className="brain8">
        <h2>
          <BrainCircuit />
          Route decisions<small>T{t}</small>
        </h2>
        <label>
          Routing objective
          <select
            aria-label="Routing objective"
            value={policy === "Balanced" ? cfg.priority : -1}
            onChange={(e) => priority(+e.target.value)}
          >
            {policy !== "Balanced" && (
              <option value={-1} disabled>
                {policy}
              </option>
            )}
            {[0, 1, 2].map((i) => (
              <option value={i} key={i}>
                {label("priority", i)}
              </option>
            ))}
          </select>
        </label>
        <div className="choose8">
          <label>
            {run.people.length > 1800 ? "Resident ID" : "Resident"}
            {run.people.length > 1800 ? (
              <input
                type="number"
                key={id}
                aria-label="Inspect resident"
                min={1}
                max={run.people.length}
                defaultValue={id < 0 ? "" : id + 1}
                placeholder={"1–" + run.people.length}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                onBlur={(e) => {
                  const n = e.currentTarget.valueAsNumber;
                  if (Number.isInteger(n) && n >= 1 && n <= run.people.length)
                    change(n - 1);
                  else e.currentTarget.value = id < 0 ? "" : String(id + 1);
                }}
              />
            ) : (
              <select
                aria-label="Inspect resident"
                value={id}
                onChange={(e) => change(+e.target.value)}
              >
                {id < 0 && <option value={-1}>None here</option>}
                {run.people.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.id + 1} ·{" "}
                    {f.positions[p.id] < 0
                      ? "Sheltered"
                      : "J" + (f.positions[p.id] + 1)}
                  </option>
                ))}
              </select>
            )}
          </label>
          <button
            onClick={() => change(-1)}
            disabled={t === turns || !f.goals.some((n) => n >= 0)}
          >
            Find a route
          </button>
        </div>
        <p className="status8">
          {status}
          {person && node >= 0 && person.partner >= 0
            ? " · With #" + (person.partner + 1)
            : ""}
        </p>
        {person && !!cfg.awareness && (
          <p>
            {person.cue && person.ready <= t
              ? person.cue +
                " · Ready T" +
                person.ready +
                " instead of T" +
                person.planned
              : "Scheduled readiness · T" + person.planned}
          </p>
        )}
        {person && node < 0 && (
          <button onClick={() => seek(Math.max(0, person.arrived - 1))}>
            View admission
          </button>
        )}
        {t === turns && node >= 0 && (
          <button onClick={() => seek(29)}>View last decision</button>
        )}
      </section>
      {winner && (
        <section className="why8">
          <h2>
            <Waypoints />
            Why {siteName(winner.s)}?
          </h2>
          <p>{explanation(f, id, alternative)}</p>
          <div className="costKey8">
            {names.map((k, i) => (
              <span key={k}>
                <i style={{ background: colors[i] }} />
                {k}
              </span>
            ))}
          </div>
          {paths.map((r) => (
            <button
              className="route8"
              key={r.s}
              aria-label={
                (r.selected ? "Selected " : "Compare ") + siteName(r.s)
              }
              aria-pressed={r === other}
              disabled={r.selected}
              onClick={() => compare(r.s)}
            >
              <span>
                {siteName(r.s)}
                <small>
                  {r.selected
                    ? "Chosen"
                    : r === other
                      ? "Comparing"
                      : r.path.length - 1 + " streets"}
                </small>
                <b>{r.cost.toFixed(2)}</b>
              </span>
              <span className="parts8">
                {[r.length, r.hazard, r.traffic, r.intake].map((v, i) => (
                  <i
                    key={i}
                    title={names[i] + " " + v.toFixed(2)}
                    style={{
                      background: colors[i],
                      width: (100 * v) / Math.max(max, 0.001) + "%",
                    }}
                  />
                ))}
              </span>
            </button>
          ))}
          <p>
            Lower scores win. Solid teal shows the chosen path
            {other ? " and dashed gold shows the comparison" : ""}. Routes are
            recalculated each turn.
          </p>
          <details>
            <summary>Score breakdown</summary>
            <div className="costs8">
              <div>
                <b>Cost</b>
                <b>{siteName(winner.s)}</b>
                <b>{other ? siteName(other.s) : ""}</b>
              </div>
              {(["length", "hazard", "traffic", "intake"] as const).map(
                (k, i) => (
                  <div key={k}>
                    <span>{names[i]}</span>
                    <span>{winner[k].toFixed(2)}</span>
                    <span>{other?.[k].toFixed(2)}</span>
                  </div>
                ),
              )}
            </div>
            <p>
              Only reachable shelters with room at assignment are ranked. Scores
              use model units. Ties follow site order.
            </p>
          </details>
        </section>
      )}
      {node >= 0 && (
        <section className="outlook8">
          <h2>
            <Radar />
            Risk at J{node + 1}
            <small>0–100 index</small>
          </h2>
          <div className="risk8">
            {[f.risk[node], f.prediction[node], f.projection.four[node]].map(
              (value, i) => (
                <button
                  key={i}
                  aria-label={
                    [
                      "Show current risk",
                      "Show two-turn risk",
                      "Show four-turn risk",
                    ][i]
                  }
                  aria-pressed={forecast === i * 2}
                  onClick={() => show(i * 2)}
                >
                  <span>{["Now", "+2 turns", "+4 turns"][i]}</span>
                  <b>{Math.round(value * 100)}</b>
                  <i
                    style={{
                      width: pct(value),
                      background: value >= 0.5 ? "#ff966c" : "#64e1c3",
                    }}
                  />
                </button>
              ),
            )}
          </div>
          <p>
            Choose a horizon to change the map. The two-turn trend and four-turn
            model use the latest observations. The index measures simulated
            intensity.
          </p>
        </section>
      )}
      <section className="pressure8">
        <h2>
          <UsersRound />
          Crowd response<small>{label("crowd", cfg.crowd)}</small>
        </h2>
        <p>
          {person && node >= 0 && t < turns && !vehicle && cfg.crowd
            ? "Pressure for #" + (id + 1) + " is " + f.pressure[id] + "/100. "
            : ""}
          {f.hesitations} residents paused this turn. Risk, crowding and waiting
          can delay a household once.
        </p>
      </section>
    </>
  );
}
