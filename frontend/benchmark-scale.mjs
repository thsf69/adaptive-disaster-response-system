// Run in a fresh Node 24 process to isolate the process-wide memory peak.
import { emptyPlan, stressCity } from "./src/v4/model.ts";
import { scaleTurns, measure } from "./src/v4/scale.ts";
const population = Number(process.argv[2] ?? 100000);
const modes = { reference: "10K reference", scaled: "Scaled capacity" };
const mode = process.argv[3] ?? "scaled";
if (!Object.hasOwn(modes, mode)) throw new Error("Use reference or scaled");
const input = {
  cfg: { ...stressCity, infrastructure: 1, awareness: 1 },
  plan: emptyPlan,
  policy: "Balanced",
  population,
  capacity: modes[mode],
};
const start = performance.now();
const seq = scaleTurns(input);
let step = seq.next();
while (!step.done) step = seq.next();
const elapsed = performance.now() - start;
const peak = process.resourceUsage().maxRSS;
global.gc?.();
const m = process.memoryUsage();
console.log(
  JSON.stringify({
    ...measure(input, step.value, Math.round(elapsed)),
    peakMiB: Math.round(peak / 1024),
    retainedMiB: global.gc
      ? Math.round((m.heapUsed + m.arrayBuffers) / 1048576)
      : null,
  }),
);
