import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  lifelines as cfg,
  emptyPlan,
  simulate,
  turns,
  summary,
  policies,
} from "./src/v4/model.ts";
import { parseStudy, studyVersion } from "./src/v4/planning.ts";
import { forecast, unaided, overload } from "./src/v4/crews.ts";
import { pressureWeights, crewWeights } from "./src/v4/crewWeights.ts";
import {
  compareTeams,
  compare,
  verify,
  pairId,
  predictRoads,
  trialCsv,
  gains,
} from "./src/v4/intelligence.ts";

const active = { ...cfg, dispatch: 2 };
const plan = {
  ...emptyPlan,
  network: [
    { edge: 1, capacity: 0 },
    { edge: 169, capacity: 24 },
  ],
  closures: [{ edge: 169, from: 2, until: 8 }],
};
const req = { kind: "crews", cfg, plan: emptyPlan, count: 1 };
const baseline = simulate(cfg, "Balanced");

test("Open-road forecasts use only the observable snapshot before staff are assigned", () => {
  const f = baseline.frames[4],
    previous = baseline.frames[3].roads.map((r) => r.demand);
  const before = forecast(f, previous);
  const changed = structuredClone(f);
  for (const r of changed.roads) {
    r.flow = 5000;
    r.limit = unaided(r);
    r.crew = false;
  }
  changed.vehicles = [];
  changed.outcome.fill(0);
  changed.roadQueue = 999;
  assert.deepEqual(forecast(changed, previous), before);
  assert.ok(
    before.every((v, k) => (f.roads[k].limit ? v > 0 && v < 1 : v === 0)),
  );
  assert.equal(predictRoads(f, baseline.frames[3]).length, 155);
  for (const index of [29, 30])
    assert.deepEqual(predictRoads(baseline.frames[index]), []);
});

test("Replay scores include false positives, true positives and exactly 29 target turns", () => {
  const audit = verify(baseline);
  assert.equal(audit.series.length, 29);
  assert.equal(audit.series.at(-1).t, 29);
  assert.deepEqual(
    [audit.total, audit.events, audit.alerts, audit.correct],
    [2966, 166, 114, 83],
  );
  assert.ok(Math.abs(audit.brier - 0.02817369358) < 1e-9);
  assert.ok(Math.abs(audit.persistence - 0.05091031693) < 1e-9);
  assert.equal(
    audit.series.reduce((n, v) => n + v.observed, 0),
    audit.events,
  );
  const signals = predictRoads(baseline.frames[4], baseline.frames[3]);
  assert.deepEqual(
    signals.slice(0, 2).map((s) => overload(baseline.frames[5].roads[s.k])),
    [0, 23],
  );
});

test("Cooperative dispatch respects closures, one-hop travel, pedestrian limits and conservation", () => {
  let staging = 0,
    staffed = 0;
  for (const policy of policies) {
    const run = simulate(active, policy, undefined, plan);
    for (const f of run.frames) {
      assert.equal(
        f.sheltered + f.positions.filter((v) => v >= 0).length,
        cfg.population,
      );
      assert.equal(
        f.used.reduce((a, b) => a + b, 0),
        f.sheltered,
      );
      assert.ok(
        f.roads.every(
          (r) => r.flow <= r.limit && (!r.reason || (!r.crew && !r.flow)),
        ),
      );
      const signals = new Map(
        predictRoads(f, run.frames[f.t - 1]).map((s) => [s.k, s.probability]),
      );
      const claimed = new Set();
      for (const { node, to, job } of f.vehicles) {
        if (job < 0) {
          assert.equal(node, to);
          continue;
        }
        const road = f.roads[job];
        assert.ok(unaided(road) > 0 && !claimed.has(job));
        claimed.add(job);
        if (!overload(road)) {
          assert.ok(f.t < 29 && signals.get(job) >= 0.3);
          if (node !== to) staging++;
        }
        if (node === to) {
          assert.ok(f.grid.pairs[job].includes(node) && road.crew);
          assert.equal(road.limit - unaided(road), 9);
          staffed++;
        } else {
          assert.equal(road.crew, false);
          assert.ok(
            f.grid.adjacent[node].some(
              ([target, k]) => target === to && f.roads[k].limit > 0,
            ),
          );
        }
      }
    }
  }
  assert.ok(staging > 0 && staffed > 0);
});

test("Training captures one finite reward per movement, leaving inference deterministic", () => {
  const replay = () => simulate(active, "Adaptive");
  const first = replay();
  const training = {
    actor: crewWeights,
    pressure: pressureWeights,
    draw: () => 0.7,
    steps: [],
  };
  simulate(active, "Adaptive", undefined, emptyPlan, undefined, training);
  assert.equal(training.steps.length, turns);
  assert.ok(
    training.steps.every(
      (s) => Number.isFinite(s.reward) && s.state.every(Number.isFinite),
    ),
  );
  assert.ok(
    training.steps.some((s) =>
      s.choices.some((c) => c.features.length > 1 && c.prob > 0 && c.prob < 1),
    ),
  );
  const second = replay();
  assert.deepEqual(
    first.frames.map((f) => f.vehicles),
    second.frames.map((f) => f.vehicles),
  );
  assert.deepEqual(summary(first), summary(second));
  assert.equal(summary(first).queueTurns, 2003);
  assert.equal(gains(first), 181);
});

test("No road crews leaves other dispatchers unchanged and prevents a meaningless comparison", () => {
  const none = { ...cfg, teams: 0 };
  assert.deepEqual(
    summary(simulate(none, "Balanced")),
    summary(simulate({ ...none, dispatch: 2 }, "Balanced")),
  );
  assert.throws(() => [...compareTeams({ ...req, cfg: none })], /Enable/);
});

test("All 15 pairings rerank without recomputing. Missing, duplicated or mispaired samples are rejected", () => {
  const batch = { ...req, count: 3 };
  const samples = [...compareTeams(batch)];
  const single = samples.slice(0, 15);
  assert.equal(samples.length, 45);
  const score = (goal) => compare(req, single, "Balanced", goal);
  assert.equal(score("queueTurns").best.id, pairId("Adaptive", 2));
  assert.equal(score("queueTurns").active.means.queueTurns, 2562);
  assert.equal(score("sheltered").best.id, pairId("Distance", 0));
  assert.equal(score("exposure").best.means.exposure, 640);
  assert.equal(score("bonus").best.means.bonus, 216);
  const table = compare(batch, samples.toReversed(), "Balanced", "queueTurns");
  assert.deepEqual(
    table.best.rows.map((r) => r.seed),
    [42, 43, 44],
  );
  assert.equal(table.best.wins, 3);
  assert.equal(table.best.means.queueTurns, 5644 / 3);
  for (const altered of [
    samples.slice(1),
    [samples[1], ...samples.slice(1)],
    [{ ...samples[0], seed: 100 }, ...samples.slice(1)],
  ]) {
    assert.throws(
      () => compare(batch, altered, "Balanced", "sheltered"),
      /Incomplete|Unmatched/,
    );
  }
  const csv = trialCsv(batch, samples).split("\n");
  assert.equal(csv.length, 46);
  assert.ok(
    csv.every((line) => line.split(",").length === csv[0].split(",").length),
  );
  assert.match(csv[3], /Crew MAPPO/);
});

test("V14 plans preserve the actor on both custom and original streets, while older schemas reject it", () => {
  const example = JSON.parse(
    readFileSync(
      new URL("../examples/relay-v14.json", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(example.cfg, active);
  for (const networkPlan of [plan, emptyPlan]) {
    assert.equal(studyVersion(networkPlan, active), 14);
    const read = (x) =>
      parseStudy(JSON.stringify({ ...example, plan: networkPlan, ...x }));
    assert.deepEqual(read({}).plan, networkPlan);
    assert.throws(() => read({ version: studyVersion(networkPlan, cfg) }));
    assert.throws(() => read({ cfg }));
  }
  assert.throws(() =>
    parseStudy(
      JSON.stringify({ ...example, plan: { ...emptyPlan, network: [] } }),
    ),
  );
});
