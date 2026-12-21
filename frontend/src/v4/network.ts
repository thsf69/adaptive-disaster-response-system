import {
  corridors,
  links,
  stockCapacity,
  roadType,
  xOf,
  zOf,
  nodes,
  sites,
  simulate,
  summary,
  type Policy,
  type Settings,
  type Frame,
  type Plan,
  type RoadEdit,
} from "./model.ts";
import { readNetwork } from "./planning.ts";

export const candidates = corridors.map((_, i) => i).slice(links.length);
export const capacity = (plan: Plan, edge: number) =>
  plan.network?.find((e) => e.edge === edge)?.capacity ?? stockCapacity(edge);

export function replaceNetwork(plan: Plan, edits: RoadEdit[]): Plan {
  const network = readNetwork(edits);
  if (
    plan.closures.some(
      (c) => c.edge >= links.length && !network.some((e) => e.edge === c.edge),
    )
  )
    throw Error(
      "Remove the timed closure in Road plan before removing that bridge.",
    );
  const { network: previous, ...rest } = plan;
  return network.length ? { ...rest, network } : rest;
}
export function design(plan: Plan, edge: number, capacity: number) {
  const changes = (plan.network ?? []).filter((e) => e.edge !== edge);
  if (capacity !== stockCapacity(edge)) changes.push({ edge, capacity });
  return replaceNetwork(plan, changes);
}
// A scheduled closure on an added span has no equivalent in the original city.
export function originalNetwork(plan: Plan) {
  return replaceNetwork(
    { ...plan, closures: plan.closures.filter((x) => x.edge < links.length) },
    [],
  );
}
// Count street connectivity independently of free beds. A destination must
// have a safe approach and be scheduled to accept arrivals on this turn.
export function access(f: Frame, c: Settings) {
  const connected = new Set(
    sites.filter((n, i) => f.risk[n] < 0.84 && !(c.outage === i && f.t >= 5)),
  );
  for (const n of connected)
    for (const [next, k] of f.grid.adjacent[n])
      if (f.roads[k].limit > 0) connected.add(next);
  return {
    connected,
    isolated: nodes.filter((n) => !connected.has(n)),
    open: f.roads.filter((r) => r.limit > 0).length,
  };
}
const schema = "relay-synthetic-grid-1";
// Decimal degrees on a fictional, unreferenced-to-any-city demonstration grid.
const point = (n: number) => [
  +(xOf(n) * 0.001).toFixed(6),
  +(-zOf(n) * 0.001).toFixed(6),
];
export function geoJSON(plan: Plan, city: number) {
  return JSON.stringify({
    type: "FeatureCollection",
    relay: schema,
    city,
    synthetic: true,
    features: corridors.map((pair, id) => ({
      type: "Feature",
      id,
      geometry: { type: "LineString", coordinates: pair.map(point) },
      properties: {
        edge: id,
        from: pair[0] + 1,
        to: pair[1] + 1,
        kind: roadType[id],
        capacity: capacity(plan, id),
      },
    })),
  });
}
export function importNetwork(text: string, city: number, plan: Plan) {
  if (text.length > 262144) throw Error("Network file exceeds 256 KiB.");
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error("Invalid JSON. Choose a Relay GeoJSON export.");
  }
  if (
    data?.type !== "FeatureCollection" ||
    data.relay !== schema ||
    data.synthetic !== true ||
    !Array.isArray(data.features) ||
    data.features.length !== corridors.length
  )
    throw Error(
      "Choose a complete synthetic Relay network with all 172 segments.",
    );
  if (data.city !== city)
    throw Error("City mismatch. Select the matching city before importing.");
  const seen = new Set<number>(),
    changes: RoadEdit[] = [];
  for (const feature of data.features) {
    const p = feature?.properties,
      id = p?.edge,
      pair = corridors[id];
    if (
      feature?.type !== "Feature" ||
      !Number.isInteger(id) ||
      !pair ||
      seen.has(id) ||
      feature.id !== id ||
      p.from !== pair[0] + 1 ||
      p.to !== pair[1] + 1 ||
      p.kind !== roadType[id] ||
      feature.geometry?.type !== "LineString" ||
      JSON.stringify(feature.geometry.coordinates) !==
        JSON.stringify(pair.map(point))
    )
      throw Error("Road IDs and geometry must match the synthetic city grid.");
    seen.add(id);
    if (p.capacity !== stockCapacity(id))
      changes.push({ edge: id, capacity: p.capacity });
  }
  return replaceNetwork(plan, changes);
}
export type CrossingTrial = {
  edge: number;
  sheltered: number;
  exposure: number;
  queueTurns: number;
  crossings: number;
};
export function* bridgeTrials(cfg: Settings, policy: Policy, plan: Plan) {
  for (const edge of candidates) {
    if (capacity(plan, edge)) continue;
    const run = simulate(cfg, policy, undefined, design(plan, edge, 24));
    const { sheltered, exposure, queueTurns } = summary(run);
    const index = run.frames[0].grid.ids.indexOf(edge);
    yield {
      edge,
      sheltered,
      exposure,
      queueTurns,
      crossings: run.frames.reduce((n, f) => n + f.roads[index].flow, 0),
    };
  }
}
