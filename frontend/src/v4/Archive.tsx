import { cities } from "./cities";
import { useState, useEffect } from "react";
import { Archive, Cloud, HardDrive, Save, Trash2 } from "lucide-react";
import { parseStudy, studyVersion } from "./planning";
import { StudyFile } from "./Studio";
export type Study = ReturnType<typeof parseStudy>;
type Entry = { id: number; date: string; study: Study };
export const payload = (s: Study) => ({
  version: studyVersion(s.plan, s.cfg),
  ...s,
});
const key = "relay:replays:v11";
const hosted =
  location.protocol === "file:" ||
  !!document.querySelector('meta[name="relay-static"]');
function validated(data: Entry[]) {
  return data.map((e) => ({
    ...e,
    study: parseStudy(
      JSON.stringify({
        version:
          "infrastructure" in e.study.cfg
            ? studyVersion(e.study.plan, e.study.cfg)
            : "city" in e.study.cfg
              ? 9
              : "crowd" in e.study.cfg
                ? 8
                : 7,
        ...e.study,
      }),
    ),
  }));
}
export function ArchiveView({
  study,
  load,
}: {
  study: Study;
  load: (s: Study) => void;
}) {
  const [saved, set] = useState<Entry[]>([]),
    [database, db] = useState<Entry[] | null>(null),
    [msg, tell] = useState(""),
    [busy, lock] = useState(false);
  async function remote() {
    const res = await fetch("/api/studies");
    if (!res.ok) throw Error();
    db(validated(await res.json()));
  }
  useEffect(() => {
    try {
      set(
        validated(
          JSON.parse(
            localStorage.getItem(key) ??
              localStorage.getItem("relay:replays:v9") ??
              localStorage.getItem("relay:replays:v8") ??
              localStorage.getItem("relay:replays:v7") ??
              "[]",
          ),
        ),
      );
    } catch {
      tell(
        "Browser storage unavailable or invalid. You can still export a plan.",
      );
    }
    if (!hosted) remote().catch(() => db(null));
  }, []);
  function write(list: Entry[]) {
    try {
      localStorage.setItem(key, JSON.stringify(list));
      set(list);
      tell("Browser archive updated.");
    } catch {
      tell("Could not save locally. Try Save plan instead.");
    }
  }
  async function publish() {
    lock(true);
    try {
      const response = await fetch("/api/studies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload(study)),
      });
      if (!response.ok) throw Error();
      await remote();
      tell("Saved to PostgreSQL.");
    } catch {
      tell("Could not confirm the server save. Reload the archive to check.");
    } finally {
      lock(false);
    }
  }
  function list(rows: Entry[], local: boolean) {
    return (
      <section>
        <h2>
          {local ? <HardDrive /> : <Cloud />}
          {local ? "On this browser" : "PostgreSQL"}
          <small>{rows.length} saved</small>
        </h2>
        {!rows.length && (
          <p>
            Save this simulation to replay its settings and decisions later.
          </p>
        )}
        {rows.map((e) => (
          <div className="entry7" key={e.id}>
            <div>
              <strong>
                {e.study.cfg.hazard} · {e.study.policy}
              </strong>
              <p>
                {cities[e.study.cfg.city].name} · {e.study.cfg.population}{" "}
                residents ·{" "}
                {e.study.plan.crisis && e.study.plan.crisis.event + " · "}
                {e.study.cfg.dispatch === 2 && "Crew MAPPO · "}Turn{" "}
                {e.study.turn} · {new Date(e.date).toLocaleString()}
              </p>
            </div>
            <button onClick={() => load(e.study)}>Restore</button>
            {local && (
              <button
                aria-label="Remove snapshot"
                onClick={() => {
                  if (confirm("Remove this saved replay from the browser?"))
                    write(rows.filter((x) => x.id !== e.id));
                }}
              >
                <Trash2 />
              </button>
            )}
          </div>
        ))}
      </section>
    );
  }
  return (
    <div className="page7">
      <section>
        <h2>
          <Archive />
          Replay archive
        </h2>
        <p>
          Save the current scenario, team orders, closures, policy and turn.
          Loading a replay recalculates its results. JSON plans also work
          offline.
        </p>
        <div className="row7">
          <button
            className="mint7"
            disabled={saved.length >= 25}
            onClick={() =>
              write([
                { id: Date.now(), date: new Date().toISOString(), study },
                ...saved,
              ])
            }
          >
            <Save />
            Save snapshot
          </button>
          <StudyFile {...study} t={study.turn} load={load} />
          {database && (
            <button disabled={busy} onClick={publish}>
              Save to database
            </button>
          )}
        </div>
        <p role="status">
          {msg ||
            "Up to 25 local snapshots per browser. " +
              (database
                ? "The server shows the 25 most recent studies."
                : "The server archive requires FastAPI and PostgreSQL.")}
        </p>
      </section>
      {list(saved, true)}
      {database && list(database, false)}
    </div>
  );
}
