import {
  checked,
  RoomError,
  transact,
  type StorageAdapter,
  type RecordState,
  type RoomRequest,
  type Reply,
} from "./rooms";
export const practice =
  location.protocol === "file:" ||
  (!!document.querySelector('meta[name="relay-static"]') &&
    !document.querySelector('meta[name="relay-rooms"]'));

let database: Promise<IDBDatabase> | undefined;
function local<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, done: (result: T) => void) => void,
) {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("relay-rooms-v17", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("rooms");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database.then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction("rooms", mode);
        let result: T;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error);
        work(tx.objectStore("rooms"), (value) => {
          result = value;
        });
      }),
  );
}
const browserStore: StorageAdapter = {
  read: (id) =>
    local<RecordState | undefined>("readonly", (store, done) => {
      const get = store.get(id);
      get.onsuccess = () => done(get.result);
    }),
  write: (id, base, state) =>
    local<boolean>("readwrite", (store, done) => {
      const get = store.get(id);
      get.onsuccess = () => {
        if ((get.result?.room.revision ?? 0) !== base) {
          done(false);
          return;
        }
        store.put(state, id);
        done(true);
      };
    }),
};

export async function requestRoom(req: RoomRequest, key = ""): Promise<Reply> {
  try {
    if (practice) return await transact(browserStore, req, key);
    const response = await fetch("/api/rooms", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        ...(key ? { "X-Relay-Key": key } : {}),
      },
      body: JSON.stringify(req),
      signal: AbortSignal.timeout(12000),
    });
    const reply = await response.json();
    if (!response.ok)
      throw new RoomError(
        response.status,
        typeof reply.detail === "string"
          ? reply.detail
          : "The room could not accept that plan.",
      );
    if (reply.room)
      for (const entry of reply.room.history)
        entry.study = checked(entry.study);
    return reply;
  } catch (error) {
    if (error instanceof RoomError) throw error;
    throw new RoomError(
      503,
      practice
        ? "Practice storage unavailable. Allow browser storage for this file."
        : "Cannot reach the room server. Your draft is still here.",
    );
  }
}
