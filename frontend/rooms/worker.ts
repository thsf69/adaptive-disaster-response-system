import { observed } from "./status.ts";
import { RoomError, transact, type StorageAdapter } from "../src/v4/rooms.ts";

type Statement = {
  bind(...params: (string | number)[]): Statement;
  first(): Promise<{ payload: string } | null>;
  run(): Promise<{ meta: { changes: number } }>;
};
type D1 = { prepare: (sql: string) => Statement };
function storage(db: D1): StorageAdapter {
  return {
    async read(id) {
      const row = await db
        .prepare("SELECT payload FROM relay_rooms WHERE id=?")
        .bind(id)
        .first();
      return row ? JSON.parse(row.payload) : undefined;
    },
    async write(id, base, record) {
      const payload = JSON.stringify(record);
      const query = base
        ? db
            .prepare(
              "UPDATE relay_rooms SET payload=?,revision=? WHERE id=? AND revision=?",
            )
            .bind(payload, record.room.revision, id, base)
        : db
            .prepare(
              "INSERT OR IGNORE INTO relay_rooms (id,revision,payload) VALUES (?,?,?)",
            )
            .bind(id, 1, payload);
      return (await query.run()).meta.changes === 1;
    },
  };
}

declare const RELAY_HTML: string;

async function handle(request: Request, env: { DB: D1 }) {
  const url = new URL(request.url);
  if (url.pathname === "/" || url.pathname === "/index.html")
    return new Response(RELAY_HTML, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-cache",
      },
    });
  if (url.pathname !== "/api/rooms") return new Response(null, { status: 404 });
  const reply = (obj: unknown, status = 200) =>
    Response.json(obj, { status, headers: { "cache-control": "no-store" } });
  if (request.method !== "POST") return reply({ detail: "Use POST." }, 405);
  if (!request.headers.get("content-type")?.includes("application/json"))
    return reply({ detail: "JSON required." }, 415);
  try {
    const body = await request.text();
    if (body.length > 65536) return reply({ detail: "Plan too large." }, 413);
    const input = JSON.parse(body);
    if (!input || typeof input !== "object")
      return reply({ detail: "Invalid room request." }, 422);
    return reply(
      await transact(
        storage(env.DB),
        input,
        request.headers.get("X-Relay-Key") ?? "",
      ),
    );
  } catch (error) {
    if (error instanceof RoomError)
      return reply({ detail: error.message }, error.status);
    if (error instanceof SyntaxError)
      return reply({ detail: "Invalid JSON." }, 422);
    return reply({ detail: "Room storage unavailable." }, 503);
  }
}

export default {
  fetch: observed(handle, async ({ DB }) => {
    await DB.prepare("SELECT id, revision, payload FROM relay_rooms LIMIT ?")
      .bind(0)
      .first();
  }),
};
