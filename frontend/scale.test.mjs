import test from "node:test";
import assert from "node:assert/strict";
import { byUrgency, rankShelters } from "./src/v4/crowds.ts";
import {
  emptyPlan,
  lifelines,
  nodes,
  simulate,
  sites,
  stressCity,
  turns,
} from "./src/v4/model.ts";
import { initialCrisis } from "./src/v4/cascade.ts";
import {
  dimensions,
  measure,
  scaleCsv,
  scaleTurns,
  traces,
} from "./src/v4/scale.ts";
import { residentPath } from "./src/v4/planning.ts";

const input = {
  cfg: { ...stressCity, awareness: 1, infrastructure: 1 },
  plan: emptyPlan,
  policy: "Balanced",
  capacity: "Scaled capacity",
  population: 100000,
};

function complete(trial) {
  const seq = scaleTurns(trial);
  for (let t = 1; t <= turns; t++)
    assert.deepEqual(seq.next(), { value: t, done: false });
  const end = seq.next();
  assert.equal(end.done, true);
  return end.value;
}

test("Urgency buckets preserve risk, wait and resident ID order, including ties between streets", () => {
  const risk = [0.9, 0.2, 0.9, 0, 1];
  for (const t of [0, 1, 8, 30]) {
    const residents = Array.from({ length: 571 }, (_, id) => ({
      node: id % 5,
      id,
      wait: (id * 7) % (t + 1),
    }));
    const sorted = [...residents].sort(
      (a, b) => risk[b.node] - risk[a.node] || b.wait - a.wait || a.id - b.id,
    );
    assert.deepEqual(byUrgency(residents, risk, t), sorted);
  }
});
test("Each shelter mask respects closure, risk, access, intake costs and stable ties", () => {
  const risk = [0, 0.5, 0.84, 0.2, 0.1];
  const routes = [2, 1, 0, 1].map((d, i) => ({
    distance: [d, d, d, d, i === 0 ? Infinity : d],
  }));
  for (const closed of [-1, 0, 1, 2, 3]) {
    const { reachable, destination } = rankShelters(
      [0, 1, 2, 3],
      risk,
      closed,
      routes,
      [0, 1, 0, 0],
    );
    for (let n = 0; n < risk.length; n++) {
      const eligible = [3, 0, 1].filter(
        (j) => j !== closed && Number.isFinite(routes[j].distance[n]),
      );
      assert.equal(
        reachable[n],
        eligible.reduce((s, i) => s | (1 << i), 0),
      );
      for (let mask = 0; mask < 16; mask++)
        assert.equal(
          destination[n * 16 + mask],
          eligible.find((i) => mask & (1 << i)) ?? -1,
        );
    }
  }
});

test("Only supported scales run, and cancelling a replay leaves the plan and city untouched", () => {
  const trial = { ...input, cfg: lifelines, capacity: "City settings" };
  assert.throws(() => dimensions({ ...trial, population: 100001 }), RangeError);
  assert.throws(() => dimensions({ ...trial, capacity: "" }), RangeError);
  assert.deepEqual(dimensions(trial), {
    roadFactor: 1,
    settings: { ...lifelines, population: 100000 },
  });
  const before = structuredClone(trial);
  const sequence = scaleTurns(trial);
  assert.equal(sequence.next().value, 1);
  sequence.return();
  assert.equal(sequence.next().done, true);
  assert.deepEqual(trial, before);
});

test("10K reference reproduces the original city under a cascade and edited network", () => {
  const plan = {
    ...emptyPlan,
    crisis: initialCrisis,
    closures: [{ edge: 10, from: 1, until: 8 }],
    network: [{ edge: 169, capacity: 24 }],
  };
  const run = complete({
    ...input,
    plan,
    population: 10000,
    capacity: "10K reference",
  });
  const ordinary = simulate(input.cfg, input.policy, undefined, plan);
  assert.deepEqual(run, ordinary);
});

test("Fractional multiplier preserves closures, manual orders and reserve dispatch", () => {
  const plan = {
    ...emptyPlan,
    crisis: initialCrisis,
    closures: [{ edge: 10, from: 1, until: 8 }],
    network: [
      { edge: 0, capacity: 0 },
      { edge: 169, capacity: 24 },
    ],
    orders: [{ role: "Bus", number: 1, node: 22, from: 0, until: 4 }],
  };
  const trial = { ...input, plan, population: 25000 };
  const before = structuredClone(trial);
  const run = complete(trial);
  assert.equal(dimensions(trial).roadFactor, 2.5);
  assert.equal(run.frames[0].grid.ids.at(-1), 169);
  assert.ok(run.frames.every((f) => f.roads[0].limit === 0 && f.services));
  assert.ok(run.frames.slice(1, 8).every((f) => f.roads[10].limit === 0));
  assert.ok(run.frames[0].responders.some((r) => r.role === "Bus" && r.manual));
  assert.deepEqual(trial, before);
});

for (const [population, capacity, sheltered, exposure, queueTurns] of [
  [50000, "Scaled capacity", 14306, 424530, 840609],
  [100000, "10K reference", 1461, 1477776, 286308],
  [100000, "Scaled capacity", 27811, 847998, 1694581],
]) {
  test(
    population +
      " residents · " +
      capacity +
      " preserve individual traces, households and shared limits",
    () => {
      const trial = { ...input, population, capacity };
      const run = complete(trial);
      const metrics = measure(trial, run, 123);
      assert.deepEqual(
        [metrics.sheltered, metrics.exposure, metrics.queueTurns],
        [sheltered, exposure, queueTurns],
      );
      assert.equal(metrics.bytes, population * 31 * 6);
      assert.equal(traces(run).length, 31 * 6);
      assert.equal(run.people.length, population);
      assert.equal(run.frames.length, 31);
      const { settings } = dimensions(trial);
      for (const f of run.frames) {
        const counts = nodes.map(() => 0);
        const used = sites.map(() => 0);
        let riders = 0,
          atRisk = 0;
        for (const p of run.people) {
          const n = f.positions[p.id];
          if (n === -1) used[sites.indexOf(p.node)]++;
          else {
            counts[n]++;
            if (f.risk[n] >= 0.5) atRisk++;
          }
          if (p.partner >= 0 && f.positions[p.partner] !== n)
            assert.fail("split household");
          if (f.riding[p.id] >= 0) riders++;
        }
        assert.equal(atRisk, f.atRisk);
        assert.deepEqual(f.counts, counts);
        assert.deepEqual(f.used, used);
        assert.equal(f.sheltered + counts.reduce((a, b) => a + b), population);
        assert.ok(used.every((n) => n <= settings.beds));
        assert.ok(f.roads.every((r) => 0 <= r.flow && r.flow <= r.limit));
        const ids = f.responders.flatMap((r) => r.passengers);
        assert.equal(ids.length, riders);
        assert.equal(new Set(ids).size, riders);
        for (const id of ids)
          assert.ok(f.responders[f.riding[id]].passengers.includes(id));
      }
      assert.equal(
        residentPath(run, population - 1).path[0],
        run.people.at(-1).home,
      );
      const rows = scaleCsv(trial, run, metrics).split("\r\n");
      assert.equal(rows.length, 32);
      assert.ok(
        rows
          .at(-1)
          .includes("," + sheltered + "," + (population - sheltered) + ","),
      );
    },
  );
}
