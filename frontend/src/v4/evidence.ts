import {
  type Frame,
  type Settings,
  type Policy,
  type Plan,
  type Run,
  sites,
  turns,
  policies,
  simulate,
} from "./model.ts";
import { type Query, type Metric } from "./questions.ts";
import { explanation, optionsAt } from "./decision.ts";
import { siteName, street } from "./planning.ts";
import { outcome, paired, type Row } from "./analysis.ts";

export type Citation = {
  policy: Policy;
  turn: number;
  title: string;
  detail: string;
  resident?: number;
  node?: number;
};
export const time = (t: number) => "T" + String(t).padStart(2, "0");
const n = (v: number) => v.toLocaleString("en-US");
const total = (a: number[]) => a.reduce((x, y) => x + y, 0);
const peak = (a: number[]) => a.indexOf(Math.max(...a));
export const metricNames = {
  sheltered: "sheltered residents",
  slowSheltered: "slower residents sheltered",
  queueTurns: "queue person-turns",
  exposure: "exposure person-turns",
};
export const higher = (k: Metric) => k === "sheltered" || k === "slowSheltered";
export function point(f: Frame) {
  return {
    turn: f.t,
    sheltered: f.sheltered,
    outside: f.positions.length - f.sheltered,
    slowSheltered: f.slowSafe,
    exposure: f.exposure,
    queueTurns: f.waits,
    atRisk: f.atRisk,
    closed: f.roads.filter((r) => !!r.reason).length,
    stranded: total(f.stranded),
    roadQueue: f.t === turns ? null : f.roadQueue,
    intakeQueue: f.t === turns ? null : f.intakeQueue,
    queued: f.t === turns ? null : f.queued,
    unpowered: f.services?.sectors.filter((s) => !s.powered).length ?? null,
    bedsUsed: f.used,
    byBus: f.busSafe,
    byAir: f.rescued,
    byAmbulance: f.assisted,
  };
}
export type Point = ReturnType<typeof point>;
export type Line = { policy: Policy; points: Point[] };
export type Answer = {
  query: Query;
  title: string;
  body: string;
  turn: number;
  citations: Citation[];
  lines: Line[];
  graph: Metric | "atRisk" | "queued" | "unpowered" | "closed" | "stranded";
};
function delta(a: number, b: number, metric: Metric) {
  if (Math.abs(a - b) === 1)
    return (
      "1 " +
      (a > b ? "more " : "fewer ") +
      metricNames[metric]
        .replace("residents", "resident")
        .replace("person-turns", "person-turn")
    );
  return (
    (a === b
      ? "the same number of"
      : n(Math.abs(a - b)) + (a > b ? " more" : " fewer")) +
    " " +
    metricNames[metric]
  );
}
const policiesFor = (q: Query) =>
  q.topic === "rank"
    ? policies
    : q.topic === "compare"
      ? [q.primary, q.reference]
      : [q.primary];

export function explain(
  q: Query,
  cfg: Settings,
  get: (p: Policy) => Run,
): Answer {
  const p = q.primary,
    metric = q.metric;
  const runs = new Map(policiesFor(q).map((policy) => [policy, get(policy)]));
  const run = runs.get(p)!,
    fs = run.frames;
  const lines = Array.from(runs, ([policy, run]) => ({
    policy,
    points: run.frames.map(point),
  }));
  const t = q.turn ?? turns,
    f = fs[t],
    a = point(f);
  const citations: Citation[] = [];
  function cite(
    turn: number,
    title: string,
    detail: string,
    extra: Partial<Citation> = {},
  ) {
    citations.push({ turn, title, detail, policy: p, ...extra });
  }
  function result(
    title: string,
    body: string,
    turn = t,
    graph: Answer["graph"] = "sheltered",
  ): Answer {
    return { title, body, turn, graph, citations, query: q, lines };
  }
  if (q.topic === "compare") {
    const b = q.reference,
      other = runs.get(b)!.frames;
    const second = point(other[t]);
    const swings = fs.slice(0, t + 1).map((row, i) => {
      const value = (j: number) =>
        point(fs[j])[metric] - point(other[j])[metric];
      return i ? value(row.t) - value(row.t - 1) : 0;
    });
    const k = peak(swings.map(Math.abs));
    const aside: Metric = metric === "sheltered" ? "exposure" : "sheltered";
    const same = !swings[k];
    const extra = same
      ? "Both trajectories match on this measure through " + time(t) + "."
      : "The largest single-turn change in the gap was " +
        n(Math.abs(swings[k])) +
        " between " +
        time(k - 1) +
        " and " +
        time(k) +
        ".";
    for (const policy of [p, b]) {
      const frames = runs.get(policy)!.frames;
      const measure = (i: number) => point(frames[i])[metric];
      cite(
        same ? t : k,
        policy,
        same
          ? n(measure(t)) + " " + metricNames[metric]
          : n(measure(k) - measure(k - 1)) +
              " added in this step · " +
              n(measure(k)) +
              " cumulative " +
              metricNames[metric],
        { policy },
      );
    }
    if (metric === "sheltered") {
      const breakdown = f.used.map((used, i) => used - other[t].used[i]);
      cite(
        t,
        "Admission gap by site",
        breakdown
          .map(
            (value, i) => "ABCD"[i] + " " + (value > 0 ? "+" : "") + n(value),
          )
          .join(" · ") +
          " · " +
          p +
          " minus " +
          b,
      );
    }
    const headline =
      metric === "sheltered"
        ? a.sheltered === second.sheltered
          ? p + " and " + b + " tied on shelter admissions"
          : p +
            " sheltered " +
            n(Math.abs(a.sheltered - second.sheltered)) +
            (a.sheltered > second.sheltered ? " more" : " fewer") +
            " resident" +
            (Math.abs(a.sheltered - second.sheltered) === 1 ? "" : "s") +
            " than " +
            b
        : a[metric] === second[metric]
          ? p + " and " + b + " tied on " + metricNames[metric]
          : p +
            " recorded " +
            delta(a[metric], second[metric], metric) +
            " than " +
            b;
    return result(
      headline,
      "By " +
        time(t) +
        ", " +
        p +
        " recorded " +
        n(a[metric]) +
        " and " +
        b +
        " recorded " +
        n(second[metric]) +
        ". " +
        p +
        " also recorded " +
        delta(a[aside], second[aside], aside) +
        ". " +
        extra,
      same ? t : k,
      metric,
    );
  }
  if (q.topic === "rank") {
    const ranked = lines
      .map((line) => ({ policy: line.policy, value: line.points[t][metric] }))
      .sort((a, b) => (higher(metric) ? -1 : 1) * (a.value - b.value));
    const top = ranked.filter((r) => r.value === ranked[0].value);
    for (const r of ranked)
      cite(t, r.policy, n(r.value) + " " + metricNames[metric], {
        policy: r.policy,
      });
    return result(
      top.length === 1
        ? top[0].policy + " leads at " + time(t)
        : top.length + " policies tie at " + time(t),
      top.map((x) => x.policy).join(", ") +
        " reached " +
        n(top[0].value) +
        " " +
        metricNames[metric] +
        ". " +
        (higher(metric) ? "Higher" : "Lower") +
        " is better on this measure. The spread across all five policies was " +
        n(Math.abs(ranked[0].value - ranked[4].value)) +
        ".",
      t,
      metric,
    );
  }
  if (q.topic === "roads") {
    const closed = fs.map((row) => row.roads.filter((r) => r.reason));
    const k = q.turn ?? peak(closed.map((list) => list.length)),
      all = closed[k];
    const reasons = Array.from(new Set(all.map((r) => r.reason)));
    for (const reason of reasons) {
      const roads = all.filter((r) => r.reason === reason);
      cite(
        k,
        reason + " · " + roads.length,
        roads
          .slice(0, 4)
          .map((r) => street(r.id))
          .join(", ") +
          (roads.length > 4 ? " and " + (roads.length - 4) + " more" : ""),
        { node: fs[k].grid.pairs[fs[k].roads.indexOf(roads[0])][0] },
      );
    }
    if (!all.length)
      cite(
        k,
        "Street network",
        "All " + fs[k].roads.length + " links were open.",
      );
    return result(
      n(all.length) + " roads closed at " + time(k),
      (q.turn === undefined
        ? "This was the highest closure count in the replay. "
        : "") +
        "The network contains " +
        n(fs[k].roads.length) +
        " links. Each closure is counted under its recorded reason.",
      k,
      "closed",
    );
  }
  if (q.topic === "stranded") {
    const k = q.turn ?? peak(fs.map((row) => total(row.stranded))),
      counts = fs[k].stranded;
    const node = peak(counts),
      count = total(counts);
    cite(
      k,
      "Access check",
      n(count) + " on the ground without a path to an active shelter.",
    );
    if (count)
      cite(k, "Junction J" + (node + 1), n(counts[node]) + " cut off here.", {
        node,
      });
    return result(
      n(count) + " cut off at " + time(k),
      (q.turn === undefined ? "This was the maximum in the replay. " : "") +
        "This counts people on the ground without a road path to an active shelter. Bed shortages and onboard passengers are excluded.",
      k,
      "stranded",
    );
  }
  if (q.topic === "queues") {
    const k = q.turn ?? peak(fs.slice(0, turns).map((x) => x.queued)),
      row = fs[k];
    if (k === turns) {
      cite(
        t,
        "Total waiting",
        n(row.waits) + " queue person-turns over 30 moves.",
      );
      return result(
        "T30 is the final snapshot",
        "There is no outgoing queue at T30. Choose T00–T29 to inspect waiting for a move.",
        t,
        "queueTurns",
      );
    }
    const waiting = row.counts.map(() => 0);
    for (let id = 0; id < row.outcome.length; id++)
      if (row.outcome[id] === 6) waiting[row.positions[id]]++;
    const node = peak(waiting);
    cite(
      k,
      "Waiting for road space",
      n(row.roadQueue) +
        " walkers" +
        (row.roadQueue ? " · " + n(waiting[node]) + " at J" + (node + 1) : ""),
      row.roadQueue ? { node } : {},
    );
    cite(
      k,
      "Waiting for intake",
      n(row.intakeQueue) + " residents waiting to enter shelters.",
    );
    const where = row.roadQueue
      ? "The largest group waiting for road space was at J" +
        (node + 1) +
        " with " +
        n(waiting[node]) +
        " walkers."
      : "No walkers were waiting for road space.";
    return result(
      (q.turn === undefined ? "Peak queue" : "Queue") +
        " at " +
        time(k) +
        " · " +
        n(row.queued) +
        " residents",
      n(row.roadQueue) +
        " waited for road space and " +
        n(row.intakeQueue) +
        " waited for intake. " +
        where +
        " The next snapshot adds " +
        n(fs[k + 1].waits - row.waits) +
        " queue person-turns.",
      k,
      "queued",
    );
  }
  if (q.topic === "risk") {
    const k = q.turn ?? peak(fs.map((x) => x.atRisk)),
      row = fs[k];
    const exposed = row.counts.map((count, i) =>
      row.risk[i] >= 0.5 ? count : 0,
    );
    const node = peak(exposed);
    cite(
      k,
      "At-risk residents",
      n(row.atRisk) + " outside at junctions with risk ≥ 0.50.",
    );
    if (row.atRisk)
      cite(
        k,
        "Junction J" + (node + 1),
        n(exposed[node]) +
          " at risk · modeled intensity " +
          row.risk[node].toFixed(3),
        { node },
      );
    return result(
      n(row.atRisk) + " at risk at " + time(k),
      (q.turn === undefined
        ? "This was the highest count across the 31 snapshots. "
        : "") +
        (row.atRisk
          ? "J" + (node + 1) + " had the largest exposed group. "
          : "") +
        "Cumulative exposure through " +
        time(k) +
        " was " +
        n(row.exposure) +
        " person-turns. It sums prior turns, so one resident may count more than once.",
      k,
      "atRisk",
    );
  }
  if (q.topic === "beds") {
    const full = f.used.filter((v) => v === cfg.beds).length;
    for (const [i, used] of f.used.entries()) {
      const halted = f.risk[sites[i]] >= 0.84 || (cfg.outage === i && t >= 5);
      cite(
        t,
        siteName(i),
        n(used) +
          " of " +
          n(cfg.beds) +
          " beds occupied · " +
          (halted
            ? "intake halted"
            : t === turns
              ? "final occupancy"
              : n(f.allowance[i]) + " intake limit"),
        { node: sites[i] },
      );
    }
    return result(
      n(total(f.used)) + " of " + n(cfg.beds * sites.length) + " beds occupied",
      full +
        " of four sites were full at " +
        time(t) +
        ". " +
        n(cfg.beds * sites.length - f.sheltered) +
        " beds were unoccupied. Closures, walking time and intake limits can keep unoccupied beds out of reach.",
    );
  }
  if (q.topic === "rescue") {
    const vehicles = f.assisted + f.busSafe + f.rescued;
    cite(
      t,
      "Vehicle admissions",
      n(f.busSafe) +
        " by bus · " +
        n(f.assisted) +
        " by ambulance · " +
        n(f.rescued) +
        " by helicopter.",
    );
    cite(t, "Other admissions", n(f.sheltered - vehicles) + " on foot.");
    return result(
      n(vehicles) + " admitted by vehicle",
      "By " +
        time(t) +
        ", buses delivered " +
        n(f.busSafe) +
        ", ambulances " +
        n(f.assisted) +
        " and helicopters " +
        n(f.rescued) +
        ". Passengers still in transit count as outside.",
    );
  }
  if (q.topic === "power") {
    if (!f.services) {
      cite(t, "Service model", "Linked infrastructure is disabled.");
      return result(
        "No power records",
        "Select a city with linked infrastructure in Settings to analyze outages.",
      );
    }
    const k =
      q.turn ?? peak(fs.slice(0, turns).map((row) => point(row).unpowered!));
    const sectors = fs[k].services!.sectors;
    for (const [i, s] of sectors.entries())
      cite(
        k,
        "Sector " + "ABCD"[i],
        s.battery
          ? "Shared battery"
          : s.generator
            ? "Fixed generator"
            : s.powered
              ? "Grid online"
              : "Offline · " + s.cause,
        { node: s.node },
      );
    const lost = sectors.filter((s) => !s.powered).length;
    return result(
      lost + " of four sectors offline at " + time(k),
      (q.turn === undefined
        ? "This was the largest simultaneous outage during movement. "
        : "") +
        "The replay recorded " +
        n(total(fs.slice(0, k).map((row) => point(row).unpowered!))) +
        " unpowered sector-turns before " +
        time(k) +
        ".",
      k,
      "unpowered",
    );
  }
  if (q.topic === "resident") {
    const id = q.id!,
      person = run.people[id];
    const first = fs.find((row) => row.goals[id] >= 0 || row.riding[id] >= 0);
    const k = q.turn ?? first?.t ?? turns,
      row = fs[k],
      pos = row.positions[id];
    const vehicle = row.responders[row.riding[id]],
      goal = row.goals[id];
    const paths = optionsAt(row, id);
    const status =
      pos < 0
        ? "Sheltered at " + siteName(sites.indexOf(person.node))
        : k === turns
          ? "Still outside"
          : vehicle
            ? "Aboard " + vehicle.role + " " + vehicle.number
            : [
                "Preparing or resting",
                "Paused under pressure",
                "No bed for this group",
                "No open route to an active shelter",
                "Moving or entering",
                "Waiting at intake",
                "Waiting for road space",
              ][row.outcome[id]];
    const exposure = fs
      .slice(0, k)
      .filter(
        (r) => r.positions[id] >= 0 && r.risk[r.positions[id]] >= 0.5,
      ).length;
    cite(
      k,
      "Resident #" + (id + 1),
      status + " · " + exposure + " prior turns at risk.",
      { resident: id },
    );
    if (paths.length)
      cite(
        k,
        "Route scores",
        paths.map((x) => siteName(x.s) + " " + x.cost.toFixed(2)).join(" · "),
        { resident: id },
      );
    const end =
      person.arrived < 0
        ? "Outside at T30."
        : "Admitted at " + time(person.arrived) + ".";
    return result(
      "Resident #" + (id + 1) + " · " + time(k),
      status +
        (pos >= 0 ? " at J" + (pos + 1) : "") +
        (goal >= 0 ? " toward " + siteName(goal) : "") +
        ". " +
        (paths.length ? explanation(row, id) + " " : "") +
        end,
      k,
    );
  }
  const admitted = f.sheltered - (fs[t - 1]?.sheltered ?? 0);
  const percent = ((100 * f.sheltered) / cfg.population).toFixed(1);
  cite(
    t,
    "Population check",
    n(f.sheltered) +
      " sheltered + " +
      n(total(f.counts)) +
      " outside = " +
      n(cfg.population),
  );
  cite(
    t,
    "Slower residents",
    n(f.slowSafe) +
      " sheltered · " +
      n(run.people.filter((r) => r.slow).length) +
      " in the starting population.",
  );
  return result(
    percent + "% sheltered at " + time(t),
    n(f.sheltered) +
      " of " +
      n(cfg.population) +
      " residents had entered shelters and " +
      n(a.outside) +
      " remained outside. " +
      (t ? n(admitted) + " entered during the preceding turn. " : "") +
      n(f.atRisk) +
      " were at risk.",
  );
}

export type Replication = {
  kind: "replicate";
  cfg: Settings;
  plan: Plan;
  primary: Policy;
  reference: Policy;
};
export function* replicate(job: Replication) {
  for (let i = 0; i < 5; i++) {
    const seed = job.cfg.seed + i;
    for (const p of [job.primary, job.reference])
      yield outcome(
        simulate({ ...job.cfg, seed }, p, undefined, job.plan),
        p,
        seed,
      );
  }
}
export function checkPairs(rows: Row[], job: Replication, metric: Metric) {
  const { primary, reference } = job;
  const expected = Array.from({ length: 5 }, (_, i) => job.cfg.seed + i);
  if (
    primary === reference ||
    rows.length !== 10 ||
    [primary, reference].some((p) =>
      expected.some(
        (seed) =>
          rows.filter((row) => row.seed === seed && row.policy === p).length !==
          1,
      ),
    )
  )
    throw Error("Incomplete matched trials");
  return paired(rows, primary, reference, metric);
}
