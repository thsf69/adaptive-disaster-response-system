import test from "node:test";
import assert from "node:assert/strict";
import {
  simulate,
  defaults,
  policies,
  emptyPlan,
  summary,
  turns,
  links,
  sites,
  extraIntake,
} from "./src/v4/model.ts";
import {
  districts,
  evaluate,
  rank,
  residentPath,
  parseStudy,
  overlaps,
  active,
  serializePlan,
} from "./src/v4/planning.ts";
const plan = {
  team: 2,
  from: 4,
  closures: [
    { edge: 0, from: 4, until: 9 },
    { edge: 1, from: 9, until: 14 },
  ],
};
const cfg = { ...defaults, population: 1800, intake: 12 };
const edgeAt = (a, b) => links.findIndex((p) => p.includes(a) && p.includes(b));
test("V5 reproduction without edits", () => {
  assert.deepEqual(
    summary(simulate(defaults, "Forecast", undefined, emptyPlan)),
    {
      sheltered: 1142,
      outside: 58,
      turn90: 15,
      exposure: 606,
      queueTurns: 1613,
      assisted: 96,
      sprayTurns: 0,
      collapsed: 3,
    },
  );
});
test("closures start precisely and expire independently of hazard or bridge rules", () => {
  const cfg = { ...defaults, hazard: "Flood", bridge: 2 };
  const edge = edgeAt(38, 50);
  const before = simulate(cfg, "Distance");
  const after = simulate(cfg, "Distance", undefined, {
    ...emptyPlan,
    closures: [...plan.closures, { edge, from: 1, until: 4 }],
  });
  assert.deepEqual(before.frames.slice(0, 4), after.frames.slice(0, 4));
  for (const f of after.frames) {
    assert.equal(f.roads[edge].limit, 0);
    assert.equal(f.roads[0].reason, f.t >= 4 && f.t < 9 ? "Scheduled" : "");
    assert.equal(f.roads[1].reason, f.t >= 9 && f.t < 14 ? "Scheduled" : "");
  }
});
test("a temporary roadblock cuts off a shelter and clears without teleporting residents or responders", () => {
  const closures = links.flatMap((p, edge) =>
    p.includes(0) ? [{ edge, from: 0, until: 6 }] : [],
  );
  for (const mode of policies) {
    const r = simulate({ ...cfg, dispatch: 1 }, mode, undefined, {
      ...plan,
      team: 0,
      closures,
    });
    assert.equal(r.frames[6].used[0], 0);
    assert.ok(r.frames[10].used[0] > 0);
    for (const f of r.frames.slice(0, -1)) {
      for (const x of closures)
        if (active(x, f.t)) {
          const road = f.roads[x.edge];
          assert.equal(road.flow + road.demand + road.limit, 0);
          assert.equal(road.crew, false);
        }
      for (const v of [...f.responders, ...f.vehicles]) {
        if (v.node !== v.to) assert.ok(f.roads[edgeAt(v.node, v.to)].limit > 0);
      }
    }
  }
});
test("a team adds throughput only during its shift and cannot bypass a bed cap or intake halt", () => {
  let extra = 0;
  for (const outage of [-1, 2]) {
    const r = simulate(
      { ...cfg, beds: 220, outage },
      "Reactive",
      undefined,
      plan,
    );
    for (const [t, f] of r.frames.slice(0, -1).entries()) {
      const next = r.frames[t + 1];
      assert.equal(
        next.sheltered,
        next.used.reduce((a, b) => a + b),
      );
      assert.equal(
        f.sheltered + f.moving + f.delayed + f.queued + f.noBed + f.isolated,
        cfg.population,
      );
      next.used.forEach((n, i) => {
        const allowance =
          cfg.intake + (i === 2 && t >= plan.from ? extraIntake : 0);
        assert.equal(f.allowance[i], allowance);
        const arrivals = n - f.used[i];
        assert.ok(arrivals <= allowance && n <= 220);
        if (i === outage && t >= 5) assert.equal(arrivals, 0);
        if (arrivals > cfg.intake) extra++;
      });
    }
  }
  assert.ok(extra > 0);
});
test("six home districts partition all residents through closure, pickup and admission", () => {
  const run = simulate(cfg, "Forecast", undefined, plan);
  const first = districts(run, 0);
  for (const f of run.frames) {
    const rows = districts(run, f.t);
    assert.equal(rows.length, 6);
    const total = (k) => rows.reduce((n, row) => n + row[k], 0);
    assert.equal(total("total"), cfg.population);
    assert.equal(total("outside"), cfg.population - f.sheltered);
    assert.equal(total("sheltered"), f.sheltered);
    assert.equal(total("atRisk"), f.atRisk);
    assert.equal(
      total("slow"),
      run.people.filter((p) => p.slow).length - f.slowSafe,
    );
    rows.forEach((r, i) => assert.deepEqual(r.ids, first[i].ids));
  }
});
test("replayed traces include the final road and reproduce exposure exactly", () => {
  const run = simulate(
    { ...defaults, hazard: "Wildfire" },
    "Forecast",
    undefined,
    plan,
  );
  let total = 0,
    onboard = 0;
  for (const p of run.people) {
    const { path, exposure, riding, site } = residentPath(run, p.id);
    assert.equal(path[0], p.home);
    assert.equal(path.at(-1), p.node);
    assert.equal(path.length, 1 + (p.arrived === -1 ? turns : p.arrived));
    assert.equal(site, p.arrived === -1 ? -1 : sites.indexOf(p.node));
    for (let i = 1; i < path.length; i++)
      if (path[i - 1] !== path[i])
        assert.ok(
          run.frames[i - 1].roads[edgeAt(path[i - 1], path[i])].limit > 0,
        );
    total += exposure;
    onboard += riding;
  }
  assert.equal(total, summary(run).exposure);
  assert.ok(onboard > 0);
});
test("import reproduces the original settings, selected policy and complete run", () => {
  const spec = { version: 6, cfg, turn: 15, policy: "Reactive", plan };
  const parsed = parseStudy(JSON.stringify(spec));
  assert.deepEqual(parsed, { cfg, turn: 15, policy: "Reactive", plan });
  assert.deepEqual(
    simulate(parsed.cfg, parsed.policy, undefined, parsed.plan),
    simulate(cfg, "Reactive", undefined, plan),
  );
  assert.equal(
    serializePlan(parsed.plan).scheduledClosures,
    "J1–J2 · T4–8 | J1–J13 · T9–13",
  );
});
test("invalid input and overlapping intervals are rejected before simulation", () => {
  const spec = { version: 6, cfg, turn: 15, policy: "Reactive", plan };
  const invalid = [
    { team: 9 },
    { from: 30 },
    { team: "-1" },
    { closures: [{ edge: 163, from: 4, until: 5 }] },
    { closures: [{ edge: 0, from: 0, until: 31 }] },
    { closures: [{ edge: 1, from: 2, until: 2 }] },
    { closures: [{ edge: 1, from: 1.3, until: 3 }] },
    { closures: [plan.closures[0], plan.closures[0]] },
    {
      closures: Array.from({ length: 25 }, (_, edge) => ({
        edge,
        from: 0,
        until: 1,
      })),
    },
  ];
  for (const entry of invalid)
    assert.throws(() =>
      parseStudy(JSON.stringify({ ...spec, plan: { ...plan, ...entry } })),
    );
  for (const entry of [
    { cfg: { ...cfg, population: 900000 } },
    { turn: -1 },
    { policy: "" },
    { version: 5 },
    { cfg: { ...cfg, hazard: "<script>" } },
  ])
    assert.throws(() => parseStudy(JSON.stringify({ ...spec, ...entry })));
  assert.throws(() => parseStudy(" ".repeat(65537)));
  assert.equal(
    overlaps(plan.closures[0], { edge: 0, from: 9, until: 20 }),
    false,
  );
});
test("placement evaluation uses all five choices on every matched seed", () => {
  const it = evaluate({ ...defaults, population: 600 }, "Distance", plan);
  const trials = [];
  let result;
  while (!(result = it.next()).done) trials.push(result.value);
  assert.equal(trials.length, 25);
  for (let i = 0; i < 5; i++)
    assert.deepEqual(
      trials.filter((v) => v.seed === 42 + i).map((v) => v.team),
      [-1, 0, 1, 2, 3],
    );
  for (const r of result.value) {
    for (const key of ["sheltered", "exposure", "queueTurns"])
      assert.equal(
        r[key],
        trials
          .filter((v) => v.team === r.team)
          .reduce((s, v) => s + v[key], 0) / 5,
      );
  }
  const first = summary(
    simulate({ ...defaults, population: 600 }, "Distance", undefined, {
      ...plan,
      team: -1,
    }),
  );
  assert.equal(trials[0].queueTurns, first.queueTurns);
});
test("objectives can select different sites and ties favor fewer queues then no team", () => {
  const rows = [
    { team: 0, sheltered: 50, exposure: 60, queueTurns: 6 },
    { team: 1, sheltered: 45, exposure: 40, queueTurns: 5 },
    { team: 2, sheltered: 45, exposure: 40, queueTurns: 4 },
  ];
  assert.equal(rank(rows, "Sheltered")[0].team, 0);
  assert.equal(rank(rows, "Exposure")[0].team, 2);
  assert.equal(
    rank([...rows, { ...rows[0], team: -1 }], "Sheltered")[0].team,
    -1,
  );
});
