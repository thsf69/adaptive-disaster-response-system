import { parseStudy, studyVersion, settingsKeys } from "./planning.ts";
import { labels } from "./config.ts";
type Study = ReturnType<typeof parseStudy>;
export const roles = ["Commander", "Planner", "Observer"] as const;
export type Role = (typeof roles)[number];
export type Keys = Partial<Record<Role, string>>;
export type Action = "create" | "publish" | "rotate" | "close";
export const encodeStudy = ({ cfg, plan, policy, turn }: Study) => ({
  version: studyVersion(plan, cfg),
  cfg,
  plan,
  policy,
  turn,
});
export type Snapshot = ReturnType<typeof encodeStudy>;
export type Revision = {
  revision: number;
  alias: string;
  role: Role;
  note: string;
  action: Action;
  at: string;
  study: Snapshot;
};
export type Room = {
  name: string;
  revision: number;
  closed: boolean;
  history: Revision[];
};
export type RoomRequest = {
  action: Action | "sync";
  name?: string;
  alias?: string;
  note?: string;
  base?: number;
  study?: Snapshot;
};
export type Reply = { role: Role; room: Room | null; keys?: Keys };
export type RecordState = { hashes: Keys; room: Room };
export type StorageAdapter = {
  read: (id: string) => Promise<RecordState | undefined>;
  write: (id: string, base: number, state: RecordState) => Promise<boolean>;
};
export const keyPattern = /^[0-9a-f]{24}\.[0-9a-f]{48}$/;
export class RoomError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export function checked(value: unknown): Snapshot {
  try {
    const validated = encodeStudy(parseStudy(JSON.stringify(value)));
    if (validated.version === (value as Snapshot).version) return validated;
  } catch {
    /* Never echo unchecked inputs. */
  }
  throw new RoomError(422, "Choose a current Relay plan.");
}
const canonical = (s: Study) => checked(encodeStudy(s));
export function changes(a: Study, b: Study) {
  const x = canonical(a),
    y = canonical(b);
  const list = settingsKeys
    .filter((k) => x.cfg[k] !== y.cfg[k])
    .map((k) => labels[k]);
  if (x.policy !== y.policy) list.push("Routing policy");
  if (x.turn !== y.turn) list.push("Replay turn");
  for (const [k, label] of [
    ["closures", "Closures"],
    ["orders", "Fleet orders"],
    ["network", "Street network"],
    ["crisis", "Cascade"],
  ] as const)
    if (JSON.stringify(x.plan[k] ?? []) !== JSON.stringify(y.plan[k] ?? []))
      list.push(label);
  if (x.plan.team !== y.plan.team || x.plan.from !== y.plan.from)
    list.push("Intake team");
  return list;
}
function random(bytes: number) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
async function digest(code: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
const conflict = () =>
  new RoomError(
    409,
    "The room changed. Refresh and load the latest plan before publishing.",
  );
function textField(value: unknown, limit: number, required = false) {
  if (
    typeof value !== "string" ||
    value.length > limit ||
    (required && !value.trim())
  )
    throw new RoomError(422, "Check the room name, display name and note.");
  return value.trim();
}

// The Worker and local practice mode share this controller. The browser UI
// receives role-scoped replies, never the backing record or other key hashes.
export async function transact(
  storage: StorageAdapter,
  req: RoomRequest,
  code = "",
): Promise<Reply> {
  const { action, base = 0 } = req;
  if (
    !["create", "sync", "publish", "rotate", "close"].includes(action) ||
    !Number.isSafeInteger(base) ||
    base < 0
  )
    throw new RoomError(422, "Invalid room request.");
  const keys: Keys = {};
  let role: Role = "Commander",
    id: string,
    room: Room,
    hashes: Keys;
  if (action === "create") {
    id = random(12);
    hashes = {};
    room = {
      name: textField(req.name, 48, true),
      revision: 0,
      closed: false,
      history: [],
    };
  } else {
    const denied = new RoomError(403, "Room key invalid or replaced.");
    if (!keyPattern.test(code)) throw denied;
    id = code.split(".")[0];
    const stored = await storage.read(id);
    if (!stored) throw denied;
    ({ room, hashes } = stored);
    const hashed = await digest(code);
    const found = roles.find((r) => hashes[r] === hashed);
    if (!found) throw denied;
    role = found;
    if (action === "sync")
      return { role, room: room.revision === base ? null : room };
    if (role === "Observer" || (role !== "Commander" && action !== "publish"))
      throw new RoomError(403, "Your role cannot perform this action.");
    if (room.closed) throw new RoomError(423, "This room is closed.");
    if (base !== room.revision) throw conflict();
  }
  const alias = textField(req.alias, 28, true);
  const note = textField(req.note ?? "", 160);
  const study =
    action === "create" || action === "publish"
      ? checked(req.study)
      : room.history[0].study;
  if (action === "create" || action === "rotate") {
    hashes = { ...hashes };
    for (const r of action === "rotate" ? roles.slice(1) : roles) {
      const key = id + "." + random(24);
      keys[r] = key;
      hashes[r] = await digest(key);
    }
  }
  const revision = room.revision + 1;
  const entry: Revision = {
    revision,
    action,
    alias,
    note,
    role,
    study,
    at: new Date().toISOString(),
  };
  const next = {
    ...room,
    revision,
    closed: action === "close",
    history: [entry, ...room.history.slice(0, 29)],
  };
  if (!(await storage.write(id, room.revision, { room: next, hashes })))
    throw conflict();
  return { role, room: next, keys };
}

// Three-way merge. Collections stay atomic so two schedules are never
// silently spliced. Revalidate cross-field constraints such as team/fleet size.
export function mergeDraft(
  base: Study,
  local: Study,
  shared: Study,
): { result?: Study; conflicts: string[] } {
  const x = canonical(base),
    y = canonical(local),
    z = canonical(shared);
  const conflicts: string[] = [];
  function pick<T>(field: string, a: T, b: T, c: T) {
    const before = JSON.stringify(a),
      mine = JSON.stringify(b),
      theirs = JSON.stringify(c);
    if (mine === before) return c;
    if (theirs !== before && theirs !== mine) conflicts.push(field);
    return b;
  }
  const cfg = { ...z.cfg };
  for (const k of settingsKeys)
    Object.assign(cfg, { [k]: pick(labels[k], x.cfg[k], y.cfg[k], z.cfg[k]) });
  const intake = ({ plan }: Study) => ({ team: plan.team, from: plan.from });
  const study: Study = {
    cfg,
    turn: pick("Replay turn", x.turn, y.turn, z.turn),
    policy: pick("Routing policy", x.policy, y.policy, z.policy),
    plan: {
      ...pick("Intake team", intake(x), intake(y), intake(z)),
      closures: pick(
        "Closures",
        x.plan.closures,
        y.plan.closures,
        z.plan.closures,
      ),
      orders: pick(
        "Fleet orders",
        x.plan.orders ?? [],
        y.plan.orders ?? [],
        z.plan.orders ?? [],
      ),
      network: pick(
        "Street network",
        x.plan.network,
        y.plan.network,
        z.plan.network,
      ),
      crisis: pick("Cascade", x.plan.crisis, y.plan.crisis, z.plan.crisis),
    },
  };
  if (conflicts.length) return { conflicts };
  try {
    return { conflicts, result: canonical(study) };
  } catch {
    return { conflicts: ["Incompatible city and plan settings"] };
  }
}
