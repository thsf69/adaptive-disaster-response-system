import { trials, type Request } from "./command.ts";
import { compareTeams, type Benchmark } from "./intelligence.ts";
self.onmessage = ({ data }: { data: Request | Benchmark }) => {
  const stream = "kind" in data ? compareTeams(data) : trials(data);
  for (const sample of stream) self.postMessage(sample);
};
