import { policies, summary, turns, type Run, type Settings } from "./model";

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
export function report(c: Settings, runs: Run[], parameters: string[]) {
  const paint = ["#057365", "#6745b4", "#b55613"];
  const data = runs.map(summary);
  const diff = data[0].sheltered - data[2].sheltered;
  const path = runs
    .map(
      (r, i) =>
        '<polyline stroke="' +
        paint[i] +
        '" stroke-width="2.5" stroke-dasharray="' +
        ["none", "7 3", "2 4"][i] +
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
  <title>Relay V5 | ${c.hazard} | Seed ${c.seed}</title>
  <style>
  *{box-sizing:border-box}body{max-width:880px;margin:35px auto;padding:0 22px;color:#192c42;font:15px/1.48 system-ui,sans-serif}header{color:#07685d;font-weight:700;font-size:12px;letter-spacing:1.8px;border-bottom:2px solid;padding-bottom:12px}h1{line-height:1.1;margin:22px 0 10px;letter-spacing:-1px}h2{font-size:18px;margin:20px 0 10px}table{border-collapse:collapse;width:100%;font-size:14px;font-variant-numeric:tabular-nums}td,th{border-bottom:1px solid #c4d3d9;text-align:right;padding:8px 5px}td:first-child,th:first-child{text-align:left}th{background:#eff5f7;font-size:12px}svg{display:block;width:100%;margin:10px auto;max-width:760px}p,footer{color:#485869;font-size:13px}.wrap{overflow:auto}.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(139px,1fr));gap:6px;color:#425669;font-size:12px}footer{border-top:1px solid #99aabb;margin-top:16px;padding-top:10px}strong{color:#152b45}section{break-inside:avoid}@media print{body{margin:0;padding:0}h2{margin:12px 0 6px}.meta{grid-template-columns:repeat(4,1fr)}.wrap{overflow:visible}svg{max-width:660px}th,td{font-size:11px}}
  </style>
  <header>RELAY V5　 /　 PORT MERIDIAN　 /　 SEED ${c.seed}</header>
  <h1>${c.hazard} evacuation study</h1>
  <p>One matched simulation of ${c.population} fictional residents over ${turns} turns. Forecast sheltered ${diff === 0 ? "as many residents as Distance" : Math.abs(diff) + (diff > 0 ? " more" : " fewer") + " residents than Distance"}. This single seed cannot establish a general advantage.</p>
  <section><h2>Final outcomes</h2><div class="wrap"><table>
  <thead><tr><th>Routing</th><th>Sheltered</th><th>Outside</th><th>90% turn</th><th>Exposure</th><th>Queue turns</th><th>By ambulance</th><th>Collapsed blocks</th></tr></thead>
  <tbody>${data.map((d, i) => `<tr><td style="color:${paint[i]}"><b>${policies[i]}</b></td><td>${d.sheltered}</td><td>${d.outside}</td><td>${d.turn90 ?? "—"}</td><td>${d.exposure}</td><td>${d.queueTurns}</td><td>${d.assisted}</td><td>${d.collapsed}</td></tr>`).join("")}</tbody></table></div>
  <p>Exposure counts person-turns outside at risk ≥ 0.5. Queue turns count residents waiting for road space or admission each turn. Ambulance arrivals are included in the sheltered total. A dash means 90% was never reached.</p></section>
  <section><h2>Share sheltered by turn</h2>
  <svg viewBox="0 0 710 207" role="img" aria-label="Cumulative share of residents sheltered over thirty turns">
  ${[0, 50, 100].map((v) => `<text x="39" y="${178 - v * 1.58}" text-anchor="end" font-size="11">${v}%</text><path d="M46 ${174 - v * 1.58}h630" stroke="#ccdce3"/>`).join("")}
  ${[0, 5, 10, 15, 20, 25, 30].map((t) => `<text x="${46 + 21 * t}" y="194" text-anchor="middle" font-size="11">${t}</text>`).join("")}${path}</svg>
  <p>${policies.map((p, i) => `<b style="color:${paint[i]}">${p} · ${["solid", "dashes", "dots"][i]}</b>`).join("　　 ")}</p></section>
  <section><h2>Response and access</h2><div class="wrap"><table><tr><th>Routing</th><th>Slower sheltered</th><th>Peak closures</th><th>Engine spray turns</th><th>Site loads A / B / C / D</th></tr>
  ${runs.map((r, i) => `<tr><td>${policies[i]}</td><td>${r.frames[turns].slowSafe} / ${r.people.filter((p) => p.slow).length}</td><td>${Math.max(...r.frames.map((f) => f.roads.filter((e) => !e.limit).length))}</td><td>${data[i].sprayTurns}</td><td>${r.frames[turns].used.join(" / ")}</td></tr>`).join("")}</table></div></section>
  <section><h2>Reproduction settings</h2><div class="meta">${parameters.map((x) => "<div>" + x + "</div>").join("")}</div>
  <footer>Synthetic research simulation. Forecast uses a two-turn trend. Reactive uses current risk and congestion. Distance uses road length. Responders can change subsequent fire intensity. All policies obey closures and shelter limits. The model has no real emergency guidance or casualty predictions.</footer></section></html>`;
  download("Relay-v5-" + c.hazard + "-" + c.seed + ".html", "text/html", html);
}
