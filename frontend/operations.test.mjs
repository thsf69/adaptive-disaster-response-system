import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./rooms/worker.ts";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
const db = new DatabaseSync(":memory:");
const DB = {
  prepare(sql) {
    const stmt = db.prepare(sql);
    return { bind: (...args) => ({ first: () => stmt.get(...args) }) };
  },
};
const call = (path, env = { DB }) =>
  worker.fetch(new Request("https://relay.test" + path), env);
test("Worker liveness survives missing schema and readiness recovers after migration", async () => {
  const alive = await call("/healthz", {});
  assert.equal(alive.status, 200);
  assert.equal((await alive.json()).version, "19.0");
  const missing = await call("/readyz");
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).status, "unavailable");
  const dir = new URL("./rooms/drizzle/", import.meta.url);
  for (const file of readdirSync(dir)
    .filter((x) => x.endsWith(".sql"))
    .sort())
    db.exec(readFileSync(new URL(file, dir), "utf8"));
  const r = await call("/readyz");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  const info = await r.json();
  assert.equal(info.storage, "D1");
  assert.equal(info.runtime, "Worker");
});
test("Worker telemetry excludes probes and never emits query values", async () => {
  const before = await (await call("/readyz")).json();
  await call("/api/rooms?private=ignored");
  await call("/healthz");
  const metrics = await call("/metrics");
  const body = await metrics.text();
  assert.ok(
    body.includes("relay_http_requests_total " + (before.requests + 1) + "\n"),
  );
  assert.ok(!body.includes("ignored"));
  assert.equal(
    (await (await call("/readyz")).json()).requests,
    before.requests + 1,
  );
});

import { audit } from "./src/v4/integrity.ts";
import { lifelines, simulate } from "./src/v4/model.ts";
test("Studio audit catches population, occupancy and road failures at the affected turn", () => {
  const run = simulate(lifelines, "Balanced");
  assert.deepEqual(audit(run, lifelines).failed, []);
  run.frames[1].counts[0]++;
  run.frames[3].used[0]++;
  const road = run.frames[9].roads[0];
  road.flow = road.limit + 1;
  assert.deepEqual(audit(run, lifelines).failed, [
    { turn: 1, check: "Resident count" },
    { turn: 3, check: "Shelter occupancy" },
    { turn: 9, check: "Road capacity" },
  ]);
});
