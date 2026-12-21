import {
  type Settings,
  type Policy,
  type Plan,
  type Run,
  type Frame,
  simulate,
  summary,
  turns,
} from "./model.ts";
import { rules, zone, type Crisis, type Rule } from "./cascade.ts";
import { serviceTotals } from "./analysis.ts";
import { serializePlan } from "./planning.ts";

export type Exercise = {
  kind: "crisis";
  cfg: Settings;
  policy: Policy;
  plan: Plan;
  crisis: Crisis;
};
export function serviceState(
  s: NonNullable<Frame["services"]>["sectors"][number],
) {
  return s.generator
    ? "Generator"
    : s.battery
      ? "Reserve"
      : s.cause === "Overload"
        ? "Overload"
        : s.cause
          ? "Offline"
          : "Online";
}
export function result(run: Run, rule: Rule) {
  const { sheltered, exposure, queueTurns } = summary(run);
  const frames = run.frames.slice(0, turns);
  const trips = frames.reduce(
    (n, f) =>
      n +
      f.services!.sectors.filter(
        (s) => s.cause === "Overload" && s.since === f.t,
      ).length,
    0,
  );
  const used = frames.reduce(
    (n, f) => n + f.services!.allocation!.targets.length,
    0,
  );
  return {
    rule,
    sheltered,
    exposure,
    queueTurns,
    offline: serviceTotals(run).unpoweredSectorTurns,
    trips,
    used,
  };
}
export type Row = ReturnType<typeof result>;
export function* runRules({ cfg, policy, plan, crisis }: Exercise) {
  if (!cfg.city || !cfg.infrastructure)
    throw Error("Turn on linked services first");
  for (const rule of rules) {
    const run = simulate(cfg, policy, undefined, {
      ...plan,
      crisis: { ...crisis, rule },
    });
    yield result(run, rule);
  }
}
export function ledger(run: Run, plan: Plan, cfg: Settings, policy: Policy) {
  const inputs = { ...cfg, policy, ...serializePlan(plan) };
  const rows = run.frames.slice(0, turns).flatMap((f) => {
    const { sectors, allocation } = f.services!;
    return sectors.map((s, i) => ({
      ...inputs,
      turn: f.t,
      sector: zone(i),
      feeder: s.node + 1,
      cause: s.cause,
      pairedSource: s.cause === "Overload" ? zone(i ^ 1) : "",
      state: serviceState(s),
      demandScore: allocation!.pressure[i],
      unpoweredStreak: allocation!.streak[i],
      chargeBefore: allocation!.before,
      chargeUsed: Number(s.battery),
      chargeAfter: allocation!.remaining,
      drainage: s.drainage,
      nominalIntake: f.allowance[i],
      sheltered: f.used[i],
    }));
  });
  return [
    Object.keys(rows[0]).join(","),
    ...rows.map((r) => Object.values(r).join(",")),
  ].join("\n");
}
