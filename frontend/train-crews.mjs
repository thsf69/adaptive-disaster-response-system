// Run with Node 24. No weights are updated by evaluation or browser replays.
import { writeFileSync } from "node:fs";
import {
  lifelines,
  simulate,
  policies,
  turns,
  emptyPlan,
} from "./src/v4/model.ts";
import { dot, probabilities } from "./src/v4/bus.ts";
import { observations, likelihood, overload, unaided } from "./src/v4/crews.ts";
import { goals, higher, gains } from "./src/v4/intelligence.ts";
import { outcome } from "./src/v4/analysis.ts";
import { dispatchNames } from "./src/v4/config.ts";
import { pressureWeights } from "./src/v4/crewWeights.ts";
let state = 778911;
const draw = () =>
  (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 2 ** 32;
function scenario(i, start, dispatch) {
  const cfg = {
    ...lifelines,
    dispatch,
    seed: start + i,
    city: 1 + (i % 3),
    hazard: ["Compound", "Earthquake", "Flood", "Wildfire"][i % 4],
    population: [600, 1200, 1800][Math.floor(i / 4) % 3],
    weather: Math.floor(i / 3) % 3,
    severity: 1 + (Math.floor(i / 6) % 3),
    intake: [12, 24, 36, 60][Math.floor(i / 7) % 4],
    teams: [1, 3, 5][Math.floor(i / 5) % 3],
    traffic: [24, 72, 144][Math.floor(i / 2) % 3],
  };
  const plan =
    i % 5 === 0
      ? { ...emptyPlan, network: [{ edge: 163 + (i % 9), capacity: 24 }] }
      : emptyPlan;
  return [cfg, policies[i % 5], undefined, plan];
}
function inspect(run, record) {
  let previous = [];
  for (let t = 0; t < turns - 1; t++) {
    const f = run.frames[t],
      next = run.frames[t + 1];
    const inputs = observations(f, previous);
    for (const [k, r] of f.roads.entries()) {
      if (unaided(r) > 0)
        record(
          inputs[k],
          Number(overload(next.roads[k]) > 0),
          Number(overload(r) > 0),
        );
    }
    previous = f.roads.map((r) => r.demand);
  }
}
function fitForecast() {
  // Logistic regression, no oversampling. Labels come from the next turn.
  const rows = [];
  for (let i = 0; i < 120; i++)
    inspect(simulate(...scenario(i, 31000, Math.floor(i / 4) % 2)), (x, y) =>
      rows.push({ x, y }),
    );
  const w = rows[0].x.map(() => 0);
  for (let epoch = 0; epoch < 10; epoch++) {
    const step = 0.027 / (1 + epoch * 0.6);
    for (let j = rows.length - 1; j > 0; j--) {
      const k = Math.floor(draw() * (j + 1));
      [rows[j], rows[k]] = [rows[k], rows[j]];
    }
    for (const { x, y } of rows) {
      const change = step * (y - likelihood(x, w));
      for (let k = 0; k < w.length; k++) w[k] += change * x[k];
    }
  }
  console.log("Forecast observations", rows.length);
  return w.map((x) => +x.toFixed(8));
}
function trainPolicy(pressure) {
  // Initialize with a local service preference. All crews use the same actor.
  const actor = [1, 0.7, 0.4, 1, 2, 1, 0.3, 0.2, -1, 0.7, 0],
    critic = Array(7).fill(0);
  let total = 0;
  for (let batch = 0; batch < 40; batch++) {
    const samples = [];
    for (let i = 0; i < 8; i++) {
      const rollout = { actor, draw, pressure, steps: [] };
      simulate(...scenario(batch * 8 + i, 32000, 2), undefined, rollout);
      let gae = 0,
        next = 0;
      for (const step of rollout.steps.reverse()) {
        const value = dot(step.state, critic);
        gae = step.reward + 0.94 * next - value + 0.94 * 0.93 * gae;
        next = value;
        samples.push({ ...step, gae, target: gae + value });
      }
    }
    const acts = samples.flatMap((step) =>
      step.choices
        .filter((c) => c.features.length > 1)
        .map((c) => ({ ...c, gae: step.gae })),
    );
    if (!acts.length) continue;
    total += acts.length;
    const mean = acts.reduce((n, a) => n + a.gae, 0) / acts.length;
    const sd =
      Math.sqrt(
        acts.reduce((v, a) => v + (a.gae - mean) ** 2, 0) / acts.length,
      ) + 1e-8;
    for (let epoch = 0; epoch < 6; epoch++) {
      const grad = actor.map(() => 0);
      for (const a of acts) {
        const p = probabilities(a.features, actor),
          ratio = p[a.chosen] / a.prob,
          adv = (a.gae - mean) / sd;
        if ((adv > 0 && ratio > 1.2) || (adv < 0 && ratio < 0.8)) continue;
        for (let j = 0; j < grad.length; j++) {
          const expected = a.features.reduce((s, x, k) => s + p[k] * x[j], 0);
          grad[j] += ratio * adv * (a.features[a.chosen][j] - expected);
        }
      }
      for (let j = 0; j < actor.length; j++)
        actor[j] += (1.3 * grad[j]) / acts.length;
      const errors = samples.map((e) => e.target - dot(e.state, critic));
      for (let j = 0; j < critic.length; j++)
        critic[j] +=
          (0.14 * samples.reduce((v, e, k) => v + errors[k] * e.state[j], 0)) /
          samples.length;
    }
    if (batch % 10 === 9) console.log("Crew episodes", 8 * (batch + 1));
  }
  console.log("Multi-choice decisions", total);
  if (!total) throw Error("No training choices");
  return actor.map((x) => +x.toFixed(8));
}
function evaluate() {
  const baseline = [];
  for (const dispatch of dispatchNames.keys()) {
    let n = 0,
      mse = 0,
      naive = 0,
      positive = 0;
    const results = [],
      count = 48;
    for (let i = 0; i < count; i++) {
      const args = scenario(i, 35000, dispatch);
      const run = simulate(...args);
      inspect(run, (x, y, prev) => {
        n++;
        mse += (likelihood(x, pressureWeights) - y) ** 2;
        naive += (prev - y) ** 2;
        positive += y;
      });
      const row = { ...outcome(run, args[1], args[0].seed), bonus: gains(run) };
      if (!dispatch) baseline.push(row);
      results.push(row);
    }
    const measures = Object.fromEntries(
      goals.map((key) => {
        const delta = results.map(
          (r, i) => (r[key] - baseline[i][key]) * (higher(key) ? 1 : -1),
        );
        const mean = results.reduce((s, r) => s + r[key], 0) / count;
        const wins = delta.filter((d) => d > 0).length;
        const ties = delta.filter((d) => d === 0).length;
        return [
          key,
          { mean: +mean.toFixed(3), wins, ties, losses: count - wins - ties },
        ];
      }),
    );
    console.log({
      dispatch: dispatchNames[dispatch],
      baseline: dispatchNames[0],
      measures,
      observations: n,
      positive,
      brier: mse / n,
      persistence: naive / n,
    });
  }
}
if (process.argv.includes("--evaluate")) evaluate();
else {
  const forecast = fitForecast(),
    actor = trainPolicy(forecast);
  if (![...actor, ...forecast].every(Number.isFinite))
    throw Error("Nonfinite parameters");
  writeFileSync(
    new URL("./src/v4/crewWeights.ts", import.meta.url),
    "// Generated by node train-crews.mjs\nexport const pressureWeights = [" +
      forecast.join(", ") +
      "];\nexport const crewWeights = [" +
      actor.join(", ") +
      "];\n",
  );
}
