import { useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  BatteryCharging,
  ChevronRight,
  CloudRain,
  Download,
  Power,
  UsersRound,
  Zap,
} from "lucide-react";
import {
  simulate,
  signals,
  sites,
  turns,
  type Frame,
  type Settings,
  type Plan,
  type Policy,
  type Run,
} from "./model";
import { reserve, sector, type ServiceFrame } from "./services";
import { outcome, type Row } from "./analysis";
import { download } from "./report";
import { serializePlan } from "./planning";
import { label } from "./config";
import "./lifelines.css";

type Zone = ServiceFrame["sectors"][number];
const status = (s: Zone) =>
  s.battery
    ? "Reserve"
    : s.generator
      ? "Backup"
      : s.powered
        ? "Online"
        : "Outage";
const code = (s: number) => "ABCD"[s];
const pct = (v: number) => Math.round(100 * v) + "%";
const names = ["West", "Central", "East"];
const turn = (t: number) => "T" + String(t).padStart(2, "0");
const heading = "City lifelines";
export function ServiceCard({ f, open }: { f: Frame; open: () => void }) {
  if (!f.services) return null;
  const sectors = f.services.sectors;
  const offline = sectors.filter((s) => !s.powered).length;
  return (
    <section className="powerCard11">
      <h2>
        <Zap />
        {heading}
        <small>
          {offline
            ? offline + " offline"
            : sectors.some((s) => s.battery)
              ? "Reserve active"
              : sectors.some((s) => s.generator)
                ? "Backup active"
                : "All online"}
        </small>
      </h2>
      <button onClick={open} aria-label="Open city lifelines">
        <span>
          {sectors.map((s, i) => (
            <b key={i} className={status(s)}>
              {code(i)}
              <i />
              {status(s)}
            </b>
          ))}
        </span>
        <strong>
          Inspect services &amp; compare backup <ChevronRight />
        </strong>
      </button>
    </section>
  );
}
type Props = {
  cfg: Settings;
  plan: Plan;
  policy: Policy;
  run: Run;
  t: number;
  seek: (t: number) => void;
  inspect: (node: number) => void;
  trace: (id: number) => void;
  apply: (n: number) => void;
};
type Trial = Row & { backup: number };
const measures = ["sheltered", "exposure", "queueTurns"] as const;
function TrialPanel({ cfg, policy, plan, run, apply }: Props) {
  const [trials, set] = useState<Trial[]>([]),
    [busy, start] = useState(false),
    [sort, order] = useState(0);
  useEffect(() => {
    if (!busy) return;
    let id = 0,
      n = -1;
    function next() {
      const sample =
        n === cfg.backup
          ? run
          : simulate({ ...cfg, backup: n }, policy, undefined, plan);
      const row = { ...outcome(sample, policy, cfg.seed), backup: n };
      set((prev) => [...prev, row]);
      if (++n < 4) id = window.setTimeout(next, 24);
      else start(false);
    }
    id = window.setTimeout(next, 24);
    return () => clearTimeout(id);
  }, [busy, cfg, policy, plan, run]);
  const key = measures[sort],
    ranked = [...trials].sort(
      (a, b) =>
        (a[key] - b[key]) * (sort === 0 ? -1 : 1) || a.backup - b.backup,
    );
  const [base] = trials;
  const signed = (x: number) => (x > 0 ? "+" + x : String(x));
  const complete = trials.length === 5;
  function save() {
    const data = trials.map((r) => ({ ...cfg, ...serializePlan(plan), ...r }));
    download(
      "Relay-v15-generators.csv",
      "text/csv",
      [
        Object.keys(data[0]).join(","),
        ...data.map((x) => Object.values(x).join(",")),
      ].join("\n"),
    );
  }
  return (
    <div className="trials11">
      <div className="callout11">
        <BatteryCharging />
        <div>
          <b>One generator · {reserve} turns of fuel</b>
          <p>
            A generator supplies one sector from its first power cut. Fuel lasts
            across separate outages. Select a placement to rerun the full
            scenario from T00.
          </p>
        </div>
      </div>
      <div className="line11">
        <b>
          {policy} · Seed {cfg.seed}
        </b>
        <span>Assigned · {label("backup", cfg.backup)}</span>
      </div>
      {!complete ? (
        <button
          className="mint7"
          onClick={() => {
            set([]);
            start(!busy);
          }}
        >
          {busy
            ? "Cancel comparison · " + trials.length + "/5"
            : "Compare generator placements"}
        </button>
      ) : (
        <>
          <div className="line11">
            <label>
              Rank by{" "}
              <select
                aria-label="Rank generator placements"
                value={sort}
                onChange={(e) => order(+e.target.value)}
              >
                <option value="0">Most sheltered</option>
                <option value="1">Least exposure</option>
                <option value="2">Fewest queue turns</option>
              </select>
            </label>
            <button onClick={save}>
              <Download />5 runs · CSV
            </button>
          </div>
          <div className="trialGrid11">
            <div>
              <span>Location</span>
              <span>Sheltered</span>
              <span>Exposure</span>
              <span>Queue</span>
              <span>Use</span>
            </div>
            {ranked.map((r) => (
              <div
                key={r.backup}
                className={r.backup === cfg.backup ? "active" : ""}
              >
                <strong>{label("backup", r.backup)}</strong>
                {measures.map((metric) => (
                  <span key={metric}>
                    {r[metric]}
                    <small>
                      {r.backup < 0 ? "Base" : signed(r[metric] - base[metric])}
                    </small>
                  </span>
                ))}
                <button
                  aria-label={"Apply " + label("backup", r.backup)}
                  disabled={cfg.backup === r.backup}
                  onClick={() => apply(r.backup)}
                >
                  {cfg.backup === r.backup ? "In use" : "Apply"}
                </button>
              </div>
            ))}
          </div>
          <p>
            Changes are relative to no generator. Exposure and queue time count
            person-turns. The five runs use the same population, weather,
            routing policy and plan. Results apply to this seed only.
          </p>
        </>
      )}
    </div>
  );
}
function Households({ run, cfg, t, trace }: Props) {
  const groups = ["Local hazard", "Neighbors leaving"];
  const early = run.people.filter((p) => p.cue && p.ready <= t);
  return (
    <div>
      <div className="callout11">
        <UsersRound />
        <div>
          <b>
            {early.length.toLocaleString("en-US")} residents ready early by{" "}
            {turn(t)}
          </b>
          <p>
            {cfg.awareness
              ? "A household can become ready sooner when local risk rises or enough neighbors have already left. Being ready still requires a route, a bed and room to travel."
              : "Departure times follow the original schedule. Change Departure behavior in Settings to include hazard and neighborhood cues."}
          </p>
        </div>
      </div>
      {groups.map((cue, i) => {
        const affected = early.filter((p) => p.cue === cue),
          person = affected[0];
        return (
          <div className="cohort11" key={cue}>
            <b>
              {cue} · {affected.length}
            </b>
            <p>
              {i === 0
                ? "Risk at home reaches 0.62."
                : "Risk reaches 0.18 and at least a quarter of local residents, with a minimum of two, have left the home junction."}
            </p>
            {person && (
              <button onClick={() => trace(person.id)}>
                Inspect resident #{person.id + 1} · {turn(person.ready)}
                <ArrowUpRight />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
export function Lifelines(props: Props) {
  const { run, cfg, t, seek, inspect } = props;
  const f = run.frames[t],
    network = f.services!;
  const [page, go] = useState(0);
  const [index, choose] = useState(() =>
    Math.max(
      0,
      network.sectors.findIndex((s) => s.cause),
    ),
  );
  const s = network.sectors[index],
    h = f.hazards[s.node];
  const halted =
    f.risk[sites[index]] >= 0.84 || (cfg.outage === index && t >= 5);
  const failed = signals.filter(
    (n) => sector(n) === index && f.lights[n] === 2,
  ).length;
  return (
    <div className="lifelines11">
      <nav>
        {[Activity, BatteryCharging, UsersRound].map((Icon, i) => (
          <button key={i} aria-pressed={page === i} onClick={() => go(i)}>
            <Icon />
            {["Services", "Generator", "Households"][i]}
          </button>
        ))}
      </nav>
      <div hidden={page !== 1}>
        <TrialPanel {...props} />
      </div>
      {page !== 1 && (
        <>
          <div className="scrub11">
            <strong>{turn(t)}</strong>
            <input
              type="range"
              min={0}
              max={turns}
              value={t}
              aria-label="Lifeline turn"
              onChange={(e) => seek(+e.target.value)}
            />
            <span>T30</span>
          </div>
          {page === 2 ? (
            <Households {...props} />
          ) : (
            <>
              <div className="line11">
                <b>Sector power</b>
                <div className="key11">
                  {["Online", "Outage", "Backup"].map((v) => (
                    <span key={v} className={v}>
                      <i />
                      {v}
                    </span>
                  ))}
                </div>
              </div>
              <div className="strips11">
                {network.sectors.map((zone, i) => (
                  <button
                    key={i}
                    onClick={() => choose(i)}
                    aria-label={"Inspect sector " + code(i)}
                    aria-pressed={index === i}
                  >
                    <b>Sector {code(i)}</b>
                    <span>
                      {run.frames.map((g) => (
                        <i
                          className={
                            status(g.services!.sectors[i]) +
                            (g.t === t ? " now" : "")
                          }
                          key={g.t}
                          title={
                            turn(g.t) + " · " + status(g.services!.sectors[i])
                          }
                        />
                      ))}
                    </span>
                    <em className={status(zone)}>{status(zone)}</em>
                  </button>
                ))}
              </div>
              <div className="detail11">
                <div className="line11">
                  <b>
                    <Power />
                    Sector {code(index)} ·{" "}
                    {s.cause
                      ? s.cause + " trip at " + turn(s.since)
                      : "Grid online"}
                  </b>
                  <button onClick={() => inspect(s.node)}>
                    Inspect J{s.node + 1}
                    <ArrowUpRight />
                  </button>
                </div>
                <div className="measures11">
                  <div>
                    Drainage<b>{pct(s.drainage)}</b>
                  </div>
                  <div>
                    Site {code(index)} intake
                    <b>
                      {halted
                        ? "Closed"
                        : t === turns
                          ? "End"
                          : f.allowance[index] + " slots"}
                    </b>
                  </div>
                  <div>
                    Signals out<b>{cfg.traffic ? failed : "Off"}</b>
                  </div>
                </div>
                <p>
                  Flood {pct(h.water)} · Fire {pct(h.fire)} · Shaking{" "}
                  {pct(h.quake)}
                  {cfg.backup === index
                    ? " · Fuel " + s.remaining + "/" + reserve
                    : ""}
                </p>
                <p>
                  {s.cause === "Overload"
                    ? "The paired feeder overloaded this sector for up to three turns. "
                    : s.cause
                      ? "Recovery needs three consecutive turns below 48% on all three measures (" +
                        s.clear +
                        "/3). "
                      : ""}
                  Drainage uses the previous turn’s power. Separate quake
                  outages can still disable signals.
                </p>
              </div>
              <div className="line11">
                <b>
                  <CloudRain />
                  Bridge damage
                </b>
                <span>Soil storage · {f.runoff?.soil.toFixed(2)}</span>
              </div>
              <div className="bridge11">
                {network.bridges.map((b, i) => (
                  <div key={b.node}>
                    <span>
                      {names[i] ?? "J" + (b.node + 1)}{" "}
                      <b>{Math.floor(100 * b.loss)}%</b>
                    </span>
                    <progress max={1} value={b.loss} />
                    <small>
                      {b.capacity === 0
                        ? "Closed"
                        : b.capacity < 1
                          ? "Half capacity"
                          : "Full capacity"}
                    </small>
                  </div>
                ))}
              </div>
              <p>
                Water and shaking weaken bridges. At 35% damage the base limit
                halves. At 100% the crossing closes. Other closures still apply.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
