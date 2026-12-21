import {
  policies,
  summary,
  turns,
  type Run,
  type Plan,
  type Settings,
  simulate,
} from "./model";

import { serviceTotals } from "./analysis";
import { cities } from "./cities.ts";
import {
  names,
  describeNetwork,
  districts,
  siteName,
  closureName,
} from "./planning";
export function download(name: string, mime: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: mime + ";charset=utf-8" }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

// All inputs come from the fixed scenario menu or numeric model output.
import { describeCrisis } from "./cascade.ts";
import { scenarioBase } from "./model.ts";
export function report(
  c: Settings,
  runs: Run[],
  plan: Plan,
  parameters: string[],
) {
  const paint = ["#057365", "#6745b4", "#b55613", "#1355ad", "#a12469"];
  const data = runs.map(summary);
  const areas = runs.map((run) => districts(run, turns));
  const base =
    plan.crisis ||
    plan.network?.length ||
    plan.closures.length ||
    plan.team >= 0 ||
    plan.orders?.length
      ? policies.map((p) =>
          summary(simulate(c, p, undefined, scenarioBase(plan))),
        )
      : data;
  const diff = data[0].sheltered - data[2].sheltered;
  const path = runs
    .map(
      (r, i) =>
        '<polyline stroke="' +
        paint[i] +
        '" stroke-width="2.5" stroke-dasharray="' +
        ["none", "7 3", "2 4", "10 2 2 2", "5 2 1 2"][i] +
        '" fill="none" points="' +
        r.frames
          .map((f) =>
            [46 + f.t * 21, 174 - (158 * f.sheltered) / c.population].join(","),
          )
          .join(" ") +
        '"/>',
    )
    .join("");
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Relay V15 | ${c.hazard} | Seed ${c.seed}</title>
  <style>
  *{box-sizing:border-box}body{max-width:880px;margin:35px auto;padding:0 22px;color:#192c42;font:15px/1.48 system-ui,sans-serif}header{color:#07685d;font-weight:700;font-size:12px;letter-spacing:1.8px;border-bottom:2px solid;padding-bottom:12px}h1{line-height:1.1;margin:22px 0 10px;letter-spacing:-1px}h2{font-size:18px;margin:20px 0 10px}table{border-collapse:collapse;width:100%;font-size:14px;font-variant-numeric:tabular-nums}td,th{border-bottom:1px solid #c4d3d9;text-align:right;padding:8px 5px}td:first-child,th:first-child{text-align:left}th{background:#eff5f7;font-size:12px}svg{display:block;width:100%;margin:10px auto;max-width:760px}p,footer{color:#485869;font-size:13px}.wrap{overflow:auto}.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(139px,1fr));gap:6px;color:#425669;font-size:12px}footer{border-top:1px solid #99aabb;margin-top:16px;padding-top:10px}strong{color:#152b45}section{break-inside:avoid}@media print{body{margin:0;padding:0}h2{margin:12px 0 6px}.meta{grid-template-columns:repeat(4,1fr)}.wrap{overflow:visible}svg{max-width:660px}th,td{font-size:11px}}
  </style>
  <header>RELAY V15　 /　 ${cities[c.city].name.toUpperCase()}　 /　 SEED ${c.seed}</header>
  <h1>${c.hazard} evacuation study</h1>
  <p>One matched simulation of ${c.population} fictional residents over ${turns} turns. Forecast sheltered ${diff === 0 ? "as many residents as Distance" : Math.abs(diff) + (diff > 0 ? " more" : " fewer") + " residents than Distance"}. This single seed cannot establish a general advantage.</p>
  <section><h2>Final outcomes</h2><div class="wrap"><table>
  <thead><tr><th>Routing</th><th>Sheltered</th><th>Outside</th><th>90% turn</th><th>Exposure</th><th>Queue turns</th><th>By ambulance</th><th>By air</th><th>Collapsed blocks</th></tr></thead>
  <tbody>${data.map((d, i) => `<tr><td style="color:${paint[i]}"><b>${policies[i]}</b></td><td>${d.sheltered}</td><td>${d.outside}</td><td>${d.turn90 ?? "—"}</td><td>${d.exposure}</td><td>${d.queueTurns}</td><td>${d.assisted}</td><td>${runs[i].frames[turns].rescued}</td><td>${d.collapsed}</td></tr>`).join("")}</tbody></table></div>
  <p>Exposure counts person-turns outside at risk ≥ 0.5. Queue turns count residents waiting for road space or admission each turn. Air and ambulance arrivals are included in the sheltered total. A dash means 90% was never reached.</p></section>
  <section><h2>Share sheltered by turn</h2>
  <svg viewBox="0 0 710 207" role="img" aria-label="Cumulative share of residents sheltered over thirty turns">
  ${[0, 50, 100].map((v) => `<text x="39" y="${178 - v * 1.58}" text-anchor="end" font-size="11">${v}%</text><path d="M46 ${174 - v * 1.58}h630" stroke="#ccdce3"/>`).join("")}
  ${[0, 5, 10, 15, 20, 25, 30].map((t) => `<text x="${46 + 21 * t}" y="194" text-anchor="middle" font-size="11">${t}</text>`).join("")}${path}</svg>
  <p>${policies.map((p, i) => `<b style="color:${paint[i]}">${p} · ${["solid", "dashes", "dots", "dash dot", "short dash dot"][i]}</b>`).join("　　 ")}</p></section>
  <section><h2>Response and access</h2><div class="wrap"><table><tr><th>Routing</th><th>Slower sheltered</th><th>Peak closures</th><th>By bus</th><th>Traffic waits</th><th>Spray turns</th><th>Site loads A / B / C / D</th></tr>
  ${runs.map((r, i) => `<tr><td>${policies[i]}</td><td>${r.frames[turns].slowSafe} / ${r.people.filter((p) => p.slow).length}</td><td>${Math.max(...r.frames.map((f) => f.roads.filter((e) => !e.limit).length))}</td><td>${r.frames[turns].busSafe}</td><td>${r.frames[turns].trafficWait}</td><td>${data[i].sprayTurns}</td><td>${r.frames[turns].used.join(" / ")}</td></tr>`).join("")}</table></div></section>
  ${
    c.infrastructure || c.awareness
      ? `<section><h2>City lifelines and departure decisions</h2><div class="wrap"><table>
  <tr><th>Routing</th><th>Unpowered sector-turns</th><th>Backup turns</th><th>Failed bridges</th><th>Early from hazard</th><th>Early from neighbors</th></tr>
  ${runs
    .map((r, i) => {
      const m = serviceTotals(r);
      return `<tr><td>${policies[i]}</td><td>${m.unpoweredSectorTurns}</td><td>${m.backupTurns}</td><td>${m.damagedBridges}</td><td>${m.readyFromHazard}</td><td>${m.readyFromNeighbors}</td></tr>`;
    })
    .join("")}</table></div>
  <p>Power counts cover turns 0–29. Damage closures count failed bridges at turn 30. Early readiness counts residents whose households moved their departure time forward. They may still have to wait for a crossing or admission.</p></section>`
      : ""
  }
  <section><h2>Plan impact at turn 30</h2>
  ${plan.crisis ? "<p>Secondary event · " + describeCrisis(plan.crisis) + ". Base retains this event with no shared reserve.</p>" : ""}
  <p>Network · ${describeNetwork(plan) || "Original streets"}</p><p>Extra team · ${siteName(plan.team)}${plan.team >= 0 ? " from turn " + plan.from + " with 12 extra nominal intake slots per turn before power reductions" : ""}. Scheduled closures · ${plan.closures.map(closureName).join(", ") || "None"}. Turn ranges include the final listed turn. Dispatch orders · ${plan.orders?.map((o) => o.role + " " + o.number + " → J" + (o.node + 1) + " T" + o.from + "–" + (o.until - 1)).join(", ") || "None"}.</p>
  <div class="wrap"><table><tr><th>Routing</th><th>Base sheltered</th><th>Plan sheltered</th><th>Exposure change</th><th>Queue change</th></tr>
  ${data.map((d, i) => `<tr><td>${policies[i]}</td><td>${base[i].sheltered}</td><td>${d.sheltered}</td><td>${d.exposure - base[i].exposure}</td><td>${d.queueTurns - base[i].queueTurns}</td></tr>`).join("")}</table></div>
  <p>Changes are plan minus base. The base removes the extra intake team, network edits, manual orders and scheduled closures while keeping the original scenario.</p></section>
  <section><h2>Residents still outside by home district</h2>
  <div class="wrap"><table><tr><th>District</th><th>Population</th><th>Forecast</th><th>Reactive</th><th>Distance</th><th>Adaptive</th><th>Balanced</th></tr>
  ${names.map((n, i) => `<tr><td>${n}</td><td>${areas[0][i].total}</td>${areas.map((a) => "<td>" + a[i].outside + "</td>").join("")}</tr>`).join("")}</table></div></section>
  <section><h2>Reproduction settings</h2><div class="meta">${parameters.map((x) => "<div>" + x + "</div>").join("")}</div>
  <footer>Synthetic research simulation. Forecast uses a two-turn trend. Reactive uses current risk and congestion. Distance uses road length. Adaptive factors in demand, traffic and projected hazards. Balanced adds a learned four-turn projection, recent admission queues and a selectable priority. Traffic waits count delayed vehicle-turns. Responders can change subsequent fire intensity. All policies obey closures and shelter limits. The model has no real emergency guidance or casualty predictions.</footer></section></html>`;
  download("Relay-v15-" + c.hazard + "-" + c.seed + ".html", "text/html", html);
}
