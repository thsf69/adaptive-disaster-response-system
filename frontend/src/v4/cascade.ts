// Optional synthetic grid stress experiment. One charge powers one service
// sector for one transition. There is no recharge during the replay.
export const shocks = ["Aftershock", "Cloudburst", "Ignition"] as const;
export const rules = [
  "No reserve",
  "Most demand",
  "Longest outage",
  "A first",
  "B first",
  "C first",
  "D first",
] as const;
export type Rule = (typeof rules)[number];
export type Crisis = {
  event: (typeof shocks)[number];
  area: number;
  start: number;
  energy: number;
  channels: number;
  rule: Rule;
};
export const initialCrisis: Crisis = {
  event: "Cloudburst",
  area: 0,
  start: 4,
  energy: 12,
  channels: 1,
  rule: "Most demand",
};
export const zone = (i: number) => "ABCD"[i];
export const crisisTitle = (x: Crisis) =>
  x.event +
  " · Sector " +
  zone(x.area) +
  " · T" +
  String(x.start).padStart(2, "0");
export const describeCrisis = (x: Crisis) =>
  crisisTitle(x) +
  " · " +
  x.rule +
  " · " +
  x.energy +
  " charges · " +
  x.channels +
  " output" +
  (x.channels === 1 ? "" : "s");
export function readCrisis(x: unknown): Crisis {
  const c = x as Crisis;
  if (
    !c ||
    Object.keys(c).length !== 6 ||
    !shocks.includes(c.event) ||
    !rules.includes(c.rule) ||
    !Number.isInteger(c.area) ||
    c.area < 0 ||
    c.area > 3 ||
    !Number.isInteger(c.start) ||
    c.start < 1 ||
    c.start > 24 ||
    ![6, 12, 18].includes(c.energy) ||
    ![1, 2].includes(c.channels)
  )
    throw Error("Invalid cascade settings");
  return { ...c };
}
export const separation = (a: number, b: number) =>
  Math.abs((a % 12) - (b % 12)) +
  Math.abs(Math.floor(a / 12) - Math.floor(b / 12));
export function pulse(c: Crisis | undefined, t: number, feeds: number[]) {
  if (!c || t < c.start || t >= c.start + 3) return;
  const elapsed = t - c.start;
  return { event: c.event, node: feeds[c.area], elapsed };
}
export type Pulse = ReturnType<typeof pulse>;
export type ResourceDemand = { outside: number[]; waiting: number[] };

// A and B share a tie, as do C and D. Two consecutive unserved turns
// of direct damage trip a healthy peer on the following turn. A tie trip
// alone cannot start a feedback loop. Local damage always takes precedence.
export function controlGrid(c: Crisis) {
  const failed = [0, 0, 0, 0],
    interrupted = [0, 0, 0, 0],
    trip = [-1, -1, -1, -1];
  let remaining = c.energy;
  return function allocate(
    t: number,
    direct: boolean[],
    backup: number,
    demand: ResourceDemand,
    terminal: boolean,
  ) {
    const active = t >= c.start && !terminal;
    const before = remaining;
    const relay = direct.map((hit, i) => {
      if (hit) {
        trip[i] = -1;
        return -1;
      }
      if (active && failed[i ^ 1] === 2 && trip[i] + 3 <= t) trip[i] = t;
      return trip[i] >= 0 && t - trip[i] < 3 ? trip[i] : -1;
    });
    const needs = direct.map((hit, i) => hit || relay[i] >= 0);
    const candidates = needs.flatMap((hit, i) =>
      hit && backup !== i ? [i] : [],
    );
    const pressure = direct.map(
      (_, i) => demand.outside[i] + 4 * demand.waiting[i],
    );
    const priority = rules.indexOf(c.rule) - 3;
    // Dispatch sees previous blocked admissions and the current outside
    // population. Tie-breaks use the other measure, then the sector ID.
    candidates.sort((a, b) => {
      const load = pressure[b] - pressure[a],
        age = interrupted[b] - interrupted[a];
      return (
        Number(b === priority) - Number(a === priority) ||
        (c.rule === "Longest outage" ? age || load : load || age) ||
        a - b
      );
    });
    const targets =
      active && c.rule !== "No reserve"
        ? candidates.slice(0, Math.min(c.channels, remaining))
        : [];
    remaining -= targets.length;
    if (!terminal)
      for (const [i, need] of needs.entries()) {
        const down = active && need && i !== backup && !targets.includes(i);
        // A damaged or already tripped peer cannot carry a transfer.
        failed[i] = down && direct[i] && !needs[i ^ 1] ? failed[i] + 1 : 0;
        interrupted[i] = down ? interrupted[i] + 1 : 0;
      }
    return {
      relay,
      targets,
      before,
      remaining,
      pressure,
      streak: [...interrupted],
    };
  };
}
