import { useEffect, useState, useMemo, type ReactNode } from "react";
import {
  Activity,
  Zap,
  BatteryCharging,
  CloudRain,
  Flame,
  RadioTower,
  Play,
  Download,
  ChevronDown,
  Network,
  SlidersHorizontal,
  RotateCcw,
  Landmark,
  Check,
  ChartNoAxesColumn,
} from "lucide-react";
import {
  type Plan,
  type Settings,
  type Run,
  type Policy,
  simulate,
  turns,
  sites,
} from "./model.ts";
import {
  initialCrisis,
  zone,
  rules,
  shocks,
  crisisTitle,
  type Crisis,
  type Rule,
} from "./cascade.ts";
import {
  runRules,
  ledger,
  serviceState,
  result,
  type Exercise,
  type Row,
} from "./response.ts";
import { tick } from "./command.ts";
import { download } from "./report";
import Planner from "./command.worker?worker&inline";
type Props = {
  cfg: Settings;
  policy: Policy;
  plan: Plan;
  run: Run;
  t: number;
  enable: () => void;
  apply: (plan: Plan, t: number) => void;
};
const fmt = (n: number) => n.toLocaleString("en-US");
const colors = {
  Online: "#62d9bf",
  Offline: "#f08373",
  Reserve: "#75baff",
  Overload: "#f6be61",
  Generator: "#b598ff",
};
const num = (v: number) => Math.round(100 * v) + "%";
function Select({
  name,
  value,
  change,
  children,
}: {
  name: string;
  value: string | number;
  change: (v: string) => void;
  children: ReactNode;
}) {
  return (
    <label>
      {name}
      <span className="choice15">
        <select
          aria-label={name}
          value={value}
          onChange={(e) => change(e.target.value)}
        >
          {children}
        </select>
        <ChevronDown />
      </span>
    </label>
  );
}
const options = (items: readonly (string | number)[]) =>
  items.map((x) => (
    <option key={x} value={x}>
      {x}
    </option>
  ));
function Timeline({
  run,
  crisis,
  t,
  seek,
  active,
  pick,
  cfg,
}: {
  run: Run;
  crisis: Crisis;
  t: number;
  seek: (n: number) => void;
  active: number;
  pick: (i: number) => void;
  cfg: Settings;
}) {
  const live = run.frames.slice(0, -1);
  const frame = live[t],
    { sectors, allocation } = frame.services!,
    a = allocation!;
  const s = sectors[active],
    peer = zone(active ^ 1);
  const state = serviceState(s);
  const cuts = sectors.filter((v) => !v.powered).length;
  const depleted = live.find((f) => !f.services!.allocation!.remaining)?.t;
  const cascade = live.find((f) =>
    f.services!.sectors.some((v) => v.cause === "Overload"),
  );
  const closed =
    frame.risk[sites[active]] >= 0.84 || (t >= 5 && cfg.outage === active);
  return (
    <div className="panes15">
      <section className="chrono15">
        <div className="top15">
          <h2>
            <Activity />
            Power timeline
          </h2>
          <span>
            {cuts} of 4 sectors offline · {tick(t)}
          </span>
        </div>
        <div className="legend15">
          {Object.entries(colors).map(([k, c]) => (
            <span key={k}>
              <i style={{ background: c }} />
              {k}
            </span>
          ))}
        </div>
        <div className="clock15">
          <div className="strip15">
            <span />
            {live.map((f) => (
              <small key={f.t}>{f.t % 5 === 0 || f.t === 29 ? f.t : ""}</small>
            ))}
          </div>
          {sectors.map((v, i) => (
            <div key={i} className="strip15">
              <button
                aria-label={"Sector " + zone(i)}
                aria-pressed={active === i}
                onClick={() => pick(i)}
              >
                {zone(i)}
              </button>
              {live.map((f) => {
                const service = f.services!.sectors[i],
                  name = serviceState(service);
                const title =
                  zone(i) +
                  " · " +
                  tick(f.t) +
                  " · " +
                  name +
                  (service.cause && service.cause !== name
                    ? " · " + service.cause
                    : "");
                return (
                  <button
                    tabIndex={t === f.t && active === i ? 0 : -1}
                    key={f.t}
                    aria-label={title}
                    title={title}
                    style={{ backgroundColor: colors[name] }}
                    className={f.t === t ? "now15" : ""}
                    aria-pressed={t === f.t && active === i}
                    onClick={() => {
                      pick(i);
                      seek(f.t);
                    }}
                  />
                );
              })}
            </div>
          ))}
        </div>
        <div className="slider15">
          <b>{tick(t)}</b>
          <input
            aria-label="Cascade turn"
            type="range"
            min={0}
            max={turns - 1}
            value={t}
            onChange={(e) => seek(+e.target.value)}
          />
          <span>T29</span>
        </div>
        <div className="jumps15">
          <button
            onClick={() => {
              seek(crisis.start);
              pick(crisis.area);
            }}
          >
            Event · {tick(crisis.start)}
          </button>
          {cascade && (
            <button
              onClick={() => {
                seek(cascade.t);
                pick(
                  cascade.services!.sectors.findIndex(
                    (s) => s.cause === "Overload",
                  ),
                );
              }}
            >
              First overload · {tick(cascade.t)}
            </button>
          )}
          {depleted !== undefined && (
            <button onClick={() => seek(depleted)}>
              Empty · {tick(depleted)}
            </button>
          )}
        </div>
        <div className="read15">
          <div className="top15">
            <h3>
              Sector {zone(active)} · J{s.node + 1}
            </h3>
            <b style={{ color: colors[state] }}>{state}</b>
          </div>
          <p>
            {s.cause === "Overload"
              ? "Two turns without power in " +
                peer +
                " tripped this feeder at " +
                tick(s.since) +
                "."
              : s.cause
                ? s.cause + " tripped this feeder at " + tick(s.since) + "."
                : "The local feeder is available."}{" "}
            {s.battery
              ? "The shared reserve covers this turn."
              : s.generator
                ? "The separate fixed generator covers this turn."
                : !s.powered
                  ? "Intake capacity is halved. Drainage runs at 45% next turn."
                  : ""}
          </p>
          <div className="facts15">
            <span>
              Drainage<b>{num(s.drainage)}</b>
            </span>
            <span>
              Site {zone(active)} intake
              <b>{closed ? "Closed" : frame.allowance[active] + " slots"}</b>
            </span>
            <span>
              Demand score<b>{fmt(a.pressure[active])}</b>
            </span>
          </div>
        </div>
      </section>
      <section className="pool15">
        <div className="top15">
          <h2>
            <BatteryCharging />
            Shared reserve
          </h2>
          <span>After {tick(t)}</span>
        </div>
        <div className="charge15">
          <b>{a.remaining}</b> / {crisis.energy} charges
        </div>
        <div className="cells15">
          {Array.from({ length: crisis.energy }, (_, i) => (
            <i
              key={i}
              className={
                i < a.remaining ? "full15" : i < a.before ? "used15" : ""
              }
            />
          ))}
        </div>
        <p>
          {t < crisis.start
            ? "Allocation begins at " + tick(crisis.start) + "."
            : a.targets.length
              ? "Power sent to " +
                a.targets.map((i) => "sector " + zone(i)).join(" and ") +
                "."
              : crisis.rule === "No reserve"
                ? "Reserve dispatch is disabled."
                : a.before === 0
                  ? "No remaining charges."
                  : "No uncovered outage this turn."}
        </p>
        <div className="top15">
          <h3>Paired feeders</h3>
          <span>
            {crisis.channels} simultaneous output
            {crisis.channels === 1 ? "" : "s"}
          </span>
        </div>
        {[0, 2].map((n) => (
          <div className="ties15" key={n}>
            {[n, n + 1].map((i) => {
              const x = sectors[i],
                name = serviceState(x);
              return (
                <button
                  key={i}
                  aria-pressed={active === i}
                  aria-label={"Inspect sector " + zone(i)}
                  onClick={() => pick(i)}
                >
                  <b style={{ color: colors[name] }}>{zone(i)}</b>
                  <span>
                    {name}
                    <small>
                      Site {zone(i)} · {fmt(frame.used[i])} in
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
        ))}
        <p className="foot15">
          One charge powers one sector for one turn. An uncovered outage can
          trip its paired feeder after two turns. Select a sector to inspect its
          cause.
        </p>
      </section>
    </div>
  );
}
function Comparison({
  request,
  select,
}: {
  request: Exercise;
  select: (r: Rule) => void;
}) {
  const [rows, save] = useState<Row[]>([]),
    [busy, start] = useState(false),
    [failed, error] = useState(false);
  useEffect(() => {
    if (!busy) return;
    let worker: Worker | undefined,
      timer = 0,
      stopped = false;
    const batch: Row[] = [];
    function accept(r: Row) {
      if (stopped) return;
      batch.push(r);
      save(batch.slice());
      if (batch.length === rules.length) start(false);
    }
    function local() {
      if (stopped) return;
      worker?.terminate();
      batch.length = 0;
      save([]);
      const it = runRules(request);
      function next() {
        if (stopped) return;
        try {
          const item = it.next();
          if (!item.done) {
            accept(item.value);
            if (batch.length < rules.length)
              timer = window.setTimeout(next, 10);
          }
        } catch {
          error(true);
          start(false);
          save([]);
        }
      }
      timer = window.setTimeout(next, 10);
    }
    try {
      worker = new Planner();
      worker.onmessage = (e) => accept(e.data);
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
    // Rule changes only select a row. The parent keys this component on every other input.
  }, [busy]);
  const full = rows.length === rules.length;
  const best = full ? Math.max(...rows.map((r) => r.sheltered)) : 0;
  return (
    <section className="compare15">
      <div className="top15">
        <h2>
          <ChartNoAxesColumn />
          Reserve comparison
        </h2>
        <button
          onClick={() => {
            error(false);
            save([]);
            start(!busy && !full);
          }}
        >
          {busy
            ? "Cancel comparison"
            : full
              ? "Clear comparison"
              : "Compare 7 rules"}
        </button>
      </div>
      <p>
        Identical event, routing, orders and seed {request.cfg.seed}. The first
        row keeps the event and switches off the shared battery. Select a rule
        to preview its timeline.
      </p>
      {failed && (
        <p role="alert">Comparison interrupted. Try fewer residents.</p>
      )}
      {busy && <div role="status">Simulating {rows.length} of 7 rules…</div>}
      {full && (
        <div className="table15">
          <div>
            <span>Rule</span>
            <span>Sheltered</span>
            <span>Exposure</span>
            <span>Queue turns</span>
            <span>Outage turns</span>
            <span>Overloads</span>
            <span>Charges used</span>
          </div>
          {rows.map((r) => (
            <button
              key={r.rule}
              aria-label={"Preview " + r.rule}
              aria-pressed={r.rule === request.crisis.rule}
              onClick={() => select(r.rule)}
            >
              <b>
                {r.rule}
                {request.crisis.rule === r.rule && <Check />}
              </b>
              <span className={r.sheltered === best ? "best15" : ""}>
                {fmt(r.sheltered)}
              </span>
              <span>{fmt(r.exposure)}</span>
              <span>{fmt(r.queueTurns)}</span>
              <span>{r.offline}</span>
              <span>{r.trips}</span>
              <span>{r.used}</span>
            </button>
          ))}
        </div>
      )}
      {full && (
        <p>
          Highlighted admissions are the highest in this batch. Exposure and
          queues count person-turns. Each unpowered sector adds one outage turn.
          Overloads count new trips, including those covered by reserve power.
        </p>
      )}
    </section>
  );
}
export function Cascades({ cfg, policy, plan, run, t, enable, apply }: Props) {
  const [c, edit] = useState<Crisis>(plan.crisis ?? initialCrisis);
  const [at, seek] = useState(plan.crisis ? Math.min(t, turns - 1) : c.start);
  const [active, pick] = useState(c.area);
  const enabled = cfg.city && cfg.infrastructure;
  const preview = useMemo(
    () =>
      !enabled || c === plan.crisis
        ? run
        : simulate(cfg, policy, undefined, { ...plan, crisis: c }),
    [cfg, policy, plan, run, c, enabled],
  );
  if (!enabled)
    return (
      <div className="crisis15">
        <section>
          <h2>
            <Network />
            Linked services required
          </h2>
          <p>
            Enable power and drainage{" "}
            {cfg.city ? "in this city" : "in Port Meridian"} to simulate
            cascading failures.
          </p>
          <button className="mint7" onClick={enable}>
            Enable linked services
          </button>
        </section>
      </div>
    );
  const Icon =
    c.event === "Cloudburst"
      ? CloudRain
      : c.event === "Ignition"
        ? Flame
        : Activity;
  const draft = { ...plan, crisis: c };
  const stats = result(preview, c.rule);
  const key = JSON.stringify([cfg, plan, policy, { ...c, rule: null }]);
  return (
    <div className="crisis15">
      <section className="setup15">
        <div className="top15">
          <h2>
            <SlidersHorizontal />
            Scenario preview
          </h2>
          <span>
            {cfg.hazard} + {crisisTitle(c)} · {policy} · Seed {cfg.seed}
          </span>
        </div>
        <div className="inputs15">
          <Select
            name="Secondary event"
            value={c.event}
            change={(v) => {
              edit({ ...c, event: v as Crisis["event"] });
              seek(c.start);
              pick(c.area);
            }}
          >
            {options(shocks)}
          </Select>
          <Select
            name="Sector"
            value={c.area}
            change={(v) => {
              edit({ ...c, area: +v });
              pick(+v);
              seek(c.start);
            }}
          >
            {[0, 1, 2, 3].map((i) => (
              <option key={i} value={i}>
                Sector {zone(i)}
              </option>
            ))}
          </Select>
          <Select
            name="Event turn"
            value={c.start}
            change={(v) => {
              edit({ ...c, start: +v });
              seek(+v);
            }}
          >
            {Array.from({ length: 24 }, (_, i) => (
              <option key={i} value={i + 1}>
                {tick(i + 1)}
              </option>
            ))}
          </Select>
          <Select
            name="Charges"
            value={c.energy}
            change={(v) => edit({ ...c, energy: +v })}
          >
            {options([6, 12, 18])}
          </Select>
          <Select
            name="Outputs"
            value={c.channels}
            change={(v) => edit({ ...c, channels: +v })}
          >
            {options([1, 2])}
          </Select>
          <Select
            name="Allocation rule"
            value={c.rule}
            change={(v) => edit({ ...c, rule: v as Rule })}
          >
            {options(rules)}
          </Select>
          <button className="mint7" onClick={() => apply(draft, at)}>
            <Play />
            Apply to city
          </button>
        </div>
      </section>
      <div className="summary15">
        <div>
          <Icon />
          <span>
            Event starts
            <b>
              {tick(c.start)} · {zone(c.area)}
            </b>
          </span>
        </div>
        <div>
          <Landmark />
          <span>
            Sheltered at T30<b>{fmt(stats.sheltered)}</b>
          </span>
        </div>
        <div>
          <Activity />
          <span>
            Queue turns<b>{fmt(stats.queueTurns)}</b>
          </span>
        </div>
        <div>
          <Zap />
          <span>
            Outage turns<b>{stats.offline}</b>
          </span>
        </div>
        <div>
          <RadioTower />
          <span>
            Overload trips<b>{stats.trips}</b>
          </span>
        </div>
      </div>
      <Timeline
        {...{ run: preview, crisis: c, t: at, seek, active, pick, cfg }}
      />
      <Comparison
        key={key}
        request={{ kind: "crisis", cfg, plan, policy, crisis: c }}
        select={(rule) => {
          edit({ ...c, rule });
          document
            .querySelector(".panes15")
            ?.scrollIntoView({ block: "nearest" });
        }}
      />
      <div className="tools15">
        <button
          onClick={() =>
            download(
              "Relay-v17-power.csv",
              "text/csv",
              ledger(preview, draft, cfg, policy),
            )
          }
        >
          <Download />
          Power ledger CSV
        </button>
        <button
          onClick={() => {
            edit(initialCrisis);
            seek(initialCrisis.start);
            pick(initialCrisis.area);
          }}
        >
          <RotateCcw />
          Reset preview
        </button>
        {plan.crisis && (
          <button
            onClick={() => {
              const { crisis, ...rest } = plan;
              apply(rest, at);
            }}
          >
            Remove event from city
          </button>
        )}
      </div>
      <details>
        <summary>How the cascade works</summary>
        <p>
          Preview changes stay here until you apply them. The event starts at
          the selected sector’s feeder. Use the sector buttons and the turn
          slider to inspect the timeline. A cloudburst adds surface water over
          three turns. An aftershock adds three turns of shaking. An ignition
          sparks a local fire, subject to water and suppression.
        </p>
        <p>
          Starting at the event turn, a healthy feeder takes extra load when its
          partner loses power. After two consecutive turns carrying that load,
          it trips for up to three turns. An overload alone cannot trip another
          feeder. Local damage overrides a paired trip. The existing generator
          has priority and separate fuel.
        </p>
        <p>
          Most demand ranks unpowered sectors by residents still outside plus
          four times the previous intake queue. Longest outage ranks consecutive
          unpowered turns since the event. Sector-first rules prioritize that
          sector when needed and use demand elsewhere. These are illustrative
          assumptions for synthetic scenarios.
        </p>
      </details>
    </div>
  );
}
