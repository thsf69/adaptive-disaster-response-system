// In-memory adapter for contract tests and local Worker previews only.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

export function previewDatabase(directory) {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync(directory)
    .filter((file) => file.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(new URL(file, directory), "utf8"));
  }
  return {
    prepare(sql) {
      const query = sqlite.prepare(sql);
      return {
        bind(...params) {
          return {
            first: () => query.get(...params) ?? null,
            run: () => ({ meta: query.run(...params) }),
          };
        },
      };
    },
    close: () => sqlite.close(),
  };
}
