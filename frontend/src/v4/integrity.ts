import { turns, sites, type Run, type Settings } from "./model.ts";

// Read the run the operator is viewing. No re-simulation, calls or state changes.
export function audit(run: Run, cfg: Settings) {
  const failed: { turn: number; check: string }[] = [];
  if (run.frames.length !== turns + 1)
    failed.push({ turn: 0, check: "Snapshot count" });
  run.frames.forEach((frame, t) => {
    const counts = frame.counts.map(() => 0);
    let inside = 0,
      invalid = false;
    for (const node of frame.positions) {
      if (node === -1) inside++;
      else if (node < 0 || node >= counts.length) invalid = true;
      else counts[node]++;
    }
    if (
      frame.t !== t ||
      frame.positions.length !== cfg.population ||
      inside !== frame.sheltered ||
      invalid ||
      counts.some((count, node) => count !== frame.counts[node])
    )
      failed.push({ turn: t, check: "Resident count" });
    if (
      frame.used.length !== sites.length ||
      frame.used.some((n) => !Number.isInteger(n) || n < 0 || n > cfg.beds) ||
      frame.used.reduce((sum, x) => sum + x, 0) !== inside
    )
      failed.push({ turn: t, check: "Shelter occupancy" });
    if (
      frame.roads.some(
        (r) =>
          r.flow < 0 ||
          r.flow > r.limit ||
          (r.reason && (r.limit || r.flow || r.traffic)),
      )
    )
      failed.push({ turn: t, check: "Road capacity" });
  });
  return {
    population: cfg.population,
    seed: cfg.seed,
    snapshots: run.frames.length,
    failed,
  };
}
