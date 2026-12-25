import { byUrgency, rankShelters } from "./crowds.ts";
import { cooperate, type CrewTraining } from "./crews.ts";
import { homesAt, landmark, restriction } from "./cities.ts";
import {
  type ResourceDemand,
  type Crisis,
  pulse,
  separation,
} from "./cascade.ts";
import {
  earlyResponse,
  infrastructure,
  sector,
  spans,
  feeders,
} from "./services.ts";
import { weatherModel } from "./hazards.ts";
import { assignFlight, distance, flight, manifest } from "./rescue.ts";
import { outlook, type Observation } from "./outlook.ts";
import { teamWeights } from "./teamWeights.ts";
import { selectStop, type Rollout } from "./bus.ts";
import { aStar, incremental } from "./paths.ts";
import { learned } from "./learned.ts";
// Deterministic, discrete-time model. A frame describes the state before movement.
export const sites = [0, 11, 84, 95],
  turns = 30;
export const policies = [
  "Forecast",
  "Reactive",
  "Distance",
  "Adaptive",
  "Balanced",
] as const;
export type Policy = (typeof policies)[number];
export type Settings = {
  hazard: "Flood" | "Wildfire" | "Earthquake" | "Compound";
  seed: number;
  population: number;
  beds: number;
  slow: number;
  severity: number;
  outage: number;
  teams: number;
  wind: number;
  bridge: number;
  intake: number;
  ambulances: number;
  engines: number;
  damage: number;
  weather: number;
  dispatch: number;
  busPolicy: number;
  buses: number;
  traffic: number;
  families: number;
  cascade: number;
  crowd: number;
  priority: number;
  city: number;
  aircraft: number;
  infrastructure: number;
  backup: number;
  awareness: number;
};
export const defaults: Settings = {
  hazard: "Compound",
  seed: 42,
  population: 1200,
  beds: 340,
  slow: 25,
  severity: 2,
  outage: -1,
  teams: 3,
  wind: 1,
  bridge: -1,
  intake: 36,
  ambulances: 4,
  engines: 2,
  damage: 1,
  weather: 1,
  dispatch: 0,
  busPolicy: 0,
  buses: 0,
  traffic: 0,
  families: 0,
  cascade: 0,
  crowd: 0,
  priority: 0,
  city: 0,
  aircraft: 0,
  infrastructure: 0,
  backup: -1,
  awareness: 0,
};
export const urban: Settings = {
  ...defaults,
  traffic: 48,
  families: 30,
  buses: 2,
  cascade: 1,
};
export const response: Settings = { ...urban, crowd: 1, busPolicy: 2 };
export const metropolis: Settings = {
  ...response,
  city: 1,
  aircraft: 2,
  traffic: 72,
};
export const lifelines: Settings = {
  ...metropolis,
  infrastructure: 1,
  awareness: 1,
};
export const stressCity: Settings = {
  ...metropolis,
  population: 10000,
  beds: 2800,
  intake: 160,
  traffic: 144,
  buses: 4,
  aircraft: 4,
};
export const strategies = [
  { risk: 4.2, traffic: 0.76, intake: 0.52 },
  { risk: 8, traffic: 0.35, intake: 0.2 },
  { risk: 2, traffic: 1.6, intake: 1.15 },
];
export const nodes = Array.from({ length: 96 }, (_, i) => i);
// X and Z are city-block coordinates shared by the renderer and model.
export const xs = [
  0, 0.95, 2.04, 3, 4.28, 5.12, 6.35, 7.23, 8.35, 9.15, 10.23, 11.3,
];
export const zs = [0, 0.91, 1.94, 2.89, 4.21, 5.16, 6.19, 7.12];
export const xOf = (i: number) => xs[i % 12],
  zOf = (i: number) => zs[Math.floor(i / 12)];
export const bridges = [2, 5, 9];
export const isBridge = (a: number, b: number) =>
  a >= 36 && a < 48 && b - a === 12;
export const links = nodes.flatMap((i) =>
  [i + 1, i + 12]
    .filter((j) => j < 96 && (j % 12 !== 0 || j - i === 12))
    .filter((j) => !isBridge(i, j) || bridges.includes(i % 12))
    .map((j) => [i, j]),
);
// Append possible river crossings after the original 163 IDs. Run-local
// indices are dense. Schedules and portable files always use catalog IDs.
export const corridors = [
  ...links,
  ...nodes
    .filter((n) => n >= 36 && n < 48 && !bridges.includes(n % 12))
    .map((n) => [n, n + 12]),
];
const neighbors = (pairs: number[][]) =>
  nodes.map((i) =>
    pairs.flatMap(([a, b], k) =>
      i === a ? [[b, k]] : i === b ? [[a, k]] : [],
    ),
  );
export const adjacent = neighbors(links);
const clamp = (x: number) => Math.min(1, Math.max(0, x));
function random(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
export function population(c: Settings) {
  const draw = random(c.seed);
  // Apartment neighborhoods carry greater starting density than the waterfront.
  const homes = nodes
    .filter((i) => !sites.includes(i))
    .flatMap((i) => Array(homesAt(c.city, i)).fill(i) as number[]);
  const people = Array.from({ length: c.population }, (_, id) => {
    const home = homes[Math.floor(draw() * homes.length)],
      slow = draw() * 100 < c.slow,
      ready = Math.floor(draw() * 4);
    return {
      id,
      home,
      node: home,
      slow,
      ready,
      cue: "",
      planned: ready,
      arrived: -1,
      next: ready,
      wait: 0,
      partner: -1,
    };
  });
  // Pair residents after sampling, preserving all homes and mobility classes.
  const waiting = nodes.map(() => -1);
  for (const p of people)
    if (draw() * 100 < c.families) {
      const id = waiting[p.home];
      if (id < 0) {
        waiting[p.home] = p.id;
        continue;
      }
      const q = people[id];
      waiting[p.home] = -1;
      p.partner = id;
      q.partner = p.id;
      p.planned =
        q.planned =
        p.next =
        q.next =
        p.ready =
        q.ready =
          Math.max(p.ready, q.ready);
    }
  return people;
}
// Stylized intensity, including a decaying aftershock. No geography or physical units.
export function rain(c: Settings, t: number) {
  return c.weather * 0.5 * Math.max(0, Math.sin(((t + 1) * Math.PI) / 25));
}
export function field(c: Settings, t: number) {
  const speed = 0.65 + 0.18 * c.severity;
  return nodes.map((i) => {
    const x = xOf(i),
      z = zOf(i);
    const bankHeight =
      0.08 * Math.sin(x * 1.1) + 0.05 * Math.cos(z * 2 + x * 0.8);
    const flood = clamp(
      0.65 +
        0.18 * rain(c, t) +
        0.057 * Math.min(t, 17) * speed -
        0.063 * Math.max(0, t - 17) -
        Math.abs(z - 3.55) * 0.42 -
        Math.abs(x - 5) * 0.034 -
        bankHeight,
    );
    const fire = clamp(
      0.62 -
        0.15 * rain(c, t) +
        0.046 * t * speed -
        Math.hypot(
          (x - 4 - c.wind * Math.min(t, 18) * 0.135) * 0.86,
          z - 5.25,
        ) *
          0.32 -
        (z < 3.55 ? 0.58 : 0),
    );
    const quake = clamp(
      (t < 7 ? 1.17 - 0.059 * t : 1.3 - 0.06 * (t - 7)) * speed -
        Math.hypot(x - 7, z - 2.2) * 0.235,
    );
    return {
      water: c.hazard === "Flood" || c.hazard === "Compound" ? flood : 0,
      fire: c.hazard === "Wildfire" ? fire : 0,
      quake: c.hazard === "Earthquake" || c.hazard === "Compound" ? quake : 0,
    };
  });
}
const allLengths = corridors.map(([a, b]) =>
  Math.hypot(xOf(a) - xOf(b), zOf(a) - zOf(b)),
);
export const lengths = allLengths.slice(0, links.length);
export const roadType = corridors.map(([a, b]) =>
  isBridge(a, b)
    ? "Bridge"
    : (
          b - a === 1
            ? [1, 3, 4, 6].includes(Math.floor(a / 12))
            : bridges.includes(a % 12)
        )
      ? "Avenue"
      : "Local",
);
export const stockCapacity = (edge: number) =>
  edge >= links.length
    ? 0
    : roadType[edge] === "Bridge"
      ? 13
      : roadType[edge] === "Avenue"
        ? 24
        : 15;
export type RoadEdit = { edge: number; capacity: number };
const baseGrid = {
  ids: links.map((_, i) => i),
  pairs: links,
  lengths,
  adjacent,
  spans,
};
export function roadGrid(edits: RoadEdit[] = []) {
  const extra = edits
    .filter((e) => e.edge >= links.length && e.capacity > 0)
    .map((e) => e.edge)
    .sort((a, b) => a - b);
  if (!extra.length) return baseGrid;
  const added = extra.map((i) => corridors[i]),
    pairs = links.concat(added);
  return {
    ids: baseGrid.ids.concat(extra),
    pairs,
    lengths: lengths.concat(extra.map((i) => allLengths[i])),
    adjacent: neighbors(pairs),
    spans: spans.concat(added.map((p) => p[0])),
  };
}
type Road = {
  id: number;
  limit: number;
  cost: number;
  flow: number;
  crew: boolean;
  demand: number;
  opposed: boolean;
  reason: string;
  traffic: number;
  hazardCost: number;
};
export function route(
  target: number,
  roads: Road[],
  graph = roads.length === links.length
    ? adjacent
    : neighbors(roads.map((r) => corridors[r.id])),
) {
  const distance = nodes.map(() => Infinity),
    hop = nodes.map(() => -1);
  distance[target] = 0;
  const open = new Set([target]);
  while (open.size) {
    let n = -1;
    for (const i of open) if (n < 0 || distance[i] < distance[n]) n = i;
    open.delete(n);
    for (const [i, k] of graph[n]) {
      const edge = roads[k],
        candidate = distance[n] + edge.cost;
      if (edge.limit && candidate < distance[i]) {
        distance[i] = candidate;
        hop[i] = k;
        open.add(i);
      }
    }
  }
  return { distance, hop };
}
// Reserve service lanes for vehicles. A closure cuts off all modes.
const other = (pair: number[], n: number) =>
  pair[0] === n ? pair[1] : pair[0];
export const parks = [1, 17, 29, 45, 59, 75];
const blocks = Array.from({ length: 77 }, (_, b) => {
  const a = Math.floor(b / 11) * 12 + (b % 11);
  return { b, a, edge: links.findIndex(([i, j]) => i === a && j === a + 1) };
}).filter(
  ({ b }) => Math.floor(b / 11) !== 3 && !parks.includes(b) && b !== 63,
);

type Training = { q: number[][]; epsilon: number; draw: () => number };
type Decision = { state: number; action: number; reward: number };
function updateQ(q: number[][], prev: Decision, future: number) {
  const row = q[prev.state];
  row[prev.action] += 0.075 * (prev.reward + 0.78 * future - row[prev.action]);
}
export type Closure = { edge: number; from: number; until: number };
export type Order = {
  role: string;
  number: number;
  node: number;
  from: number;
  until: number;
};
export type Plan = {
  crisis?: Crisis;
  network?: RoadEdit[];
  orders?: Order[];
  closures: Closure[];
  team: number;
  from: number;
};
export const emptyPlan: Plan = { closures: [], team: -1, from: 0 };
export const scenarioBase = (plan: Plan): Plan =>
  plan.crisis
    ? { ...emptyPlan, crisis: { ...plan.crisis, rule: "No reserve" } }
    : emptyPlan;
export const extraIntake = 12;
export const signals = [14, 17, 21, 38, 41, 45, 50, 53, 57, 74, 77, 81];
function firstStep(
  a: number,
  b: number,
  roads: Road[],
  graph: typeof adjacent,
) {
  return aStar(graph, roads, a, b, (i) =>
    Math.hypot(xOf(i) - xOf(b), zOf(i) - zOf(b)),
  ).hop;
}
function cityTraffic(c: Settings) {
  const draw = random(c.seed + 3181);
  return Array.from({ length: c.traffic }, (_, id) => ({
    id,
    node: Math.floor(draw() * 96),
    dest: Math.floor(draw() * 4),
    bike: id % 4 === 0,
    wait: 0,
  }));
}
function trafficStep(
  cars: ReturnType<typeof cityTraffic>,
  grid: typeof baseGrid,
  roads: Road[],
  lights: number[],
  city: number,
  t: number,
) {
  const moved = new Set<number>(),
    destinations = new Set<number>();
  const access = sites.map((n) => route(n, roads, grid.adjacent));
  const queues = nodes.map(() => 0);
  for (const car of cars) queues[car.node]++;
  const order = city
    ? [...cars].sort((a, b) => b.wait - a.wait || a.id - b.id)
    : cars;
  const result = order.map((car) => {
    const index = car.id;
    const { node, bike } = car;
    if (
      node === sites[car.dest] ||
      !Number.isFinite(access[car.dest].distance[node])
    )
      car.dest = (car.dest + 1 + (index % 3)) % 4;
    const k = access[car.dest].hop[node];
    const v = {
      id: index,
      node,
      to: node,
      bike,
      status: "Blocked",
      wait: car.wait,
    };
    if (k < 0 || t === turns) return v;
    const next = other(grid.pairs[k], node),
      light = lights[node],
      horizontal = Math.abs(next - node) === 1;
    if (light === 3 || lights[next] === 3) {
      v.status = "Crosswalk";
      return v;
    }
    if (city && queues[next] >= 3) {
      v.status = "Spillback";
      return v;
    }
    if (
      light >= 0 &&
      (light === 2 ? (index + t) % 3 !== 0 : light !== Number(horizontal))
    ) {
      v.status = "Signal";
      return v;
    }
    if (moved.has(k) || destinations.has(next)) {
      v.status = "Yielding";
      return v;
    }
    moved.add(k);
    destinations.add(next);
    const edge = roads[k];
    edge.traffic = Math.min(Math.max(0, edge.limit - 1), bike ? 1 : 3);
    edge.limit -= edge.traffic;
    queues[node]--;
    queues[next]++;
    car.node = v.to = next;
    v.status = "Driving";
    return v;
  });
  for (const v of result) cars[v.id].wait = v.node === v.to ? v.wait + 1 : 0;
  return result.sort((a, b) => a.id - b.id);
}
export function simulate(...args: Parameters<typeof simulateTurns>) {
  const sequence = simulateTurns(...args);
  let step = sequence.next();
  while (!step.done) step = sequence.next();
  return step.value;
}
// Yield only after completing a transition. Workers and cooperative local
// runs use this exact path, with no separate approximation of the model.
export function* simulateTurns(
  c: Settings,
  policy: Policy,
  trainer?: Training,
  plan: Plan = emptyPlan,
  learn?: Rollout,
  crews?: CrewTraining,
  roadFactor = 1,
) {
  const grid = roadGrid(plan.network);
  const { pairs: links, lengths, adjacent, spans } = grid;
  const overrides = new Map(plan.network?.map((e) => [e.edge, e.capacity]));
  const people = population(c),
    used = sites.map(() => 0);
  const cars = cityTraffic(c),
    routing = sites.map((n) => incremental(adjacent, n));
  const advance = c.city ? weatherModel(c) : null;
  const crisis = c.city && c.infrastructure ? plan.crisis : undefined;
  const network =
    c.city && c.infrastructure ? infrastructure(c.backup, spans, crisis) : null;
  const disconnected = nodes.map(() => 0);
  let rescued = 0;
  let busSafe = 0,
    trafficWait = 0;
  const outageUntil = nodes.map(() => -1),
    ignited = nodes.map(() => -1);
  let lastDemand = links.map(() => 0),
    last = links.map(() => 0),
    exposure = 0,
    waits = 0;
  const suppression = nodes.map(() => 0),
    damage = Array(77).fill(0) as number[],
    debris = new Set<number>();
  const units = Array.from(
    { length: c.ambulances + c.engines + c.buses },
    (_, i) => {
      const medical = i < c.ambulances,
        bus = i >= c.ambulances + c.engines;
      return {
        role: medical ? "Ambulance" : bus ? "Bus" : "Engine",
        number:
          1 +
          (medical ? i : bus ? i - c.ambulances - c.engines : i - c.ambulances),
        node: medical
          ? [26, 69, 63, 21, 13, 82][i]
          : bus
            ? [28, 66, 73, 22][i - c.ambulances - c.engines]
            : [74, 80, 61, 82][i - c.ambulances],
        passengers: [] as number[],
      };
    },
  );
  for (let i = 0; i < c.aircraft; i++)
    units.push({
      role: "Helicopter",
      number: i + 1,
      node: sites[i],
      passengers: [],
    });
  let assisted = 0,
    sprays = 0;
  const prevActions: (Decision | undefined)[] = [];
  let prior: number[] | undefined;
  let history: Observation | undefined;
  const stress = new Uint8Array(c.population),
    paused = new Uint8Array(c.population);
  const balanced = policy === "Balanced",
    joint = c.busPolicy === 2;
  const strategy = strategies[c.priority];
  let priorIntake = sites.map(() => 0);

  const fleet = Array.from({ length: c.teams }, (_, i) => sites[i % 4]);
  const frames = [];
  for (let t = 0; t <= turns; t++) {
    const rainfall = rain(c, t);
    const observed = field(c, t);
    const hit = pulse(crisis, t, feeders);
    if (hit?.event === "Aftershock")
      for (const [i, h] of observed.entries())
        h.quake = Math.max(
          h.quake,
          0.96 - 0.18 * hit.elapsed - 0.14 * separation(i, hit.node),
        );
    if (hit?.event === "Ignition" && !hit.elapsed) ignited[hit.node] = t;
    // Damaged utility corridors trigger independent, time-limited outages
    // and delayed local ignition. Water attenuates secondary heat.
    if (c.cascade) {
      for (const n of signals)
        if (observed[n].quake >= 0.63) outageUntil[n] = t + 4;
      for (const n of [17, 32, 43])
        if (ignited[n] === -1 && observed[n].quake >= 0.6) ignited[n] = t + 3;
    }
    const lights = nodes.map((n) =>
      !signals.includes(n) || !c.traffic
        ? -1
        : outageUntil[n] > t
          ? 2
          : c.city &&
              (t + n) % 3 === 0 &&
              adjacent[n].some(([, k]) => lastDemand[k] >= 4)
            ? 3
            : (t + n) % 2,
    );
    const fires = nodes.filter((n) => ignited[n] >= 0 && t >= ignited[n]);
    const state = advance?.(
      t,
      rainfall,
      observed,
      ignited,
      suppression,
      network?.power(),
      hit,
    );
    const hazards =
      state?.hazards ??
      observed.map((h, i) => {
        let heat = h.fire;
        for (const j of fires) {
          const age = t - ignited[j];
          const distance = Math.hypot(
            xOf(i) - xOf(j) - c.wind * 0.035 * age,
            zOf(i) - zOf(j),
          );
          heat = Math.max(
            heat,
            0.51 +
              Math.min(0.56, age * 0.045) -
              0.055 * Math.max(0, age - 15) -
              distance * 0.34 -
              h.water * 0.45 -
              rainfall * 0.17,
          );
        }
        return { ...h, fire: clamp(heat - suppression[i]), smoke: 0 };
      });
    const risk = hazards.map((h) =>
        Math.max(h.water, h.fire, h.quake, h.smoke * 0.55),
      ),
      prev = prior ?? risk;
    prior = risk;
    let demand: ResourceDemand | undefined;
    if (crisis) {
      const outside = [0, 0, 0, 0];
      for (const p of people) if (p.arrived < 0) outside[sector(p.node)]++;
      demand = { outside, waiting: priorIntake };
    }
    const services = network?.advance(t, hazards, demand, t === turns);
    if (services && c.traffic)
      for (const n of signals)
        if (!services.sectors[sector(n)].powered) lights[n] = 2;
    if (c.awareness) earlyResponse(people, risk, t);
    for (const i of nodes) suppression[i] *= 0.74;
    // Accumulate stress on developed land. Debris survives receding hazards.
    if (c.damage)
      for (const { b, a, edge } of blocks) {
        const corners = [a, a + 1, a + 12, a + 13];
        const stress =
          corners.reduce(
            (sum, n) =>
              sum +
              Math.max(
                hazards[n].quake,
                0.9 * hazards[n].fire,
                c.city ? 0.77 * hazards[n].water : 0,
              ),
            0,
          ) / 4;
        const use = landmark(c.city, b);
        const resistance =
          (1.15 + ((b * 17) % 11) * 0.08) *
          (use === "Hospital" ? 1.6 : use === "Industry" ? 0.8 : 1);
        damage[b] = clamp(damage[b] + Math.max(0, stress - 0.61) / resistance);
        if (damage[b] >= 1) debris.add(edge);
      }
    // Two-turn trend from observations only. No future states enter planning.
    const prediction = risk.map((v, i) => clamp(v + 2 * (v - prev[i])));
    const current = { hazards, rainfall };
    const projection = outlook(current, history ?? current, c.wind);
    history = current;
    const blocked = new Set(
      plan.closures
        .filter((x) => x.from <= t && t < x.until)
        .map((x) => x.edge),
    );
    const roads: Road[] = links.map(([a, b], k) => {
      const peak = Math.max(risk[a], risk[b]),
        ahead = Math.max(prediction[a], prediction[b]);
      const id = grid.ids[k],
        nominal = Math.round(
          (overrides.get(id) ?? stockCapacity(id)) * roadFactor,
        );
      const base = Math.max(1, nominal);
      const structure =
        services && isBridge(a, b)
          ? services.bridges[spans.indexOf(a)]
          : undefined;
      const reason =
        (nominal === 0 ? "Network closure" : "") ||
        (structure?.capacity === 0 ? "Bridge damage" : "") ||
        restriction(c.city, a, b) ||
        (debris.has(k)
          ? "Debris"
          : peak >= 0.84
            ? "Hazard"
            : isBridge(a, b) && a % 12 === c.bridge
              ? "Bridge shut"
              : blocked.has(id)
                ? "Scheduled"
                : "");
      return {
        id,
        traffic: 0,
        hazardCost:
          policy === "Distance"
            ? 0
            : 4 * (policy === "Forecast" ? ahead : peak),
        limit: reason
          ? 0
          : Math.floor(
              base *
                (structure?.capacity ?? 1) *
                (peak >= 0.48 ? 0.55 : 1) *
                (1 - 0.26 * rainfall),
            ),
        reason,
        demand: 0,
        opposed: false,
        flow: 0,
        crew: false,
        cost:
          policy === "Distance"
            ? lengths[k]
            : lengths[k] +
              last[k] / base +
              4 * (policy === "Forecast" ? ahead : peak),
      };
    });
    const traffic = trafficStep(cars, grid, roads, lights, c.city, t);
    if (policy === "Adaptive" || balanced)
      for (const [k, r] of roads.entries()) {
        const [a, b] = links[k];
        const crowd = lastDemand[k] / Math.max(1, r.limit);
        const peak = Math.max(risk[a], risk[b]),
          soon = Math.max(prediction[a], prediction[b]),
          later = Math.max(projection.four[a], projection.four[b]);
        if (balanced) {
          const hazard = 0.42 * peak + 0.38 * soon + 0.2 * later;
          r.hazardCost =
            strategy.risk * (hazard + Math.max(0, hazard - 0.49) * 1.5);
          r.cost =
            lengths[k] +
            r.hazardCost +
            strategy.traffic * (Math.min(3, crowd) + 0.1 * r.traffic);
        } else {
          r.hazardCost = 3.5 * Math.max(peak, soon);
          r.cost =
            lengths[k] +
            r.hazardCost +
            Math.min(3, 1.1 * crowd) +
            0.09 * r.traffic;
        }
      }
    const free = sites.map((i, s) =>
      risk[i] >= 0.84 || (c.outage === s && t >= 5) ? 0 : c.beds - used[s],
    );
    const allowance = sites.map((_, i) =>
      Math.floor(
        (c.intake + (t >= plan.from && i === plan.team ? extraIntake : 0)) *
          (services && !services.sectors[i].powered ? 0.5 : 1),
      ),
    );
    const slots = [...allowance];
    const intakeCost = sites.map((_, i) =>
      balanced
        ? strategy.intake * Math.min(4, priorIntake[i] / allowance[i])
        : 0,
    );
    const pending = sites.map(() => 0);

    const routes = sites.map((i, j) =>
      policy === "Adaptive" || balanced
        ? routing[j](roads)
        : route(i, roads, adjacent),
    );
    // Signed bytes hold 96 junctions or the -1 shelter sentinel.
    const positions = new Int8Array(c.population),
      counts = nodes.map(() => 0);
    const waiting: typeof people = [];
    let slowSafe = 0,
      atRisk = 0;
    for (const p of people) {
      if (p.arrived >= 0) {
        positions[p.id] = -1;
        if (p.slow) slowSafe++;
      } else {
        positions[p.id] = p.node;
        counts[p.node]++;
        if (risk[p.node] >= 0.5) atRisk++;
        waiting.push(p);
      }
    }
    const density = counts.slice();
    for (const u of units) density[u.node] -= u.passengers.length;
    // Count people cut off by street topology independently of bed scarcity.
    const stranded = nodes.map((n) =>
      density[n] &&
      !sites.some(
        (site, j) =>
          risk[site] < 0.84 &&
          !(c.outage === j && t >= 5) &&
          Number.isFinite(routes[j].distance[n]),
      )
        ? density[n]
        : 0,
    );
    for (const n of nodes)
      disconnected[n] = stranded[n] ? disconnected[n] + 1 : 0;
    const frame = {
      grid,
      services,
      rescued,
      stranded,
      runoff: state?.runoff,
      projection,
      intakeCost,
      // Snapshot the route trees before incremental repair on the next turn.
      paths: routes.map((r) => r.hop.slice()),
      goals: new Int8Array(c.population).fill(-1),
      options: new Uint8Array(c.population),
      pressure: new Uint8Array(c.population),
      hesitations: 0,
      outcome: new Uint8Array(c.population),

      t,
      risk,
      prediction,
      roads,
      positions,
      allowance,
      hazards,
      traffic,
      lights,
      ignitions: fires,
      busSafe,
      trafficWait,
      rainfall,
      damage: [...damage],
      assisted,
      sprays,
      riding: new Int8Array(c.population).fill(-1),
      counts,
      responders: units.map(({ node, role, passengers, number }) => ({
        number,
        manual: false,
        evaluated: 0,
        need: 0,
        node,
        to: node,
        role,
        target: -1,
        status: t === turns ? "Finished" : "Standing by",
        passengers: [...passengers],
      })),
      vehicles: fleet.map((node) => ({ node, to: node, job: -1 })),
      intakeQueue: 0,
      roadQueue: 0,
      used: [...used],
      sheltered: c.population - waiting.length,
      exposure,
      waits,
      delayed: 0,
      isolated: 0,
      noBed: 0,
      queued: 0,
      moving: 0,
      slowSafe,
      atRisk,
    };
    frames.push(frame);
    for (const [i, unit] of units.entries())
      for (const id of unit.passengers) frame.riding[id] = i;
    if (t === turns) {
      if (trainer)
        for (const prev of prevActions) if (prev) updateQ(trainer.q, prev, 0);
      break;
    }
    const outside = byUrgency(waiting, risk, t);
    learn?.steps.push({
      state: [
        1,
        t / turns,
        outside.length / c.population,
        frame.atRisk / c.population,
        used.reduce((a, b) => a + b, 0) / (4 * c.beds),
        roads.filter((r) => !r.limit).length / roads.length,
        units
          .filter((v) => v.role === "Bus")
          .reduce((a, v) => a + v.passengers.length, 0) /
          (18 * Math.max(1, c.buses)),
      ],
      choices: [],
      reward: 0,
    });
    exposure += frame.atRisk;
    trafficWait += traffic.filter((v) => v.node === v.to).length;
    const directions = links.map(() => 0);
    const moves: typeof people = [];
    // Pickups require co-location and departure readiness. Riders remain
    // outside and exposed until they actually pass through shelter intake.
    const pickup = nodes.map(() => [] as number[]),
      slower = nodes.map(() => [] as number[]),
      claimed = new Set<number>(),
      targeted = new Set<number>();
    const airGroups = nodes.map(() => [] as number[]),
      airClaimed = new Set<number>();
    if (c.aircraft)
      for (const p of outside)
        if (stranded[p.node] && p.ready <= t && frame.riding[p.id] < 0)
          airGroups[p.node].push(p.id);
    for (const p of outside)
      if (
        (c.buses > 0 || p.slow) &&
        p.partner < 0 &&
        p.ready <= t &&
        frame.riding[p.id] < 0 &&
        !sites.includes(p.node)
      ) {
        pickup[p.node].push(p.id);
        if (p.slow) slower[p.node].push(p.id);
      }
    // A local pickup or an active human assignment takes precedence over
    // empty vehicles setting out for a remote pickup in the same turn.
    if (joint) {
      for (const u of units)
        if (
          !u.passengers.length &&
          u.role !== "Engine" &&
          u.role !== "Helicopter"
        ) {
          const order = plan.orders?.find(
            (x) =>
              x.role === u.role &&
              x.number === u.number &&
              x.from <= t &&
              t < x.until,
          );
          if (order) claimed.add(order.node);
          else if (
            pickup[u.node].some((id) => u.role === "Bus" || people[id].slow)
          )
            claimed.add(u.node);
        }
    }
    for (const [i, unit] of units.entries()) {
      const car = frame.responders[i],
        n = unit.node;
      const move = (target: number) => {
        const k =
          policy === "Adaptive" || balanced
            ? firstStep(n, target, roads, adjacent)
            : route(target, roads, adjacent).hop[n];
        if (k >= 0) unit.node = car.to = other(links[k], n);
      };
      const order = plan.orders?.find(
        (x) =>
          x.role === unit.role &&
          unit.number === x.number &&
          x.from <= t &&
          x.until > t,
      );
      if (unit.role === "Helicopter") {
        if (!unit.passengers.length) {
          car.manual = !!order;
          const target = assignFlight(
            n,
            order,
            airGroups,
            risk,
            airClaimed,
            disconnected,
          );
          if (target < 0) continue;
          car.target = target;
          car.need = airGroups[target].length;
          airClaimed.add(target);
          if (target !== n) {
            unit.node = car.to = flight(n, target);
            car.status = order ? "Dispatched" : "To rescue";
            continue;
          }
          unit.passengers = manifest(airGroups[n], 6, people);
          if (!unit.passengers.length) {
            car.status = "On location";
            continue;
          }
          car.passengers = [...unit.passengers];
          for (const id of car.passengers) frame.riding[id] = i;
          airGroups[n] = airGroups[n].filter((id) => frame.riding[id] < 0);
        }
        const dest = sites
          .map((_, j) => j)
          .filter((j) => manifest(unit.passengers, free[j], people).length > 0)
          .sort(
            (a, b) =>
              distance(n, sites[a]) - distance(n, sites[b]) ||
              free[b] - free[a],
          )[0];
        if (dest === undefined) {
          car.status = "Awaiting beds";
          frame.noBed += unit.passengers.length;
          continue;
        }
        car.target = sites[dest];
        car.status = "Flying to site " + "ABCD"[dest];
        unit.node = car.to = flight(n, car.target);
        for (const id of unit.passengers) people[id].node = car.to;
        if (car.to !== car.target) {
          frame.moving += unit.passengers.length;
          continue;
        }
        const admitted = manifest(
          unit.passengers,
          Math.min(free[dest], slots[dest]),
          people,
        );
        for (const id of admitted) people[id].arrived = t + 1;
        unit.passengers = unit.passengers.filter(
          (id) => !admitted.includes(id),
        );
        slots[dest] -= admitted.length;
        free[dest] -= admitted.length;
        used[dest] += admitted.length;
        rescued += admitted.length;
        frame.moving += admitted.length;
        const queue = unit.passengers.length;
        frame.intakeQueue += queue;
        frame.queued += queue;
        waits += queue;
        pending[dest] += queue;
        if (queue) car.status = "Intake queue";
        continue;
      }
      if (order && !unit.passengers.length) {
        car.manual = true;
        car.target = order.node;
        if (order.node !== n) {
          move(order.node);
          car.status = car.to === n ? "Access blocked" : "Dispatched";
          continue;
        }
        car.status = "On location";
      }
      if (unit.role === "Engine") {
        if (c.hazard !== "Wildfire" && !fires.length) continue;
        const dist = route(n, roads, adjacent).distance;
        // Work from an accessible staging junction, including beside a closed road.
        let best = -Infinity,
          stage = -1;
        for (const j of nodes)
          if (hazards[j].fire > 0.21 && !targeted.has(j)) {
            for (const m of [j, ...adjacent[j].map(([m]) => m)]) {
              if (order && m !== n) continue;
              const score =
                hazards[j].fire -
                0.105 * dist[m] +
                (joint
                  ? 0.3 * projection.four[j] * Math.min(1, density[j] / 12)
                  : 0);
              if (score > best) {
                best = score;
                car.target = j;
                stage = m;
              }
            }
          }
        if (stage < 0) continue;
        targeted.add(car.target);
        if (stage !== n) {
          move(stage);
          car.status = "Approaching fire";
        } else {
          car.status = "Spraying";
          sprays++;
          suppression[car.target] = Math.min(
            0.9,
            suppression[car.target] + 0.42,
          );
          for (const [j] of adjacent[car.target])
            suppression[j] = Math.min(0.9, suppression[j] + 0.085);
        }
        continue;
      }
      const bus = unit.role === "Bus",
        seats = bus ? 18 : 4;
      const eligible = (node: number) => (bus ? pickup[node] : slower[node]);
      const destinations = sites
        .map((_, j) => j)
        .filter((j) => free[j] > 0 && Number.isFinite(routes[j].distance[n]))
        .sort((a, b) => routes[a].distance[n] - routes[b].distance[n]);
      if (!unit.passengers.length) {
        if (!destinations.length) continue;
        if (!eligible(n).length) {
          if (order) continue;
          const dist = route(n, roads, adjacent).distance;
          let best = -Infinity;
          const candidates = nodes.filter(
            (j) =>
              pickup[j].length &&
              eligible(j).length &&
              !claimed.has(j) &&
              Number.isFinite(dist[j]),
          );
          car.evaluated = candidates.length;
          if (joint && candidates.length) {
            const rows = candidates.map((j) => {
              const group = eligible(j),
                load = Math.min(seats, group.length) / seats,
                d = Math.min(1, dist[j] / 10);
              const slow = bus ? slower[j].length / group.length : 1;
              const access = Math.min(
                ...destinations.map((s) => routes[s].distance[j]),
              );
              return [
                load,
                1 / (1 + dist[j]),
                risk[j],
                d,
                load / (1 + dist[j]),
                Math.min(1, access / 12),
                slow,
                projection.four[j],
                Math.min(
                  1,
                  group.reduce((sum, id) => sum + people[id].wait, 0) /
                    (3 * group.length),
                ),
                bus ? load : 0,
                bus ? 0 : risk[j],
                bus ? 0 : d,
              ];
            });
            car.target = candidates[selectStop(rows, learn, teamWeights)];
          } else if (bus && c.busPolicy && candidates.length) {
            const rows = candidates.map((j) => {
              const count = Math.min(18, pickup[j].length) / 18;
              const access = Math.min(
                ...destinations.map((d) => routes[d].distance[j]),
              );
              return [
                count,
                1 / (1 + dist[j]),
                risk[j],
                Math.min(1, dist[j] / 8),
                count / (1 + dist[j]),
                Math.min(1, access / 8),
                slower[j].length / pickup[j].length,
              ];
            });
            car.target = candidates[selectStop(rows, learn)];
          } else
            for (const j of candidates) {
              const score =
                Math.min(eligible(j).length, seats) * (bus ? 0.36 : 0.24) +
                1.8 * risk[j] -
                dist[j] * 0.66;
              if (score > best) {
                car.target = j;
                best = score;
              }
            }
          if (car.target >= 0) {
            car.need = eligible(car.target).length;
            claimed.add(car.target);
            move(car.target);
            car.status = "To pickup";
          }
          continue;
        }
        unit.passengers = eligible(n).slice(
          0,
          Math.min(seats, free[destinations[0]]),
        );
        pickup[n] = pickup[n].filter((id) => !unit.passengers.includes(id));
        slower[n] = slower[n].filter((id) => !unit.passengers.includes(id));
        car.passengers = [...unit.passengers];
        for (const id of car.passengers) frame.riding[id] = i;
      }
      const dest = destinations[0];
      if (dest === undefined) {
        car.status = "Awaiting access";
        const reachable = sites.some(
          (s, j) =>
            Number.isFinite(routes[j].distance[n]) &&
            risk[s] < 0.84 &&
            !(c.outage === j && t >= 5),
        );
        if (reachable) frame.noBed += car.passengers.length;
        else frame.isolated += car.passengers.length;
        continue;
      }
      car.target = sites[dest];
      car.status = "To site " + "ABCD"[dest];
      const k = routes[dest].hop[n];
      if (k >= 0) unit.node = car.to = other(links[k], n);
      const reserved = Math.min(free[dest], car.passengers.length);
      free[dest] -= reserved;
      for (const id of car.passengers) people[id].node = car.to;
      if (car.to === car.target) {
        const admitted = unit.passengers.splice(
          0,
          Math.min(reserved, slots[dest]),
        );
        for (const id of admitted) people[id].arrived = t + 1;
        slots[dest] -= admitted.length;
        used[dest] += admitted.length;
        if (bus) busSafe += admitted.length;
        else assisted += admitted.length;
        frame.moving += admitted.length;
        frame.intakeQueue += unit.passengers.length;
        frame.queued += unit.passengers.length;
        waits += unit.passengers.length;
        pending[dest] += unit.passengers.length;
      } else frame.moving += unit.passengers.length;
    }
    const { reachable, destination } = rankShelters(
      sites,
      risk,
      t >= 5 ? c.outage : -1,
      routes,
      intakeCost,
    );
    const space = [0, 0, 0];
    for (const [i, seats] of free.entries()) {
      if (seats >= 1) space[1] |= 1 << i;
      if (seats >= 2) space[2] |= 1 << i;
    }
    for (const p of outside) {
      if (frame.riding[p.id] >= 0 || (p.partner >= 0 && p.partner < p.id))
        continue;
      const count = p.partner < 0 ? 1 : 2;
      // Pressure is a synthetic behavior score shared within the household.
      const pressure = c.crowd
        ? Math.round(
            100 *
              clamp(
                (0.4 * stress[p.id]) / 100 +
                  0.34 * risk[p.node] +
                  0.22 * Math.min(1, density[p.node] / 28) +
                  0.16 * Math.min(1, p.wait / 3),
              ),
          )
        : 0;
      frame.pressure[p.id] = stress[p.id] = pressure;
      if (count === 2) frame.pressure[p.partner] = stress[p.partner] = pressure;
      if (p.next > t) {
        frame.delayed += count;
        continue;
      }
      // One possible pause per household. Independent of iteration order.
      const draw =
        (Math.imul(2654435761, p.id + 19 * t + 31 * c.seed) >>> 0) / 4294967296;
      if (
        c.crowd &&
        !paused[p.id] &&
        pressure >= 45 &&
        draw < ((pressure - 40) * c.crowd) / 180
      ) {
        paused[p.id] = frame.outcome[p.id] = 1;
        if (count === 2) paused[p.partner] = frame.outcome[p.partner] = 1;
        frame.delayed += count;
        frame.hesitations += count;
        continue;
      }
      const mask = reachable[p.node] & space[count];
      const dest = destination[p.node * 16 + mask];
      const status = dest >= 0 ? 4 : reachable[p.node] ? 2 : 3;
      frame.options[p.id] = mask;
      frame.goals[p.id] = dest;
      frame.outcome[p.id] = status;
      if (count === 2) {
        frame.options[p.partner] = mask;
        frame.goals[p.partner] = dest;
        frame.outcome[p.partner] = status;
      }
      if (dest < 0) {
        if (reachable[p.node]) frame.noBed += count;
        else frame.isolated += count;
        continue;
      }
      free[dest] -= count;
      if (free[dest] < 2) space[2] &= ~(1 << dest);
      if (!free[dest]) space[1] &= ~(1 << dest);
      const k = routes[dest].hop[p.node];
      if (k >= 0) {
        roads[k].demand += count;
        directions[k] |= links[k][0] === p.node ? 1 : 2;
      }
      moves.push(p);
    }
    for (const [k, r] of roads.entries()) {
      if (directions[k] === 3) {
        r.opposed = true;
        r.limit = Math.floor(0.8 * r.limit);
      }
    }
    // A crew adds crossing capacity only after reaching an endpoint.
    const jobs = roads
      .map((r, k) => ({ k, excess: r.demand - r.limit }))
      .filter((j) => j.excess > 0)
      .sort((a, b) => b.excess - a.excess);
    const available = new Set(fleet.keys());
    const dispatch = fleet.map((n) => route(n, roads, adjacent));
    // The optional learned policy shares a Q table across crews.
    // Each crew sees only remaining jobs after earlier crews have claimed.
    const picks =
      c.dispatch === 2
        ? cooperate(
            frame,
            fleet,
            dispatch.map((d) => d.distance),
            lastDemand,
            crews,
          )
        : new Map<number, number>();
    if (c.dispatch === 2) {
      // Include staging moves even when current demand fits the road.
      for (const k of picks.keys())
        if (!jobs.some((j) => j.k === k)) jobs.push({ k, excess: 0 });
    }
    if (c.dispatch === 1) {
      const q = trainer?.q ?? learned,
        claimedJobs = new Set<number>();
      for (const [i, n] of fleet.entries()) {
        const choices = jobs
          .filter((j) => !claimedJobs.has(j.k))
          .map((j) => ({
            ...j,
            d: Math.min(...links[j.k].map((v) => dispatch[i].distance[v])),
          }))
          .filter((j) => Number.isFinite(j.d));
        const state =
          Number(choices.some((j) => j.d === 0)) +
          2 * Number(choices.length > c.teams) +
          4 * Number(choices.some((j) => j.excess >= 9));
        const prev = prevActions[i],
          row = q[state];
        if (trainer && prev)
          updateQ(q, prev, choices.length ? Math.max(...row) : 0);
        prevActions[i] = undefined;
        if (!choices.length) continue;
        const action =
          trainer && trainer.draw() < trainer.epsilon
            ? Math.floor(trainer.draw() * 3)
            : row.indexOf(Math.max(...row));
        const score = (j: (typeof choices)[number]) =>
          [j.excess, -j.d, Math.min(j.excess, 9) / (1 + j.d)][action];
        choices.sort((a, b) => score(b) - score(a));
        const k = choices[0].k;
        picks.set(k, i);
        claimedJobs.add(k);
        if (trainer) prevActions[i] = { state, action, reward: 0 };
      }
    }
    for (const { k } of jobs) {
      if (c.dispatch && !picks.has(k)) continue;
      if (!available.size) break;
      const [a, b] = links[k];
      const options = (c.dispatch ? [picks.get(k)!] : [...available])
        .flatMap((i) =>
          [a, b].map((n) => ({ i, n, cost: dispatch[i].distance[n] })),
        )
        .filter((x) => Number.isFinite(x.cost))
        .sort((a, b) => a.cost - b.cost);
      if (!options.length) continue;
      const { i, n } = options[0];
      available.delete(i);
      const car = frame.vehicles[i];
      car.job = k;
      if (car.node === n) {
        roads[k].limit += 9;
        roads[k].crew = true;
      } else {
        let next = n;
        while (true) {
          const [u, v] = links[dispatch[i].hop[next]];
          const before = next === u ? v : u;
          if (before === car.node) break;
          next = before;
        }
        car.to = next;
        fleet[i] = next;
      }
    }
    for (const leader of moves) {
      const dest = frame.goals[leader.id],
        k = routes[dest].hop[leader.node];
      const size = leader.partner < 0 ? 1 : 2,
        entering = k < 0 || links[k].includes(sites[dest]);
      const held = entering && slots[dest] < size;
      if (held || (k >= 0 && roads[k].flow + size > roads[k].limit)) {
        leader.wait++;
        frame.outcome[leader.id] = held ? 5 : 6;
        if (size === 2) {
          people[leader.partner].wait++;
          frame.outcome[leader.partner] = frame.outcome[leader.id];
        }
        if (held) pending[dest] += size;
        waits += size;
        frame.queued += size;
        if (held) frame.intakeQueue += size;
        else frame.roadQueue += size;
        continue;
      }
      const rest =
        leader.slow || (size === 2 && people[leader.partner].slow) ? 2 : 1;
      if (k >= 0) roads[k].flow += size;
      frame.moving += size;
      for (let i = 0; i < size; i++) {
        const p = i === 0 ? leader : people[leader.partner];
        if (k >= 0) {
          p.node = other(links[k], p.node);
          p.next = t + rest;
          p.wait = 0;
        }
        if (p.node === sites[dest]) {
          slots[dest]--;
          used[dest]++;
          p.arrived = t + 1;
        }
      }
    }
    priorIntake = pending;
    if (learn)
      learn.steps.at(-1)!.reward = joint
        ? (busSafe - frame.busSafe + 2 * (assisted - frame.assisted)) /
            Math.max(1, c.buses + c.ambulances) /
            5 +
          0.002 * (used.reduce((s, v) => s + v, 0) - frame.sheltered) -
          0.002 * frame.atRisk -
          0.0005 * frame.queued
        : (busSafe - frame.busSafe) / Math.max(1, c.buses) / 10 -
          0.001 * frame.atRisk;
    lastDemand = roads.map((r) => r.demand);
    if (crews && c.dispatch === 2) {
      const extra = roads.reduce(
        (s, r) => s + (r.crew ? Math.max(0, r.flow - r.limit + 9) : 0),
        0,
      );
      const travel = frame.vehicles.filter((v) => v.node !== v.to).length;
      crews.steps.at(-1)!.reward =
        (extra - 0.15 * travel) / (9 * Math.max(1, c.teams)) -
        (frame.roadQueue + 0.5 * frame.atRisk) / c.population;
    }
    if (trainer)
      for (const [i, car] of frame.vehicles.entries()) {
        const decision = prevActions[i];
        if (!decision) continue;
        const r = roads[car.job];
        decision.reward =
          car.node !== car.to ? -0.2 : Math.max(0, r.flow - (r.limit - 9));
      }
    last = roads.map((r) => r.flow);
    yield t + 1;
  }
  return { frames, people, city: c.city };
}
export type Run = ReturnType<typeof simulate>;
export type Frame = Run["frames"][number];
export function summary(run: Run) {
  const f = run.frames[turns];
  return {
    sheltered: f.sheltered,
    outside: run.people.length - f.sheltered,
    turn90:
      run.frames.find((x) => x.sheltered >= 0.9 * run.people.length)?.t ?? null,
    exposure: f.exposure,
    queueTurns: f.waits,
    assisted: f.assisted,
    sprayTurns: f.sprays,
    collapsed: f.damage.filter((d) => d === 1).length,
  };
}
