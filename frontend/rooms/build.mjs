// Bundle the same validated room controller used in the offline app.
import { readFileSync, writeFileSync } from "node:fs";
import { rolldown } from "rolldown";
const [source, destination] = process.argv.slice(2);
const html = readFileSync(source, "utf8").replace(
  "<head>",
  '<head><meta name="relay-rooms" content="shared">',
);
const build = await rolldown({ input: "rooms/worker.ts" });
const { output } = await build.generate({ format: "esm", minify: true });
if (output.length !== 1) throw Error("Expected a single Worker module");
writeFileSync(
  destination,
  "const RELAY_HTML = " + JSON.stringify(html) + ";\n" + output[0].code,
);
await build.close();
