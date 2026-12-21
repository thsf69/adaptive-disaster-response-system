import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  simulate,
  lifelines as cfg,
  summary,
  policies,
  emptyPlan,
  scenarioBase,
  turns,
} from "./src/v4/model.ts";
import { infrastructure, feeders } from "./src/v4/services.ts";
import {
  initialCrisis as crisis,
  controlGrid,
  shocks,
  rules,
} from "./src/v4/cascade.ts";
import { runRules, result, ledger } from "./src/v4/response.ts";
import { parseStudy, studyVersion } from "./src/v4/planning.ts";
const plan = { ...emptyPlan, crisis };
const example = JSON.parse(
  readFileSync(new URL("../examples/relay-v15.json", import.meta.url), "utf8"),
);
const request = { kind: "crisis", cfg, plan, policy: "Balanced", crisis };
const replay = (c = crisis, settings = cfg, policy = "Balanced") =>
  simulate(settings, policy, undefined, { ...plan, crisis: c });
const demand = { outside: [20, 12, 13, 11], waiting: [0, 3, 0, 0] };
const all = [true, true, true, true],
  single = [true, false, false, false];
const live = replay();

test("A direct outage triggers a delayed three-turn trip on its peer, never a feedback loop", () => {
  const decide = controlGrid({ ...crisis, rule: "No reserve" });
  const steps = Array.from({ length: 11 }, (_, t) =>
    decide(t, single, -1, demand, false),
  );
  assert.deepEqual(
    steps.map((x) => x.relay[1]),
    [-1, -1, -1, -1, -1, -1, 6, 6, 6, -1, -1],
  );
  assert.ok(
    steps.every(
      (x) =>
        x.relay[0] === -1 && x.remaining === crisis.energy && !x.targets.length,
    ),
  );
  const cover = controlGrid(crisis);
  for (let t = 4; t < 10; t++) {
    const x = cover(t, single, -1, demand, false);
    assert.deepEqual(x.targets, [0]);
    assert.equal(x.relay[1], -1);
  }
});

test("The dispatcher respects demand, outage duration, priority, budget, fixed backup and terminal state", () => {
  const demandFirst = controlGrid({ ...crisis, channels: 2, energy: 6 });
  assert.deepEqual(demandFirst(3, all, -1, demand, false).targets, []);
  assert.deepEqual(demandFirst(4, all, -1, demand, false).targets, [1, 0]);
  assert.deepEqual(demandFirst(5, all, 1, demand, false).targets, [0, 2]);
  assert.deepEqual(demandFirst(6, single, -1, demand, false).targets, [0]);
  assert.deepEqual(demandFirst(7, all, -1, demand, false).targets, [1]);
  assert.equal(demandFirst(8, all, -1, demand, false).remaining, 0);
  const fair = controlGrid({ ...crisis, rule: "Longest outage" });
  assert.deepEqual(
    [4, 5, 6, 7].map((t) => fair(t, all, -1, demand, false).targets[0]),
    [1, 0, 2, 3],
  );
  assert.equal(fair(30, all, -1, demand, true).remaining, 8);
  const priority = controlGrid({ ...crisis, rule: "D first" });
  assert.deepEqual(priority(4, all, -1, demand, false).targets, [3]);
  assert.deepEqual(priority(5, all, 3, demand, false).targets, [1]);
});

test("Backup prevents a double spend. Covering an overload consumes one unit of generator fuel", () => {
  const grid = infrastructure(1, [], { ...crisis, rule: "No reserve" });
  const h = Array.from({ length: 96 }, () => ({ fire: 0, water: 0, quake: 0 }));
  h[feeders[0]].quake = 1;
  const results = Array.from({ length: 10 }, (_, t) =>
    grid.advance(t, h, demand),
  );
  const peer = results[6].sectors[1];
  assert.equal(peer.cause, "Overload");
  assert.ok(peer.powered && peer.generator && !peer.battery);
  assert.equal(results[9].sectors[1].remaining, 5);
  const fixed = replay(crisis, { ...cfg, backup: 0 });
  assert.ok(
    fixed.frames.every((f) =>
      f.services.sectors.every((s) => !s.generator || !s.battery),
    ),
  );
});

test("Each secondary event is local, starts at the selected turn and leaves earlier movements unchanged", () => {
  const settings = { ...cfg, hazard: "Earthquake", cascade: 0 };
  const control = simulate(settings, "Balanced");
  for (const event of shocks) {
    const altered = replay({ ...crisis, event, start: 6 }, settings);
    for (let t = 0; t < 6; t++) {
      const f = altered.frames[t],
        b = control.frames[t];
      assert.deepEqual(f.positions, b.positions);
      assert.deepEqual(f.hazards, b.hazards);
      assert.deepEqual(f.roads, b.roads);
      assert.deepEqual(f.allowance, b.allowance);
      assert.equal(f.services.allocation.remaining, crisis.energy);
    }
    const h = altered.frames[6].hazards[feeders[0]];
    assert.ok(
      event === "Aftershock"
        ? h.quake >= 0.96
        : event === "Cloudburst"
          ? h.water > 0.1
          : h.fire > 0.5,
    );
  }
});

test("Added water is conserved including soil, drainage and surface runoff on dry and wet scenarios", () => {
  for (const hazard of ["Wildfire", "Compound"]) {
    const run = replay(crisis, { ...cfg, hazard });
    let stock = 0;
    for (const f of run.frames) {
      const { inflow, drained, stored } = f.runoff;
      stock += inflow - drained;
      assert.ok(Math.abs(stored - stock) < 1e-8);
      if (f.t === crisis.start) assert.ok(inflow > 1);
    }
  }
});

test("Sector support changes intake now and drainage next turn, with finite resources for every routing method", () => {
  for (const policy of policies) {
    const r = simulate({ ...cfg, dispatch: 2 }, policy, undefined, {
      ...plan,
      network: [{ edge: 169, capacity: 24 }],
      closures: [{ edge: 169, from: 4, until: 12 }],
    });
    let remaining = crisis.energy;
    for (const f of r.frames) {
      const { sectors, allocation: a } = f.services;
      assert.equal(a.before, remaining);
      assert.ok(
        a.targets.length <= crisis.channels &&
          new Set(a.targets).size === a.targets.length,
      );
      remaining -= a.targets.length;
      assert.equal(a.remaining, remaining);
      assert.ok(remaining >= 0);
      assert.equal(
        f.sheltered + f.positions.filter((n) => n >= 0).length,
        cfg.population,
      );
      assert.equal(
        f.sheltered,
        f.used.reduce((s, n) => s + n, 0),
      );
      assert.ok(
        f.roads.every(
          (edge) => edge.flow <= edge.limit && (!edge.reason || !edge.flow),
        ),
      );
      for (const [i, s] of sectors.entries()) {
        assert.equal(s.battery, a.targets.includes(i));
        assert.ok(!s.battery || (s.cause && s.powered && !s.generator));
        assert.equal(
          s.drainage,
          r.frames[f.t - 1]?.services.sectors[i].powered === false ? 0.45 : 1,
        );
        assert.equal(f.allowance[i], s.powered ? 36 : 18);
      }
    }
    assert.equal(r.frames[turns].services.allocation.targets.length, 0);
  }
});

test("Matched trial results include the unassisted shock, not the undisturbed city", () => {
  const rows = [...runRules(request)];
  assert.deepEqual(
    rows.map((r) => r.rule),
    rules,
  );
  assert.deepEqual(
    rows.map((r) => r.sheltered),
    [1024, 1099, 1061, 1114, 1022, 1045, 1041],
  );
  assert.deepEqual(
    rows.map((r) => r.queueTurns),
    [2556, 2445, 2303, 2686, 2568, 2339, 2276],
  );
  assert.deepEqual(
    rows.map((r) => r.trips),
    [1, 1, 0, 1, 1, 1, 0],
  );
  assert.deepEqual(result(live, crisis.rule), rows[1]);
  assert.deepEqual(
    result(
      simulate(cfg, "Balanced", undefined, scenarioBase(plan)),
      "No reserve",
    ),
    rows[0],
  );
  assert.equal(summary(simulate(cfg, "Balanced")).sheltered, 1102);
  assert.throws(() => [
    ...runRules({ ...request, cfg: { ...cfg, infrastructure: 0 } }),
  ]);
});

test("Crisis files round-trip with Crew MAPPO, custom bridges and deterministic exports", () => {
  assert.deepEqual(example.plan, plan);
  assert.deepEqual(example.cfg, cfg);
  const custom = {
    ...plan,
    network: [{ edge: 169, capacity: 24 }],
    team: 3,
    from: 7,
  };
  const parse = (x) => parseStudy(JSON.stringify({ ...example, ...x }));
  assert.equal(studyVersion(plan, cfg), 15);
  assert.deepEqual(
    parse({ plan: custom, cfg: { ...cfg, dispatch: 2 } }).plan,
    custom,
  );
  for (const update of [
    { rule: "random" },
    { start: 25 },
    { energy: 5 },
    { channels: true },
    { extra: 1 },
    { event: "Other" },
    { area: -1 },
  ])
    assert.throws(() =>
      parse({ plan: { ...plan, crisis: { ...crisis, ...update } } }),
    );
  for (const x of [
    { plan: emptyPlan },
    { version: 11 },
    { cfg: { ...cfg, infrastructure: 0 } },
    { plan: { ...plan, network: [] } },
  ])
    assert.throws(() => parse(x));
  const csv = ledger(live, plan, cfg, "Balanced");
  assert.equal(csv, ledger(replay(), plan, cfg, "Balanced"));
  const lines = csv.split("\n");
  assert.equal(lines.length, 121);
  assert.ok(
    lines.every((x) => x.split(",").length === lines[0].split(",").length),
  );
});
