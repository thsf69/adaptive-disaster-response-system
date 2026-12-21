import {
  policies,
  simulate,
  turns,
  type Settings,
  type Policy,
  type Plan,
  type Run,
  type Frame,
} from "./model.ts";
import { forecast, unaided, overload } from "./crews.ts";
import { outcome, criteria, type Criterion, type Row } from "./analysis.ts";
import { serializePlan } from "./planning.ts";
import { dispatchNames } from "./config.ts";

// A turn's forecast uses only requests and route snapshots known before
// staffing. T29 is the final movement. T30 has no demand to predict.
export function predictRoads(f: Frame, prior?: Frame) {
  if (f.t >= turns - 1) return [];
  const probabilities = forecast(f, prior?.roads.map((r) => r.demand) ?? []);
  return f.roads
    .flatMap((r, k) =>
      unaided(r) <= 0
        ? []
        : [
            {
              k,
              id: r.id,
              probability: probabilities[k],
              requests: r.demand,
              slots: unaided(r),
              extra: overload(r),
              staffed: r.crew,
            },
          ],
    )
    .sort((a, b) => b.probability - a.probability || a.id - b.id);
}
export function verify(run: Run) {
  let total = 0,
    loss = 0,
    naive = 0,
    correct = 0,
    alerts = 0,
    events = 0;
  const series = run.frames.slice(0, turns - 1).map((frame, t) => {
    const estimates = predictRoads(frame, run.frames[t - 1]);
    const next = run.frames[t + 1];
    let observed = 0,
      expected = 0;
    for (const { k, probability, extra } of estimates) {
      const y = Number(overload(next.roads[k]) > 0);
      total++;
      observed += y;
      expected += probability;
      loss += (probability - y) ** 2;
      naive += (Number(extra > 0) - y) ** 2;
      if (probability >= 0.5) {
        alerts++;
        correct += y;
      }
    }
    events += observed;
    return { t: t + 1, expected, observed };
  });
  return {
    series,
    events,
    total,
    alerts,
    correct,
    brier: total ? loss / total : null,
    persistence: total ? naive / total : null,
  };
}
export const gains = (run: Run) =>
  run.frames.reduce(
    (sum, f) =>
      sum + f.roads.reduce((n, r) => n + Math.max(0, r.flow - unaided(r)), 0),
    0,
  );
export const measures = { ...criteria, bonus: "Extra crossings" };
export type Goal = Criterion | "bonus";
export const goals = Object.keys(measures) as Goal[];
export const higher = (goal: Goal) =>
  goal === "sheltered" || goal === "slowSheltered" || goal === "bonus";
export type Benchmark = {
  kind: "crews";
  cfg: Settings;
  plan: Plan;
  count: number;
};
export type Trial = Row & { dispatch: number; bonus: number };
export const pairCount = policies.length * dispatchNames.length;
export function* compareTeams({
  cfg,
  plan,
  count,
}: Benchmark): Generator<Trial> {
  if (!cfg.teams) throw Error("Enable road crews to compare dispatch.");
  for (let i = 0; i < count; i++) {
    const seed = cfg.seed + i;
    for (const policy of policies)
      for (const dispatch of dispatchNames.keys()) {
        const r = simulate({ ...cfg, seed, dispatch }, policy, undefined, plan);
        yield { ...outcome(r, policy, seed), dispatch, bonus: gains(r) };
      }
  }
}
export const pairId = (p: Policy, d: number) =>
  policies.indexOf(p) * dispatchNames.length + d;

export function compare(
  request: Benchmark,
  samples: Trial[],
  policy: Policy,
  goal: Goal,
) {
  const { cfg, count } = request;
  if (count <= 0 || samples.length !== count * pairCount)
    throw Error("Incomplete trials");
  const grid = policies.flatMap((p) =>
    dispatchNames.map((name, dispatch) => {
      const rows = samples
        .filter((row) => row.policy === p && row.dispatch === dispatch)
        .sort((a, b) => a.seed - b.seed);
      if (rows.length !== count || rows.some((r, i) => r.seed !== cfg.seed + i))
        throw Error("Unmatched trial seeds");
      const means = {} as Record<Goal, number>;
      for (const k of goals)
        means[k] = rows.reduce((s, r) => s + r[k], 0) / count;
      return {
        id: pairId(p, dispatch),
        policy: p,
        dispatch,
        name,
        rows,
        means,
      };
    }),
  );
  const active = grid[pairId(policy, cfg.dispatch)],
    sign = higher(goal) ? 1 : -1;
  const cells = grid.map((c) => {
    const diff = c.rows.map((r, i) => r[goal] - active.rows[i][goal]);
    return {
      ...c,
      diff,
      wins: diff.filter((v) => sign * v > 0).length,
      losses: diff.filter((v) => sign * v < 0).length,
    };
  });
  const ranked = [...cells].sort(
    (a, b) =>
      sign * (b.means[goal] - a.means[goal]) ||
      Number(b.id === active.id) - Number(a.id === active.id) ||
      a.id - b.id,
  );
  return {
    cells,
    active,
    best: ranked[0],
    worst: ranked.at(-1)!,
    ties: cells.filter((c) => c.means[goal] === ranked[0].means[goal]).length,
  };
}
export function trialCsv(request: Benchmark, samples: Trial[]) {
  const rows = samples.map((r) => ({
    ...request.cfg,
    ...serializePlan(request.plan),
    ...r,
    crewPolicy: dispatchNames[r.dispatch],
  }));
  return [
    Object.keys(rows[0]).join(","),
    ...rows.map((r) => Object.values(r).join(",")),
  ].join("\n");
}
