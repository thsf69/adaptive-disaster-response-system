import { weights } from "./busWeights.ts";
// Parameter sharing across buses. Only local candidate features enter inference.
// The centralized state and rewards are collected solely by the offline trainer.
export type Choice = { features: number[][]; chosen: number; prob: number };
export type Experience = { state: number[]; choices: Choice[]; reward: number };
export type Rollout = {
  actor: number[];
  draw: () => number;
  steps: Experience[];
};
export const dot = (x: number[], w: number[]) =>
  x.reduce((s, v, i) => s + v * w[i], 0);
export function probabilities(x: number[][], w: number[]) {
  const logits = x.map((row) => dot(row, w)),
    max = Math.max(...logits);
  const exp = logits.map((v) => Math.exp(v - max)),
    den = exp.reduce((a, b) => a + b, 0);
  return exp.map((v) => v / den);
}
export function selectStop(x: number[][], learn?: Rollout, policy = weights) {
  const p = probabilities(x, learn?.actor ?? policy);
  if (!learn) return p.indexOf(Math.max(...p));
  let v = learn.draw(),
    chosen = 0;
  while (chosen < p.length - 1 && v > p[chosen]) v -= p[chosen++];
  learn.steps.at(-1)!.choices.push({ features: x, chosen, prob: p[chosen] });
  return chosen;
}
