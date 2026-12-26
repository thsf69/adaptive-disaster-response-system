import test from "node:test";
import assert from "node:assert/strict";
import { interpret } from "./src/v4/questions.ts";
import { explain, replicate, checkPairs } from "./src/v4/evidence.ts";
import { defaults, lifelines, emptyPlan, simulate } from "./src/v4/model.ts";
const parse = (q) => interpret(q, "Balanced", "Forecast", 1200);
const cache = new Map();
function get(policy) {
  if (!cache.has(policy)) cache.set(policy, simulate(lifelines, policy));
  return cache.get(policy);
}
const ask = (q) => explain(parse(q), lifelines, get);
test("Recognize replay questions and extract policy names, turns and IDs", () => {
  for (const [q, topic] of Object.entries({
    "Which roads were shut?": "roads",
    "Who lost power?": "power",
    "Can you show shelter occupancy?": "beds",
    "How full are shelters?": "beds",
    "How many people are in shelters?": "overview",
    "Which junctions were cut off?": "stranded",
    "when did queues peak?": "queues",
    "How many took buses?": "rescue",
    "What happened at T09?": "overview",
    "How many people arrived?": "overview",
  }))
    assert.equal(parse(q).topic, topic, q);
  const q = parse("Trace agent #642 with Adaptive on turn 4");
  assert.deepEqual([q.id, q.turn, q.primary], [641, 4, "Adaptive"]);
  assert.equal(
    parse("Which policy protects slower residents?").metric,
    "slowSheltered",
  );
});
test("Decline unknown topics, unsupported statistics, invalid references and ambiguous queries", () => {
  for (const q of [
    "",
    "How many deaths?",
    "where is a real shelter near me?",
    "T31",
    "T04 and T09",
    "#1201",
    "Trace #0",
    "What is the capital of India?",
    "Predict the next turn",
    "who was at risk at T-1",
    "Compare Balanced Forecast and Distance",
    "Trace #1 under Adaptive and Forecast",
    "x".repeat(201),
  ])
    assert.ok(parse(q).error, q);
});
test("The comparison identifies the maximum change in admissions and exact tradeoff", () => {
  const a = ask("Compare Balanced and Forecast");
  assert.equal(a.turn, 16);
  assert.match(a.title, /1 more resident/);
  assert.match(a.body, /10 more exposure person-turns/);
  assert.deepEqual(
    a.lines.map((l) => [
      l.points.length,
      l.points[30].sheltered,
      l.points[30].exposure,
      l.points[30].queueTurns,
    ]),
    [
      [31, 1102, 655, 2562],
      [31, 1101, 645, 2801],
    ],
  );
  assert.match(a.citations[2].detail, /A 0 · B -2 · C -2 · D \+5/);
  assert.match(ask("Forecast vs Balanced").title, /1 fewer resident/);
});
test("Turn-limited comparisons and ties respect their horizon", () => {
  const a = ask("Compare Adaptive vs Distance at T07");
  assert.deepEqual(
    a.lines.map((l) => l.policy),
    ["Adaptive", "Distance"],
  );
  assert.ok(a.citations.every((c) => c.turn <= 7));
  assert.match(ask("Balanced vs Forecast at T00").title, /tied/);
  assert.match(ask("Rank all policies at T00").title, /5 policies tie/);
});
test("Policy rankings put low exposure first and use all five policies", () => {
  const a = ask("Which policy has the lowest exposure?");
  assert.equal(a.lines.length, 5);
  assert.equal(a.citations[0].policy, "Forecast");
  assert.match(a.body, /645 exposure/);
});
test("Queue evidence separates waits, road space and intake from cumulative time", () => {
  const a = ask("Where did queues peak?");
  assert.equal(a.turn, 5);
  assert.equal(a.citations[0].node, 12);
  assert.match(a.body, /332 waited for road space and 18 waited for intake/);
  assert.match(a.body, /41 walkers/);
  assert.equal(a.lines[0].points[30].queued, null);
  assert.equal(ask("queue breakdown at T30").graph, "queueTurns");
});
test("Risk and transport count actual snapshots and arrivals", () => {
  assert.match(ask("when was risk highest?").title, /207 at risk at T00/);
  assert.match(ask("How many rescued?").title, /192 admitted/);
  const answer = ask("How full are shelters?");
  assert.deepEqual(
    answer.citations.map((c) => c.title),
    ["Site A", "Site B", "Site C", "Site D"],
  );
  for (const row of answer.lines[0].points)
    assert.equal(row.sheltered + row.outside, 1200);
});
test("A trace points to the zero-based resident and the correct decision", () => {
  const a = ask("Trace resident #642 at T04");
  assert.equal(a.citations[0].resident, 641);
  assert.match(a.body, /J13.*Site A/);
  assert.match(a.body, /Admitted at T07/);
  assert.match(a.citations[1].detail, /Site A 3[.]32/);
});
test("Power answers distinguish the offline state from a disabled model", () => {
  assert.match(
    ask("When did the grid fail?").title,
    /4 of four sectors offline at T11/,
  );
  assert.equal(
    explain(parse("Who lost power?"), defaults, (p) => simulate(defaults, p))
      .title,
    "No power records",
  );
});
test("Manual interventions remain in the evidence without rewriting the plan", () => {
  const plan = { ...emptyPlan, closures: [{ edge: 0, from: 1, until: 5 }] };
  const saved = structuredClone(plan);
  const run = simulate(lifelines, "Balanced", undefined, plan);
  const answer = explain(
    parse("Which roads closed at T02?"),
    lifelines,
    () => run,
  );
  assert.equal(
    answer.lines[0].points[2].closed,
    run.frames[2].roads.filter((r) => r.reason).length,
  );
  assert.ok(run.frames[2].roads[0].reason);
  assert.deepEqual(plan, saved);
});
test("Five complete matched pairs reproduce the bootstrap and reject missing or repeated rows", () => {
  const job = {
    kind: "replicate",
    primary: "Balanced",
    reference: "Forecast",
    cfg: lifelines,
    plan: emptyPlan,
  };
  const rows = Array.from(replicate(job));
  const x = checkPairs(rows, job, "sheltered");
  assert.deepEqual(
    x.delta.map((d) => d.value),
    [1, -1, 2, -8, -2],
  );
  assert.deepEqual(
    [x.mean, x.better, x.ties, x.low, x.high],
    [-1.6, 2, 0, -4.8, 1],
  );
  assert.equal(checkPairs(rows, job, "exposure").sign, -1);
  assert.throws(
    () => checkPairs(rows.slice(1), job, "sheltered"),
    /Incomplete/,
  );
  assert.throws(
    () => checkPairs([...rows.slice(1), rows[1]], job, "sheltered"),
    /Incomplete/,
  );
});
