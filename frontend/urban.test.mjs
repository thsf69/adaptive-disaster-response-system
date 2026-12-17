import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  simulate,
  defaults,
  urban,
  links,
  sites,
  lengths,
  adjacent,
  policies,
  route,
  emptyPlan,
  signals,
  xOf,
  zOf,
} from "./src/v4/model.ts";
import { incremental, aStar } from "./src/v4/paths.ts";
import { parseStudy } from "./src/v4/planning.ts";

const file = readFileSync(
  new URL("../examples/urban-response.json", import.meta.url),
  "utf8",
);
const edge = (n, m) => adjacent[n].find(([a]) => a === m)?.[1];

test("Reverse LPA* and A* agree with Dijkstra after closures, isolation and reopening", () => {
  const to = sites[0],
    repair = incremental(adjacent, to);
  for (let step = 0; step < 36; step++) {
    const costs = lengths.map((length, k) => ({
      cost: length + ((13 * k + step) % 21) / 4,
      limit: step === 12 || (step % 3 === 1 && k % 5 === 1) ? 0 : 1,
    }));
    const actual = repair(costs),
      expected = route(to, costs);
    for (let n = 0; n < 96; n++) {
      const d = expected.distance[n];
      const a = aStar(adjacent, costs, n, to, (i) =>
        Math.hypot(xOf(i) - xOf(to), zOf(i) - zOf(to)),
      );
      assert.ok(d === a.distance || Math.abs(d - a.distance) < 1e-8);
      assert.ok(
        d === actual.distance[n] || Math.abs(d - actual.distance[n]) < 1e-8,
      );
      if (d === Infinity || n === to) {
        assert.equal(actual.hop[n], -1);
        assert.equal(a.hop, -1);
        continue;
      }
      for (const k of [a.hop, actual.hop[n]]) {
        const next = links[k].find((i) => i !== n);
        assert.ok(costs[k].limit && links[k].includes(n));
        assert.ok(Math.abs(costs[k].cost + expected.distance[next] - d) < 1e-8);
      }
    }
  }
});

for (const [i, policy] of policies.entries())
  test(
    policy +
      " conserves pairs, passengers, pedestrians and vehicle slots with tight admission",
    () => {
      const c = {
        ...urban,
        hazard: ["Flood", "Earthquake", "Compound", "Wildfire", "Compound"][i],
        population: 1800,
        buses: 4,
        traffic: 72,
        intake: 12,
        outage: 1,
        families: 50,
        busPolicy: i === 4 ? 2 : i % 2,
        crowd: i === 4 ? 2 : 0,
        dispatch: i % 2,
        beds: 220,
      };
      const { people, frames } = simulate(
        c,
        policy,
        undefined,
        parseStudy(file).plan,
      );
      const pairs = people.filter((p) => p.partner > p.id);
      assert.ok(pairs.length > 0);
      for (const p of pairs) {
        const q = people[p.partner];
        assert.equal(q.partner, p.id);
        assert.equal(q.ready, p.ready);
        assert.equal(q.home, p.home);
        assert.equal(q.arrived, p.arrived);
      }
      assert.ok(frames[30].busSafe > 0);
      for (const [t, f] of frames.entries()) {
        assert.equal(
          f.used.reduce((a, b) => a + b),
          f.sheltered,
        );
        assert.equal(f.positions.filter((n) => n < 0).length, f.sheltered);
        assert.ok(f.used.every((n) => n <= c.beds));
        for (const p of pairs)
          assert.equal(f.positions[p.id], f.positions[p.partner]);
        const riders = new Set();
        for (const [idx, v] of f.responders.entries()) {
          assert.ok(
            v.passengers.length <=
              (v.role === "Engine" ? 0 : v.role === "Bus" ? 18 : 4),
          );
          for (const id of v.passengers) {
            assert.equal(people[id].partner, -1);
            if (v.role === "Ambulance") assert.ok(people[id].slow);
            assert.equal(f.positions[id], v.node);
            assert.equal(f.riding[id], idx);
            assert.ok(!riders.has(id));
            riders.add(id);
          }
        }
        if (t === 30) break;
        const next = frames[t + 1];
        assert.equal(
          f.sheltered + f.queued + f.delayed + f.isolated + f.noBed + f.moving,
          c.population,
        );
        assert.equal(f.roadQueue + f.intakeQueue, f.queued);
        assert.equal(f.waits + f.queued, next.waits);
        assert.equal(f.exposure + f.atRisk, next.exposure);
        assert.equal(
          next.trafficWait,
          f.trafficWait + f.traffic.filter((v) => v.node === v.to).length,
        );
        assert.equal(
          next.busSafe - f.busSafe,
          f.responders
            .filter((v) => v.role === "Bus")
            .flatMap((v) => v.passengers)
            .filter((id) => next.positions[id] < 0).length,
        );
        const consumed = new Set(),
          arrival = new Set();
        for (const [id, v] of f.traffic.entries()) {
          assert.equal(next.traffic[id].node, v.to);
          if (v.to === v.node) continue;
          const k = edge(v.node, v.to);
          assert.ok(!arrival.has(v.to) && !consumed.has(k));
          arrival.add(v.to);
          consumed.add(k);
          assert.equal(f.roads[k].reason, "");
          assert.equal(f.roads[k].traffic, v.bike ? 1 : 3);
          const light = f.lights[v.node];
          if (light === 2) assert.equal((id + t) % 3, 0);
          else if (light >= 0)
            assert.equal(light, Number(Math.abs(v.node - v.to) === 1));
        }
        for (const v of [...f.responders, ...f.vehicles])
          if (v.node !== v.to)
            assert.equal(f.roads[edge(v.node, v.to)].reason, "");
        for (const [s, u] of next.used.entries())
          assert.ok(u - f.used[s] <= f.allowance[s]);
        const count = links.map(() => 0);
        for (const [id, a] of f.positions.entries()) {
          if (a < 0 || riders.has(id)) continue;
          const b =
            next.positions[id] < 0 ? people[id].node : next.positions[id];
          if (a !== b) count[edge(a, b)]++;
        }
        for (const [k, r] of f.roads.entries()) {
          assert.equal(count[k], r.flow);
          assert.ok(r.flow <= r.limit);
          assert.equal(!!r.traffic, consumed.has(k));
          if (r.reason) assert.equal(r.flow + r.traffic + r.limit, 0);
        }
      }
    },
  );
test("Earthquake cascades appear after the delay and can be switched off", () => {
  const on = simulate(urban, "Forecast").frames,
    off = simulate({ ...urban, cascade: 0 }, "Forecast").frames;
  assert.equal(on[2].ignitions.length, 0);
  assert.ok(on[3].ignitions.length && on.some((f) => f.lights.includes(2)));
  assert.equal(on[30].lights.filter((n) => n >= 0).length, signals.length);
  assert.ok(off.every((f) => !f.ignitions.length && !f.lights.includes(2)));
  assert.ok(
    simulate({ ...urban, hazard: "Flood" }, "Adaptive").frames.every(
      (f) => !f.ignitions.length,
    ),
  );
});
test("A manual order cannot cross blocked roads and expires on schedule", () => {
  const plan = {
    ...emptyPlan,
    orders: [{ role: "Bus", number: 1, node: 0, from: 0, until: 2 }],
    closures: adjacent[28].map(([, edge]) => ({ edge, from: 0, until: 1 })),
  };
  const units = simulate(
    { ...urban, hazard: "Wildfire" },
    "Adaptive",
    undefined,
    plan,
  ).frames.map((f) => f.responders.find((v) => v.role === "Bus"));
  assert.equal(units[0].status, "Access blocked");
  assert.equal(units[0].node, units[0].to);
  assert.notEqual(units[1].node, units[1].to);
  assert.ok(units[1].manual && !units[2].manual);
});
test("V6 imports disable urban additions and V7 validates fleet assignments", () => {
  const legacy = JSON.parse(file);
  legacy.version = 6;
  legacy.policy = "Forecast";
  delete legacy.plan.orders;
  for (const k of ["families", "traffic", "buses", "busPolicy", "cascade"])
    delete legacy.cfg[k];
  assert.deepEqual(parseStudy(JSON.stringify(legacy)).cfg, defaults);
  assert.deepEqual(parseStudy(file).cfg, urban);
  for (const change of [
    { number: 3 },
    { role: "Train" },
    { until: 0 },
    { node: -1 },
    { node: 96 },
    {},
  ]) {
    const study = JSON.parse(file);
    study.plan.orders.push({ ...study.plan.orders[0], ...change });
    assert.throws(() => parseStudy(JSON.stringify(study)));
  }
});
test("Trained bus policy reproduces its replay and responds to the selected dispatcher", () => {
  const c = { ...urban, busPolicy: 1 };
  const a = simulate(c, "Adaptive");
  assert.deepEqual(a, simulate(c, "Adaptive"));
  assert.notDeepEqual(
    a.frames.map((f) => f.busSafe),
    simulate(urban, "Adaptive").frames.map((f) => f.busSafe),
  );
});

import { paired } from "./src/v4/analysis.ts";
test("Pair comparisons match by seed and respect the direction of the measure", () => {
  const data = [
    { seed: 4, policy: "Forecast", sheltered: 2, queueTurns: 25 },
    { seed: 2, policy: "Adaptive", sheltered: 8, queueTurns: 5 },
    { seed: 4, policy: "Adaptive", sheltered: 4, queueTurns: 26 },
    { seed: 2, policy: "Forecast", sheltered: 6, queueTurns: 10 },
  ];
  const summary = paired(data, "Adaptive", "Forecast", "sheltered");
  assert.deepEqual(
    [summary.mean, summary.low, summary.high, summary.better],
    [2, 2, 2, 2],
  );
  const d = paired(data, "Adaptive", "Forecast", "queueTurns");
  assert.deepEqual([d.mean, d.low, d.high, d.better], [-2, -5, 1, 1]);
  assert.deepEqual(d, paired(data, "Adaptive", "Forecast", "queueTurns"));
});
