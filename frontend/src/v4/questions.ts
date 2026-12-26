import { policies, turns, type Policy } from "./model.ts";

// Small, inspectable training set. Each example labels a question type,
// never a numeric answer. Word and character features handle paraphrases.
const examples = {
  roads: [
    "which roads closed",
    "street closures",
    "which road was blocked",
    "which bridges were shut",
    "blocked streets",
    "when were roads closed",
    "most road closures",
  ],
  stranded: [
    "how many people were stranded",
    "who was cut off",
    "where are people stranded",
    "which junctions were isolated",
    "who got stuck",
    "how many had no route",
    "stranded population",
    "people cut off by road closures",
  ],
  compare: [
    "compare routes",
    "which strategy performed better",
    "why did they differ",
    "how did these policies compare",
    "difference in outcomes",
    "compare routing methods",
    "why did one shelter more people",
    "compare waiting times",
    "compare exposure",
  ],
  rank: [
    "rank all policies",
    "which policy sheltered the most residents",
    "best routing strategy",
    "which route has lowest exposure",
    "least waiting time",
    "most slower walkers sheltered",
    "which plan has the shortest queues",
    "which policy is safest",
    "who wins",
  ],
  queues: [
    "where were the longest queues",
    "when did queues peak",
    "queue breakdown",
    "where are the bottlenecks",
    "traffic congestion",
    "road delays",
    "how many people waited",
    "crowded junctions",
    "intake queue",
    "street congestion",
    "which roads were jammed",
  ],
  risk: [
    "peak danger",
    "who was at risk",
    "show exposure",
    "hazard hotspots",
    "when was risk highest",
    "how many residents were exposed",
    "turns at risk",
    "exposure over time",
    "dangerous junctions",
  ],
  beds: [
    "which shelter filled up",
    "beds available",
    "capacity by shelter",
    "where are spare beds",
    "occupancy",
    "break down shelter admissions",
    "show intake limits",
    "how full were the sites",
    "how full are shelters",
    "shelter occupancy",
    "are the shelters full",
    "which site took the most people",
  ],
  rescue: [
    "how many were rescued",
    "ambulance admissions",
    "helicopters air rescue",
    "buses and vehicles",
    "assisted evacuations",
    "where was the fleet",
    "how many people arrived by bus",
    "airlifted residents",
    "transport totals",
  ],
  power: [
    "power cuts",
    "when did the grid fail",
    "electricity outages",
    "which sectors lost power",
    "battery and generator use",
    "backup power",
    "blackout",
    "power failures",
    "unpowered sectors",
  ],
  overview: [
    "how many people are in shelters",
    "how many got in",
    "how many people arrived",
    "how many got to shelters",
    "residents sheltered",
    "how many people reached shelters",
    "how did the policy do",
    "summarize this run",
    "how many residents were evacuated",
    "how many people reached safety",
    "sheltered population",
    "how many are still outside",
    "why are people still outside",
    "what happened",
    "how did evacuation go",
    "give me an overview",
    "evacuation results",
    "evacuation progress",
    "what percentage evacuated",
  ],
};
type Learned = keyof typeof examples;
export type Topic = Learned | "resident";
export type Metric = "sheltered" | "exposure" | "queueTurns" | "slowSheltered";
export type Query = {
  question: string;
  topic: Topic;
  primary: Policy;
  reference: Policy;
  turn?: number;
  id?: number;
  metric: Metric;
};
export type Interpretation = Query | { error: string };
const stop = new Set(
  "i my it a an the our is are of at do did and to how was were many me can you this that for in by please show tell give run on about with what which when where why who has had would there".split(
    " ",
  ),
);
const tokens = (line: string) =>
  line
    .toLowerCase()
    .match(/[a-z]+/g)
    ?.filter((w) => w.length > 1 && !stop.has(w)) ?? [];
function features(words: string[]) {
  const map = new Map<string, number>();
  for (const w of words) {
    map.set(w, 2);
    const marked = "^" + w + "$";
    for (let i = 0; i < marked.length - 2; i++)
      map.set(":" + marked.slice(i, i + 3), 0.55);
  }
  return map;
}
const corpus = Object.entries(examples).flatMap(([label, lines]) =>
  lines.map((line) => ({
    label: label as Learned,
    vector: features(tokens(line)),
  })),
);
const frequency = new Map<string, number>();
for (const row of corpus)
  for (const k of row.vector.keys())
    frequency.set(k, (frequency.get(k) ?? 0) + 1);
function normalize(v: Map<string, number>) {
  let total = 0;
  for (const [k, value] of v) {
    const weight =
      value *
      (1 + Math.log((1 + corpus.length) / (1 + (frequency.get(k) ?? 0))));
    total += weight * weight;
    v.set(k, weight);
  }
  for (const [k, value] of v) v.set(k, value / Math.sqrt(total));
  return v;
}
for (const row of corpus) normalize(row.vector);
export function classify(text: string) {
  const q = normalize(features(tokens(text)));
  const near = corpus
    .map(({ label, vector }) => {
      let score = 0;
      for (const [token, weight] of q)
        score += weight * (vector.get(token) ?? 0);
      return { label, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  if (near[0].score < 0.19) return null;
  const votes = new Map<Learned, number>();
  for (const { score, label } of near)
    votes.set(label, (votes.get(label) ?? 0) + score ** 2);
  return [...votes].sort((a, b) => b[1] - a[1])[0][0];
}

export function interpret(
  question: string,
  selected: Policy,
  reference: Policy,
  population: number,
): Interpretation {
  const text = question.trim().toLowerCase();
  const unsupported = {
    error:
      "Ask about a simulated policy, shelter, queue, power outage, risk, rescue or resident ID. I can only analyze this studio replay.",
  };
  if (
    !text ||
    text.length > 200 ||
    /\b(?:live|actual|real|today|tomorrow|forecast weather|deaths?|casualt\w*|fatal\w*|died|injur\w*|kill\w*|surviv\w*|directions|address|my location|emergency|should i|should we|near me|call|costs?|minutes?|hours?)\b/.test(
      text,
    )
  )
    return unsupported;
  const named: Policy[] = [];
  let cleaned = text.replace(
    /\b(forecast|balanced|adaptive|reactive|distance)\b/g,
    (m) => {
      const p = policies.find((p) => p.toLowerCase() === m)!;
      if (!named.includes(p)) named.push(p);
      return " ";
    },
  );
  const primary = named[0] ?? selected;
  const against =
    named[1] ??
    (primary !== reference
      ? reference
      : primary !== selected
        ? selected
        : policies.find((p) => p !== primary)!);
  const times = [...cleaned.matchAll(/\b(?:t|turn|step)\s*#?\s*(-?\d+)\b/g)];
  const turn = times.length ? +times[0][1] : undefined;
  if (times.length > 1 || (turn !== undefined && (turn < 0 || turn > turns)))
    return { error: "Choose one turn from T00 through T30." };
  cleaned = cleaned.replace(/\b(?:t|turn|step)\s*#?\s*-?\d+\b/g, " ");
  const person = cleaned.match(
    /(?:\b(?:resident|person|agent|walker)(?:\s+id)?\s*#?\s*|#)(-?\d+)\b/,
  );
  const id = person ? +person[1] - 1 : undefined;
  if (id !== undefined && (id < 0 || id >= population))
    return {
      error:
        "Choose a resident ID from 1 to " +
        population.toLocaleString("en-US") +
        ".",
    };
  if (person) cleaned = cleaned.replace(person[0], " ");
  if (
    /\d/.test(cleaned) ||
    /\b(?:resident|agent) id\b/.test(cleaned) ||
    named.length > 2 ||
    /\b(?:what if|predict|next turn)\b/.test(cleaned)
  )
    return unsupported;
  const metric: Metric = /\b(slow\w*|mobility)\b/.test(text)
    ? "slowSheltered"
    : /\b(expos\w*|risk|safest|danger)\b/.test(text)
      ? "exposure"
      : /\b(queue\w*|wait\w*|delay\w*|congestion)\b/.test(text)
        ? "queueTurns"
        : "sheltered";
  // Free text must contain a recognizable replay term. A turn, policy
  // name or resident number alone is also a valid lookup.
  const words = tokens(cleaned);
  const vocabulary = words.filter(
    (w) =>
      frequency.has(w) ||
      /^(?:vs|versus|against|comparison|trace|track|agent|person|resident|slow\w*|mobility|peak|queues?|shelters?|sheltered|roads?|bottleneck|outage|risk|rescued?|stranded|admissions?)$/.test(
        w,
      ),
  );
  if (
    words.length &&
    vocabulary.length === 0 &&
    !/\b(?:happen|happened|go|move|moved|wait|stop|stopped|pause|paused|choose|chosen|route|decision|path|arrive|arrived|reach)\b/.test(
      cleaned,
    )
  )
    return unsupported;
  if (words.length >= 3 && vocabulary.length * 4 < words.length)
    return unsupported;
  const rank =
    /\b(rank\w*|best|least|lowest|fewest|shortest|safest|wins?|all (?:five |the )?policies)\b/.test(
      text,
    ) || /\bwhich (?:routing )?(?:policy|strategy|method|route)\b/.test(text);
  const comparison =
    named.length === 2 ||
    /\b(compare|comparison|versus|vs|against|difference|better than)\b/.test(
      text,
    );
  let topic: Topic | null;
  if (id !== undefined) topic = "resident";
  else if (comparison && !/\ball (five )?policies\b/.test(text))
    topic = "compare";
  else if (rank) topic = "rank";
  else if (!words.length && (turn !== undefined || named.length))
    topic = "overview";
  else topic = classify(cleaned);
  if (!topic) return unsupported;
  if (
    (topic === "rank" || topic === "compare") &&
    !named.length &&
    !/\b(?:polic\w*|routing|strateg\w*|plans?|options?|methods?|shelter\w*|evacuat\w*|exposure|risk|queues?|waiting|who wins)\b/.test(
      text,
    )
  )
    return unsupported;
  if (
    /\b(?:stranded|cut off|isolated)\b/.test(text) &&
    !comparison &&
    !rank &&
    id === undefined
  )
    topic = "stranded";
  if (topic === "resident" && named.length > 1)
    return { error: "Choose one routing policy for a resident trace." };
  return {
    question: question.trim(),
    topic,
    primary,
    reference: against,
    turn,
    id,
    metric,
  };
}
