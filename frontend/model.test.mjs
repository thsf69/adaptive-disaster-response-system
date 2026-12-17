import test from "node:test";
import assert from "node:assert/strict";
import {
  defaults,
  simulate,
  policies,
  links,
  sites,
  summary,
} from "./src/v4/model.ts";
for (const hazard of ["Flood", "Wildfire", "Earthquake", "Compound"])
  for (const mode of policies) {
    test(hazard + " / " + mode, () => {
      const c = { ...defaults, hazard, outage: 1, beds: 220 };
      const run = simulate(c, mode);
      for (const [t, f] of run.frames.entries()) {
        const n = f.positions.filter((i) => i >= 0).length;
        assert.equal(n + f.sheltered, c.population);
        assert.equal(
          f.used.reduce((a, b) => a + b),
          f.sheltered,
        );
        assert.ok(f.used.every((v) => v <= c.beds));
        if (t >= 5) assert.equal(f.used[1], run.frames[5].used[1]);
        if (t === 30) continue;
        assert.equal(f.delayed + f.queued + f.moving + f.noBed + f.isolated, n);
        const next = run.frames[t + 1];
        assert.equal(next.exposure, f.exposure + f.atRisk);
        assert.equal(next.waits, f.waits + f.queued);
        const count = links.map(() => 0);
        f.positions.forEach((a, id) => {
          let b = next.positions[id];
          if (a === b) return;
          assert.ok(a >= 0);
          const p = run.people[id];
          assert.ok(t >= p.ready);
          if (b < 0) {
            b = p.node;
            assert.ok(sites.includes(b));
            assert.equal(p.arrived, t + 1);
          }
          if (a === b) return;
          const k = links.findIndex(
            ([u, v]) => u === Math.min(a, b) && v === Math.max(a, b),
          );
          assert.ok(k >= 0);
          count[k]++;
          if (p.slow && t > 0) assert.equal(run.frames[t - 1].positions[id], a);
        });
        f.roads.forEach((r, k) => {
          assert.equal(r.flow, count[k]);
          assert.ok(r.flow <= r.limit);
          if (links[k].some((n) => f.risk[n] >= 0.84)) assert.equal(r.limit, 0);
        });
        assert.ok(f.roads.filter((r) => r.crew).length <= c.teams);
      }
    });
  }
test("repeatable and matched starts", () => {
  const a = simulate(defaults, "Forecast");
  assert.deepEqual(
    a.frames.map((f) => f.positions),
    simulate(defaults, "Forecast").frames.map((f) => f.positions),
  );
  assert.deepEqual(
    a.frames[0].positions,
    simulate(defaults, "Distance").frames[0].positions,
  );
  assert.deepEqual(a.frames[0].risk, a.frames[0].prediction);
  console.log(policies.map((p) => [p, summary(simulate(defaults, p))]));
});

test("trend uses only present and previous observations", () => {
  const { frames } = simulate(defaults, "Forecast");
  for (const f of frames.slice(1)) {
    f.prediction.forEach((v, i) =>
      assert.equal(
        v,
        Math.max(
          0,
          Math.min(1, f.risk[i] + 2 * (f.risk[i] - frames[f.t - 1].risk[i])),
        ),
      ),
    );
  }
});
test("halt and crew changes do not alter the initial population", () => {
  const a = simulate({ ...defaults, teams: 0, outage: 0 }, "Reactive");
  assert.ok(a.frames.every((f) => !f.roads.some((r) => r.crew)));
  assert.deepEqual(
    a.frames[0].positions,
    simulate(defaults, "Reactive").frames[0].positions,
  );
  assert.ok(a.frames[5].used[0] > 0);
  assert.equal(a.frames[5].used[0], a.frames[30].used[0]);
});

test("the three river crossings are the only links between banks", () => {
  const across = links.filter(([a, b]) => a < 48 && b >= 48);
  assert.deepEqual(across, [
    [38, 50],
    [41, 53],
    [45, 57],
  ]);
  for (const [a] of across) {
    const k = links.findIndex(([n, m]) => n === a && m === a + 12);
    const run = simulate({ ...defaults, bridge: a % 12 }, "Distance");
    assert.ok(
      run.frames.every((f) => f.roads[k].limit === 0 && f.roads[k].flow === 0),
    );
  }
});

test("mobile teams traverse open roads and only staff roads at their location", () => {
  const run = simulate({ ...defaults, teams: 5 }, "Forecast");
  let moved = 0,
    staffed = 0;
  for (const [t, f] of run.frames.slice(0, -1).entries()) {
    const workers = new Set();
    f.vehicles.forEach(({ node, to, job }, i) => {
      assert.equal(to, run.frames[t + 1].vehicles[i].node);
      if (node !== to) {
        const k = links.findIndex(
          (pair) => pair.includes(node) && pair.includes(to),
        );
        assert.ok(k >= 0 && f.roads[k].limit > 0);
        moved++;
      } else if (job >= 0) {
        assert.ok(links[job].includes(node));
        assert.ok(f.roads[job].crew);
        assert.ok(!workers.has(job));
        workers.add(job);
        staffed++;
      }
    });
    assert.equal(workers.size, f.roads.filter((r) => r.crew).length);
  }
  assert.ok(moved > 0 && staffed > 0);
});

test("admission and road queues are distinct under load", () => {
  const run = simulate(
    { ...defaults, population: 1800, intake: 12 },
    "Reactive",
  );
  for (const [t, f] of run.frames.slice(1).entries()) {
    f.used.forEach((used, i) => assert.ok(used - run.frames[t].used[i] <= 12));
    assert.equal(f.queued, f.roadQueue + f.intakeQueue);
  }
  assert.ok(run.frames.some((f) => f.intakeQueue > 0 && f.roadQueue > 0));
});
test("wildfire responds to wind and river flooding recedes", () => {
  const west = simulate(
    { ...defaults, hazard: "Wildfire", wind: -1 },
    "Distance",
  );
  const east = simulate(
    { ...defaults, hazard: "Wildfire", wind: 1 },
    "Distance",
  );
  assert.deepEqual(west.frames[0].risk, east.frames[0].risk);
  assert.ok(west.frames[14].risk[61] > east.frames[14].risk[61]);
  const flood = simulate({ ...defaults, hazard: "Flood" }, "Reactive");
  assert.ok(flood.frames[17].risk[41] > flood.frames[30].risk[41]);
});
