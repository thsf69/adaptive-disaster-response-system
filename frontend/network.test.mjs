import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  adjacent,
  links,
  corridors,
  emptyPlan,
  lifelines as cfg,
  stockCapacity,
  route,
  simulate,
  policies,
  summary,
  turns,
  roadGrid,
  sites,
  nodes,
} from "./src/v4/model.ts";
import {
  access,
  candidates,
  design,
  geoJSON,
  importNetwork,
  bridgeTrials,
  originalNetwork,
  replaceNetwork,
} from "./src/v4/network.ts";
import { parseStudy, studyVersion, serializePlan } from "./src/v4/planning.ts";
import { briefing } from "./src/v4/command.ts";
import { optionsAt } from "./src/v4/decision.ts";
const example = JSON.parse(
  readFileSync(new URL("../examples/relay-v13.json", import.meta.url), "utf8"),
);
const plan = example.plan;
const replay = (plan, policy = "Balanced") =>
  simulate(cfg, policy, undefined, plan);

test("Base links retain stable IDs. Added spans have dense routing arrays independent of insertion order", () => {
  assert.equal(links.length, 163);
  assert.equal(candidates.length, 9);
  const all = roadGrid(candidates.map((edge) => ({ edge, capacity: 24 })));
  assert.equal(new Set(all.pairs.map(String)).size, 172);
  assert.deepEqual(all.pairs, corridors);
  assert.equal(all.spans.length, 12);
  assert.deepEqual(roadGrid().pairs, links);
  const a = design(plan, 163, 24),
    b = design(design(emptyPlan, 163, 24), 169, 24);
  assert.deepEqual(a, b);
  const grid = roadGrid(a.network);
  assert.deepEqual(grid.ids.slice(-2), [163, 169]);
  assert.deepEqual(grid.pairs.slice(-2), [
    [36, 48],
    [44, 56],
  ]);
  assert.equal(grid.lengths.length, grid.pairs.length);
  assert.equal(
    adjacent[44].some(([n]) => n === 56),
    false,
  );
  assert.ok(grid.adjacent[44].some(([n, k]) => n === 56 && k === 164));
  assert.deepEqual(design(plan, 169, 0), emptyPlan);
  assert.deepEqual(design(design(plan, 0, 48), 0, stockCapacity(0)), plan);
});

test("V13 plans and GeoJSON round-trip without changing any orders, schedules or team", () => {
  const edited = {
    ...design(plan, 0, 0),
    closures: [{ edge: 169, from: 2, until: 5 }],
    orders: [{ role: "Engine", number: 1, node: 3, from: 0, until: 8 }],
    team: 2,
    from: 6,
  };
  assert.equal(studyVersion(emptyPlan), 11);
  assert.equal(studyVersion(plan), 13);
  assert.deepEqual(
    parseStudy(JSON.stringify({ ...example, plan: edited })).plan,
    edited,
  );
  assert.deepEqual(originalNetwork(edited), {
    ...emptyPlan,
    team: 2,
    from: 6,
    orders: edited.orders,
  });
  assert.throws(() => replaceNetwork(edited, []), /timed closure/);
  const json = geoJSON(edited, cfg.city);
  const data = JSON.parse(json);
  assert.equal(data.features.length, 172);
  data.features.reverse();
  assert.deepEqual(
    importNetwork(JSON.stringify(data), cfg.city, edited),
    edited,
  );
  assert.match(serializePlan(edited).network, /J45–J57 24 slots/);
  assert.throws(() => importNetwork(json, 3, edited), /City mismatch/);
  for (const alter of [
    (d) => d.features.pop(),
    (d) => (d.features[0] = d.features[1]),
    (d) => (d.features[12].geometry.coordinates[0][1] = 99),
    (d) => (d.features[3].properties.capacity = 2),
    (d) => (d.synthetic = false),
    (d) => (d.features[58].properties.from = 5),
  ]) {
    const d = JSON.parse(json);
    alter(d);
    assert.throws(() => importNetwork(JSON.stringify(d), cfg.city, edited));
  }
  for (const patch of [
    { version: 11 },
    { plan: { ...plan, network: [] } },
    { plan: { ...plan, network: plan.network.concat(plan.network) } },
    { plan: { ...plan, closures: [{ edge: 171, from: 0, until: 4 }] } },
  ])
    assert.throws(() => parseStudy(JSON.stringify({ ...example, ...patch })));
  for (const [edge, capacity] of [
    [-1, 6],
    [172, 24],
    [0, 15],
    [2, 4],
    [4, 49],
    [0, "24"],
    [0, null],
    [0, 6.1],
    [164, 0],
  ])
    assert.throws(() => replaceNetwork(emptyPlan, [{ edge, capacity }]));
});

test("A scheduled closure follows the same physical bridge after adding an earlier ID", () => {
  const timed = { ...plan, closures: [{ edge: 169, from: 0, until: 3 }] };
  for (const p of [timed, design(timed, 163, 24)]) {
    const r = replay(p);
    for (const f of r.frames) {
      const i = f.grid.ids.indexOf(169),
        road = f.roads[i];
      assert.equal(road.id, 169);
      assert.equal(road.reason === "Scheduled", f.t < 3);
      if (f.t < 3) assert.equal(road.flow + road.limit + road.traffic, 0);
      const damage = f.services.bridges.find((b) => b.node === 44);
      assert.ok(Number.isFinite(damage.loss));
      if (damage.capacity === 0) assert.equal(road.limit, 0);
    }
    assert.equal(r.frames.at(-1).roads.at(-1).reason, "Bridge damage");
  }
});

test("Every routing policy uses the customized graph, limits and admissions", () => {
  const edited = design(design(design(plan, 163, 12), 0, 0), 3, 6);
  for (const policy of policies) {
    const run = replay(edited, policy);
    for (const f of run.frames) {
      assert.equal(f.roads[0].reason, "Network closure");
      assert.equal(f.roads[0].limit, 0);
      assert.equal(f.roads.length, 165);
      assert.equal(
        f.sheltered + f.positions.filter((n) => n >= 0).length,
        cfg.population,
      );
      assert.equal(
        f.sheltered,
        f.used.reduce((a, b) => a + b, 0),
      );
      assert.ok(f.used.every((n) => n <= cfg.beds));
      for (const road of f.roads) {
        assert.ok(
          Number.isFinite(road.cost) &&
            road.limit >= road.flow &&
            road.flow >= 0,
        );
        if (road.reason) assert.equal(road.traffic + road.flow + road.limit, 0);
      }
      for (const car of [...f.traffic, ...f.responders, ...f.vehicles]) {
        if (car.node === car.to || car.role === "Helicopter") continue;
        const step = f.grid.adjacent[car.node].find(([n]) => n === car.to);
        assert.ok(step && !f.roads[step[1]].reason);
      }
    }
    const f = run.frames[4],
      from = route(56, f.roads);
    assert.equal(f.grid.ids[from.hop[44]], 169);
    for (const option of briefing(run, 4, edited, cfg).options)
      assert.deepEqual(option.plan.network, edited.network);
  }
});

test("Isolation is visible and opening a bridge restores street access", () => {
  const isolated = adjacent[44].reduce(
    (p, [n, id]) => design(p, id, 0),
    emptyPlan,
  );
  const before = replay(isolated).frames[0],
    after = replay(design(isolated, 169, 24)).frames[0];
  assert.equal(access(before, cfg).connected.has(44), false);
  assert.equal(access(after, cfg).connected.has(44), true);
  for (const f of [before, after]) {
    const accessible = access(f, cfg);
    const paths = sites.map((s) => route(s, f.roads));
    for (const n of nodes)
      assert.equal(
        accessible.connected.has(n),
        paths.some(
          (path, i) =>
            f.risk[sites[i]] < 0.84 && Number.isFinite(path.distance[n]),
        ),
      );
  }
});

test("A built bridge carries walkers, appears in decisions, and reproduces the matched trial", () => {
  const run = replay(plan),
    end = summary(run);
  assert.deepEqual(
    [end.sheltered, end.queueTurns, end.exposure],
    [1103, 2526, 610],
  );
  assert.equal(
    run.frames.reduce((n, f) => n + f.roads.at(-1).flow, 0),
    7,
  );
  const frame = run.frames[4];
  assert.equal(frame.roads.at(-1).flow, 2);
  const choices = Array.from(frame.positions).flatMap((n, i) =>
    n === 44 || n === 56 ? optionsAt(frame, i) : [],
  );
  assert.ok(
    choices.some(
      (c) =>
        c.selected &&
        c.path.includes(44) &&
        c.path.includes(56) &&
        Number.isFinite(c.cost),
    ),
  );
  const rows = [...bridgeTrials(cfg, "Balanced", emptyPlan)];
  assert.equal(rows.length, 9);
  assert.deepEqual(
    rows.find((r) => r.edge === 169),
    {
      edge: 169,
      sheltered: 1103,
      queueTurns: 2526,
      exposure: 610,
      crossings: 7,
    },
  );
  assert.deepEqual(summary(replay(plan)), end);
  assert.equal(summary(replay(emptyPlan)).sheltered, 1102);
});
