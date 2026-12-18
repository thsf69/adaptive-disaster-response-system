import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  metropolis,
  stressCity,
  response,
  simulate,
  policies,
  emptyPlan,
  links,
  sites,
  turns,
  summary,
} from "./src/v4/model.ts";
import { parseStudy } from "./src/v4/planning.ts";
import { manifest, distance } from "./src/v4/rescue.ts";
import { cities } from "./src/v4/cities.ts";

const total = (values) => values.reduce((s, x) => s + x, 0);
const run = (cfg = metropolis, plan = emptyPlan) =>
  simulate(cfg, "Balanced", undefined, plan);
const reference = run();

test("V9 inputs round-trip and V8 retains its original city, hazards and fleet", () => {
  const legacy = parseStudy(
    readFileSync(new URL("../examples/relay-v8.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(legacy.cfg, response);
  const current = {
    version: 9,
    cfg: metropolis,
    policy: "Balanced",
    turn: 4,
    plan: emptyPlan,
  };
  const parsed = parseStudy(JSON.stringify(current));
  assert.deepEqual(run(parsed.cfg, parsed.plan), reference);
  for (const patch of [
    { version: 8 },
    { cfg: { ...metropolis, city: 4 } },
    { cfg: { ...metropolis, aircraft: 3 } },
    { cfg: { ...metropolis, population: 20000 } },
    { cfg: { ...metropolis, city: undefined } },
  ])
    assert.throws(() => parseStudy(JSON.stringify({ ...current, ...patch })));
});

test("Districts differ in streets, runoff and initial distribution. Water is conserved", () => {
  const runs = [1, 2, 3].map((city) =>
    run({ ...metropolis, city, hazard: "Flood" }),
  );
  for (const key of [
    (r) => r.people.map((p) => p.home),
    (r) => r.frames[0].roads.map((s) => s.reason),
    (r) => r.frames[8].hazards.map((h) => h.water),
  ])
    assert.equal(new Set(runs.map((r) => JSON.stringify(key(r)))).size, 3);
  for (const r of runs) {
    let stored = 0;
    for (const f of r.frames) {
      const ledger = f.runoff;
      stored += ledger.inflow - ledger.drained;
      assert.ok(Math.abs(ledger.stored - stored) < 1e-9);
      assert.ok(
        f.hazards.every(
          (h) => h.water >= 0 && h.water <= 1 && !h.fire && !h.quake,
        ),
      );
    }
    assert.ok(r.frames[14].runoff.stored > stored);
  }
});

test("Heat consumes fuel, drifts with wind and responds to suppression", () => {
  const cfg = { ...metropolis, hazard: "Wildfire", weather: 0, engines: 0 };
  const east = run(cfg),
    west = run({ ...cfg, wind: -1 }),
    suppressed = run({ ...cfg, engines: 4 });
  const start = cities[cfg.city].origin;
  for (const [r, dir] of [
    [east, 1],
    [west, -1],
  ]) {
    const h = r.frames[1].hazards;
    assert.ok(h[start + dir].fire > h[start - dir].fire);
    assert.ok(h[start + dir].smoke > h[start - dir].smoke);
    assert.ok(r.frames[turns].hazards[start].fire < 0.1);
  }
  const energy = (r) =>
    total(r.frames.map((f) => total(f.hazards.map((h) => h.fire))));
  assert.ok(energy(suppressed) < energy(east));
});

test("Walk phases halt conflicting traffic, waits persist, and queues can block entry", () => {
  const seen = new Set();
  for (const f of reference.frames.slice(0, -1)) {
    const next = reference.frames[f.t + 1],
      arrivals = new Set();
    for (const v of f.traffic) {
      seen.add(v.status);
      assert.equal(next.traffic[v.id].node, v.to);
      assert.equal(next.traffic[v.id].wait, v.node === v.to ? v.wait + 1 : 0);
      if (v.node === v.to) continue;
      assert.notEqual(f.lights[v.node], 3);
      assert.notEqual(f.lights[v.to], 3);
      assert.ok(!arrivals.has(v.to));
      arrivals.add(v.to);
    }
  }
  for (const reason of ["Crosswalk", "Spillback", "Signal", "Yielding"])
    assert.ok(seen.has(reason), reason);
});

test("Dispatch crosses a disconnected street and admits stranded residents through intake", () => {
  const cfg = {
    ...metropolis,
    aircraft: 1,
    ambulances: 0,
    engines: 0,
    buses: 0,
    traffic: 0,
    families: 50,
    hazard: "Flood",
  };
  const plan = {
    ...emptyPlan,
    orders: [{ role: "Helicopter", number: 1, node: 1, from: 0, until: 15 }],
    closures: links.flatMap((pair, edge) =>
      pair.includes(1) ? [{ edge, from: 0, until: 30 }] : [],
    ),
  };
  const doc = { cfg, version: 9, turn: 4, policy: "Balanced", plan };
  assert.deepEqual(parseStudy(JSON.stringify(doc)).plan, plan);
  assert.throws(() =>
    parseStudy(JSON.stringify({ ...doc, cfg: { ...cfg, aircraft: 0 } })),
  );
  const r = run(cfg, plan),
    without = run({ ...cfg, aircraft: 0 }, { ...plan, orders: [] });
  assert.equal(r.frames[0].responders[0].to, 1);
  assert.ok(r.frames[0].responders[0].manual);
  const group = r.people.filter((p) => p.home === 1);
  assert.ok(group.length > 6 && group.every((p) => p.arrived > 0));
  assert.ok(
    without.people.filter((p) => p.home === 1).every((p) => p.arrived === -1),
  );
  assert.ok(r.frames.at(-1).rescued >= group.length);
  assert.deepEqual(
    manifest([0, 1, 2], 1, [{ partner: 1 }, { partner: 0 }, { partner: -1 }]),
    [2],
  );
});

function verify(cfg, r) {
  const pairs = r.people.filter((p) => p.partner > p.id);
  for (const f of r.frames) {
    assert.equal(total(f.used), f.sheltered);
    assert.equal(
      f.positions.filter((n) => n >= 0).length + f.sheltered,
      cfg.population,
    );
    assert.ok(f.used.every((n) => n <= cfg.beds));
    assert.ok(f.roads.every((s) => s.flow <= s.limit && s.limit >= 0));
    for (const p of pairs) {
      assert.equal(f.positions[p.id], f.positions[p.partner]);
      assert.equal(f.riding[p.id], f.riding[p.partner]);
    }
    if (f.t === turns) break;
    assert.equal(
      f.sheltered + f.queued + f.delayed + f.isolated + f.noBed + f.moving,
      cfg.population,
    );
    const next = r.frames[f.t + 1];
    assert.ok(
      next.used.every(
        (n, i) => n >= f.used[i] && n - f.used[i] <= f.allowance[i],
      ),
    );
    let delivered = 0;
    const aboard = new Set();
    for (const [i, v] of f.responders.entries()) {
      for (const id of v.passengers) {
        assert.ok(!aboard.has(id));
        aboard.add(id);
        assert.equal(f.riding[id], i);
        assert.equal(f.positions[id], v.node);
      }
      if (v.role !== "Helicopter") continue;
      assert.ok(v.passengers.length <= 6 && distance(v.node, v.to) <= 1);
      for (const id of v.passengers) {
        if (next.positions[id] < 0) {
          assert.ok(sites.includes(v.to));
          delivered++;
        } else assert.equal(next.positions[id], v.to);
      }
    }
    assert.equal(next.rescued - f.rescued, delivered);
  }
}
for (const policy of policies)
  test(policy + " conserves households and seats in crowded Ironhaven", () => {
    const cfg = {
      ...metropolis,
      city: 3,
      intake: 12,
      beds: 220,
      aircraft: 4,
      families: 50,
      traffic: 144,
    };
    verify(cfg, simulate(cfg, policy));
  });
test("10,000 unique residents and 31 replay frames respect physical limits", () => {
  const r = run(stressCity);
  assert.equal(new Set(r.people.map((p) => p.id)).size, 10000);
  assert.equal(r.frames.length, 31);
  verify(stressCity, r);
  assert.ok(summary(r).sheltered > 0 && r.frames.at(-1).rescued > 0);
});
