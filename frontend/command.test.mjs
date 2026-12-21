import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  simulate,
  lifelines as cfg,
  emptyPlan,
  turns,
} from "./src/v4/model.ts";
import { parseStudy } from "./src/v4/planning.ts";
import {
  briefing,
  trials,
  rank,
  audit,
  goals,
  title,
} from "./src/v4/command.ts";

const policy = "Balanced",
  turn = 4;
const baseline = simulate(cfg, policy);
const brief = briefing(baseline, turn, emptyPlan, cfg);
const request = { cfg, policy, options: brief.options, count: 1 };
const asPlan = (plan) =>
  parseStudy(JSON.stringify({ version: 11, cfg, policy, turn, plan })).plan;

test("Shortlist uses observations up to the selected turn and clips forecasts at T30", () => {
  const history = { ...baseline, frames: baseline.frames.slice(0, turn + 1) };
  assert.deepEqual(briefing(history, turn, emptyPlan, cfg), brief);
  assert.equal(brief.cells.length, 96);
  assert.deepEqual(
    brief.cells.map((c) => c.forecast),
    baseline.frames[turn].projection.four,
  );
  assert.equal(brief.options.length, 25);
  assert.deepEqual(brief.options[0].plan, emptyPlan);
  for (const [t, horizon] of [
    [26, 4],
    [27, 2],
    [28, 2],
    [29, 0],
    [30, 0],
  ]) {
    const b = briefing(baseline, t, emptyPlan, cfg);
    assert.equal(b.horizon, horizon);
    if (!horizon)
      assert.deepEqual(
        b.cells.map((c) => c.forecast),
        baseline.frames[t].risk,
      );
    for (const m of b.missions) {
      assert.equal(m.order.from, t);
      assert.equal(m.order.until, turns);
    }
    if (t === turns)
      assert.deepEqual(
        b.options.map((o) => o.plan),
        [emptyPlan],
      );
  }
});

test("Every candidate imports and preserves the entire history before the intervention", () => {
  for (const { plan, missions } of brief.options) {
    assert.deepEqual(asPlan(plan), plan);
    assert.equal(
      new Set(missions.map((m) => m.order.node)).size,
      missions.length,
    );
    const replay = simulate(cfg, policy, undefined, plan);
    assert.deepEqual(
      replay.frames.slice(0, turn),
      baseline.frames.slice(0, turn),
    );
    assert.deepEqual(
      replay.frames[turn].positions,
      baseline.frames[turn].positions,
    );
    for (const f of replay.frames) {
      assert.equal(
        f.sheltered,
        f.used.reduce((a, b) => a + b, 0),
      );
      assert.equal(
        f.sheltered + f.positions.filter((n) => n >= 0).length,
        cfg.population,
      );
    }
  }
});

test("Keep existing commitments and exclude occupied and reserved vehicles", () => {
  const { order } = brief.missions[0];
  const plan = {
    team: 1,
    from: 2,
    closures: [{ edge: 2, from: 1, until: 10 }],
    orders: [{ ...order, from: 8, until: 13 }],
  };
  const original = structuredClone(plan);
  const r = simulate(cfg, policy, undefined, plan);
  const { options, missions } = briefing(r, turn, plan, cfg);
  assert.ok(missions.length);
  assert.ok(
    missions.every(
      (m) => m.order.role !== order.role || m.order.number !== order.number,
    ),
  );
  for (const { plan: next } of options) {
    assert.deepEqual(asPlan(next), next);
    assert.deepEqual({ ...next, orders: next.orders.slice(0, 1) }, original);
  }
  assert.deepEqual(plan, original);
  const full = {
    ...plan,
    orders: Array.from({ length: 24 }, (_, from) => ({
      ...order,
      from,
      until: from + 1,
    })),
  };
  assert.deepEqual(asPlan(full), full);
  assert.equal(
    briefing(simulate(cfg, policy, undefined, full), turn, full, cfg).options
      .length,
    1,
  );
  const f = baseline.frames[turn],
    prev = baseline.frames[turn - 1];
  // A previous-turn rider admitted at the boundary has already left the vehicle.
  const passengers = new Set(
    prev.riding.filter((unit, id) => {
      const admitted = baseline.people[id].arrived;
      return unit >= 0 && (admitted < 0 || admitted > turn);
    }),
  );
  assert.ok(prev.riding.includes(0) && !passengers.has(0));
  assert.ok(passengers.size);
  for (const m of brief.missions)
    assert.ok(
      !passengers.has(
        f.responders.findIndex(
          (x) => x.role === m.order.role && x.number === m.order.number,
        ),
      ),
    );
});

test("Port Meridian seed 42 reranks the same results and reproduces the portable example", () => {
  const samples = [...trials(request)];
  const ranked = rank(request, samples, "sheltered");
  assert.equal(title(ranked[0].option), "Site C intake");
  assert.deepEqual(ranked[0].means, {
    sheltered: 1108,
    queueTurns: 2462,
    exposure: 644,
    slowSheltered: 242,
  });
  const unchanged = ranked.find((r) => r.option.id === 0);
  assert.equal(unchanged.means.sheltered, 1102);
  assert.equal(unchanged.means.queueTurns, 2562);
  const queue = rank(request, samples, "queueTurns");
  assert.equal(queue[0].means.queueTurns, 2374);
  const example = parseStudy(
    readFileSync(
      new URL("../examples/relay-v12.json", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(example, { cfg, policy, turn, plan: queue[0].option.plan });
  const lines = audit(request, queue, "queueTurns", turn).split("\n");
  assert.equal(lines.length, 26);
  assert.match(lines[1], /Ambulance 1 J13 T4–8/);
  assert.ok(
    lines.every((l) => l.split(",").length === lines[0].split(",").length),
  );
});

test("Matched seed means, wins and losses ignore arrival order. Incomplete comparisons are rejected", () => {
  const req = { ...request, options: brief.options.slice(0, 2), count: 3 };
  const results = [...trials(req)].reverse();
  for (const key of goals) {
    const ranked = rank(req, results, key);
    const baseline = ranked.find((x) => x.option.id === 0),
      candidate = ranked.find((x) => x.option.id === 1);
    assert.deepEqual(
      candidate.rows.map((x) => x.row.seed),
      [42, 43, 44],
    );
    assert.equal(
      candidate.means[key],
      candidate.rows.reduce((s, x) => s + x.row[key], 0) / 3,
    );
    assert.equal(candidate.series.at(-1), candidate.means.sheltered);
    assert.equal(baseline.wins + baseline.losses, 0);
  }
  assert.throws(() => rank(req, results.slice(1), "exposure"), /Incomplete/);
  assert.throws(
    () => rank(req, [results[2], ...results.slice(1)], "exposure"),
    /Unmatched/,
  );
  const tie = results.map((x) => ({ ...x, row: { ...x.row, sheltered: 100 } }));
  assert.equal(rank(req, tie, "sheltered")[0].option.id, 0);
  const split = tie.map((x) =>
    x.option === 0
      ? x
      : { ...x, row: { ...x.row, sheltered: [104, 100, 99][x.row.seed - 42] } },
  );
  const best = rank(req, split, "sheltered")[0];
  assert.deepEqual(
    [best.option.id, best.wins, best.losses, best.means.sheltered],
    [1, 1, 1, 101],
  );
});

test("10,000-resident trials retain compact series and conserve population", () => {
  const city = { ...cfg, population: 10000 };
  const run = simulate(city, policy);
  const { options } = briefing(run, turn, emptyPlan, city);
  assert.ok(options.length > 1);
  const [sample] = trials({
    ...request,
    cfg: city,
    options: options.slice(1, 2),
  });
  assert.equal(sample.series.length, turns + 1);
  assert.equal(sample.row.sheltered + sample.row.outside, city.population);
  assert.deepEqual(
    sample.series.slice(0, turn + 1),
    run.frames.slice(0, turn + 1).map((f) => f.sheltered),
  );
});
