// Stateless render helpers. Seeking and playing the same instant use identical geometry.
import { cities, junction } from "./cities.ts";
import { links, xOf, zOf, type Frame, type Run } from "./model.ts";

export type Place = { name: string; node: number; block: number; edge: number };
const crossing = links.findIndex(([a, b]) => a === 41 && b === 53);
export function places(city: number): Place[] {
  const result = [
    { name: "Central bridge", node: 41, block: -1, edge: crossing },
  ];
  for (const [key, name] of [
    ["hospital", "Hospital"],
    ["school", "School"],
    ["industry", "Freight yard"],
  ] as const) {
    const block = cities[city][key][0];
    if (block !== undefined)
      result.push({ name, node: junction(block), block, edge: -1 });
  }
  result.push({
    name: "Riverside pitch",
    node: junction(63),
    block: 63,
    edge: -1,
  });
  return result;
}
export function condition(place: Place, f: Frame) {
  if (place.edge >= 0) {
    const r = f.roads[place.edge];
    return (
      r.reason ||
      (f.t === 30 ? "Open" : r.flow + " / " + r.limit + " crossings")
    );
  }
  return Math.round(100 * f.damage[place.block]) + "% damage";
}
export function center(place: Place, grid = false) {
  const n = place.node,
    m = n + (place.edge >= 0 ? 12 : 13);
  const x = grid ? (i: number) => i % 12 : xOf,
    z = grid ? (i: number) => Math.floor(i / 12) : zOf;
  return { x: (x(n) + x(m)) / 2, z: (z(n) + z(m)) / 2 };
}
export const blend = (p: number) => p * p * (3 - 2 * p);
export const strideFor = (count: number) =>
  Math.max(1, Math.ceil(count / 1800));
export function pedestrian(
  run: Run,
  t: number,
  id: number,
  u: number,
  grid = false,
) {
  const p = run.people[id],
    from = run.frames[t].positions[id],
    to = run.frames[t + 1]?.positions[id] ?? from;
  const end = to < 0 ? p.node : to;
  const x = grid ? (i: number) => i % 12 : xOf,
    z = grid ? (i: number) => Math.floor(i / 12) : zOf;
  const dx = x(end) - x(from),
    dz = z(end) - z(from);
  const group = p.partner < 0 ? id : Math.min(p.partner, id);
  // Leave and arrive with a stable offset. Pairs share a lane and pace.
  const side = group % 2 === 0 ? 1 : -1;
  const lane = side * (0.058 + 0.013 * (Math.floor(group / 2) % 3));
  const spacing = p.partner < 0 ? 0 : p.partner < id ? 0.017 : -0.017;
  const progress = Math.max(0, Math.min(1, (u - 0.015 * (group % 5)) / 0.94));
  const q = 0.7 * progress + 0.3 * blend(progress);
  const intoLane = from === end ? 0 : blend(Math.min(1, q * 5, (1 - q) * 5));
  const corner = (k: number) => 0.083 * Math.sin(group * k) + spacing;
  const pace = p.slow || (p.partner >= 0 && run.people[p.partner].slow) ? 4 : 6;
  return {
    x:
      x(from) +
      dx * q +
      corner(4.8) * (1 - intoLane) +
      (dz ? lane + spacing : 0) * intoLane,
    z:
      z(from) +
      dz * q +
      corner(13.1) * (1 - intoLane) +
      (dx ? lane + spacing : 0) * intoLane,
    stride: intoLane * Math.sin(q * Math.PI * 2 * pace + id),
    a: Math.atan2(-dz, dx),
  };
}

export function drive(run: Run, t: number, i: number, u: number, grid = false) {
  const v = run.frames[t].traffic[i],
    prior = run.frames[t - 1]?.traffic[i];
  const x = grid ? (i: number) => i % 12 : xOf,
    z = grid ? (i: number) => Math.floor(i / 12) : zOf;
  const moving = v.node !== v.to;
  const angle = (a: number, b: number) => Math.atan2(z(a) - z(b), x(b) - x(a));
  const heading = angle(v.node, v.to);
  // Give cars already queued at turn zero their first departure bearing.
  let old = 0,
    hadBearing = false;
  // A stopped car retains its arrival bearing at a red light.
  for (let k = t - 1; k >= 0; k--) {
    const prev = run.frames[k].traffic[i];
    if (prev.node !== prev.to) {
      old = angle(prev.node, prev.to);
      hadBearing = true;
      break;
    }
  }
  if (!hadBearing)
    for (let k = t; k < run.frames.length; k++) {
      const first = run.frames[k].traffic[i];
      if (first.node !== first.to) {
        old = angle(first.node, first.to);
        break;
      }
    }
  const turn = Math.atan2(Math.sin(heading - old), Math.cos(heading - old));
  const a = moving ? old + turn * blend(Math.min(1, u * 3)) : old;
  const next = run.frames[t + 1]?.traffic[i];
  const starting = prior?.node === prior?.to;
  const braking = next?.node === next?.to;
  const q = moving
    ? u + u * (1 - u) * ((braking ? u : 0) - (starting ? 1 - u : 0))
    : 0;
  const rank = (frame: Frame | undefined) => {
    if (!frame) return 0;
    const car = frame.traffic[i];
    if (car.node !== car.to) return 0;
    let n = 0;
    for (let j = 0; j < i; j++) {
      const other = frame.traffic[j];
      if (other.node === car.node && other.node === other.to) n++;
    }
    return n;
  };
  const lane = 0.036;
  const offset =
    0.15 *
    ((1 - blend(u)) * rank(run.frames[t]) + blend(u) * rank(run.frames[t + 1]));
  return {
    x:
      x(v.node) +
      (x(v.to) - x(v.node)) * q +
      Math.sin(a) * lane -
      Math.cos(a) * offset,
    z:
      z(v.node) +
      (z(v.to) - z(v.node)) * q +
      Math.cos(a) * lane +
      Math.sin(a) * offset,
    a,
    brake: !moving || (braking && u > 0.68),
  };
}

// Exclude the three crossings and river channel from the land-only flood mesh.
export function landFaces() {
  const indices: number[] = [];
  for (let row = 0; row < 7; row++)
    if (row !== 3)
      for (let col = 0; col < 11; col++) {
        const a = row * 12 + col;
        indices.push(a, a + 12, a + 1, a + 12, a + 13, a + 1);
      }
  return indices;
}
