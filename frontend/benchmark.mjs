// Reproduce the default matched experiment. Run from frontend using Node 24.
import { urban, response, policies, simulate } from "./src/v4/model.ts";
import { outcome, paired, criteria } from "./src/v4/analysis.ts";
const profile = process.argv.includes("--v7") ? urban : response;
const rows = [];
for (let seed = urban.seed; seed < urban.seed + 10; seed++) {
  for (const policy of policies)
    rows.push(outcome(simulate({ ...profile, seed }, policy), policy, seed));
}
if (process.argv.includes("--csv")) {
  console.log(Object.keys(rows[0]).join(","));
  for (const row of rows) console.log(Object.values(row).join(","));
} else {
  console.table(
    policies.map((policy) => {
      const sample = rows.filter((r) => r.policy === policy);
      return {
        policy,
        ...Object.fromEntries(
          [...Object.keys(criteria), "byBus", "trafficWait"].map((key) => [
            key,
            sample.reduce((sum, r) => sum + r[key], 0) / sample.length,
          ]),
        ),
      };
    }),
  );
  console.table(
    Object.keys(criteria).map((metric) => {
      const { mean, low, high, better, ties } = paired(
        rows,
        "Balanced",
        "Forecast",
        metric,
      );
      return {
        comparison: "Balanced minus Forecast",
        metric,
        mean,
        low,
        high,
        better,
        ties,
      };
    }),
  );
}
