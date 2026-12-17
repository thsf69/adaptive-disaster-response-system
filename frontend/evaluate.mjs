// A second evaluation suite with fresh population seeds and unseen engine count.
import { simulate, summary, response } from "./src/v4/model.ts";
import { outlook } from "./src/v4/outlook.ts";
const totals = [];
for (const [i, hazard] of [
  "Flood",
  "Wildfire",
  "Earthquake",
  "Compound",
].entries()) {
  const row = {
    hazard,
    sheltered: 0,
    queueTurns: 0,
    exposure: 0,
    slowSheltered: 0,
    trendMAE: 0,
    modelMAE: 0,
  };
  for (let j = 0; j < 12; j++) {
    const cfg = {
      ...response,
      seed: 24000 + 12 * i + j,
      hazard,
      population: [600, 1200, 1800][j % 3],
      intake: [12, 24, 36, 60][j % 4],
      engines: 1,
      severity: 1 + Math.floor(j / 4),
      weather: Math.floor(j / 2) % 3,
      wind: (j % 3) - 1,
    };
    const ref = simulate(cfg, "Forecast"),
      candidate = simulate(cfg, "Balanced");
    const a = summary(ref),
      b = summary(candidate);
    for (const k of ["sheltered", "queueTurns", "exposure"])
      row[k] += b[k] - a[k];
    row.slowSheltered +=
      candidate.frames[30].slowSafe - ref.frames[30].slowSafe;
    for (let t = 0; t <= 26; t++) {
      const f = ref.frames[t],
        prior = ref.frames[t - 1] ?? f;
      const m = outlook(f, prior, cfg.wind);
      for (const [i, v] of f.risk.entries()) {
        const trend = Math.min(1, Math.max(0, v + 4 * (v - prior.risk[i])));
        const truth = ref.frames[t + 4].risk[i];
        row.trendMAE += Math.abs(trend - truth) / (96 * 27);
        row.modelMAE += Math.abs(m.four[i] - truth) / (96 * 27);
      }
    }
  }
  for (const key in row) if (key !== "hazard") row[key] /= 12;
  totals.push(row);
}
const all = { hazard: "All" };
for (const k in totals[0])
  if (k !== "hazard") all[k] = totals.reduce((sum, r) => sum + r[k], 0) / 4;
console.log(
  "Mean difference, Balanced minus Forecast. MAEs measured on Forecast replay.",
);
console.table([...totals, all]);
