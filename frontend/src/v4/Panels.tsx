import {
  type Run,
  type Frame,
  type Settings,
  corridors as links,
  roadType,
  sites,
  type Plan,
  turns,
  type Order,
} from "./model";
import { ServiceCard } from "./Lifelines";
import { useState } from "react";
import {
  UsersRound,
  Plane,
  TriangleAlert,
  Ambulance,
  Route,
  Radio,
  ChevronRight,
  BusFront,
  Flame,
  ScanLine,
  Building2,
  Navigation,
  ArrowUpRight,
  MapPin,
  ChevronDown,
} from "lucide-react";
import { cities, junction } from "./cities.ts";
import { siteName, street } from "./planning";
export const num = (n: number) => n.toLocaleString("en-US");
export function alerts(run: Run, c: Settings, plan: Plan) {
  const list: { t: number; label: string; node: number; kind: string }[] = [];
  run.frames.forEach((f, t) => {
    const prior = run.frames[t - 1];
    const push = (label: string, node: number, kind = "alert") =>
      list.push({ t, label, node, kind });
    if (plan.crisis?.start === t && f.services)
      push(
        plan.crisis.event + " in sector " + "ABCD"[plan.crisis.area],
        f.services.sectors[plan.crisis.area].node,
      );
    if (f.services?.allocation?.before && !f.services.allocation.remaining)
      push("Shared reserve depleted", -1);
    if (prior && f.rescued > prior.rescued)
      push(f.rescued - prior.rescued + " admitted by air", -1, "status");
    f.services?.sectors.forEach((s, i) => {
      const prev = prior?.services?.sectors[i],
        prefix = "Sector " + "ABCD"[i] + " · ";
      if (s.cause === "Overload" && s.since === t)
        push(prefix + "overload from " + "ABCD"[i ^ 1], s.node);
      if (s.battery && !prev?.battery)
        push(prefix + "shared reserve on", s.node, "status");
      else if (s.generator && !prev?.generator)
        push(prefix + s.cause + " trip, backup on", s.node, "status");
      else if (
        !s.powered &&
        prev?.powered !== false &&
        !(s.cause === "Overload" && s.since === t)
      )
        push(
          prefix + (prev?.generator ? "fuel depleted" : s.cause + " trip"),
          s.node,
        );
      else if (!s.cause && prev?.cause)
        push(prefix + "power restored", s.node, "status");
    });
    f.services?.bridges.forEach((b, i) => {
      if (b.capacity !== (prior?.services?.bridges[i].capacity ?? 1))
        push(
          (["West", "Central", "East"][i] ?? "J" + (b.node + 1)) +
            " bridge · " +
            (b.capacity ? "half capacity" : "damage closure"),
          b.node,
        );
    });
    if (!t) push(c.hazard + " scenario started", -1, "status");
    if (
      t === 7 &&
      (c.hazard === "Earthquake" || c.hazard === "Compound") &&
      f.hazards.some((h) => h.quake > 0)
    )
      push("Aftershock in East Heights", 31);
    if (t === 5 && c.outage >= 0)
      push(siteName(c.outage) + " intake halted", sites[c.outage]);
    if (plan.team >= 0 && plan.from === t)
      push(
        "Extra intake at " + siteName(plan.team),
        sites[plan.team],
        "status",
      );
    for (const x of plan.closures) {
      if (x.from === t) push("Closed " + street(x.edge), links[x.edge][0]);
      if (x.until === t)
        push(
          "Schedule ended for " + street(x.edge),
          links[x.edge][0],
          "status",
        );
    }
    for (const o of plan.orders ?? [])
      if (o.from === t)
        push(
          o.role + " " + o.number + " sent to J" + (o.node + 1),
          o.node,
          "status",
        );
    for (const i of f.ignitions)
      if (!prior?.ignitions.includes(i))
        push("Secondary fire at J" + (i + 1), i);
    const failed = f.lights.filter((v, i) => v === 2 && prior?.lights[i] !== 2);
    if (failed.length)
      push(failed.length + " signal outages", f.lights.indexOf(2));
    f.roads.forEach((r, i) => {
      if (r.reason === "Debris" && prior?.roads[i].reason !== "Debris")
        push("Debris blocks " + street(i), links[i][0]);
    });
    if (f.t > 0)
      f.used.forEach((v, i) => {
        if (v === c.beds && prior.used[i] !== v)
          push(siteName(i) + " at capacity", sites[i]);
      });
    if (f.busSafe > 0 && !prior?.busSafe)
      push("First bus admissions", -1, "status");
    if (
      prior &&
      f.sheltered >= 0.9 * c.population &&
      prior.sheltered < 0.9 * c.population
    )
      push("90% sheltered", -1, "status");
    if (t === turns) push("Simulation complete", -1, "status");
  });
  return list.reverse();
}
export function Monitor({
  services,
  rescue,
  f,
  c,
  events,
  jump,
}: {
  f: Frame;
  c: Settings;
  services: () => void;
  rescue: (n: number) => void;
  events: ReturnType<typeof alerts>;
  jump: (t: number, n: number) => void;
}) {
  const percent = (100 * f.sheltered) / c.population,
    closed = f.roads.filter((r) => !r.limit).length;
  const [more, show] = useState(false);
  return (
    <>
      <section className="evac7">
        <h2>
          Evacuation <small>Turn {f.t}</small>
        </h2>
        <div className="hero7">
          <div>
            <strong>{num(f.sheltered)}</strong>
            <p>of {num(c.population)} sheltered</p>
          </div>
          <div
            className="gauge7"
            style={{
              background: "conic-gradient(#5de2c1 " + percent + "%,#283842 0)",
            }}
          >
            <b>{percent.toFixed(1)}%</b>
          </div>
        </div>
        <div className="mini7">
          <div>
            <span>
              <UsersRound />
              Outside
            </span>
            <b>{num(c.population - f.sheltered)}</b>
          </div>
          <div>
            <span>
              <TriangleAlert />
              At risk
            </span>
            <b>{f.atRisk}</b>
          </div>
          <div>
            <span>
              <Route />
              Closed roads
            </span>
            <b>{closed}</b>
          </div>
          <div>
            <span>
              <BusFront />
              By bus
            </span>
            <b>{f.busSafe}</b>
          </div>
        </div>
      </section>
      <ServiceCard f={f} open={services} />
      {(c.city > 0 || c.aircraft > 0) && (
        <section className="rescue9">
          <h2>
            <Plane /> Air rescue <small>{c.aircraft} aircraft</small>
          </h2>
          <div>
            <span>
              Cut off <b>{num(f.stranded.reduce((s, v) => s + v, 0))}</b>
            </span>
            <span>
              Admitted by air <b>{f.rescued}</b>
            </span>
          </div>
          {f.stranded.some(Boolean) && f.t < turns && (
            <button
              onClick={() =>
                rescue(f.stranded.indexOf(Math.max(...f.stranded)))
              }
            >
              Inspect J{f.stranded.indexOf(Math.max(...f.stranded)) + 1} ·{" "}
              {Math.max(...f.stranded)} cut off <ChevronRight />
            </button>
          )}
        </section>
      )}
      <section className="shelters7">
        <h2>
          Shelter occupancy <small>{num(c.beds * 4)} beds</small>
        </h2>
        {f.used.map((used, i) => {
          const halted =
            f.risk[sites[i]] >= 0.84 || (f.t >= 5 && c.outage === i);
          return (
            <button
              key={i}
              className="site7"
              onClick={() => jump(f.t, sites[i])}
            >
              <span className={halted ? "siteId shut" : "siteId"}>
                {"ABCD"[i]}
              </span>
              <div>
                <div className="line7">
                  <b>
                    {
                      ["West End", "East Heights", "Harbor West", "Docklands"][
                        i
                      ]
                    }
                  </b>
                  <span>
                    {halted ? (
                      "Closed · "
                    ) : f.services &&
                      !f.services.sectors[i].powered &&
                      f.t < turns ? (
                      <span className="limited11">
                        {f.allowance[i]} slots ·{" "}
                      </span>
                    ) : (
                      ""
                    )}
                    {used} / {c.beds}
                  </span>
                </div>
                <progress max={c.beds} value={used} />
              </div>
            </button>
          );
        })}
      </section>
      {c.city > 0 && (
        <section className="rescue9 cityStats9">
          <h2>
            <Building2 />
            {cities[c.city].name}
          </h2>
          <p>{cities[c.city].profile}</p>
          <div>
            <span>
              Walk signals <b>{f.lights.filter((l) => l === 3).length}</b>
            </span>
            <span>
              Waiting 2+ turns{" "}
              <b>{f.traffic.filter((v) => v.wait >= 2).length}</b>
            </span>
          </div>
          <details>
            <summary>Inspect facilities</summary>
            {(["hospital", "school", "industry"] as const).flatMap((kind) =>
              cities[c.city][kind].map((block, i) => (
                <button key={block} onClick={() => jump(f.t, junction(block))}>
                  <span>
                    {
                      {
                        hospital: "Hospital",
                        school: "School",
                        industry: "Factory",
                      }[kind]
                    }{" "}
                    {i + 1} · J{junction(block) + 1}
                  </span>
                  {Math.round(100 * f.damage[block])}% damage
                </button>
              )),
            )}
          </details>
        </section>
      )}
      <section className="events7">
        <h2>
          <Radio />
          Incident log
          <button className="link7" onClick={() => show(!more)}>
            {more ? "Less" : "All " + events.length}
            <ChevronDown />
          </button>
        </h2>
        {events.slice(0, more ? events.length : 4).map((x, i) => (
          <button
            className={"event7 " + x.kind}
            key={i}
            onClick={() => jump(x.t, x.node)}
          >
            <span>T{String(x.t).padStart(2, "0")}</span>
            <i />
            {x.label}
            <ChevronRight />
          </button>
        ))}
      </section>
    </>
  );
}
export function Inspector({
  f,
  node,
  select,
  planRoad,
  dispatch,
}: {
  f: Frame;
  node: number;
  select: (n: number) => void;
  planRoad: (k: number) => void;
  dispatch: () => void;
}) {
  const id = sites.indexOf(node);
  return (
    <section className="inspector">
      <h2>
        <MapPin />
        Junction {node + 1} {id >= 0 ? " · " + siteName(id) : ""}
        <button onClick={() => select(-1)}>Close</button>
      </h2>
      <p>
        {f.positions.filter((n) => n === node).length} residents · Risk{" "}
        {Math.round(f.risk[node] * 100)}% · Forecast{" "}
        {Math.round(f.prediction[node] * 100)}%
      </p>
      <p>
        {f.stranded[node]} cut off ·{" "}
        {f.traffic.filter((v) => v.node === node && v.wait > 0).length} waiting
        vehicles{f.lights[node] === 3 ? " · Walk signal" : ""}
      </p>
      {f.runoff && (
        <p>
          Water {Math.round(f.hazards[node].water * 100)}% · Fire{" "}
          {Math.round(f.hazards[node].fire * 100)}% · Smoke{" "}
          {Math.round(f.hazards[node].smoke * 100)}%
        </p>
      )}
      <div className="routes">
        {f.grid.pairs.map(([a, b], k) => {
          if (node !== a && node !== b) return null;
          const n = node === a ? b : a,
            r = f.roads[k];
          return (
            <div key={k}>
              <button onClick={() => select(n)}>
                {roadType[k]} to J{n + 1} ·{" "}
                {r.reason || r.flow + "/" + r.limit + " crossings"}
              </button>
              <button onClick={() => planRoad(r.id)}>Plan</button>
            </div>
          );
        })}
      </div>
      <button
        className="action6"
        disabled={f.t === turns || !f.responders.length}
        onClick={dispatch}
      >
        Dispatch here <ArrowUpRight />
      </button>
    </section>
  );
}
export function Fleet({
  f,
  track,
  follow,
  plan,
  update,
  node,
  select,
}: {
  f: Frame;
  track: number;
  follow: (i: number) => void;
  plan: Plan;
  update: (p: Plan) => void;
  node: number;
  select: (i: number) => void;
}) {
  const [choice, which] = useState(() =>
      node >= 0 && f.stranded[node]
        ? Math.max(
            0,
            f.responders.findIndex((v) => v.role === "Helicopter"),
          )
        : 0,
    ),
    [duration, hold] = useState(5);
  const v = f.responders[choice] ?? f.responders[0],
    orders = plan.orders ?? [];
  let order: Order | undefined = v
    ? {
        role: v.role,
        number: v.number,
        node,
        from: f.t,
        until: Math.min(f.t + duration, turns),
      }
    : undefined;
  const blocked =
    !order ||
    node < 0 ||
    f.t === turns ||
    orders.length >= 24 ||
    orders.some(
      (o) =>
        o.role === v?.role &&
        o.number === v?.number &&
        o.until > f.t &&
        o.from < Math.min(turns, f.t + duration),
    );
  return (
    <>
      <section className="assign7">
        <h2>
          <Navigation />
          Manual dispatch <small>{orders.length} / 24</small>
        </h2>
        {v && (
          <>
            <label>
              Unit
              <select
                value={f.responders.indexOf(v)}
                aria-label="Dispatch vehicle"
                onChange={(e) => which(+e.target.value)}
              >
                {f.responders.map((car, i) => (
                  <option key={i} value={i}>
                    {car.role} {car.number} · J{car.node + 1}
                  </option>
                ))}
              </select>
            </label>
            <div className="twoFields">
              <label>
                Destination
                <select
                  value={node}
                  aria-label="Dispatch target"
                  onChange={(e) => select(+e.target.value)}
                >
                  <option value={-1}>Pick on map</option>
                  {f.risk.map((_, n) => (
                    <option key={n} value={n}>
                      J{n + 1}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Duration
                <select
                  value={duration}
                  aria-label="Dispatch duration"
                  onChange={(e) => hold(+e.target.value)}
                >
                  {[3, 5, 10, 30].map((n) => (
                    <option key={n} value={n}>
                      {n === 30 ? "To end" : n + " turns"}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              disabled={blocked}
              className="action6"
              onClick={() => {
                if (order) update({ ...plan, orders: [...orders, order] });
              }}
            >
              {f.t === turns
                ? "Select an earlier turn"
                : node < 0
                  ? "Select a junction"
                  : blocked
                    ? "Order unavailable"
                    : "Dispatch from T" + f.t}
            </button>
            <p>
              {v.role === "Helicopter" &&
                "Aircraft pick up ready residents only while road access is cut off. "}
              Passengers finish their trip first. Orders expire on schedule even
              if access is blocked.
            </p>
          </>
        )}
        {!v && (
          <p>
            Enable helicopters, buses, ambulances or engines in Settings to
            assign a unit.
          </p>
        )}
        <div className="edits">
          {orders.map((o, i) => (
            <div key={i}>
              <button onClick={() => select(o.node)}>
                {o.role} {o.number} → J{o.node + 1} · T{o.from}–{o.until - 1}
              </button>
              <button
                aria-label="Cancel order"
                onClick={() =>
                  update({ ...plan, orders: orders.filter((_, j) => j !== i) })
                }
              >
                ×
              </button>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>
          Response fleet <small>Turn {f.t}</small>
        </h2>
        {v && (
          <p className="dispatch8">
            {v.role} {v.number} ·{" "}
            {v.manual
              ? "Following an active order. "
              : v.passengers.length
                ? "Delivering passengers. "
                : v.evaluated
                  ? "Evaluated " +
                    v.evaluated +
                    " pickup locations. " +
                    v.need +
                    " eligible at J" +
                    (v.target + 1) +
                    ". "
                  : ""}
            {v.target >= 0
              ? "Target J" +
                (v.target + 1) +
                " · projected intensity " +
                Math.round(100 * f.projection.four[v.target]) +
                "/100 at T" +
                (f.t + 4)
              : v.status}
          </p>
        )}
        <div className="fleet7">
          {f.responders.map((car, i) => (
            <button
              className={car.role}
              key={i}
              aria-pressed={track === i}
              onClick={() => {
                which(i);
                follow(i);
              }}
            >
              {car.role === "Helicopter" ? (
                <Plane />
              ) : car.role === "Bus" ? (
                <BusFront />
              ) : car.role === "Engine" ? (
                <Flame />
              ) : (
                <Ambulance />
              )}
              <div>
                <b>
                  {car.role} {car.number} · J{car.node + 1}
                </b>
                <span>
                  {car.manual ? "Manual · " : ""}
                  {car.status}
                  {car.role === "Engine"
                    ? ""
                    : " · " +
                      car.passengers.length +
                      "/" +
                      (car.role === "Bus"
                        ? 18
                        : car.role === "Helicopter"
                          ? 6
                          : 4)}
                </span>
              </div>
              <ScanLine />
            </button>
          ))}
        </div>
      </section>
      <section>
        <h2>
          <Building2 />
          Road crews
        </h2>
        <div className="roads fleet7">
          {!f.vehicles.length && <p>No road crews enabled.</p>}
          {f.vehicles.map((v, i) => (
            <button key={i} onClick={() => select(v.node)}>
              <Route />
              <div>
                <b>
                  Crew {i + 1} · J{v.node + 1}
                </b>
                <span>
                  {v.job < 0
                    ? "Standing by"
                    : v.node === v.to
                      ? "Staffing " + street(f.grid.ids[v.job]) + " · +9 slots"
                      : "Heading to " + street(f.grid.ids[v.job])}
                </span>
              </div>
              <ChevronRight />
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
