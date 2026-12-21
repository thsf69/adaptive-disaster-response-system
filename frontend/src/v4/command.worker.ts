import { trials, type Request } from "./command.ts";
self.onmessage = ({ data }: { data: Request }) => {
  for (const sample of trials(data)) self.postMessage(sample);
};
