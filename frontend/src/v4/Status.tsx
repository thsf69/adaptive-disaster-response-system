import { audit } from "./integrity";
import type { Run, Settings } from "./model";
import { useState, useEffect, useMemo } from "react";
import { Activity, RefreshCw, HardDrive, Download } from "lucide-react";
import { download } from "./report";
import { practice } from "./roomClient";
import "./status.css";

type Report = {
  runtime: "FastAPI" | "Worker";
  status: "ready" | "unavailable";
  storage: "D1" | "PostgreSQL" | "SQLite";
  version: string;
  requests: number;
  failures: number;
  durationMs: number;
  uptimeSeconds: number;
};
type Sample = { checkedAt: string; elapsedMs: number; report: Report | null };
const version = "19.0";

function validate(data: Report, code: number): Report {
  const {
    runtime,
    storage,
    status,
    version,
    requests,
    failures,
    durationMs,
    uptimeSeconds,
  } = data;
  if (
    !(
      (runtime === "Worker" && storage === "D1") ||
      (runtime === "FastAPI" && ["SQLite", "PostgreSQL"].includes(storage))
    ) ||
    !(
      (code === 200 && status === "ready") ||
      (code === 503 && status === "unavailable")
    ) ||
    typeof version !== "string" ||
    !/^\d+\.\d+$/.test(version) ||
    ![requests, failures, durationMs, uptimeSeconds].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    failures > requests
  )
    throw Error("Unexpected readiness response");
  return {
    runtime,
    storage,
    status,
    version,
    requests,
    failures,
    durationMs,
    uptimeSeconds,
  };
}

export function Status({ run, cfg }: { run: Run; cfg: Settings }) {
  const integrity = useMemo(() => audit(run, cfg), [run, cfg]);
  const issue = integrity.failed[0];
  const [samples, set] = useState<Sample[]>([]);
  const [refresh, trigger] = useState(0);
  const [auto, toggle] = useState(true);
  const [busy, check] = useState(!practice);
  useEffect(() => {
    if (practice) return;
    const controller = new AbortController();
    let next: number | undefined;
    const timeout = window.setTimeout(() => controller.abort(), 7000);
    let closed = false;
    async function read() {
      check(true);
      const start = performance.now();
      let report: Report | null = null;
      try {
        const response = await fetch("/readyz", {
          cache: "no-store",
          signal: controller.signal,
          redirect: "error",
        });
        report = validate(await response.json(), response.status);
      } catch {
        /* Unreachable servers are a separate state from database failures. */
      }
      clearTimeout(timeout);
      if (closed) return;
      const sample = {
        checkedAt: new Date().toISOString(),
        elapsedMs: Math.round(performance.now() - start),
        report,
      };
      set((prev) => [...prev.slice(-19), sample]);
      check(false);
      if (auto) next = window.setTimeout(() => trigger((x) => x + 1), 15000);
    }
    read();
    return () => {
      closed = true;
      controller.abort();
      clearTimeout(timeout);
      clearTimeout(next);
    };
  }, [refresh, auto]);
  const latest = samples.at(-1);
  const data = latest?.report;
  const mismatch = data && data.version !== version;
  const label = practice
    ? "Offline edition"
    : !latest
      ? "Checking service…"
      : !data
        ? "Service unreachable"
        : mismatch
          ? "Version mismatch"
          : data.status === "ready"
            ? "Service ready"
            : "Storage unavailable";
  const tone =
    practice || !latest
      ? "local"
      : data?.status === "ready" && !mismatch
        ? "ok"
        : "warn";
  const archive =
    practice || data?.storage === "D1"
      ? "Browser storage"
      : data?.storage === "SQLite"
        ? "Disabled"
        : data?.storage === "PostgreSQL"
          ? "PostgreSQL"
          : "Unknown";
  const subtitle = practice
    ? "Simulation and Ask Relay run on this device. This edition uses local practice rooms and makes no server checks."
    : !latest
      ? "Checking the current server and its storage."
      : !data
        ? "The readiness check did not return a valid response. Try again when the service is available."
        : mismatch
          ? "Reload the page to request the latest dashboard."
          : data.status !== "ready"
            ? "The server responded, but its storage check failed. Export your local draft before leaving."
            : "The server responded and its storage check passed.";
  return (
    <div className="status19">
      <div className={"state19 " + tone} role="status">
        {practice ? <HardDrive /> : <Activity />}
        <div>
          <strong>{label}</strong>
          <p>{subtitle}</p>
        </div>
      </div>
      <dl>
        <div>
          <dt>Dashboard</dt>
          <dd>Relay {version}</dd>
        </div>
        <div>
          <dt>Server</dt>
          <dd>
            {data
              ? data.runtime + " " + data.version
              : practice
                ? "Local only"
                : "—"}
          </dd>
        </div>
        <div>
          <dt>Team rooms</dt>
          <dd>{practice ? "IndexedDB" : (data?.storage ?? "Unknown")}</dd>
        </div>
        <div>
          <dt>Saved runs</dt>
          <dd>{archive}</dd>
        </div>
      </dl>
      <div className={"audit19 " + (issue ? "warn" : "ok")}>
        <b>
          Studio replay ·{" "}
          {issue ? "Check failed" : integrity.snapshots + " snapshots passed"}
        </b>
        <p>
          {issue
            ? issue.check +
              " failed at T" +
              String(issue.turn).padStart(2, "0") +
              "."
            : "Resident counts, shelter occupancy and road capacity agree across the replay for seed " +
              cfg.seed +
              "."}
        </p>
      </div>
      {!practice && (
        <>
          <div className="checks19">
            <b>Readiness history</b>
            <span>
              {latest
                ? latest.elapsedMs +
                  " ms · " +
                  new Date(latest.checkedAt).toLocaleTimeString()
                : "Waiting…"}
            </span>
          </div>
          <div className="strip19" aria-label="Last 20 checks">
            {Array.from({ length: 20 }, (_, i) => {
              const s = samples[i];
              const state = !s
                ? ""
                : s.report?.status === "ready" && s.report.version === version
                  ? "Ready"
                  : "Check failed";
              return (
                <span
                  key={i}
                  className={!s ? "" : state === "Ready" ? "passed" : "failed"}
                  title={
                    s
                      ? state +
                        " · " +
                        s.checkedAt +
                        " · " +
                        s.elapsedMs +
                        " ms"
                      : undefined
                  }
                />
              );
            })}
          </div>
          <p>
            {
              samples.filter(
                (s) =>
                  s.report?.status === "ready" && s.report.version === version,
              ).length
            }{" "}
            of {samples.length} checks passed since opening this panel.
          </p>
          {data && (
            <>
              <dl>
                <div>
                  <dt>Requests</dt>
                  <dd>{data.requests.toLocaleString()}</dd>
                </div>
                <div>
                  <dt>Server errors</dt>
                  <dd>{data.failures.toLocaleString()}</dd>
                </div>
                <div>
                  <dt>Mean request time</dt>
                  <dd>
                    {data.requests
                      ? (data.durationMs / data.requests).toFixed(1) + " ms"
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>Instance age</dt>
                  <dd>
                    {Math.floor(data.uptimeSeconds / 60)}m{" "}
                    {data.uptimeSeconds % 60}s
                  </dd>
                </div>
              </dl>
              <p>
                Counters cover one{" "}
                {data.runtime === "Worker"
                  ? "Worker instance"
                  : "server process"}{" "}
                and reset on restart. Health checks are excluded.
              </p>
            </>
          )}
          <div className="buttons19">
            <label>
              <input
                type="checkbox"
                checked={auto}
                onChange={(e) => toggle(e.target.checked)}
              />{" "}
              Every 15s
            </label>
            <button disabled={busy} onClick={() => trigger((x) => x + 1)}>
              <RefreshCw />
              {busy ? "Checking…" : "Check now"}
            </button>
            <button
              disabled={!latest}
              onClick={() =>
                download(
                  "Relay-v19-status.json",
                  "application/json",
                  JSON.stringify({ version, integrity, samples }, null, 2),
                )
              }
            >
              <Download />
              Status JSON
            </button>
          </div>
        </>
      )}
    </div>
  );
}
