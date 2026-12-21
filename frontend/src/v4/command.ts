// Planning only. Current observations select a short list. Each option is then
// evaluated against the unchanged plan with the same deterministic simulator.
import {
  nodes,
  simulate,
  sites,
  turns,
  type Settings,
  type Order,
  type Policy,
  type Run,
  type Plan,
  type Frame,
} from "./model.ts";
import { distance } from "./rescue.ts";
import { outcome, type Criterion, type Row } from "./analysis.ts";
import { serializePlan, siteName } from "./planning.ts";

const roles = ["Helicopter", "Bus", "Ambulance", "Engine"];
export const tick = (t: number) => "T" + String(t).padStart(2, "0");
export type Proposal = {
  order: Order;
  distance: number;
  target: number;
  need: number;
  risk: number;
  forecast: number;
  score: number;
};
export type Option = {
  id: number;
  plan: Plan;
  team: number;
  missions: Proposal[];
};
export type Request = {
  cfg: Settings;
  policy: Policy;
  count: number;
  options: Option[];
};
export type Sample = { option: number; row: Row; series: number[] };
export type Result = {
  option: Option;
  rows: Sample[];
  means: Record<Criterion, number>;
  wins: number;
  losses: number;
  series: number[];
};
export const goals: Criterion[] = [
  "sheltered",
  "exposure",
  "queueTurns",
  "slowSheltered",
];
export const maximize = (key: Criterion) =>
  key === "sheltered" || key === "slowSheltered";
export const title = (option: Option) =>
  [
    ...(option.team < 0 ? [] : [siteName(option.team) + " intake"]),
    ...option.missions.map(
      ({ order: o }) => o.role + " " + o.number + " → J" + (o.node + 1),
    ),
  ].join(" + ") || "Current plan";

function hops(f: Frame, from: number) {
  const costs = nodes.map(() => Infinity),
    queue = [from];
  costs[from] = 0;
  for (const n of queue)
    for (const [next, edge] of f.grid.adjacent[n]) {
      if (f.roads[edge].limit > 0 && !Number.isFinite(costs[next])) {
        costs[next] = costs[n] + 1;
        queue.push(next);
      }
    }
  return costs;
}

export function briefing(run: Run, t: number, plan: Plan, cfg: Settings) {
  const f = run.frames[t],
    previous = run.frames[t - 1];
  const horizon = t + 4 <= turns ? 4 : t + 2 <= turns ? 2 : 0;
  const risk =
    horizon === 4
      ? f.projection.four
      : horizon === 2
        ? f.projection.two
        : f.risk;
  const occupied = new Set<number>();
  const cells = nodes.map((node) => ({
    node,
    risk: f.risk[node],
    forecast: risk[node],
    outside: 0,
    ready: 0,
    singles: 0,
    slow: 0,
    cutOff: f.stranded[node],
  }));
  for (const p of run.people) {
    const n = f.positions[p.id];
    if (n < 0) continue;
    // The selected frame's boarding decisions haven't happened yet.
    const vehicle = previous?.riding[p.id] ?? -1;
    if (vehicle >= 0) {
      occupied.add(vehicle);
      continue;
    }
    const cell = cells[n];
    cell.outside++;
    if (p.ready > t) continue;
    cell.ready++;
    if (p.partner < 0) {
      cell.singles++;
      if (p.slow) cell.slow++;
    }
  }
  const until = Math.min(turns, t + 5);
  const slots = 24 - (plan.orders?.length ?? 0);
  const missions: Proposal[] = [];
  if (t < turns && slots > 0)
    for (const role of roles) {
      let best: Proposal | undefined;
      for (const [index, unit] of f.responders.entries()) {
        if (
          unit.role !== role ||
          occupied.has(index) ||
          plan.orders?.some(
            (o) =>
              o.role === role &&
              o.number === unit.number &&
              o.from < until &&
              o.until > t,
          )
        )
          continue;
        const air = role === "Helicopter",
          engine = role === "Engine";
        const cost = air
          ? nodes.map((n) => distance(unit.node, n))
          : hops(f, unit.node);
        for (const c of cells) {
          const n = c.node,
            fire = f.hazards[n].fire;
          const need = engine
            ? fire > 0.21
              ? 1
              : 0
            : air
              ? c.cutOff
                ? c.ready
                : 0
              : sites.includes(n)
                ? 0
                : role === "Bus"
                  ? c.singles
                  : c.slow;
          if (!need) continue;
          // Engines may stage on the nearest reachable street beside a fire.
          const targets = engine
            ? [n, ...f.grid.adjacent[n].map(([m]) => m)]
            : [n];
          const node = targets.reduce((a, b) => (cost[b] < cost[a] ? b : a));
          const steps = cost[node];
          if (steps >= until - t) continue;
          const seats = air ? 6 : role === "Bus" ? 18 : 4;
          const pressure = engine ? fire : Math.min(1, need / seats);
          const score = 1.4 * c.forecast + c.risk + pressure - 0.17 * steps;
          if (!best || score > best.score)
            best = {
              order: { role, number: unit.number, node, from: t, until },
              target: n,
              distance: steps,
              need,
              risk: c.risk,
              forecast: c.forecast,
              score,
            };
        }
      }
      if (best) missions.push(best);
    }
  const packages: Proposal[][] = [[], ...missions.map((m) => [m])];
  const joint: Proposal[] = [];
  for (const m of [...missions].sort((a, b) => b.score - a.score)) {
    if (
      joint.length < slots &&
      !joint.some((x) => x.order.node === m.order.node)
    )
      joint.push(m);
  }
  if (joint.length > 1) packages.push(joint);
  const teams = [-1];
  if (t < turns && plan.team === -1)
    sites.forEach((_, i) => {
      if (f.used[i] < cfg.beds && !(cfg.outage === i && t >= 5)) teams.push(i);
    });
  const options: Option[] = [];
  for (const group of packages)
    for (const team of teams) {
      const next: Plan = { ...plan };
      if (team >= 0) {
        next.team = team;
        next.from = t;
      }
      if (group.length)
        next.orders = [...(plan.orders ?? []), ...group.map((m) => m.order)];
      options.push({ id: options.length, plan: next, team, missions: group });
    }
  return { cells, horizon, missions, options };
}

// The first trial is always the unchanged plan. Only compact results leave
// the worker, so large populations don't retain a full replay per candidate.
export function* trials({
  cfg,
  policy,
  count,
  options,
}: Request): Generator<Sample> {
  for (let i = 0; i < count; i++) {
    const seed = cfg.seed + i;
    for (const option of options) {
      const result = simulate({ ...cfg, seed }, policy, undefined, option.plan);
      yield {
        option: option.id,
        row: outcome(result, policy, seed),
        series: result.frames.map((f) => f.sheltered),
      };
    }
  }
}
export function rank(
  request: Request,
  samples: Sample[],
  key: Criterion,
): Result[] {
  const { count, options, cfg } = request;
  if (samples.length !== options.length * count)
    throw Error("Incomplete comparison");
  const byId = options.map((o) =>
    samples
      .filter((x) => x.option === o.id)
      .sort((a, b) => a.row.seed - b.row.seed),
  );
  if (
    byId.some(
      (rows) =>
        rows.length !== count ||
        rows.some(
          (x, i) =>
            x.row.seed !== cfg.seed + i || x.row.policy !== request.policy,
        ),
    )
  )
    throw Error("Unmatched seeds");
  const sign = maximize(key) ? 1 : -1;
  const ranked = options.map((option, i) => {
    const rows = byId[i],
      means = {} as Result["means"];
    for (const k of goals)
      means[k] = rows.reduce((n, x) => n + x.row[k], 0) / count;
    const diffs = rows.map((x, j) => sign * (x.row[key] - byId[0][j].row[key]));
    const series = rows[0].series.map(
      (_, t) => rows.reduce((sum, x) => sum + x.series[t], 0) / count,
    );
    return {
      option,
      rows,
      means,
      series,
      wins: diffs.filter((n) => n > 0).length,
      losses: diffs.filter((n) => n < 0).length,
    };
  });
  const edits = (o: Option) => Number(o.team >= 0) + o.missions.length;
  return ranked.sort(
    (a, b) =>
      sign * (b.means[key] - a.means[key]) ||
      edits(a.option) - edits(b.option) ||
      a.option.id - b.option.id,
  );
}
export function audit(
  request: Request,
  rows: Result[],
  key: Criterion,
  t: number,
) {
  const found = rows.flatMap(({ option, rows: matches }, i) =>
    matches.map(({ row }) => ({
      ...request.cfg,
      ...row,
      turn: t,
      objective: key,
      rank: i + 1,
      candidate: option.id,
      ...serializePlan(option.plan),
    })),
  );
  return [
    Object.keys(found[0]).join(","),
    ...found.map((x) => Object.values(x).join(",")),
  ].join("\n");
}
