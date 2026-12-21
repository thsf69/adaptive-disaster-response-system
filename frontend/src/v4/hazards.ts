import { type Pulse, separation } from "./cascade.ts";
import { cities, junction, terrain } from "./cities.ts";
import { passiveDrainage, sector } from "./services.ts";
import type { Settings } from "./model.ts";
const bound = (v: number) => Math.max(0, Math.min(1, v));
const grid = Array.from({ length: 96 }, (_, i) => i);
const neighbors = grid.map((i) =>
  [
    i - 12,
    i + 12,
    ...(i % 12 ? [i - 1] : []),
    ...(i % 12 < 11 ? [i + 1] : []),
  ].filter((j) => j >= 0 && j < 96 && i < 48 === j < 48),
);
const banks = grid.filter((i) => i >= 36 && i < 60);
const zero = () => grid.map(() => 0);

// Dimensionless state. Surface runoff moves independently of road closures.
// Use a simultaneous update for each substep and cap each source's total outflow.
export function weatherModel(c: Settings) {
  const city = cities[c.city],
    ground = grid.map((i) => terrain(c.city, i));
  const soil = zero(),
    water = zero(),
    industrial = new Set(
      city.industry.flatMap((b) => [0, 1, 12, 13].map((d) => junction(b) + d)),
    );
  const fuel: number[] = grid.map((i) =>
    industrial.has(i) ? 1.6 : c.city === 2 && i % 12 < 5 ? 1.45 : 1,
  );
  let heat = zero(),
    smoke = zero();
  return function advance(
    t: number,
    rain: number,
    observed: { quake: number }[],
    ignited: number[],
    suppression: number[],
    power?: boolean[],
    burst?: Pulse,
  ) {
    let inflow = 0,
      drained = 0;
    const river = c.hazard === "Flood" || c.hazard === "Compound";
    if (
      river ||
      burst?.event === "Cloudburst" ||
      water.some((h) => h > 0) ||
      soil.some((h) => h > 0)
    ) {
      const crest = Math.max(0, Math.sin((Math.PI * (t + 2)) / 22));
      for (const i of grid) {
        const input =
          (burst?.event === "Cloudburst"
            ? Math.max(0, 0.88 - 0.22 * separation(i, burst.node)) *
              (1 - 0.2 * burst.elapsed)
            : 0) +
          (river ? 0.022 * rain : 0) +
          (river && banks.includes(i)
            ? (0.12 + 0.074 * c.severity) *
              (0.26 + crest) *
              (t === 0 ? 3 : t >= 20 ? 0 : 1) *
              (1 - 0.58 * bound(ground[i]))
            : 0);
        // A finite soil store intercepts runoff. Percolation leaves the model,
        // independently of powered storm drains. Keep both in the ledger.
        let absorb = 0;
        if (power) {
          const deep = Math.min(soil[i], 0.003);
          soil[i] -= deep;
          absorb = Math.min(
            water[i] + input,
            0.012,
            Math.max(0, (c.city === 3 ? 0.045 : 0.11) - soil[i]),
          );
          soil[i] += absorb;

          drained += deep;
        }
        const out = Math.min(
          water[i] + input - absorb,
          ((c.city === 3 ? 0.021 : 0.036) +
            Math.max(0, water[i] - absorb) * (t > 17 ? 0.095 : 0.018)) *
            (power && !power[sector(i)] ? passiveDrainage : 1),
        );
        inflow += input;
        drained += out;
        water[i] = power
          ? Math.max(0, water[i] + input - absorb - out)
          : water[i] + (input - out);
      }
      for (let step = 0; step < 3; step++) {
        const delta = zero();
        for (const i of grid)
          for (const j of neighbors[i]) {
            const diff = water[i] + ground[i] - water[j] - ground[j];
            if (diff <= 0) continue;
            const amount = Math.min(
              water[i] / neighbors[i].length,
              diff * 0.14,
            );
            delta[i] -= amount;
            delta[j] += amount;
          }
        for (const i of grid) water[i] = Math.max(0, water[i] + delta[i]);
      }
    }
    heat = grid.map((i) => {
      const ignition =
        (c.hazard === "Wildfire" && i === city.origin && t < 3) ||
        ignited[i] === t;
      let spread = 0;
      for (const j of neighbors[i]) {
        const wind = 1 + c.wind * ((i % 12) - (j % 12)) * 0.82;
        spread += Math.max(0, heat[j] - 0.24) * wind * 0.29;
      }
      const growth =
        heat[i] * (0.97 + 0.39 * Math.min(1, fuel[i])) +
        spread * (0.6 + c.severity * 0.2);
      const h = bound(
        Math.min(1, fuel[i] * 3) * (ignition ? 0.97 : growth) -
          0.11 * rain -
          0.52 * water[i] -
          suppression[i] -
          0.028,
      );
      fuel[i] = Math.max(0, fuel[i] - h * 0.105);
      return h;
    });
    smoke = grid.map((i) => {
      const source = i - c.wind;
      const drift =
        Math.floor(i / 12) === Math.floor(source / 12) ? smoke[source] : 0;
      return bound(
        (0.5 * smoke[i] + 0.31 * drift + 0.42 * heat[i]) * (1 - 0.2 * rain),
      );
    });
    return {
      hazards: grid.map((i) => ({
        water: bound(water[i]),
        fire: heat[i],
        quake: observed[i].quake,
        smoke: smoke[i],
      })),
      runoff: {
        inflow,
        drained,
        soil: soil.reduce((s, x) => s + x, 0),
        stored:
          water.reduce((s, x) => s + x, 0) + soil.reduce((s, x) => s + x, 0),
      },
    };
  };
}
