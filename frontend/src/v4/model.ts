// Deterministic, discrete-time model. A frame describes the state before movement.
export const sites = [0, 11, 84, 95],
  turns = 30;
export const policies = ["Forecast", "Reactive", "Distance"] as const;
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
};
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
const adjacent = nodes.map((i) =>
  links.flatMap(([a, b], k) => (i === a ? [[b, k]] : i === b ? [[a, k]] : [])),
);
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
    .flatMap(
      (i) =>
        Array(1 + Number(i % 12 < 5) + Number(i >= 60)).fill(i) as number[],
    );
  return Array.from({ length: c.population }, (_, id) => {
    const home = homes[Math.floor(draw() * homes.length)],
      slow = draw() * 100 < c.slow,
      ready = Math.floor(draw() * 4);
    return {
      id,
      home,
      node: home,
      slow,
      ready,
      arrived: -1,
      next: ready,
      wait: 0,
    };
  });
}
// Stylized intensity, including a decaying aftershock. No geography or physical units.
export function field(c: Settings, t: number) {
  const speed = 0.65 + 0.18 * c.severity;
  return nodes.map((i) => {
    const x = xOf(i),
      z = zOf(i);
    const bankHeight =
      0.08 * Math.sin(x * 1.1) + 0.05 * Math.cos(z * 2 + x * 0.8);
    const flood = clamp(
      0.65 +
        0.057 * Math.min(t, 17) * speed -
        0.063 * Math.max(0, t - 17) -
        Math.abs(z - 3.55) * 0.42 -
        Math.abs(x - 5) * 0.034 -
        bankHeight,
    );
    const fire = clamp(
      0.62 +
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
export const lengths = links.map(([a, b]) =>
  Math.hypot(xOf(a) - xOf(b), zOf(a) - zOf(b)),
);
export const roadType = links.map(([a, b]) =>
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
type Road = {
  limit: number;
  cost: number;
  flow: number;
  crew: boolean;
  demand: number;
  opposed: boolean;
  reason: string;
};
function route(target: number, roads: Road[]) {
  const distance = nodes.map(() => Infinity),
    hop = nodes.map(() => -1);
  distance[target] = 0;
  const open = new Set([target]);
  while (open.size) {
    let n = -1;
    for (const i of open) if (n < 0 || distance[i] < distance[n]) n = i;
    open.delete(n);
    for (const [i, k] of adjacent[n]) {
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
export function simulate(c: Settings, policy: Policy) {
  const people = population(c),
    used = sites.map(() => 0);
  let last = links.map(() => 0),
    exposure = 0,
    waits = 0;
  const hazards = Array.from({ length: turns + 1 }, (_, t) => field(c, t));
  const fields = hazards.map((frame) =>
    frame.map((h) => Math.max(h.water, h.fire, h.quake)),
  );
  const fleet = Array.from({ length: c.teams }, (_, i) => sites[i % 4]);
  const frames = [];
  for (let t = 0; t <= turns; t++) {
    const risk = fields[t],
      prev = fields[Math.max(t - 1, 0)];
    // Two-turn trend from observations only. No future states enter planning.
    const prediction = risk.map((v, i) => clamp(v + 2 * (v - prev[i])));
    const roads: Road[] = links.map(([a, b], k) => {
      const peak = Math.max(risk[a], risk[b]),
        ahead = Math.max(prediction[a], prediction[b]);
      const base =
        roadType[k] === "Bridge" ? 13 : roadType[k] === "Avenue" ? 24 : 15;
      const reason =
        peak >= 0.84
          ? "Hazard"
          : isBridge(a, b) && a % 12 === c.bridge
            ? "Bridge shut"
            : "";
      return {
        limit: reason ? 0 : peak >= 0.48 ? Math.floor(base * 0.55) : base,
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
    const free = sites.map((i, s) =>
      risk[i] >= 0.84 || (c.outage === s && t >= 5) ? 0 : c.beds - used[s],
    );
    const slots = sites.map(() => c.intake);
    const routes = sites.map((i) => route(i, roads));
    const outside = people.filter((p) => p.arrived < 0);
    const positions = people.map((p) => (p.arrived < 0 ? p.node : -1));
    const frame = {
      t,
      risk,
      prediction,
      roads,
      positions,
      hazards: hazards[t],
      vehicles: fleet.map((node) => ({ node, to: node, job: -1 })),
      intakeQueue: 0,
      roadQueue: 0,
      used: [...used],
      sheltered: c.population - outside.length,
      exposure,
      waits,
      delayed: 0,
      isolated: 0,
      noBed: 0,
      queued: 0,
      moving: 0,
      slowSafe: people.filter((p) => p.slow && p.arrived >= 0).length,
      atRisk: outside.filter((p) => risk[p.node] >= 0.5).length,
    };
    frames.push(frame);
    if (t === turns) break;
    exposure += frame.atRisk;
    const directions = links.map(() => 0);
    const moves = [];
    outside.sort(
      (a, b) => risk[b.node] - risk[a.node] || b.wait - a.wait || a.id - b.id,
    );
    for (const p of outside) {
      if (p.next > t) {
        frame.delayed++;
        continue;
      }
      const choices = sites
        .map((_, j) => j)
        .filter(
          (j) =>
            Number.isFinite(routes[j].distance[p.node]) &&
            risk[sites[j]] < 0.84 &&
            !(c.outage === j && t >= 5),
        );
      const dest = choices
        .filter((j) => free[j] > 0)
        .sort(
          (a, b) => routes[a].distance[p.node] - routes[b].distance[p.node],
        )[0];
      if (dest === undefined) {
        if (choices.length) frame.noBed++;
        else frame.isolated++;
        continue;
      }
      free[dest]--;
      const k = routes[dest].hop[p.node];
      if (k >= 0) {
        roads[k].demand++;
        directions[k] |= links[k][0] === p.node ? 1 : 2;
      }
      moves.push({ p, k, dest });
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
    const dispatch = fleet.map((n) => route(n, roads));
    for (const { k } of jobs) {
      if (!available.size) break;
      const [a, b] = links[k];
      const options = [...available]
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
    for (const { p, k, dest } of moves) {
      const entering = k < 0 || links[k].includes(sites[dest]);
      if (entering && !slots[dest]) {
        p.wait++;
        waits++;
        frame.queued++;
        frame.intakeQueue++;
        continue;
      }
      if (k >= 0) {
        const edge = roads[k];
        if (edge.flow >= edge.limit) {
          p.wait++;
          waits++;
          frame.queued++;
          frame.roadQueue++;
          continue;
        }
        edge.flow++;
        const [a, b] = links[k];
        p.node = p.node === a ? b : a;
        p.next = t + (p.slow ? 2 : 1);
        p.wait = 0;
      }
      frame.moving++;
      if (p.node === sites[dest]) {
        slots[dest]--;
        used[dest]++;
        p.arrived = t + 1;
      }
    }
    last = roads.map((r) => r.flow);
  }
  return { frames, people };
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
  };
}
