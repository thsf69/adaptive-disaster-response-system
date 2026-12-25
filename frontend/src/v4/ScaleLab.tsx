import { useState, useEffect } from "react";
import {
  ChartNoAxesCombined,
  Download,
  Play,
  Pause,
  Users,
  Scan,
  Layers,
  Timer,
  Square,
  CheckCircle2,
} from "lucide-react";
import ScaleWorker from "./scale.worker?worker&inline";
import {
  capacities,
  dimensions,
  measure,
  scaleCsv,
  scaleTurns,
  sizes,
  type ScaleInput,
  type ScaleMessage,
  type Capacity,
  type Trial,
} from "./scale";
import { sites, turns, type Run } from "./model";
import { Waterfront } from "./Waterfront";
import { strideFor } from "./motion";
import { num } from "./Panels";
import { tick } from "./command";
import { residentPath, siteName } from "./planning";
import { download } from "./report";

type Props = Pick<ScaleInput, "cfg" | "plan" | "policy"> & { run: Run };
type Result = { input: ScaleInput; run: Run; trial: Trial };
const duration = 800;
const pct = (n: number, total: number) => ((n * 100) / total).toFixed(1) + "%";
const seconds = (ms: number) => (ms / 1000).toFixed(2) + " s";

// Terminating a worker interrupts the current turn. The local fallback yields
// between turns and times only computation, excluding waits for the event loop.
function launch(input: ScaleInput, receive: (msg: ScaleMessage) => void) {
  let worker: Worker | undefined,
    timer: number | undefined,
    closed = false;
  function close() {
    closed = true;
    worker?.terminate();
    window.clearTimeout(timer);
  }
  function accept(msg: ScaleMessage) {
    if (closed) return;
    if (msg.kind !== "progress") close();
    receive(msg);
  }
  function local() {
    if (closed || timer !== undefined) return;
    worker?.terminate();
    const seq = scaleTurns(input);
    let elapsed = 0;
    function next() {
      if (closed) return;
      try {
        const start = performance.now();
        const step = seq.next();
        elapsed += performance.now() - start;
        if (step.done) accept({ kind: "done", run: step.value, elapsed });
        else {
          accept({ kind: "progress", turn: step.value });
          timer = window.setTimeout(next, 0);
        }
      } catch (error) {
        accept({
          kind: "error",
          message:
            error instanceof Error ? error.message : "Simulation failed.",
        });
      }
    }
    timer = window.setTimeout(next, 0);
  }
  try {
    worker = new ScaleWorker();
    worker.onmessage = ({ data }: MessageEvent<ScaleMessage>) => accept(data);
    worker.onerror = (e) => {
      e.preventDefault();
      local();
    };
    worker.onmessageerror = local;
    worker.postMessage(input);
  } catch {
    local();
  }
  return close;
}

export function ScaleLab({ cfg, policy, plan, run }: Props) {
  const [population, setPop] = useState(100000);
  const [capacity, setMode] = useState<Capacity>("Scaled capacity");
  const [job, submit] = useState<ScaleInput | null>(null);
  const [progress, mark] = useState(0);
  const [error, fail] = useState("");
  const [result, store] = useState<Result | null>(null);
  const [history, log] = useState<Trial[]>([]);
  const [t, seek] = useState(4);
  const [playing, play] = useState(false);
  const [heat, shade] = useState(false);
  const [top, flat] = useState(false);
  const [node, pick] = useState(-1);
  const [trace, traceId] = useState("");
  const { settings, roadFactor } = dimensions({ cfg, population, capacity });
  const beds = settings.beds * sites.length;
  const current = result?.run ?? run;
  const f = current.frames[t];
  const size = current.people.length;
  const busiest = f.counts.indexOf(Math.max(...f.counts));
  const focus = node < 0 ? busiest : node;
  const id = Number(trace) - 1;
  const resident = Number.isInteger(id) && id >= 0 && id < size ? id : -1;
  const travel = resident >= 0 ? residentPath(current, resident) : null;
  const person = current.people[resident];
  const trial = result?.trial;
  const compare =
    trial &&
    history
      .slice(1)
      .find(
        (row) => row.population === size && row.capacity !== trial.capacity,
      );
  const delta = trial && compare ? trial.sheltered - compare.sheltered : 0;
  function start() {
    play(false);
    fail("");
    mark(0);
    submit({ cfg, policy, plan, population, capacity });
  }
  useEffect(() => {
    if (!job) return;
    return launch(job, (msg) => {
      if (msg.kind === "progress") {
        mark(msg.turn);
        return;
      }
      submit(null);
      if (msg.kind === "error") {
        fail(msg.message);
        return;
      }
      const trial = measure(job, msg.run, msg.elapsed);
      store({ input: job, run: msg.run, trial });
      log((old) => [trial, ...old].slice(0, 6));
      play(false);
      seek(4);
      pick(-1);
      traceId("");
    });
  }, [job]);
  useEffect(() => {
    if (!playing) return;
    if (t === turns) {
      play(false);
      return;
    }
    const timer = window.setTimeout(() => seek(t + 1), duration);
    return () => window.clearTimeout(timer);
  }, [playing, t]);
  function jump(n: number) {
    play(false);
    seek(n);
  }
  return (
    <div className="scale16">
      <section className="setup16">
        <div className="config16">
          <label>
            Residents
            <select
              aria-label="Scale population"
              value={population}
              disabled={!!job}
              onChange={(e) => setPop(+e.target.value)}
            >
              {sizes.map((n) => (
                <option key={n} value={n}>
                  {num(n)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Capacity model
            <select
              aria-label="Capacity model"
              disabled={!!job}
              value={capacity}
              onChange={(e) => setMode(e.target.value as Capacity)}
            >
              {capacities.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <div className="supply16">
            <span>
              Total beds<b>{num(beds)}</b>
            </span>
            <span>
              Intake / site<b>{num(settings.intake)}</b>
            </span>
            <span>
              Road slots<b>{roadFactor}×</b>
            </span>
          </div>
          {job ? (
            <button onClick={() => submit(null)}>
              <Square />
              Cancel run
            </button>
          ) : (
            <button className="launch16" onClick={start}>
              <Play />
              Run simulation
            </button>
          )}
        </div>
        <div className="note16" role="status">
          {job ? (
            <>
              <progress value={progress} max={turns} />{" "}
              {progress === turns
                ? "Preparing replay"
                : "Simulating " +
                  num(population) +
                  " residents · " +
                  progress +
                  " / " +
                  turns +
                  " turns"}
            </>
          ) : (
            error || (
              <>
                {capacity === "Scaled capacity"
                  ? "Road slots, beds and intake scale with population from the 10K reference."
                  : capacity === "10K reference"
                    ? "Road slots stay at 1× with 2,800 beds and 160 admissions per site per turn."
                    : "Uses the current city's roads, beds and intake."}{" "}
                Same 96 junctions, fleet and orders.{" "}
                {beds < population && (
                  <strong>
                    Bed shortfall of {num(population - beds)} before outages.
                  </strong>
                )}
              </>
            )
          )}
        </div>
      </section>
      <div className="workspace16">
        <section className="replay16">
          <div className="bar16">
            <h2>
              {trial ? "Scale replay" : "City preview"}{" "}
              <small>
                {num(size)} residents{trial ? " · " + trial.capacity : ""}
              </small>
            </h2>
            <div>
              <button aria-pressed={heat} onClick={() => shade(!heat)}>
                <Layers />
                Density
              </button>
              <button aria-pressed={top} onClick={() => flat(!top)}>
                <Scan />
                Top view
              </button>
            </div>
          </div>
          <div className="stage">
            <Waterfront
              run={current}
              t={t}
              plan={plan}
              off={cfg.outage}
              wind={cfg.wind}
              top={top}
              layer={true}
              forecast={0}
              angle={15}
              reset={0}
              heat={heat}
              night={0}
              zoom={1}
              focus={resident >= 0 ? -1 : node}
              select={pick}
              inspect={pick}
              track={-1}
              mode={resident >= 0 ? "Districts" : "City"}
              alternative={-1}
              resident={resident}
              edge={-1}
              areas={[]}
              pickRoad={() => {}}
              pickArea={() => traceId("")}
              playing={playing}
              duration={duration}
              cameraMode="Map"
            />
          </div>
          <div className="timeline16">
            <button
              aria-label={playing ? "Pause scale replay" : "Play scale replay"}
              onClick={() => {
                if (t === turns) seek(0);
                play(!playing);
              }}
            >
              {playing ? <Pause /> : <Play />}
            </button>
            <b>{tick(t)}</b>
            <input
              type="range"
              aria-label="Scale replay turn"
              value={t}
              min={0}
              max={turns}
              onChange={(e) => jump(+e.target.value)}
            />
            <button onClick={() => jump(turns)}>T30</button>
          </div>
          <div className="detail16">
            <span>
              {strideFor(size) === 1
                ? "All walker IDs shown"
                : "Walker markers sample 1 in " + strideFor(size) + " IDs"}{" "}
              · All residents counted
            </span>
            <span>
              {node < 0 ? "Busiest" : "Selected"} J{focus + 1} ·{" "}
              <b>{num(f.counts[focus])}</b> outside{" "}
              {node >= 0 && <button onClick={() => pick(-1)}>Clear</button>}
            </span>
          </div>
        </section>
        <section className="metrics16">
          <div className="key16">
            <span>
              <Users />
              {tick(t)} · Sheltered
            </span>
            <strong>{pct(f.sheltered, size)}</strong>
          </div>
          <div className="amount16">
            {num(f.sheltered)} <small>/ {num(size)}</small>
          </div>
          <div className="plot16" aria-label="Sheltered share by turn">
            {current.frames.map((row) => (
              <button
                key={row.t}
                aria-label={"Show " + tick(row.t)}
                aria-pressed={row.t === t}
                onClick={() => jump(row.t)}
                title={tick(row.t) + " · " + num(row.sheltered) + " sheltered"}
              >
                <i style={{ height: pct(row.sheltered, size) }} />
              </button>
            ))}
          </div>
          <div className="bounds16">
            <span>T00</span>
            <span>T15</span>
            <span>T30</span>
          </div>
          <div className="counts16">
            {[
              ["Outside", num(size - f.sheltered)],
              ["At risk", num(f.atRisk)],
              ["In queues", t === turns ? "—" : num(f.queued)],
              ["No bed reservation", t === turns ? "—" : num(f.noBed)],
            ].map(([title, value]) => (
              <div key={title}>
                {title}
                <b>{value}</b>
              </div>
            ))}
          </div>
          <div className="trace16">
            <label>
              Trace resident
              <input
                type="number"
                aria-label="Trace resident"
                placeholder={"1 – " + num(size)}
                min={1}
                max={size}
                value={trace}
                onChange={(e) => traceId(e.target.value)}
              />
            </label>
            <p>
              {travel && person ? (
                <>
                  J{person.home + 1} →{" "}
                  {travel.site < 0
                    ? "outside at T30"
                    : siteName(travel.site) +
                      " at " +
                      tick(person.arrived)}{" "}
                  · {travel.moves} moves · {travel.exposure} turns at risk
                </>
              ) : trace ? (
                "Choose an ID from 1 to " + num(size) + "."
              ) : (
                "Enter any ID to see the full path. Select a junction on the map to inspect its population."
              )}
            </p>
          </div>
          <div className="finish16">
            {trial ? (
              <>
                <span>
                  <CheckCircle2 />
                  {turns + 1} frames checked
                </span>
                <b>{num(trial.sheltered)} sheltered by T30</b>
                <p>
                  <Timer />
                  {seconds(trial.elapsed)} model time ·{" "}
                  {(trial.bytes / 1e6).toFixed(2)} MB of traces
                </p>
                {compare && (
                  <p>
                    {delta > 0 ? "+" : ""}
                    {num(delta)} sheltered vs {compare.capacity} at the same
                    population.
                  </p>
                )}
              </>
            ) : (
              <>
                <span>
                  <ChartNoAxesCombined />
                  Ready to simulate
                </span>
                <p>
                  Run a larger population to replace this preview. Change
                  capacity and run again to compare results.
                </p>
              </>
            )}
          </div>
        </section>
      </div>
      {result && (
        <section className="history16">
          <div className="bar16">
            <h2>
              Trial comparison{" "}
              <small>
                Seed {cfg.seed} · {policy} · Latest six
              </small>
            </h2>
            <button
              onClick={() =>
                download(
                  "Relay-v17-scale.csv",
                  "text/csv",
                  scaleCsv(result.input, result.run, result.trial),
                )
              }
            >
              <Download />
              Replay CSV
            </button>
          </div>
          <div className="scroll16">
            <table>
              <thead>
                <tr>
                  {[
                    "Residents",
                    "Capacity",
                    "Total beds",
                    "Sheltered at T30",
                    "Outside",
                    "Turns at risk",
                    "Queue turns",
                    "Model time",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.map((row, i) => (
                  <tr key={i}>
                    <td>{num(row.population)}</td>
                    <td>{row.capacity}</td>
                    <td>{num(row.beds)}</td>
                    <td>
                      {num(row.sheltered)} ·{" "}
                      {pct(row.sheltered, row.population)}
                    </td>
                    <td>{num(row.outside)}</td>
                    <td>{num(row.exposure)}</td>
                    <td>{num(row.queueTurns)}</td>
                    <td>{seconds(row.elapsed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Counts include every resident. Turns at risk and in queues are
            summed across residents. Replay CSV exports the latest completed
            run. Leaving Scale or changing the city, plan or policy clears these
            trials.
          </p>
        </section>
      )}
    </div>
  );
}
