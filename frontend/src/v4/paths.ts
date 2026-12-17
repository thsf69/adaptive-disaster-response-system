// Positive, undirected street costs. A zero limit removes the link.
type Network = number[][][];
type Cost = { cost: number; limit: number };
export function aStar(
  graph: Network,
  roads: Cost[],
  from: number,
  target: number,
  heuristic: (i: number) => number,
) {
  const distance = graph.map(() => Infinity),
    first = graph.map(() => -1),
    queue = new Set([from]);
  distance[from] = 0;
  while (queue.size) {
    let n = -1,
      best = Infinity;
    for (const i of queue) {
      const value = distance[i] + heuristic(i);
      if (value < best) {
        best = value;
        n = i;
      }
    }
    if (n === target) break;
    queue.delete(n);
    for (const [i, k] of graph[n]) {
      const next = distance[n] + roads[k].cost;
      if (!roads[k].limit || next >= distance[i]) continue;
      distance[i] = next;
      first[i] = n === from ? k : first[n];
      queue.add(i);
    }
  }
  return { distance: distance[target], hop: first[target] };
}

// Reverse Lifelong Planning A*. Repair all sources for one shelter on
// every turn. With many origins the admissible shared heuristic is zero.
export function incremental(graph: Network, target: number) {
  const g = graph.map(() => Infinity),
    rhs = [...g],
    hop = graph.map(() => -1);
  const queue = new Set<number>();
  let previous: number[] = [];
  return (roads: Cost[]) => {
    function update(n: number) {
      rhs[n] = n === target ? 0 : Infinity;
      hop[n] = -1;
      for (const [i, k] of graph[n]) {
        const candidate = g[i] + roads[k].cost;
        if (roads[k].limit && candidate < rhs[n]) {
          rhs[n] = candidate;
          hop[n] = k;
        }
      }
      if (rhs[n] !== g[n]) queue.add(n);
      else queue.delete(n);
    }
    const current = roads.map((e) => (e.limit ? e.cost : Infinity));
    for (let i = 0; i < graph.length; i++)
      if (i === target || graph[i].some(([, k]) => current[k] !== previous[k]))
        update(i);
    previous = current;
    while (queue.size) {
      let n = -1,
        best = Infinity;
      for (const i of queue) {
        const v = Math.min(g[i], rhs[i]);
        if (v < best) {
          best = v;
          n = i;
        }
      }
      queue.delete(n);
      if (g[n] > rhs[n]) g[n] = rhs[n];
      else {
        g[n] = Infinity;
        update(n);
      }
      for (const [i] of graph[n]) update(i);
    }
    return { distance: g, hop };
  };
}
