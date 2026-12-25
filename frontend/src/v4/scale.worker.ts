import {
  scaleTurns,
  traces,
  type ScaleInput,
  type ScaleMessage,
} from "./scale.ts";
self.onmessage = ({ data }: MessageEvent<ScaleInput>) => {
  try {
    const start = performance.now();
    const sequence = scaleTurns(data);
    while (true) {
      const step = sequence.next();
      if (step.done) {
        const result: ScaleMessage = {
          kind: "done",
          run: step.value,
          elapsed: performance.now() - start,
        };
        self.postMessage(result, { transfer: traces(step.value) });
        return;
      }
      self.postMessage({ kind: "progress", turn: step.value });
    }
  } catch (e) {
    self.postMessage({
      kind: "error",
      message:
        e instanceof Error ? e.message : "Could not complete the replay.",
    });
  }
};
