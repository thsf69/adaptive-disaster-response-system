import { type Frame, sites } from "./model.ts";

// Reconstruct the paths at the moment this household requested beds.
// Do not infer choices from subsequent movements or final shelter loads.
export function optionsAt(f: Frame, id: number) {
  const { pairs: links, lengths } = f.grid;
  const start = f.positions[id],
    selected = f.goals[id];
  if (!(selected >= 0) || start < 0) return [];
  return sites
    .flatMap((target, s) => {
      if (!(f.options[id] & (1 << s))) return [];
      const path = [start];
      let n = start,
        length = 0,
        hazard = 0,
        traffic = 0;
      while (n !== target) {
        const edge = f.paths[s][n];
        if (edge < 0 || path.length > 96)
          throw Error("Inconsistent route snapshot");
        const r = f.roads[edge];
        length += lengths[edge];
        hazard += r.hazardCost;
        traffic += r.cost - lengths[edge] - r.hazardCost;
        n = links[edge][0] === n ? links[edge][1] : links[edge][0];
        path.push(n);
      }
      const intake = f.intakeCost[s];
      return [
        {
          s,
          path,
          selected: s === selected,
          length,
          hazard,
          traffic: Math.max(0, traffic),
          intake,
          cost: length + hazard + traffic + intake,
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(b.selected) - Number(a.selected) || a.cost - b.cost || a.s - b.s,
    );
}

export function pickTraveler(f: Frame, node = -1) {
  let id = -1,
    top = -Infinity;
  for (let i = 0; i < f.positions.length; i++) {
    const n = f.positions[i];
    if (n < 0 || (node !== -1 && n !== node)) continue;
    const multiple = f.options[i] & (f.options[i] - 1);
    const score =
      (multiple ? 4 : f.goals[i] >= 0 ? 2 : 0) +
      f.risk[n] +
      0.002 * f.pressure[i];
    if (score > top) {
      id = i;
      top = score;
    }
  }
  return id;
}
export function explanation(f: Frame, id: number, alternative = -1) {
  const paths = optionsAt(f, id),
    a = paths[0],
    b = paths.find((r) => r.s === alternative && !r.selected) ?? paths[1];
  const site = (s: number) => "Site " + "ABCD"[s];
  if (!a) return "";
  if (!b)
    return site(a.s) + " was the only reachable site with room for this group.";
  if (b.cost - a.cost < 0.005)
    return "The two routes have nearly identical scores. Exact ties use shelter order.";
  const diff = [
    b.length - a.length,
    b.hazard - a.hazard,
    b.traffic - a.traffic,
    b.intake - a.intake,
  ];
  const reason = [
    "a shorter route",
    "less hazard along the route",
    "less street congestion",
    "a smaller intake queue",
  ][diff.indexOf(Math.max(...diff))];
  return (
    site(a.s) +
    " scored " +
    (b.cost - a.cost).toFixed(2) +
    " points lower than " +
    site(b.s) +
    ", mainly because of " +
    reason +
    "."
  );
}
