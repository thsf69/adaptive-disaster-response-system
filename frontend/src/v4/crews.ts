import { dot, selectStop, type Rollout } from "./bus.ts";
import { crewWeights, pressureWeights } from "./crewWeights.ts";

// This input boundary excludes eventual pedestrian movements, admissions, and
// the actions of the current turn's road crews. It works on archived frames too.
type Street = {
  demand: number;
  limit: number;
  crew: boolean;
  opposed: boolean;
};
type Snapshot = {
  t: number;
  grid: { pairs: number[][] };
  roads: Street[];
  risk: number[];
  projection: { two: number[] };
  positions: ArrayLike<number>;
  goals: Int8Array;
  paths: number[][];
  sheltered: number;
  atRisk: number;
};
export const unaided = (r: Street) => r.limit - (r.crew ? 9 : 0);
export const overload = (r: Street) => Math.max(0, r.demand - unaided(r));
const clamp = (n: number) => Math.min(1, Math.max(0, n));
export const likelihood = (x: number[], w = pressureWeights) =>
  1 / (1 + Math.exp(-dot(x, w)));

export function observations(f: Snapshot, previous: number[]) {
  // Count proposed second legs before admission and capacity checks.
  const inbound = f.roads.map(() => 0);
  for (let i = 0; i < f.goals.length; i++) {
    const goal = f.goals[i],
      n = f.positions[i];
    if (goal < 0 || n < 0) continue;
    const path = f.paths[goal],
      first = path[n];
    if (first < 0) continue;
    const [a, b] = f.grid.pairs[first],
      second = path[a === n ? b : a];
    if (second >= 0) inbound[second]++;
  }
  return f.roads.map((r, k) => {
    const [a, b] = f.grid.pairs[k],
      base = Math.max(1, unaided(r)),
      d = r.demand / base,
      incoming = inbound[k] / base,
      last = (previous[k] ?? 0) / base,
      risk = Math.max(f.risk[a], f.risk[b]);
    return [
      1,
      clamp(d),
      clamp(d - 1),
      clamp(incoming),
      clamp(incoming - 1),
      clamp(last),
      clamp(last - 1),
      Number(d > 1),
      Number(r.opposed),
      risk,
      Math.max(f.projection.two[a], f.projection.two[b]) - risk,
      Math.min(1, base / 30),
      f.t / 30,
    ];
  });
}
export const forecast = (
  f: Snapshot,
  previous: number[],
  weights = pressureWeights,
) =>
  observations(f, previous).map((x, k) =>
    unaided(f.roads[k]) > 0 ? likelihood(x, weights) : 0,
  );

export type CrewTraining = Rollout & { pressure: number[] };

export function cooperate(
  f: Snapshot,
  fleet: number[],
  distances: number[][],
  previous: number[],
  training?: CrewTraining,
) {
  const picks = new Map<number, number>();
  const predicted =
    f.t === 29
      ? f.roads.map(() => 0)
      : forecast(f, previous, training?.pressure);
  const choices = f.roads.flatMap((r, k) => {
    const excess = overload(r),
      p = predicted[k];
    if (!r.limit || (!excess && p < 0.3)) return [];
    const [a, b] = f.grid.pairs[k];
    return [
      {
        k,
        p,
        a,
        b,
        relief: Math.min(1, excess / 9),
        risk: Math.max(f.risk[a], f.risk[b]),
      },
    ];
  });
  // The critic may see the city-wide state. The shared policy sees only
  // the candidate and the crew's distance. A claim masks that road for peers.
  training?.steps.push({
    state: [
      1,
      f.t / 30,
      f.sheltered / f.positions.length,
      f.atRisk / f.positions.length,
      clamp(choices.length / 16),
      clamp(choices.reduce((s, x) => s + x.relief, 0) / 10),
      f.roads.filter((r) => !r.limit).length / f.roads.length,
    ],
    choices: [],
    reward: 0,
  });
  const order = fleet
    .map((n, i) => ({
      n,
      i,
      local: Math.max(
        0,
        ...choices.map((c) => (c.a === n || c.b === n ? c.relief : 0)),
      ),
    }))
    .sort((a, b) => b.local - a.local || a.i - b.i);
  for (const { i, n } of order) {
    const options = choices.flatMap(({ a, b, k, relief, risk, p }) => {
      if (picks.has(k)) return [];
      const d = Math.min(distances[i][a], distances[i][b]);
      if (!Number.isFinite(d)) return [];
      const here = Number(a === n || b === n),
        near = 1 / (1 + d);
      return [
        {
          k,
          x: [
            relief,
            p,
            here,
            near,
            here * relief,
            p * near,
            risk,
            risk * relief,
            clamp(d / 12),
            Number(relief > 0),
            Number(f.roads[k].opposed),
          ],
        },
      ];
    });
    if (!options.length) continue;
    const action = selectStop(
      options.map((o) => o.x),
      training,
      crewWeights,
    );
    picks.set(options[action].k, i);
  }
  return picks;
}
