import { controlGrid, type Crisis, type ResourceDemand } from "./cascade.ts";
// Four fictional power service areas. Labels correspond to the shelter in each
// quadrant. Junctions, water and stress are dimensionless simulation inputs.
export const feeders = [26, 31, 64, 56];
export const sector = (node: number) =>
  (node >= 48 ? 2 : 0) + (node % 12 >= 6 ? 1 : 0);
export const reserve = 8;
export const passiveDrainage = 0.45;
export const spans = [38, 41, 45];
type Hazard = { water: number; fire: number; quake: number };
type Failure = "Flood" | "Fire" | "Quake" | "Overload" | "";
export function infrastructure(
  backup: number,
  crossings = spans,
  crisis?: Crisis,
) {
  const control = crisis ? controlGrid(crisis) : undefined;
  const pending = feeders.map(() => ({
    cause: "" as Failure,
    clear: 0,
    since: -1,
  }));
  const damage = crossings.map(() => 0);
  let remaining = reserve;
  let power = feeders.map(() => true);
  return {
    power: () => power,
    advance(
      t: number,
      hazards: Hazard[],
      demand?: ResourceDemand,
      terminal = false,
    ) {
      const zones = pending.map((p, s) => {
        const node = feeders[s],
          h = hazards[node];
        const trigger: Failure =
          h.quake >= 0.8
            ? "Quake"
            : h.fire >= 0.57
              ? "Fire"
              : h.water >= 0.64
                ? "Flood"
                : "";
        if (trigger) {
          if (!p.cause) {
            p.cause = trigger;
            p.since = t;
          }
          p.clear = 0;
        } else if (p.cause) {
          p.clear = Math.max(h.water, h.fire, h.quake) < 0.48 ? p.clear + 1 : 0;
          if (p.clear === 3) {
            p.cause = "";
            p.clear = 0;
            p.since = -1;
          }
        }

        return {
          ...p,
          node,
          remaining: s === backup ? remaining : 0,
          // Water moved before this turn's failures were observed.
          drainage: power[s] ? 1 : passiveDrainage,
        };
      });
      const fixed = remaining > 0 && !(crisis && terminal) ? backup : -1;
      if (control && !demand) throw Error("Missing demand for crisis");
      const allocation =
        control && demand
          ? control(
              t,
              zones.map((s) => !!s.cause),
              fixed,
              demand,
              terminal,
            )
          : undefined;
      const sectors = zones.map((s, i) => {
        const relay = allocation?.relay[i] ?? -1;
        const battery = allocation?.targets.includes(i) ?? false;
        const cause = relay >= 0 ? ("Overload" as const) : s.cause;
        const generator = i === fixed && !!cause;
        return {
          ...s,
          cause,
          since: relay >= 0 ? relay : s.since,
          battery,
          generator,
          powered: !cause || generator || battery,
        };
      });
      if (sectors.some((x) => x.generator)) remaining--;
      power = sectors.map((x) => x.powered);
      // Scour accumulates even while the crossing is already inaccessible.
      const bridges = crossings.map((n, i) => {
        const water = (hazards[n].water + hazards[n + 12].water) / 2;
        const shake = Math.max(hazards[n].quake, hazards[n + 12].quake);
        damage[i] = Math.min(
          1,
          damage[i] +
            Math.max(0, water - 0.57) ** 2 * ([0.21, 0.27, 0.34][i] ?? 0.27) +
            Math.max(0, shake - 0.65) * 0.19,
        );
        const loss = damage[i];
        return {
          node: n,
          loss,
          capacity: loss >= 1 ? 0 : loss >= 0.35 ? 0.5 : 1,
        };
      });
      return { sectors, bridges, allocation };
    },
  };
}
export type ServiceFrame = ReturnType<
  ReturnType<typeof infrastructure>["advance"]
>;

type Resident = {
  id: number;
  home: number;
  node: number;
  ready: number;
  next: number;
  partner: number;
  arrived: number;
  cue: string;
};
// Only prior completed movement is visible to neighbors. A change in readiness
// gives the household a chance to travel, never a guaranteed crossing.
export function earlyResponse(people: Resident[], risk: number[], t: number) {
  if (t >= 3) return;
  const total = new Uint32Array(96),
    gone = new Uint32Array(96);
  for (const p of people) {
    total[p.home]++;
    if (p.arrived >= 0 || p.node !== p.home) gone[p.home]++;
  }
  for (const p of people) {
    if (p.ready <= t || (p.partner >= 0 && p.partner < p.id)) continue;
    const h = p.home;
    const cue =
      risk[h] >= 0.62
        ? "Local hazard"
        : risk[h] >= 0.18 && gone[h] >= 2 && gone[h] * 4 >= total[h]
          ? "Neighbors leaving"
          : "";
    if (cue) {
      p.ready = p.next = t;
      p.cue = cue;
      if (p.partner >= 0) {
        const q = people[p.partner];
        q.ready = q.next = t;
        q.cue = cue;
      }
    }
  }
}
