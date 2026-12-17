import { coefficients } from "./forecastWeights.ts";
type Field = { fire: number; quake: number; water: number };
export type Observation = { hazards: Field[]; rainfall: number };
const channels = ["water", "fire", "quake"] as const;
const clamp = (a: number) => Math.min(1, Math.max(0, a));
// Only the last two observations are available at inference. Use geographic
// neighbors even when the lanes between them are closed.
export function features(
  now: Observation,
  prior: Observation,
  i: number,
  wind: number,
) {
  const row = [now.rainfall, now.rainfall - prior.rainfall, 1];
  for (const key of channels) {
    const y = now.hazards[i][key],
      dy = y - prior.hazards[i][key];
    const w = i % 12 ? now.hazards[i - 1][key] : y,
      e = i % 12 !== 11 ? now.hazards[i + 1][key] : y;
    const high = Math.max(
      y,
      w,
      e,
      now.hazards[i - 12]?.[key] ?? 0,
      now.hazards[i + 12]?.[key] ?? 0,
    );
    row.push(y, dy, Math.max(0, dy), y * y, high - y, Math.min(1, 10 * y));
    row.push(
      Math.min(1, 100 * Math.abs(dy)),
      Math.min(1, 40 * Math.max(0, dy)),
      Math.min(1, 40 * Math.max(0, -dy)),
      Math.max(0, dy - 0.05),
      Math.max(0, -dy - 0.05),
      Math.min(1, 10 * high),
    );
    if (key === "fire") row.push(wind * (w - e));
  }
  return row;
}
export function trend(
  now: Observation,
  prior: Observation,
  i: number,
  step: number,
  key: keyof Field,
) {
  const v = now.hazards[i][key];
  return clamp(v + step * (v - prior.hazards[i][key]));
}
export function outlook(now: Observation, prior: Observation, wind: number) {
  const two: number[] = [],
    four: number[] = [],
    water: number[] = [],
    fire: number[] = [],
    quake: number[] = [];
  now.hazards.forEach((h, i) => {
    const row = features(now, prior, i, wind);
    for (const [k, result] of [two, four].entries()) {
      let risk = 0;
      for (let j = 0; j < 3; j++) {
        const weights = coefficients[3 * k + j];
        let v = trend(now, prior, i, k ? 4 : 2, channels[j]);
        for (let d = 0; d < row.length; d++) v += row[d] * weights[d];
        // Ignore cross-channel regression noise outside the observed front.
        const key = channels[j];
        if (
          h[key] === 0 &&
          !now.hazards[i - 12]?.[key] &&
          !now.hazards[i + 12]?.[key] &&
          (i % 12 === 0 || !now.hazards[i - 1][key]) &&
          (i % 12 === 11 || !now.hazards[i + 1][key])
        )
          v = 0;
        if (k === 1) [water, fire, quake][j].push(clamp(v));
        risk = Math.max(v, risk);
      }
      result.push(clamp(risk));
    }
  });
  return { two, four, water, fire, quake };
}
