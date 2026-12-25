import { useState, useEffect, useRef, useMemo } from "react";
import {
  UsersRound,
  Radio,
  Clipboard,
  Download,
  RefreshCw,
  ArrowUpRight,
  Send,
  History,
  KeyRound,
  LogOut,
  Shield,
  LockKeyhole,
  Eye,
  PenLine,
  Check,
  MapPin,
} from "lucide-react";
import { type Study } from "./Archive";
import {
  changes,
  mergeDraft,
  encodeStudy,
  roles,
  RoomError,
  type Room,
  type Role,
  type Keys,
  type Action,
  type Revision,
} from "./rooms";
import { practice, requestRoom } from "./roomClient";
import { cities } from "./cities";
import { tick } from "./command";
import { num } from "./Panels";
import { download } from "./report";
import { Waterfront } from "./Waterfront";
import { simulate, summary, type Run } from "./model";

type Membership = {
  room: Room;
  role: Role;
  alias: string;
  key: string;
  keys: Keys;
  base: number;
};
const reason = (e: unknown) =>
  e instanceof Error ? e.message : "Room unavailable.";
const actionText = {
  create: "Opened the room",
  publish: "Published a plan",
  rotate: "Replaced guest keys",
  close: "Closed the room",
};
const mode = practice ? "Browser practice" : "Shared server";
const info = practice
  ? "Use the same file in tabs of one browser profile. Anyone with access to this browser’s storage can change practice data."
  : "Anyone with access to this server and a role key can join. Use a callsign and fictional data.";
function exportStudy(study: Study) {
  download(
    "Relay-v17-draft.json",
    "application/json",
    JSON.stringify(encodeStudy(study), null, 2),
  );
}
export function useRoom(study: Study, adopt: (s: Study) => void) {
  const [session, save] = useState<Membership | null>(null);
  const [error, warn] = useState("");
  const [offline, disconnect] = useState("");
  const [notice, announce] = useState("");
  const [busy, block] = useState(false);
  const [note, write] = useState("");
  const key = session?.key;
  const revision = session?.room.revision;
  const closed = session?.room.closed;
  const base = session?.base;
  const stale = revision !== base;
  const locked = !!closed || session?.role === "Observer";
  const live = session?.room.history[0].study;
  const diff = live ? changes(live, study) : [];
  const draft = diff.length > 0;
  const original = session?.room.history.find(
    (row) => row.revision === base,
  )?.study;
  const merge =
    stale && !locked && original && live && changes(original, study).length
      ? mergeDraft(original, study, live)
      : null;
  function combine() {
    if (!session || !merge?.result || busy) return;
    adopt(merge.result);
    save({ ...session, base: session.room.revision });
    warn("");
    announce(
      "Combined the changes locally. Review your draft before publishing.",
    );
  }
  async function refresh() {
    if (!key || closed) return;
    try {
      const { room } = await requestRoom(
        { action: "sync", base: revision },
        key,
      );
      if (room)
        save((old) =>
          old?.key === key && old.room.revision < room.revision
            ? { ...old, room }
            : old,
        );
      disconnect("");
    } catch (e) {
      disconnect(reason(e));
    }
  }
  useEffect(() => {
    if (!key || closed) return;
    const check = () => {
      if (!document.hidden) void refresh();
    };
    const timer = window.setInterval(check, 3000);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [key, revision, closed]);
  async function enter(alias: string, name: string, code: string) {
    if (busy) return;
    block(true);
    warn("");
    announce("");
    disconnect("");
    try {
      const result = await requestRoom(
        code
          ? { action: "sync" }
          : { action: "create", name, alias, study: encodeStudy(study) },
        code,
      );
      const room = result.room!;
      const own = code || result.keys!.Commander!;
      save({
        room,
        role: result.role,
        key: own,
        keys: { [result.role]: own, ...result.keys },
        alias,
        base: room.revision,
      });
      if (code) adopt(room.history[0].study);
      announce(
        code
          ? "Joined and loaded the shared plan."
          : "Room created. Keep your commander key to rejoin.",
      );
    } catch (e) {
      warn(reason(e));
    } finally {
      block(false);
    }
  }
  async function commit(action: Exclude<Action, "create">) {
    if (!session || busy || stale || locked) return;
    block(true);
    warn("");
    announce("");
    try {
      const result = await requestRoom(
        {
          action,
          base,
          alias: session.alias,
          ...(action === "publish" ? { study: encodeStudy(study), note } : {}),
        },
        key,
      );
      const room = result.room!;
      save((old) =>
        old && old.key === key
          ? {
              ...old,
              room: old.room.revision > room.revision ? old.room : room,
              base: room.revision,
              keys: { ...old.keys, ...result.keys },
            }
          : old,
      );
      if (action === "publish") write("");
      announce(actionText[action] + " · R" + room.revision);
      disconnect("");
    } catch (e) {
      warn(reason(e));
      if (e instanceof RoomError && e.status === 409) await refresh();
    } finally {
      block(false);
    }
  }
  function take(row: Revision) {
    if (!session) return;
    if (
      (original ? changes(original, study).length > 0 : draft) &&
      !confirm(
        "Replace your local draft with revision " +
          row.revision +
          "? Save a draft file first if you need to keep your edits.",
      )
    )
      return;
    adopt(row.study);
    save({ ...session, base: session.room.revision });
    warn("");
    write("");
    announce(
      row.revision === revision
        ? "Loaded the latest shared plan."
        : "Loaded R" +
            row.revision +
            " as a local draft. The room is unchanged.",
    );
  }
  function leave() {
    if (!session || busy) return;
    if (
      !confirm(
        "Leave this room? Keep a copy of your key to rejoin. The current plan stays in the studio.",
      )
    )
      return;
    save(null);
    write("");
    warn("");
    disconnect("");
    announce("");
  }
  return {
    session,
    merge,
    combine,
    stale,
    locked,
    draft,
    diff,
    busy,
    error,
    offline,
    notice,
    note,
    write,
    refresh,
    enter,
    commit,
    take,
    leave,
  };
}
type Desk = ReturnType<typeof useRoom>;
export function RoomStrip({ desk, show }: { desk: Desk; show: () => void }) {
  const s = desk.session;
  if (!s) return null;
  return (
    <button className="strip17" onClick={show}>
      <Radio />
      <b>{s.room.name}</b> · {s.role} · R{s.room.revision}{" "}
      <span>
        {s.room.closed
          ? "Closed"
          : desk.offline
            ? "Sync paused"
            : desk.stale
              ? "New revision"
              : desk.draft
                ? "Local changes"
                : "Up to date"}{" "}
        <ArrowUpRight />
      </span>
    </button>
  );
}

function Preview({
  study,
  run,
  heading,
}: {
  study: Study;
  run?: Run;
  heading: string;
}) {
  const { cfg, policy, plan, turn } = study;
  const replay = useMemo(
    () => run ?? simulate(cfg, policy, undefined, plan),
    [cfg, plan, policy, run],
  );
  const end = summary(replay);
  const [node, select] = useState(-1);
  return (
    <section className="preview17">
      <div className="row17">
        <h2>
          <MapPin />
          {heading}
        </h2>
        <span>
          {tick(turn)} · {policy}
        </span>
      </div>
      <div className="stage">
        <Waterfront
          key={cfg.city + "-" + replay.frames[0].grid.spans.join("-")}
          run={replay}
          t={turn}
          plan={plan}
          off={cfg.outage}
          wind={cfg.wind}
          top={false}
          layer={true}
          forecast={0}
          angle={15}
          reset={0}
          heat={false}
          night={0}
          zoom={1}
          focus={node}
          select={select}
          inspect={select}
          track={-1}
          mode="City"
          alternative={-1}
          resident={-1}
          edge={-1}
          areas={[]}
          pickRoad={() => {}}
          pickArea={() => {}}
          playing={false}
          duration={800}
          cameraMode="Map"
        />
        <span className="map17">
          {cities[cfg.city].name} · {cfg.hazard}
          {node >= 0
            ? " · J" +
              (node + 1) +
              " · " +
              num(replay.frames[turn].counts[node]) +
              " outside"
            : ""}
        </span>
      </div>
      <div className="totals17">
        {[
          ["Residents", cfg.population],
          ["Sheltered at T30", end.sheltered],
          ["Outside at T30", end.outside],
          ["Road closures", plan.closures.length],
        ].map(([label, value]) => (
          <div key={label}>
            {label}
            <strong>{num(Number(value))}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}
function Lobby({ desk }: { desk: Desk }) {
  const [join, switchTo] = useState(false),
    [alias, setAlias] = useState(""),
    [name, setName] = useState("Meridian response"),
    [key, setKey] = useState("");
  return (
    <section className="lobby17">
      <div className="row17">
        <h2>
          <UsersRound />
          Team access
        </h2>
        <span className="mode17">{mode}</span>
      </div>
      <div className="choice17">
        <button aria-pressed={!join} onClick={() => switchTo(false)}>
          Create room
        </button>
        <button aria-pressed={join} onClick={() => switchTo(true)}>
          Join room
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void desk.enter(alias.trim(), name.trim(), join ? key.trim() : "");
        }}
      >
        <label>
          Display name
          <input
            maxLength={28}
            required
            value={alias}
            autoComplete="off"
            onChange={(e) => setAlias(e.target.value)}
            placeholder="Your callsign"
          />
        </label>
        {join ? (
          <label>
            Room key
            <input
              type="password"
              autoComplete="off"
              required
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="Paste a key from the commander"
            />
          </label>
        ) : (
          <label>
            Room name
            <input
              required
              maxLength={48}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        <p>
          {join
            ? "Joining loads the shared plan into this studio. Save any local work first."
            : "Start with the plan on the map. You’ll get separate keys for planners and observers."}
        </p>
        <button
          className="main17"
          disabled={desk.busy || !alias.trim() || !(join ? key : name).trim()}
        >
          <Radio />
          {desk.busy
            ? "Connecting…"
            : join
              ? "Join and load plan"
              : "Start session"}
        </button>
      </form>
      {desk.error && <p role="alert">{desk.error}</p>}
      <p className="note17">{info}</p>
    </section>
  );
}
function KeyField({ role, code }: { role: Role; code: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [status, mark] = useState("");
  return (
    <div className="key17">
      <label>
        {role} key
        <input
          ref={input}
          readOnly
          type="password"
          autoComplete="off"
          value={code}
          onFocus={(e) => e.target.select()}
        />
      </label>
      <button
        aria-label={"Copy " + role + " key"}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            mark("Copied");
          } catch {
            const el = input.current!;
            el.type = "text";
            el.select();
            const ok = document.execCommand("copy");
            if (ok) el.type = "password";
            mark(ok ? "Copied" : "Select and copy");
          }
        }}
      >
        {status === "Copied" ? <Check /> : <Clipboard />}
        {status || "Copy"}
      </button>
    </div>
  );
}
function Access({ desk }: { desk: Desk }) {
  const s = desk.session!;
  return (
    <section className="access17">
      <details open={s.role === "Commander" && s.room.revision === 1}>
        <summary>
          <KeyRound />
          Room access
        </summary>
        <p>
          {info} Keys grant the role shown. Keep your own key before leaving or
          refreshing.
        </p>
        {roles.map(
          (role) =>
            s.keys[role] && (
              <KeyField key={s.keys[role]} role={role} code={s.keys[role]!} />
            ),
        )}
        {s.role === "Commander" && !s.room.closed && (
          <>
            <p>
              Replacing the guest keys disconnects both guest roles. Closing a
              room makes it permanently read-only.
            </p>
            <div className="tools17">
              <button
                disabled={desk.busy || desk.stale}
                onClick={() => {
                  if (
                    confirm(
                      "Replace both guest keys now? Existing planners and observers will lose access.",
                    )
                  )
                    void desk.commit("rotate");
                }}
              >
                <RefreshCw />
                Replace guest keys
              </button>
              <button
                disabled={desk.busy || desk.stale}
                onClick={() => {
                  if (
                    confirm(
                      "Close this session permanently? Everyone with a valid key can still read the history.",
                    )
                  )
                    void desk.commit("close");
                }}
              >
                <LockKeyhole />
                Close room
              </button>
            </div>
          </>
        )}
      </details>
    </section>
  );
}

export function Team({
  desk,
  study,
  run,
  edit,
}: {
  desk: Desk;
  study: Study;
  run: Run;
  edit: () => void;
}) {
  const s = desk.session;
  if (!s)
    return (
      <div className="team17">
        <div className="cols17">
          <Preview study={study} run={run} heading="Your starting plan" />
          <Lobby desk={desk} />
        </div>
        <section className="roles17">
          <div>
            <Shield />
            <h2>Commander</h2>
            <p>
              Open a room, manage guest keys, publish plans and close the
              session.
            </p>
          </div>
          <div>
            <PenLine />
            <h2>Planner</h2>
            <p>
              Test changes in the studio, compare outcomes and publish a
              revision with a note.
            </p>
          </div>
          <div>
            <Eye />
            <h2>Observer</h2>
            <p>
              Follow updates and replay any retained plan without changing the
              shared room.
            </p>
          </div>
        </section>
      </div>
    );
  const { room, role } = s;
  const current = room.history[0];
  return (
    <div className="team17">
      <section className="room17">
        <div className="row17">
          <h2>
            <Radio />
            {room.name}{" "}
            <span className="mode17">
              {room.closed ? "Closed" : desk.offline ? "Sync paused" : mode} · R
              {room.revision}
            </span>
          </h2>
          <div className="tools17">
            <span>
              {s.alias} · {role}
            </span>
            {!room.closed && (
              <button aria-label="Refresh room" onClick={desk.refresh}>
                <RefreshCw />
              </button>
            )}
            <button disabled={desk.busy} onClick={desk.leave}>
              <LogOut />
              Leave
            </button>
          </div>
        </div>
        {(desk.error || desk.offline) && (
          <p role="alert">{desk.offline || desk.error}</p>
        )}
        {desk.notice && !desk.error && !desk.stale && (
          <p role="status">{desk.notice}</p>
        )}
      </section>
      <div className="cols17">
        <Preview
          study={current.study}
          heading={"Shared plan · R" + room.revision}
        />
        <div className="side17">
          <section className="draft17">
            <div className="row17">
              <h2>
                <PenLine />
                Studio draft
              </h2>
              <span>Based on R{s.base}</span>
            </div>
            <p>
              {cities[study.cfg.city].name} · {study.cfg.hazard} ·{" "}
              {study.policy} · {tick(study.turn)}
            </p>
            <div className="comparison17">
              {desk.draft ? (
                <>
                  {desk.diff.join(" · ")}
                  <b>
                    {num(summary(run).sheltered)} sheltered by T30 in your draft
                  </b>
                </>
              ) : (
                "Your draft matches the shared plan."
              )}
            </div>
            {desk.stale && (
              <div className="stale17">
                <b>New revision available</b>
                <p>
                  {desk.merge?.result
                    ? "Your changes can be combined with R" +
                      room.revision +
                      " for review."
                    : desk.merge
                      ? "Conflicting edits in " +
                        desk.merge.conflicts.join(", ") +
                        ". Save your draft before loading R" +
                        room.revision +
                        "."
                      : "R" +
                        room.revision +
                        " is ready. Loading replaces your local plan."}
                </p>
                {desk.merge?.result && (
                  <button disabled={desk.busy} onClick={desk.combine}>
                    Combine edits
                  </button>
                )}
                <button disabled={desk.busy} onClick={() => desk.take(current)}>
                  Load latest
                </button>
              </div>
            )}
            {desk.locked ? (
              <p>
                {room.closed
                  ? "Room closed. History remains available for replay."
                  : "Observer access permits local experiments. Publishing is disabled."}
              </p>
            ) : (
              <>
                <label>
                  Revision note
                  <input
                    placeholder="What changed and why?"
                    maxLength={160}
                    value={desk.note}
                    onChange={(e) => desk.write(e.target.value)}
                  />
                </label>
                <button
                  className="main17"
                  disabled={
                    !desk.draft || desk.stale || desk.busy || !!desk.offline
                  }
                  onClick={() => desk.commit("publish")}
                >
                  <Send />
                  Publish draft
                </button>
              </>
            )}
            <div className="tools17">
              <button onClick={edit}>
                <ArrowUpRight />
                Open studio
              </button>
              <button onClick={() => exportStudy(study)}>
                <Download />
                Save draft
              </button>
            </div>
          </section>
          <Access desk={desk} />
        </div>
      </div>
      <section className="history17">
        <div className="row17">
          <h2>
            <History />
            Revision history
          </h2>
          <button
            onClick={() =>
              download(
                "Relay-v17-history.json",
                "application/json",
                JSON.stringify(room, null, 2),
              )
            }
          >
            <Download />
            History JSON
          </button>
        </div>
        <p>
          Latest 30 revisions. Loading a copy changes only your draft. Display
          names are self-reported.
        </p>
        <ol>
          {room.history.map((row, i) => {
            const prior = room.history[i + 1];
            const diff = prior ? changes(prior.study, row.study) : [];
            return (
              <li key={row.revision}>
                <strong>R{row.revision}</strong>
                <div>
                  <b>{row.alias}</b> · {row.role} · {actionText[row.action]}
                  <p>
                    {new Date(row.at).toLocaleString()} ·{" "}
                    {cities[row.study.cfg.city].name} · {row.study.policy} ·{" "}
                    {tick(row.study.turn)}
                  </p>
                  {diff.length > 0 && <p>{diff.join(" · ")}</p>}
                  {row.note && <blockquote>{row.note}</blockquote>}
                </div>
                <button
                  disabled={desk.busy}
                  aria-label={"Load revision " + row.revision}
                  onClick={() => desk.take(row)}
                >
                  Load copy
                </button>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
