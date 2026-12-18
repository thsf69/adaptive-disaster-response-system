import { test } from "node:test";
import assert from "node:assert/strict";
import {
  center,
  condition,
  drive,
  landFaces,
  pedestrian,
  places,
  strideFor,
} from "./src/v4/motion.ts";
import { cities, landmark } from "./src/v4/cities.ts";
import {
  links,
  metropolis,
  simulate,
  turns,
  xOf,
  zOf,
} from "./src/v4/model.ts";

const run = simulate(metropolis, "Balanced");
const same = (a, b) =>
  assert.ok(Math.abs(a - b) < 1e-9, String(a) + " vs " + b);
test("Camera stops follow each city's actual facilities and replay values", () => {
  for (const [city] of cities.entries()) {
    const stops = places(city);
    assert.equal(stops.length, city === 0 ? 2 : 5);
    for (const stop of stops) {
      const { x, z } = center(stop);
      assert.ok(x >= 0 && z >= 0 && x <= xOf(95) && z <= zOf(95));
      if (stop.edge >= 0) {
        assert.deepEqual(links[stop.edge], [41, 53]);
        const closure = simulate({ ...metropolis, bridge: 5 }, "Balanced")
          .frames[0];
        assert.equal(condition(stop, closure), "Bridge shut");
        const r = run.frames[4].roads[stop.edge];
        assert.equal(
          condition(stop, run.frames[4]),
          r.flow + " / " + r.limit + " crossings",
        );
      } else {
        const use = landmark(city, stop.block);
        if (stop.block !== 63)
          assert.equal(
            use,
            stop.name === "Freight yard" ? "Industry" : stop.name,
          );
        const f = run.frames[15];
        assert.equal(
          condition(stop, f),
          Math.round(100 * f.damage[stop.block]) + "% damage",
        );
      }
    }
  }
});
test("Flood triangles never span the river or the bridge decks", () => {
  const faces = landFaces();
  assert.equal(faces.length, 66 * 6);
  for (let i = 0; i < faces.length; i += 3) {
    const tri = faces.slice(i, i + 3);
    assert.equal(new Set(tri).size, 3);
    assert.ok(tri.every((i) => i >= 0 && i < 96));
    assert.equal(new Set(tri.map((i) => i < 48)).size, 1);
  }
});
test("Visual sampling stays inside instance pools at every scale", () => {
  for (const size of [600, 1200, 1800, 5000, 10000]) {
    const figures = Math.ceil(size / strideFor(size));
    assert.ok(figures <= 1800);
    assert.ok(figures * 4 <= 7600);
    assert.ok(figures + 144 <= 2100);
  }
});
for (const grid of [false, true]) {
  const mode = grid ? "Canvas" : "WebGL";
  test(
    mode + " vehicle motion preserves turns, arrivals and red-light queues",
    () => {
      let seenStops = 0;
      for (let t = 0; t < turns; t++)
        for (const v of run.frames[t].traffic) {
          const end = drive(run, t, v.id, 1, grid),
            next = drive(run, t + 1, v.id, 0, grid);
          same(end.x, next.x);
          same(end.z, next.z);
          same(Math.sin(end.a), Math.sin(next.a));
          same(Math.cos(end.a), Math.cos(next.a));
          if (v.node === v.to) {
            seenStops++;
            assert.ok(end.brake);
            same(Math.cos(end.a), Math.cos(drive(run, t, v.id, 0.24, grid).a));
          }
        }
      assert.ok(seenStops > 0);
    },
  );
  test(
    mode +
      " pedestrians converge at each replay boundary without mutating the model",
    () => {
      const before = JSON.stringify(
        run.frames.map((f) => [f.positions, f.riding]),
      );
      for (let t = 0; t < turns; t++) {
        const f = run.frames[t],
          next = run.frames[t + 1];
        for (const { id } of run.people) {
          if (f.positions[id] < 0 || f.riding[id] >= 0) continue;
          const end = pedestrian(run, t, id, 1, grid);
          assert.ok(Number.isFinite(end.x + end.z + end.a + end.stride));
          same(end.stride, 0);
          if (next.positions[id] < 0) continue;
          const start = pedestrian(run, t + 1, id, 0, grid);
          same(end.x, start.x);
          same(end.z, start.z);
        }
      }
      assert.equal(
        JSON.stringify(run.frames.map((f) => [f.positions, f.riding])),
        before,
      );
    },
  );
}
