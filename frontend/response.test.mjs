import assert from "node:assert/strict";
import { test } from "node:test";
import {
  simulate,
  response,
  urban,
  links,
  sites,
  policies,
  emptyPlan,
  summary,
} from "./src/v4/model.ts";
import { parseStudy } from "./src/v4/planning.ts";
import { optionsAt, pickTraveler, explanation } from "./src/v4/decision.ts";
import { outlook } from "./src/v4/outlook.ts";
const run = simulate(response, "Balanced");
test("V8 model exactly replays from serialized settings, preserves the V7 control", () => {
  const plan = {
    ...emptyPlan,
    orders: [{ role: "Ambulance", number: 2, node: 43, from: 1, until: 6 }],
  };
  const doc = { cfg: response, turn: 4, plan, policy: "Balanced", version: 8 };
  const decoded = parseStudy(JSON.stringify(doc));
  assert.deepEqual(
    simulate(decoded.cfg, decoded.policy, undefined, decoded.plan),
    simulate(response, "Balanced", undefined, plan),
  );
  for (const patch of [
    { version: 7 },
    { cfg: { ...response, crowd: 3 } },
    { cfg: { ...response, priority: -1 } },
    { cfg: { ...response, busPolicy: 4 } },
    { cfg: { ...response, priority: undefined } },
  ])
    assert.throws(() => parseStudy(JSON.stringify({ ...doc, ...patch })));
  assert.deepEqual(
    policies.slice(0, 4).map((p) => summary(simulate(urban, p)).sheltered),
    [1149, 1150, 1121, 1152],
  );
});
test("risk predictions see no future frames or scheduled interventions", () => {
  const withEdit = simulate(response, "Balanced", undefined, {
    ...emptyPlan,
    closures: [{ edge: 12, from: 5, until: 13 }],
  });
  assert.deepEqual(run.frames.slice(0, 5), withEdit.frames.slice(0, 5));
  for (const [t, f] of run.frames.entries()) {
    const projection = outlook(f, run.frames[t - 1] ?? f, response.wind);
    assert.deepEqual(projection, f.projection);
    for (const k of ["two", "four", "fire", "water", "quake"])
      assert.ok(f.projection[k].every((x) => x >= 0 && x <= 1));
    for (const [n, r] of projection.four.entries())
      assert.equal(
        r,
        Math.max(projection.water[n], projection.fire[n], projection.quake[n]),
      );
  }
});
test("travelers keep their partner and can hesitate only once", () => {
  const c = { ...response, crowd: 2, slow: 50, families: 50 };
  const { people, frames } = simulate(c, "Balanced");
  const off = simulate({ ...c, crowd: 0 }, "Balanced");
  assert.ok(off.frames.every((f) => f.hesitations === 0));
  const held = new Set();
  for (const [t, f] of frames.entries()) {
    assert.equal(f.hesitations, f.outcome.filter((k) => k === 1).length);
    for (const [id, k] of f.outcome.entries()) {
      const p = people[id];
      if (p.partner >= 0) {
        assert.equal(k, f.outcome[p.partner]);
        assert.equal(f.goals[id], f.goals[p.partner]);
        assert.equal(f.positions[id], f.positions[p.partner]);
      }
      if (k !== 1) continue;
      assert.ok(!held.has(id) && f.pressure[id] >= 45);
      assert.equal(f.positions[id], frames[t + 1].positions[id]);
      held.add(id);
    }
  }
  assert.ok(held.size > 0);
});
test("joint rescue maintains distinct automatic pickups and honors active assignments", () => {
  const order = { role: "Bus", number: 1, node: 0, from: 0, until: 4 };
  const c = { ...response, ambulances: 6, buses: 4 };
  const { frames } = simulate(c, "Balanced", undefined, {
    ...emptyPlan,
    orders: [order],
  });
  const roles = new Set();
  for (const f of frames) {
    const goals = new Set();
    for (const car of f.responders) {
      if (car.status !== "To pickup") continue;
      assert.ok(!goals.has(car.target));
      if (f.t < 4) assert.notEqual(car.target, order.node);
      assert.ok(car.need > 0 && car.evaluated > 0);
      roles.add(car.role);
      goals.add(car.target);
    }
  }
  assert.equal(roles.size, 2);
});
test("explanation and scored route follow the selected comparison", () => {
  const f = run.frames[4],
    id = pickTraveler(f);
  assert.ok(id >= 0);
  const [choice, second, third] = optionsAt(f, id);
  assert.ok(choice.selected && third);
  for (const r of [second, third])
    assert.ok(explanation(f, id, r.s).includes("than Site " + "ABCD"[r.s]));
  assert.deepEqual(optionsAt(f, -1), []);
});
for (const policy of policies)
  test(
    policy + " route scores, open streets and actual movements agree",
    () => {
      const run = simulate({ ...response, intake: 12 }, policy);
      let count = 0;
      for (const [t, f] of run.frames.entries()) {
        for (let id = 0; id < f.goals.length; id += 11) {
          const options = optionsAt(f, id);
          if (!options.length) {
            assert.ok(f.goals[id] < 0);
            continue;
          }
          count++;
          const best = options[0];
          assert.equal(best.s, f.goals[id]);
          for (const r of options) {
            assert.ok(best.cost <= r.cost + 1e-8);
            assert.equal(r.path[0], f.positions[id]);
            assert.equal(r.path.at(-1), sites[r.s]);
            let total = f.intakeCost[r.s];
            for (let j = 1; j < r.path.length; j++) {
              const a = r.path[j - 1],
                b = r.path[j],
                k = f.paths[r.s][a];
              assert.ok(
                links[k].includes(a) &&
                  links[k].includes(b) &&
                  f.roads[k].limit > 0,
              );
              total += f.roads[k].cost;
            }
            assert.ok(Math.abs(r.cost - total) < 1e-8);
          }
          const next = run.frames[t + 1].positions[id];
          if (f.outcome[id] === 4)
            assert.equal(
              next < 0 ? run.people[id].node : next,
              best.path[1] ?? best.path[0],
            );
          else assert.equal(next, f.positions[id]);
        }
      }
      assert.ok(count > 0);
    },
  );
test("priority can change routes without altering starting population", () => {
  const results = [0, 1, 2].map((priority) =>
    simulate({ ...response, priority }, "Balanced"),
  );
  for (const result of results)
    assert.deepEqual(result.frames[0].positions, run.frames[0].positions);
  assert.equal(new Set(results.map((r) => summary(r).queueTurns)).size, 3);
});
