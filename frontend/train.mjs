// Reproducible parameter sharing across road crews. Node 24, no online services.
import { writeFileSync } from "node:fs";
import { defaults, policies, simulate, summary } from "./src/v4/model.ts";
import { learned } from "./src/v4/learned.ts";
let s = 173;
const draw = () => (s = (1664525 * s + 1013904223) >>> 0) / 2 ** 32;
const pick = (arr) => arr[Math.floor(draw() * arr.length)];
function scenario(i, seed) {
  return {
    ...defaults,
    seed,
    hazard: ["Flood", "Wildfire", "Earthquake", "Compound"][i % 4],
    severity: pick([1, 2, 3]),
    intake: pick([12, 24, 36, 60]),
    weather: pick([0, 1, 2]),
    teams: pick([1, 3, 5]),
    population: pick([600, 1200, 1800]),
    outage: pick([-1, -1, 0, 2]),
  };
}
if (process.argv.includes("--evaluate")) {
  const results = [[], []];
  for (let i = 0; i < 48; i++) {
    const cfg = scenario(i, 2000 + i);
    for (const dispatch of [0, 1]) {
      const r = simulate({ ...cfg, dispatch }, policies[i % 3]);
      results[dispatch].push({
        ...summary(r),
        extraCrossings: r.frames.reduce(
          (n, f) =>
            n +
            f.roads.reduce(
              (x, r) => x + (r.crew ? Math.max(0, r.flow - r.limit + 9) : 0),
              0,
            ),
          0,
        ),
      });
    }
  }
  for (const [i, r] of results.entries())
    console.log(
      ["Greedy", "Q"][i],
      Object.fromEntries(
        ["sheltered", "exposure", "queueTurns", "extraCrossings"].map((k) => [
          k,
          (r.reduce((n, a) => n + a[k], 0) / r.length).toFixed(2),
        ]),
      ),
    );
} else {
  const q = learned.map(() => [0, 0, 0]);
  for (let i = 0; i < 360; i++) {
    const cfg = scenario(i, 1000 + i);
    simulate({ ...cfg, dispatch: 1 }, policies[i % 3], {
      q,
      epsilon: 0.05 + 0.8 * (1 - i / 360),
      draw,
    });
  }
  const rows = q.map((row) => row.map((v) => Number(v.toFixed(6))));
  writeFileSync(
    new URL("./src/v4/learned.ts", import.meta.url),
    "// Generated with node train.mjs. Columns are excess, proximity and relief per cost.\nexport const learned: number[][] = [\n" +
      rows.map((row) => "  [" + row.join(", ") + "],").join("\n") +
      "\n];\n",
  );
}
