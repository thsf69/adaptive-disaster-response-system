import { summary, turns, type Run, type Policy } from "./model.ts";
export function outcome(run: Run, policy: Policy, seed: number) {
  const end = run.frames[turns];
  return {
    ...summary(run),
    ...serviceTotals(run),
    seed,
    policy,
    byAir: end.rescued,
    peakStranded: Math.max(
      ...run.frames.map((f) => f.stranded.reduce((a, b) => a + b, 0)),
    ),
    crossingStops: run.frames.reduce(
      (s, f) => s + f.traffic.filter((v) => v.status === "Crosswalk").length,
      0,
    ),
    byBus: end.busSafe,
    trafficWait: end.trafficWait,
    slowSheltered: end.slowSafe,
    hesitationTurns: run.frames.reduce((a, f) => a + f.hesitations, 0),
  };
}
export type Row = ReturnType<typeof outcome>;
export const criteria = {
  sheltered: "Sheltered",
  exposure: "Exposure",
  queueTurns: "Queue turns",
  slowSheltered: "Slower sheltered",
};
export type Criterion = keyof typeof criteria;

// Resample matched differences, so each draw compares identical starting conditions.
export function paired(
  rows: Row[],
  a: Policy,
  b: Policy,
  criterion: Criterion,
) {
  const baseline = new Map(
    rows.filter((r) => r.policy === b).map((r) => [r.seed, r[criterion]]),
  );
  const delta = rows
    .filter((r) => r.policy === a && baseline.has(r.seed))
    .map((r) => ({
      seed: r.seed,
      value: r[criterion] - baseline.get(r.seed)!,
    }));
  if (!delta.length) throw Error("No matched seeds");
  const n = delta.length,
    sign = criterion === "sheltered" || criterion === "slowSheltered" ? 1 : -1;
  const mean = delta.reduce((sum, d) => sum + d.value, 0) / n;
  let state = 32017;
  const distribution = Array.from({ length: 2000 }, () => {
    let sum = 0;
    for (let j = 0; j < n; j++) {
      state = (1664525 * state + 1013904223) >>> 0;
      sum += delta[Math.floor((state * n) / 2 ** 32)].value;
    }
    return sum / n;
  }).sort((u, v) => u - v);
  return {
    delta,
    mean,
    low: distribution[49],
    high: distribution[1949],
    sign,
    better: delta.filter((d) => sign * d.value > 0).length,
    ties: delta.filter((d) => !d.value).length,
  };
}

// Durations cover the 30 transitions, excluding the terminal snapshot.
export function serviceTotals(run: Run) {
  const live = run.frames.slice(0, turns);
  return {
    unpoweredSectorTurns: live.reduce(
      (n, f) => n + (f.services?.sectors.filter((s) => !s.powered).length ?? 0),
      0,
    ),
    backupTurns: live.filter((f) =>
      f.services?.sectors.some((s) => s.generator),
    ).length,
    damagedBridges:
      run.frames[turns].services?.bridges.filter((b) => !b.capacity).length ??
      0,
    readyFromHazard: run.people.filter((p) => p.cue === "Local hazard").length,
    readyFromNeighbors: run.people.filter((p) => p.cue === "Neighbors leaving")
      .length,
  };
}
