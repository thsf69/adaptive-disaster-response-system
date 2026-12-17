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
};
export const nodes = Array.from({ length: 96 }, (_, i) => i);
export const links = nodes.flatMap((i) =>
  [i + 1, i + 12]
    .filter((j) => j < 96 && (j % 12 !== 0 || j - i === 12))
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
  const homes = nodes.filter((i) => !sites.includes(i));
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
function field(c: Settings, t: number) {
  return nodes.map((i) => {
    const x = i % 12,
      y = Math.floor(i / 12),
      speed = 0.65 + 0.18 * c.severity;
    const flood =
      0.49 +
      0.058 * t * speed -
      Math.abs(y - 3.4 - 0.42 * Math.sin(x * 0.7)) * 0.38 -
      Math.abs(x - 5) * 0.047;
    const fire =
      0.63 +
      0.051 * t * speed -
      Math.hypot(x - 4 - Math.min(t, 15) * 0.12, y - 4) * 0.265;
    const quake =
      (t < 7 ? 1.15 - 0.057 * t : 1.25 - 0.057 * (t - 7)) * speed -
      Math.hypot(x - 7, y - 3) * 0.21;
    return clamp(
      c.hazard === "Flood"
        ? flood
        : c.hazard === "Wildfire"
          ? fire
          : c.hazard === "Earthquake"
            ? quake
            : Math.max(flood, quake),
    );
  });
}
type Road = { limit: number; cost: number; flow: number; crew: boolean };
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
  const fields = Array.from({ length: turns + 1 }, (_, t) => field(c, t));
  const frames = [];
  for (let t = 0; t <= turns; t++) {
    const risk = fields[t],
      prev = fields[Math.max(t - 1, 0)];
    // Two-turn trend from observations only. No future states enter planning.
    const prediction = risk.map((v, i) => clamp(v + 2 * (v - prev[i])));
    const roads: Road[] = links.map(([a, b], k) => {
      const peak = Math.max(risk[a], risk[b]),
        ahead = Math.max(prediction[a], prediction[b]);
      return {
        limit: peak >= 0.84 ? 0 : peak >= 0.48 ? 9 : 18,
        flow: 0,
        crew: false,
        cost:
          policy === "Distance"
            ? 1
            : 1 + last[k] / 12 + 4 * (policy === "Forecast" ? ahead : peak),
      };
    });
    const free = sites.map((i, s) =>
      risk[i] >= 0.84 || (c.outage === s && t >= 5) ? 0 : c.beds - used[s],
    );
    const routes = sites.map((i) => route(i, roads));
    const outside = people.filter((p) => p.arrived < 0);
    const positions = people.map((p) => (p.arrived < 0 ? p.node : -1));
    const frame = {
      t,
      risk,
      prediction,
      roads,
      positions,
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
    const demand = links.map(() => 0);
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
      if (k >= 0) demand[k]++;
      moves.push({ p, k, dest });
    }
    const overloaded = roads
      .map((r, k) => ({ r, excess: demand[k] - r.limit }))
      .filter((o) => o.excess > 0)
      .sort((a, b) => b.excess - a.excess);
    for (const { r } of overloaded.slice(0, c.teams)) {
      r.limit += 9;
      r.crew = true;
    }
    for (const { p, k, dest } of moves) {
      if (k >= 0) {
        const edge = roads[k];
        if (edge.flow >= edge.limit) {
          p.wait++;
          waits++;
          frame.queued++;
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
