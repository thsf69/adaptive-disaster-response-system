// Offline counterpart to the Mesa engine. Initial populations and hazard fields
// are generated from Python. Junction IDs are column-major, x * 8 + y.
import fields from "./fields.json";
export type Incident = { a: number; b: number; start: number; end: number };
export type Config = {
  hazard: string;
  severity: number;
  capacity: number;
  teams: number;
  seed: number;
  closures: Incident[];
};
export type Point = [number, number];
export const xy = (i: number): Point => [Math.floor(i / 8), i % 8];
const ids = Array.from({ length: 96 }, (_, i) => i);
const neighbors = ids.map((i) =>
  [i - 8, i - 1, i + 8, i + 1].filter(
    (j) => j >= 0 && j < 96 && Math.abs((i % 8) - (j % 8)) <= 1,
  ),
);
const edge = (i: number, j: number) => Math.min(i, j) * 100 + Math.max(i, j);
const sites = [0, 88, 7, 95];
type Road = { cost: number; limit: number };
function paths(s: number, roads: Map<number, Road>) {
  const dist = ids.map(() => Infinity),
    path = ids.map(() => [] as number[]);
  dist[s] = 0;
  path[s] = [s];
  const q = new Set([s]);
  while (q.size) {
    const i = [...q].reduce((a, b) => (dist[a] <= dist[b] ? a : b));
    q.delete(i);
    for (const j of neighbors[i]) {
      const road = roads.get(edge(i, j));
      if (road && dist[i] + road.cost < dist[j]) {
        dist[j] = dist[i] + road.cost;
        path[j] = [j, ...path[i]];
        q.delete(j);
        q.add(j);
      }
    }
  }
  return { dist, path };
}
function run(c: Config, adaptive: boolean) {
  const people: number[] = [
    ...(fields.population as Record<string, number[]>)[c.seed],
  ];
  const total = people.reduce((a, b) => a + b, 0),
    used = sites.map(() => 0);
  const flow = new Map<number, number>();
  let exposure = 0;
  return (fields.risk as Record<string, number[][]>)[c.hazard + c.severity].map(
    (risk, tick) => {
      const roads = new Map<number, Road>(),
        closed: Point[][] = [],
        crews: Point[][] = [];
      const manual = new Set(
        c.closures
          .filter((r) => r.start <= tick && tick < r.end)
          .map((r) => edge(r.a, r.b)),
      );
      for (const i of ids)
        for (const j of neighbors[i])
          if (i < j) {
            const peak = Math.max(risk[i], risk[j]),
              k = edge(i, j);
            if (peak >= 0.8 || manual.has(k)) closed.push([xy(i), xy(j)]);
            else
              roads.set(k, {
                limit: peak < 0.5 ? 24 : 12,
                cost: adaptive ? 1 + 5 * peak + (flow.get(k) || 0) / 20 : 1,
              });
          }
      const routes = sites.map((s) => paths(s, roads)),
        free = used.map((u) => c.capacity - u);
      const groups: { n: number; s: number; count: number; path: number[] }[] =
          [],
        demand = new Map<number, number>();
      let isolated = 0,
        unassigned = 0,
        queued = 0;
      const order = ids
        .filter((i) => people[i])
        .sort((a, b) => risk[b] - risk[a]);
      for (const n of order) {
        let left = people[n];
        const choices = [0, 1, 2, 3]
          .filter((s) => risk[sites[s]] < 0.8 && routes[s].path[n].length)
          .sort((a, b) => routes[a].dist[n] - routes[b].dist[n]);
        if (!choices.length) isolated += left;
        for (const s of choices) {
          const count = Math.min(left, free[s]);
          if (!count) continue;
          const path = routes[s].path[n];
          groups.push({ n, s, count, path });
          free[s] -= count;
          left -= count;
          if (path.length > 1) {
            const k = edge(n, path[1]);
            demand.set(k, (demand.get(k) || 0) + count);
          }
        }
        unassigned += left;
      }
      for (const [k, size] of [...demand].sort((a, b) => b[1] - a[1])) {
        const r = roads.get(k)!;
        if (size > r.limit && crews.length < c.teams) {
          r.limit += 12;
          crews.push([xy(Math.floor(k / 100)), xy(k % 100)]);
        }
        queued += Math.max(0, size - r.limit);
      }
      const evacuated = used.reduce((a, b) => a + b, 0);
      const frame = {
        tick,
        total,
        evacuated,
        assigned: total - evacuated - unassigned,
        unassigned,
        isolated,
        no_space: unassigned - isolated,
        queued,
        exposure,
        closed,
        crews,
        nodes: ids.map((i) => ({
          x: xy(i)[0],
          y: i % 8,
          risk: risk[i],
          population: people[i],
        })),
        allocations: groups.map((g) => ({
          origin: xy(g.n),
          path: g.path.map(xy),
          count: g.count,
          shelter: xy(sites[g.s]),
        })),
        shelters: sites.map((n, s) => ({
          x: xy(n)[0],
          y: n % 8,
          used: used[s],
          capacity: c.capacity,
        })),
        agents: [
          [
            "Disaster",
            c.hazard +
              " · intensity " +
              Math.min(1.65, 0.55 + tick * 0.047 * c.severity).toFixed(2),
          ],
          ["Risk", risk.filter((x) => x >= 0.8).length + " severe cells"],
          ["Traffic", closed.length + " roads closed"],
          ["Shelter", 4 * c.capacity - evacuated + " places before planning"],
          ["Planner", groups.length + " groups routed"],
          ["Resources", crews.length + " of " + c.teams + " crews deployed"],
          ["Coordinator", order.length + " occupied cells prioritized by risk"],
        ].map(([name, message]) => ({ name, message })),
      };
      flow.clear();
      for (const n of ids) if (risk[n] >= 0.5) exposure += people[n];
      for (const { n, s, path, count } of groups) {
        const next = path[1] ?? n,
          k = edge(n, next),
          load = flow.get(k) || 0;
        const size =
          next === n ? count : Math.min(count, roads.get(k)!.limit - load);
        flow.set(k, load + size);
        people[n] -= size;
        if (next === sites[s]) used[s] += size;
        else people[next] += size;
      }
      return frame;
    },
  );
}
export const compare = (cfg: Config) => ({
  adaptive: run(cfg, true),
  distance: run(cfg, false),
});
export type Results = ReturnType<typeof compare>;
export type Frame = Results["adaptive"][number];
