import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import handler from "./rooms/worker.ts";
import { previewDatabase } from "./rooms/fixture.mjs";
import { changes, checked, mergeDraft, roles } from "./src/v4/rooms.ts";

const sample = (v = 15) =>
  JSON.parse(
    readFileSync(
      new URL("../examples/relay-v" + v + ".json", import.meta.url),
      "utf8",
    ),
  );
const demo = sample();
function setup(t) {
  const DB = previewDatabase(new URL("./rooms/drizzle/", import.meta.url));
  t.after(() => DB.close());
  return async (action, code = "", body = {}, status = 200) => {
    const result = await handler.fetch(
      new Request("https://relay.test/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Relay-Key": code },
        body: JSON.stringify({ action, ...body }),
      }),
      { DB },
    );
    assert.equal(result.headers.get("cache-control"), "no-store");
    if (status) assert.equal(result.status, status);
    const data = await result.json();
    assert.equal("hashes" in data, false);
    if (code) assert.equal(JSON.stringify(data).includes(code), false);
    return { status: result.status, ...data };
  };
}
const first = { name: "Demo", alias: "West", study: demo };
test("Current snapshots round-trip across networks, dispatch and cascades", () => {
  for (const v of [11, 12, 13, 14, 15]) {
    const study = sample(v);
    assert.deepEqual(changes(study, checked(study)), []);
  }
  assert.deepEqual(changes(demo, { ...demo, policy: "Distance", turn: 22 }), [
    "Routing policy",
    "Replay turn",
  ]);
});
test("D1 enforces guest permissions, validates plans and rejects changes after closure", async (t) => {
  const request = setup(t);
  const { keys, room } = await request("create", "", first);
  assert.deepEqual(Object.keys(keys), roles);
  assert.equal(room.revision, 1);
  assert.equal((await request("sync", keys.Planner, { base: 1 })).room, null);
  assert.equal((await request("sync", keys.Observer)).keys, undefined);
  await request("sync", "", {}, 403);
  for (const action of ["rotate", "publish", "close"])
    await request(action, keys.Observer, { ...first, base: 1 }, 403);
  await request("close", keys.Planner, { base: 1, alias: "Guest" }, 403);
  await request(
    "publish",
    keys.Planner,
    { ...first, base: 1, study: { ...demo, turn: 40 } },
    422,
  );
  const updated = await request("publish", keys.Planner, {
    base: 1,
    alias: "East",
    study: { ...demo, turn: 12 },
    note: "Route trial",
  });
  assert.equal(updated.room.history[0].role, "Planner");
  assert.equal(updated.room.history[1].study.turn, 4);
  const next = await request("rotate", keys.Commander, {
    base: 2,
    alias: "West",
  });
  assert.equal(next.keys.Commander, undefined);
  await request("sync", keys.Planner, {}, 403);
  await request("sync", keys.Observer, {}, 403);
  await request("sync", next.keys.Planner);
  await request("close", keys.Commander, { base: 3, alias: "West" });
  await request("publish", next.keys.Planner, { base: 4, ...first }, 423);
  assert.equal((await request("sync", next.keys.Observer)).room.closed, true);
});
test("Two simultaneous writers cannot commit the same base", async (t) => {
  const request = setup(t);
  const { keys } = await request("create", "", first);
  const replies = await Promise.all(
    [keys.Commander, keys.Planner].map((code) =>
      request("publish", code, { ...first, base: 1 }, 0),
    ),
  );
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await request("sync", keys.Observer)).room.revision, 2);
});
test("Keep recent snapshots bounded without resetting the revision counter", async (t) => {
  const request = setup(t);
  const { keys } = await request("create", "", first);
  for (let i = 1; i < 34; i++)
    await request("publish", keys.Planner, {
      ...first,
      base: i,
      study: { ...demo, turn: i % 31 },
    });
  const { room } = await request("sync", keys.Commander);
  assert.equal(room.revision, 34);
  assert.equal(room.history.length, 30);
  assert.equal(room.history.at(-1).revision, 5);
});
test("Merge separate edits, but flag competing and incompatible changes before publication", () => {
  const base = sample(11);
  const policy = { ...base, policy: "Distance" };
  const other = { ...base, cfg: { ...base.cfg, hazard: "Wildfire" } };
  const { result } = mergeDraft(base, policy, other);
  assert.equal(result.policy, "Distance");
  assert.equal(result.cfg.hazard, "Wildfire");
  assert.deepEqual(
    mergeDraft(base, policy, { ...base, policy: "Forecast" }).conflicts,
    ["Routing policy"],
  );
  const fleet = { ...base, cfg: { ...base.cfg, buses: 0 } };
  const bus = {
    ...base,
    plan: {
      ...base.plan,
      orders: [{ role: "Bus", number: 1, node: 26, from: 7, until: 12 }],
    },
  };
  assert.deepEqual(mergeDraft(base, fleet, bus).conflicts, [
    "Incompatible city and plan settings",
  ]);
  assert.deepEqual(changes(base, sample(11)), []);
});
