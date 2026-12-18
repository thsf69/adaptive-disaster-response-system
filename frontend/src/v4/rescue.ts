import type { Order } from "./model.ts";
export const distance = (a: number, b: number) =>
  Math.abs((a % 12) - (b % 12)) +
  Math.abs(Math.floor(a / 12) - Math.floor(b / 12));
export function flight(a: number, b: number) {
  const dy = Math.sign(Math.floor(b / 12) - Math.floor(a / 12));
  return a + (dy ? 12 * dy : Math.sign(b - a));
}
// Preserve household units on both boarding and admission.
export function manifest(
  ids: number[],
  capacity: number,
  people: { partner: number }[],
) {
  const seats: number[] = [];
  for (const id of ids) {
    if (seats.length === capacity) break;
    const other = people[id].partner;
    if (other < 0) seats.push(id);
    else if (id < other && seats.length + 2 <= capacity && ids.includes(other))
      seats.push(id, other);
  }
  return seats;
}
export function assignFlight(
  node: number,
  order: Order | undefined,
  groups: number[][],
  risk: number[],
  claimed: Set<number>,
  wait: number[],
) {
  if (order) return order.node;
  let best = -Infinity,
    target = -1;
  for (const [j, ids] of groups.entries()) {
    if (!ids.length || claimed.has(j)) continue;
    const urgency =
      2 * risk[j] +
      0.12 * Math.min(6, ids.length) +
      0.09 * wait[j] -
      0.44 * distance(node, j);
    if (urgency > best) {
      target = j;
      best = urgency;
    }
  }
  return target;
}
