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
