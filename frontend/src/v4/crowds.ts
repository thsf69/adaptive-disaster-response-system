// Stable counting sort. Residents enter in ID order. Only 96 junction
// risks and at most t+1 distinct accumulated waits exist at turn t.
export function byUrgency<P extends { node: number; wait: number }>(
  outside: P[],
  risk: number[],
  t: number,
) {
  const width = t + 1;
  const sorted = [...new Set(risk)].sort((a, b) => b - a);
  const offset = risk.map((r) => sorted.indexOf(r) * width + t);
  const buckets = new Uint32Array(sorted.length * width);
  for (const p of outside) buckets[offset[p.node] - p.wait]++;
  let at = 0;
  for (let i = 0; i < buckets.length; i++) {
    const count = buckets[i];
    buckets[i] = at;
    at += count;
  }
  const ordered = new Array<P>(outside.length);
  for (const p of outside) ordered[buckets[offset[p.node] - p.wait]++] = p;
  return ordered;
}

// Eligibility and path costs are fixed for the walking phase of each turn.
// Precompute the preferred available shelter for all 16 bed availability
// masks. The mask itself changes on each reservation, including pairs.
export function rankShelters(
  sites: number[],
  risk: number[],
  closed: number,
  routes: { distance: number[] }[],
  intake: number[],
) {
  const reachable = new Uint8Array(risk.length);
  const destination = new Int8Array(risk.length * 16).fill(-1);
  for (let n = 0; n < risk.length; n++) {
    const ranked = sites
      .map((_, i) => i)
      .filter(
        (j) =>
          j !== closed &&
          risk[sites[j]] < 0.84 &&
          Number.isFinite(routes[j].distance[n]),
      )
      .sort(
        (a, b) =>
          routes[a].distance[n] +
          intake[a] -
          (routes[b].distance[n] + intake[b]),
      );
    for (const j of ranked) reachable[n] |= 1 << j;
    for (let mask = 1; mask < 16; mask++)
      for (const j of ranked)
        if (mask & (1 << j)) {
          destination[n * 16 + mask] = j;
          break;
        }
  }
  return { reachable, destination };
}
