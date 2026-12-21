import {
  defaults,
  links,
  corridors,
  stockCapacity,
  type RoadEdit,
  simulate,
  summary,
  turns,
  sites,
  type Plan,
  type Run,
  type Settings,
  type Policy,
  type Closure,
  policies,
} from "./model.ts";

export const names = [
  "West End",
  "Midtown",
  "East Heights",
  "Harbor West",
  "Southbank",
  "Docklands",
];
export const districtOf = (n: number) =>
  Math.floor((n % 12) / 4) + (n >= 48 ? 3 : 0);
export const siteName = (i: number) =>
  i < 0 ? "No team" : "Site " + "ABCD"[i];
export const street = (k: number) =>
  corridors[k].map((n) => "J" + (n + 1)).join("–");
export const active = (x: Closure, t: number) => x.from <= t && t < x.until;
export const overlaps = (a: Closure, b: Closure) =>
  a.edge === b.edge && a.from < b.until && b.from < a.until;
export const closureName = (x: Closure) =>
  street(x.edge) +
  " · T" +
  x.from +
  (x.until === x.from + 1 ? "" : "–" + (x.until - 1));
import { readCrisis } from "./cascade.ts";
export const studyVersion = (plan: Plan, cfg?: Settings) =>
  plan.crisis ? 15 : cfg?.dispatch === 2 ? 14 : plan.network?.length ? 13 : 11;
export const describeNetwork = (plan: Plan) =>
  (plan.network ?? [])
    .map(
      (e) =>
        street(e.edge) + " " + (e.capacity ? e.capacity + " slots" : "closed"),
    )
    .join(" | ");
export function readNetwork(value: unknown): RoadEdit[] {
  const fail = () => {
    throw Error("Invalid road network");
  };
  if (!Array.isArray(value) || value.length > corridors.length)
    throw Error("Invalid network size");
  const seen = new Set<number>();
  const edits = value.map((x) => {
    if (!x || typeof x !== "object" || Object.keys(x).length !== 2) fail();
    const { edge, capacity } = x;
    if (
      !Number.isInteger(edge) ||
      edge < 0 ||
      edge >= corridors.length ||
      seen.has(edge) ||
      !Number.isInteger(capacity) ||
      (capacity !== 0 && (capacity < 6 || capacity > 48)) ||
      stockCapacity(edge) === capacity
    )
      fail();
    seen.add(edge);
    return { edge, capacity };
  });
  return edits.sort((a, b) => a.edge - b.edge);
}
export const serializePlan = (plan: Plan) => ({
  network: describeNetwork(plan),
  ...(plan.crisis
    ? {
        secondary: plan.crisis.event,
        affectedSector: plan.crisis.area,
        eventTurn: plan.crisis.start,
        batteryBudget: plan.crisis.energy,
        batteryOutputs: plan.crisis.channels,
        reserveRule: plan.crisis.rule,
      }
    : {}),
  team: siteName(plan.team),
  orders: (plan.orders ?? [])
    .map(
      (x) =>
        x.role +
        " " +
        x.number +
        " J" +
        (x.node + 1) +
        " T" +
        x.from +
        "–" +
        (x.until - 1),
    )
    .join(" | "),
  teamStart: plan.team < 0 ? "" : plan.from,
  scheduledClosures: plan.closures.map(closureName).join(" | "),
});

export function districts(run: Run, t: number) {
  const f = run.frames[t];
  const rows = names.map((name, id) => ({
    id,
    name,
    total: 0,
    outside: 0,
    slow: 0,
    atRisk: 0,
    sheltered: 0,
    ids: [] as number[],
  }));
  for (const p of run.people) {
    const row = rows[districtOf(p.home)],
      pos = f.positions[p.id];
    row.total++;
    row.ids.push(p.id);
    if (pos === -1) row.sheltered++;
    else {
      row.outside++;
      if (p.slow) row.slow++;
      if (f.risk[pos] >= 0.5) row.atRisk++;
    }
  }
  return rows;
}
export type District = ReturnType<typeof districts>[number];
export function residentPath(run: Run, id: number) {
  const person = run.people[id];
  const path: number[] = [];
  let exposure = 0,
    riding = 0,
    moves = 0;
  for (const f of run.frames) {
    const n = f.positions[id];
    if (n < 0) {
      path.push(person.node);
      break;
    }
    path.push(n);
    if (f.t < turns) {
      if (f.risk[n] >= 0.5) exposure++;
      if (f.riding[id] >= 0) riding++;
    }
  }
  for (let i = 1; i < path.length; i++) if (path[i] !== path[i - 1]) moves++;
  return {
    path,
    exposure,
    riding,
    moves,
    site: person.arrived < 0 ? -1 : sites.indexOf(person.node),
  };
}
export type Objective = "Sheltered" | "Exposure";
export type Placement = {
  team: number;
  sheltered: number;
  exposure: number;
  queueTurns: number;
};
export function rank(rows: Placement[], goal: Objective) {
  return [...rows].sort((a, b) => {
    const shelter = b.sheltered - a.sheltered,
      risk = a.exposure - b.exposure;
    return (
      (goal === "Sheltered" ? shelter || risk : risk || shelter) ||
      a.queueTurns - b.queueTurns ||
      a.team - b.team
    );
  });
}
// Yield between runs so the browser can paint progress and accept cancellations.
export const sampleCount = 5;
export function* evaluate(cfg: Settings, policy: Policy, plan: Plan) {
  const totals = [-1, 0, 1, 2, 3].map((team) => ({
    team,
    sheltered: 0,
    exposure: 0,
    queueTurns: 0,
  }));
  for (let i = 0; i < sampleCount; i++) {
    for (const row of totals) {
      const { sheltered, exposure, queueTurns } = summary(
        simulate({ ...cfg, seed: cfg.seed + i }, policy, undefined, {
          ...plan,
          team: row.team,
        }),
      );
      row.sheltered += sheltered;
      row.exposure += exposure;
      row.queueTurns += queueTurns;
      yield {
        seed: cfg.seed + i,
        team: row.team,
        sheltered,
        exposure,
        queueTurns,
      };
    }
  }
  return totals.map((r) => ({
    team: r.team,
    sheltered: r.sheltered / sampleCount,
    exposure: r.exposure / sampleCount,
    queueTurns: r.queueTurns / sampleCount,
  }));
}
export const options = {
  hazard: ["Flood", "Wildfire", "Earthquake", "Compound"],
  severity: [1, 2, 3],
  population: [600, 1200, 1800, 5000, 10000],
  beds: [220, 340, 480, 1400, 2800],
  slow: [0, 10, 25, 50],
  teams: [0, 1, 3, 5],
  outage: [-1, 0, 1, 2, 3],
  seed: [42, 73, 99, 121, 181],
  intake: [12, 24, 36, 60, 100, 160],
  bridge: [-1, 2, 5, 9],
  wind: [-1, 0, 1],
  weather: [0, 1, 2],
  ambulances: [0, 2, 4, 6],
  engines: [0, 1, 2, 4],
  damage: [1, 0],
  dispatch: [0, 1, 2],
  buses: [0, 1, 2, 4],
  traffic: [0, 24, 48, 72, 144],
  families: [0, 15, 30, 50],
  cascade: [0, 1],
  busPolicy: [0, 1, 2],
  priority: [0, 1, 2],
  crowd: [0, 1, 2],
  city: [1, 2, 3, 0],
  aircraft: [0, 1, 2, 4],
  infrastructure: [0, 1],
  backup: [-1, 0, 1, 2, 3],
  awareness: [0, 1],
} satisfies Record<keyof Settings, (string | number)[]>;
export const settingsKeys = Object.keys(options) as (keyof Settings)[];
export function parseStudy(text: string) {
  const fail = (): never => {
    throw new Error("Choose a valid Relay V6–V9, V11, V13, V14 or V15 plan.");
  };
  const ok = (x: number, range: number) =>
    Number.isInteger(x) && x >= 0 && x < range;
  if (text.length > 65536) fail();
  const obj = JSON.parse(text);
  if (
    ![6, 7, 8, 9, 11, 13, 14, 15].includes(obj?.version) ||
    !obj.cfg ||
    !obj.plan ||
    (obj.version === 15
      ? !obj.cfg.infrastructure
      : (obj.version === 14) !== (obj.cfg.dispatch === 2) ||
        obj.plan.crisis !== undefined) ||
    (obj.version < 11 &&
      (obj.cfg.infrastructure ||
        obj.cfg.awareness ||
        (obj.cfg.backup !== undefined && obj.cfg.backup !== -1))) ||
    (obj.version >= 11 &&
      ((!obj.cfg.city && obj.cfg.infrastructure) ||
        (!obj.cfg.infrastructure && obj.cfg.backup !== -1))) ||
    (obj.version < 9 &&
      (obj.cfg.population > 1800 ||
        obj.cfg.beds > 480 ||
        obj.cfg.intake > 60 ||
        obj.cfg.traffic > 72 ||
        obj.cfg.city ||
        obj.cfg.aircraft)) ||
    (obj.version < 8 &&
      (obj.policy === "Balanced" || obj.cfg.busPolicy === 2)) ||
    !policies.includes(obj.policy) ||
    !ok(obj.turn, turns + 1)
  )
    fail();
  const cfg = {} as Settings;
  for (const k of settingsKeys) {
    const v =
      (obj.version < 11 &&
        ["infrastructure", "backup", "awareness"].includes(k)) ||
      (obj.version < 9 && ["city", "aircraft"].includes(k)) ||
      (obj.version < 8 && ["crowd", "priority"].includes(k)) ||
      (obj.version === 6 &&
        ["buses", "traffic", "families", "cascade", "busPolicy"].includes(k))
        ? defaults[k]
        : obj.cfg[k];
    if (!options[k].some((n) => n === v)) fail();
    Object.assign(cfg, { [k]: v });
  }
  const { team, from, closures } = obj.plan;
  if (
    !(team === -1 || ok(team, sites.length)) ||
    !ok(from, turns) ||
    !Array.isArray(closures) ||
    closures.length > 24
  )
    fail();
  const plan: Plan = { team, from, closures: [] };
  if (obj.version === 15) plan.crisis = readCrisis(obj.plan.crisis);
  if (
    obj.version === 13 ||
    (obj.version >= 14 && obj.plan.network !== undefined)
  ) {
    plan.network = readNetwork(obj.plan.network);
    if (!plan.network.length) fail();
  } else if (obj.plan.network !== undefined) fail();
  for (const x of closures) {
    if (
      !x ||
      !ok(x.edge, corridors.length) ||
      (x.edge >= links.length &&
        !plan.network?.some((e) => e.edge === x.edge)) ||
      !ok(x.from, turns) ||
      !ok(x.until, turns + 1) ||
      x.until <= x.from ||
      plan.closures.some((c) => overlaps(c, x))
    )
      fail();
    plan.closures.push({ edge: x.edge, from: x.from, until: x.until });
  }
  if (obj.plan.orders !== undefined) {
    if (!Array.isArray(obj.plan.orders) || obj.plan.orders.length > 24) fail();
    plan.orders = [];
    for (const order of obj.plan.orders) {
      const { role, number, node, from, until } = order;
      if (
        !["Ambulance", "Engine", "Bus", "Helicopter"].includes(role) ||
        !Number.isInteger(number) ||
        number < 1 ||
        number >
          (role === "Helicopter"
            ? cfg.aircraft
            : role === "Bus"
              ? cfg.buses
              : role === "Engine"
                ? cfg.engines
                : cfg.ambulances) ||
        !ok(node, 96) ||
        !ok(from, turns) ||
        !ok(until, turns + 1) ||
        until <= from ||
        plan.orders.some(
          (x) =>
            role === x.role &&
            x.number === number &&
            x.from < until &&
            x.until > from,
        )
      )
        fail();
      plan.orders.push({ role, number, node, from, until });
    }
  }
  return { cfg, plan, turn: obj.turn as number, policy: obj.policy as Policy };
}
