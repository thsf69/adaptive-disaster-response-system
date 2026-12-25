import {
  simulateTurns,
  sites,
  stressCity,
  summary,
  turns,
  type Run,
  type Plan,
  type Policy,
  type Settings,
} from "./model.ts";

export const sizes = [10000, 25000, 50000, 100000];
export const capacities = [
  "Scaled capacity",
  "10K reference",
  "City settings",
] as const;
export type Capacity = (typeof capacities)[number];
export type ScaleInput = {
  cfg: Settings;
  policy: Policy;
  plan: Plan;
  population: number;
  capacity: Capacity;
};

export function dimensions({
  cfg,
  population,
  capacity,
}: Pick<ScaleInput, "cfg" | "population" | "capacity">) {
  if (!sizes.includes(population) || !capacities.includes(capacity))
    throw new RangeError("Choose a supported population and capacity.");
  const roadFactor =
    capacity === "Scaled capacity" ? population / stressCity.population : 1;
  const base = capacity === "City settings" ? cfg : stressCity;
  const settings = {
    ...cfg,
    population,
    beds: base.beds * roadFactor,
    intake: base.intake * roadFactor,
  };
  return { settings, roadFactor };
}

export function* scaleTurns(input: ScaleInput) {
  const { settings, roadFactor } = dimensions(input);
  const run = yield* simulateTurns(
    settings,
    input.policy,
    undefined,
    input.plan,
    undefined,
    undefined,
    roadFactor,
  );
  for (const f of run.frames) {
    const prev = run.frames[f.t - 1];
    if (
      f.counts.reduce((n, v) => n + v, 0) + f.sheltered !==
        settings.population ||
      f.used.reduce((n, v) => n + v, 0) !== f.sheltered ||
      f.used.some(
        (n, j) =>
          n > settings.beds ||
          (prev && (n < prev.used[j] || n - prev.used[j] > prev.allowance[j])),
      ) ||
      f.roads.some((r) => r.flow > r.limit || r.flow < 0)
    )
      throw new Error(
        "Population or capacity check failed at turn " + f.t + ".",
      );
  }
  return run;
}

export function traces(run: Run) {
  return run.frames.flatMap((f) => [
    f.positions.buffer,
    f.goals.buffer,
    f.riding.buffer,
    f.pressure.buffer,
    f.outcome.buffer,
    f.options.buffer,
  ]);
}

export type ScaleMessage =
  | { kind: "progress"; turn: number }
  | { kind: "done"; run: Run; elapsed: number }
  | { kind: "error"; message: string };
export function measure(input: ScaleInput, run: Run, elapsed: number) {
  const { settings, roadFactor } = dimensions(input);
  return {
    ...summary(run),
    population: settings.population,
    capacity: input.capacity,
    roadFactor,
    beds: settings.beds * sites.length,
    intake: settings.intake,
    elapsed,
    bytes: traces(run).reduce((n, b) => n + b.byteLength, 0),
  };
}
export type Trial = ReturnType<typeof measure>;
export function scaleCsv(input: ScaleInput, run: Run, trial: Trial) {
  const { settings } = dimensions(input);
  const quote = (value: unknown) =>
    '"' + JSON.stringify(value).replaceAll('"', '""') + '"';
  return [
    "population,capacity,road_factor,total_beds,base_intake_per_site,policy,seed,turn,sheltered,outside,at_risk,exposure_turns,queue_turns,road_queue,intake_queue,no_reservation,isolated,model_ms,trace_bytes,settings_json,plan_json",
    ...run.frames.map((f) =>
      [
        trial.population,
        trial.capacity,
        trial.roadFactor,
        trial.beds,
        trial.intake,
        input.policy,
        settings.seed,
        f.t,
        f.sheltered,
        trial.population - f.sheltered,
        f.atRisk,
        f.exposure,
        f.waits,
        ...(f.t === turns
          ? ["", "", "", ""]
          : [f.roadQueue, f.intakeQueue, f.noBed, f.isolated]),
        Math.round(trial.elapsed),
        trial.bytes,
        quote(settings),
        quote(input.plan),
      ].join(","),
    ),
  ].join("\r\n");
}
