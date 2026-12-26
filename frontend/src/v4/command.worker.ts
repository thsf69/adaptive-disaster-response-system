import { replicate, type Replication } from "./evidence.ts";
import { trials, type Request } from "./command.ts";
import { compareTeams, type Benchmark } from "./intelligence.ts";
import { runRules, type Exercise } from "./response.ts";
self.onmessage = ({
  data,
}: {
  data: Request | Benchmark | Exercise | Replication;
}) => {
  const stream = !("kind" in data)
    ? trials(data)
    : data.kind === "replicate"
      ? replicate(data)
      : data.kind === "crisis"
        ? runRules(data)
        : compareTeams(data);
  for (const sample of stream) self.postMessage(sample);
};
