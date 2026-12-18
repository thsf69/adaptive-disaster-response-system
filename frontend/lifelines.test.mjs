import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  lifelines,
  stressCity,
  metropolis,
  emptyPlan,
  links,
  turns,
  signals,
  simulate,
  policies,
  summary,
} from "./src/v4/model.ts";
import {
  sector,
  feeders,
  infrastructure,
  reserve,
  passiveDrainage,
} from "./src/v4/services.ts";
import { serviceTotals } from "./src/v4/analysis.ts";
import { parseStudy } from "./src/v4/planning.ts";
const base = simulate(lifelines, "Balanced");
const example = (version) =>
  readFileSync(
    new URL("../examples/relay-v" + version + ".json", import.meta.url),
    "utf8",
  );

test("V11 plans preserve the complete run and reject mismatched settings", () => {
  const raw = JSON.parse(example(11));
  const data = parseStudy(JSON.stringify(raw));
  assert.deepEqual(data.cfg, lifelines);
  assert.deepEqual(simulate(data.cfg, data.policy, undefined, data.plan), base);
  for (const patch of [
    { backup: 4 },
    { backup: true },
    { infrastructure: 2 },
    { city: 0 },
    { infrastructure: 0, backup: 3 },
    { awareness: undefined },
  ]) {
    assert.throws(() =>
      parseStudy(JSON.stringify({ ...raw, cfg: { ...raw.cfg, ...patch } })),
    );
  }
  assert.throws(() => parseStudy(JSON.stringify({ ...raw, version: 9 })));
});
test("Legacy plans retain the V10 model and the original Port Meridian results", () => {
  const { cfg, policy, plan } = parseStudy(example(9));
  assert.deepEqual(cfg, metropolis);
  const old = simulate(cfg, policy, undefined, plan);
  assert.equal(summary(old).sheltered, 1119);
  assert.equal(old.frames.at(-1).rescued, 14);
  assert.ok(old.frames.every((f) => !f.services && !f.runoff.soil));
  assert.ok(old.people.every((p) => p.ready === p.planned && !p.cue));
});
test("Trips latch across different hazards and require three uninterrupted clear frames", () => {
  const grid = infrastructure(0);
  function sample(t, patch = {}) {
    const fields = Array.from({ length: 96 }, () => ({
      water: 0,
      quake: 0,
      fire: 0,
    }));
    Object.assign(fields[feeders[0]], patch);
    return grid.advance(t, fields).sectors[0];
  }
  const first = sample(0, { fire: 0.57 });
  assert.equal(first.cause, "Fire");
  assert.ok(first.generator);
  assert.equal(sample(1).clear, 1);
  assert.equal(sample(2, { water: 0.48 }).clear, 0);
  assert.equal(sample(3).clear, 1);
  assert.equal(sample(4).clear, 2);
  assert.equal(sample(5).cause, "");
  assert.equal(sample(6, { water: 0.64 }).remaining, reserve - 5);
  assert.equal(sample(7, { quake: 1 }).cause, "Flood");
  assert.equal(sample(8).remaining, 1);
  const off = sample(9);
  assert.equal(off.powered, false);
  assert.equal(off.drainage, 1);
  assert.equal(sample(10).drainage, passiveDrainage);
  assert.equal(first.remaining, reserve);
});
test("Backup changes intake immediately and starts helping drainage on the next turn", () => {
  const aux = simulate({ ...lifelines, backup: 1 }, "Balanced");
  const off = base.frames[0],
    on = aux.frames[0];
  assert.equal(off.services.sectors[1].cause, "Quake");
  assert.equal(off.allowance[1], 18);
  assert.equal(on.allowance[1], 36);
  assert.deepEqual(off.runoff, on.runoff);
  assert.ok(base.frames[1].runoff.stored > aux.frames[1].runoff.stored);
  assert.equal(serviceTotals(aux).backupTurns, reserve);
  assert.equal(aux.frames[8].services.sectors[1].powered, false);
  assert.equal(aux.frames[9].services.sectors[1].drainage, passiveDrainage);
  assert.ok(
    base.frames.some((f, i) =>
      signals.some(
        (n) =>
          sector(n) === 1 && f.lights[n] === 2 && aux.frames[i].lights[n] !== 2,
      ),
    ),
  );
});
test("Runoff conserves combined surface and subsurface storage across failures", () => {
  for (const city of [1, 2, 3]) {
    let prev = 0;
    const r = simulate(
      { ...lifelines, city, weather: 2, severity: 3, backup: 2 },
      "Balanced",
    );
    for (const f of r.frames) {
      const { stored, soil, inflow, drained } = f.runoff;
      assert.ok(Math.abs(prev + inflow - drained - stored) < 1e-9);
      assert.ok(soil >= 0 && soil <= 96 * (city === 3 ? 0.045 : 0.11) + 1e-9);
      assert.ok(
        f.hazards.reduce((n, h) => n + h.water, 0) <= stored - soil + 1e-9,
      );
      prev = stored;
    }
  }
});
test("Bridge damage persists after the flood and cuts off all ground traffic at failure", () => {
  let partial = false,
    failed = false;
  for (const f of base.frames) {
    for (const [k, b] of f.services.bridges.entries()) {
      if (f.t > 0)
        assert.ok(b.loss >= base.frames[f.t - 1].services.bridges[k].loss);
      const r =
        f.roads[links.findIndex(([a, z]) => a === b.node && z === a + 12)];
      if (b.capacity === 0.5 && !r.reason) {
        partial = true;
        assert.ok(r.limit <= 6 + (r.crew ? 9 : 0));
      }
      if (!b.capacity) {
        failed = true;
        assert.equal(r.reason, "Bridge damage");
        assert.equal(r.limit + r.flow + r.traffic, 0);
        for (const v of f.responders)
          if (v.role !== "Helicopter")
            assert.ok(
              !(
                Math.min(v.node, v.to) === b.node &&
                Math.abs(v.to - v.node) === 12
              ),
            );
      }
    }
  }
  assert.ok(failed && partial);
});
test("Earlier readiness uses observations available at home, keeps partners together and preserves the sampled schedule", () => {
  const scheduled = simulate({ ...lifelines, awareness: 0 }, "Balanced");
  for (const p of base.people) {
    assert.equal(p.planned, scheduled.people[p.id].ready);
    if (!p.cue) {
      assert.equal(p.planned, p.ready);
      continue;
    }
    assert.ok(p.ready < p.planned);
    const f = base.frames[p.ready];
    assert.equal(f.positions[p.id], p.home);
    if (p.partner >= 0) {
      const q = base.people[p.partner];
      assert.equal(q.ready, p.ready);
      assert.equal(q.cue, p.cue);
    }
    if (p.cue === "Local hazard") assert.ok(f.risk[p.home] >= 0.62);
    else {
      const local = base.people.filter((q) => q.home === p.home);
      const gone = local.filter((q) => f.positions[q.id] !== p.home);
      assert.ok(
        f.risk[p.home] >= 0.18 &&
          gone.length >= 2 &&
          gone.length * 4 >= local.length,
      );
    }
  }
  assert.equal(serviceTotals(base).readyFromNeighbors, 100);
  assert.equal(serviceTotals(base).readyFromHazard, 131);
});
test("Placement comparison reproduces both rankings under identical conditions", () => {
  const rows = [-1, 0, 1, 2, 3].map((backup) => {
    const r =
      backup === -1 ? base : simulate({ ...lifelines, backup }, "Balanced");
    assert.deepEqual(r.frames[0].positions, base.frames[0].positions);
    return [summary(r).sheltered, summary(r).exposure];
  });
  assert.deepEqual(rows, [
    [1102, 655],
    [1102, 630],
    [1106, 601],
    [1105, 655],
    [1109, 648],
  ]);
});
function verify(cfg, policy, plan) {
  const r = simulate(cfg, policy, undefined, plan);
  for (const f of r.frames) {
    assert.ok(f.roads.every((e) => e.flow <= e.limit));
    assert.equal(
      f.used.reduce((a, b) => a + b, 0),
      f.sheltered,
    );
    assert.ok(f.used.every((n) => n <= cfg.beds));
    for (const p of r.people)
      if (p.partner > p.id) {
        assert.equal(f.positions[p.partner], f.positions[p.id]);
        assert.equal(f.riding[p.partner], f.riding[p.id]);
      }
    if (f.t === turns) break;
    assert.equal(
      f.sheltered + f.queued + f.moving + f.noBed + f.isolated + f.delayed,
      cfg.population,
    );
    for (const [i, count] of f.used.entries()) {
      const gained = r.frames[f.t + 1].used[i] - count;
      assert.ok(gained >= 0 && gained <= f.allowance[i]);
      assert.equal(
        f.allowance[i],
        (cfg.intake + (i === plan.team && f.t >= plan.from ? 12 : 0)) *
          (f.services.sectors[i].powered ? 1 : 0.5),
      );
      if (i === cfg.outage && f.t >= 5) assert.equal(gained, 0);
    }
  }
}
for (const policy of policies)
  test(
    policy +
      " obeys reduced intake, bed limits and shared roads during power cuts",
    () => {
      verify(
        {
          ...lifelines,
          intake: 12,
          backup: 0,
          outage: 3,
          beds: 220,
          city: 3,
          families: 50,
        },
        policy,
        { ...emptyPlan, team: 1, from: 2 },
      );
    },
  );
test("10,000 residents remain accounted for with V11 services and generator enabled", () => {
  verify(
    { ...stressCity, awareness: 1, infrastructure: 1, backup: 2 },
    "Balanced",
    emptyPlan,
  );
});
