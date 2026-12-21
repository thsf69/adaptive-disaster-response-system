import { optionsAt } from "./decision";
import { links, corridors, type Run, type Plan } from "./model";
import { active, type District, residentPath, districtOf } from "./planning";
export type ViewMode = "City" | "Plan" | "Districts" | "Decision";
export type MapState = {
  mode: ViewMode;
  alternative: number;
  inspect: (n: number) => void;
  plan: Plan;
  edge: number;
  areas: District[];
  resident: number;
  pickRoad: (edge: number) => void;
  pickArea: (area: number) => void;
};
type Point = [number, number];
export function nearestEdge(pts: Point[], x: number, y: number, pairs = links) {
  let best = Infinity,
    selected = -1;
  pairs.forEach(([a, b], i) => {
    const [ax, ay] = pts[a],
      dx = pts[b][0] - ax,
      dy = pts[b][1] - ay;
    const u = Math.min(
      1,
      Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)),
    );
    const dist = Math.hypot(x - ax - dx * u, y - ay - dy * u);
    if (dist < best) {
      best = dist;
      selected = i;
    }
  });
  return best <= 22 ? selected : -1;
}
// Both renderers supply actual projected screen positions so the overlay stays
// registered when the camera rotates or the viewport changes size.
export function drawOverlay(
  svg: SVGSVGElement,
  state: MapState,
  run: Run,
  t: number,
  pts: Point[],
  width: number,
  height: number,
) {
  svg.setAttribute("viewBox", "0 0 " + width + " " + height);
  const { mode, plan, areas, edge, resident } = state;
  const f = run.frames[t];
  let ink = "";
  let dx = 0,
    dy = 0;
  function line(path: number[], stroke: string, size: number, dash = "") {
    if (path.length < 2) return;
    ink +=
      '<polyline points="' +
      path.map((n) => pts[n].join(",")).join(" ") +
      '" stroke="' +
      stroke +
      '" stroke-width="' +
      size +
      '" stroke-dasharray="' +
      (dash || "none") +
      '"/>';
  }
  function pin(n: number, r: number, color: string) {
    ink +=
      '<circle cx="' +
      pts[n][0] +
      '" cy="' +
      pts[n][1] +
      '" r="' +
      r +
      '" stroke="#fff" stroke-width="2" fill="' +
      color +
      '"/>';
  }
  if (mode === "Plan") {
    // In editing mode all active segments remain visible over the buildings.
    f.grid.pairs.forEach((pair, k) =>
      line(pair, f.roads[k].limit ? "#cdf9ff90" : "#fe856c", 1.6),
    );
    for (const x of plan.closures) {
      if (x.until <= t) continue;
      line(corridors[x.edge], "#182534", 7);
      line(corridors[x.edge], active(x, t) ? "#ff6848" : "#eeb2ff", 4, "5 4");
    }
    if (edge >= 0) {
      line(corridors[edge], "#15202d", 10);
      line(corridors[edge], "#ffda64", 5);
      corridors[edge].forEach((n) => pin(n, 5, "#e7980a"));
    }
  }
  if (mode === "Decision" && resident >= 0) {
    const paths = optionsAt(f, resident);
    const chosen = paths[0],
      second =
        paths.find((r) => r.s === state.alternative && !r.selected) ?? paths[1];
    if (second) {
      line(second.path, "#201d19df", 8);
      line(second.path, "#ffce66", 4, "7 6");
    }
    if (chosen) {
      line(chosen.path, "#06202a", 9);
      line(chosen.path, "#46ffe1", 5);
    }
    if (f.positions[resident] >= 0) pin(f.positions[resident], 7, "#0c7866");
  }
  if (mode === "Districts" && resident >= 0) {
    const { path } = residentPath(run, resident);
    const here = path[Math.min(t, path.length - 1)];
    line(path, "#081a2ed9", 8);
    line(path.slice(t), "#ffdf7b", 4, "5 6");
    line(path.slice(0, t + 1), "#62fff0", 4);
    pin(path[0], 5, "#7466cc");
    const next = path[t + 1] ?? here;
    dx = pts[next][0] - pts[here][0];
    dy = pts[next][1] - pts[here][1];
    ink += '<g class="movingPin">';
    pin(here, 7, "#00b990");
    ink +=
      '<circle cx="' +
      pts[here][0] +
      '" cy="' +
      pts[here][1] +
      '" r="12" stroke="#fff" stroke-width="1.5"/></g>';
  } else if (mode === "Districts") {
    for (const row of areas) {
      const start = (row.id % 3) * 4 + 48 * Math.floor(row.id / 3);
      const [x, y] = pts[start],
        [u, v] = pts[start + 39];
      const small = width < 550,
        w = small ? 84 : 128;
      const label = small ? row.name.split(" ")[0] : row.name;
      ink +=
        '<g transform="translate(' +
        (x + u) / 2 +
        "," +
        (y + v) / 2 +
        ')" data-zone="' +
        row.id +
        '" class="zonePin"><rect x="' +
        -w / 2 +
        '" y="-21" width="' +
        w +
        '" height="42" rx="8" stroke="' +
        (row.atRisk ? "#ffb46b" : "#8ce9d4") +
        '" fill="#071526ed"/><text text-anchor="middle" fill="#fff" font-weight="600" font-size="' +
        (small ? 10 : 12) +
        '" y="-5">' +
        label +
        '</text><text text-anchor="middle" y="11" fill="#86fce3" font-size="' +
        (small ? 10 : 12) +
        '">' +
        row.outside +
        " outside</text></g>";
    }
  }
  svg.innerHTML = ink;
  svg.onclick = (e) => {
    const group = (e.target as Element).closest("[data-zone]");
    if (group) state.pickArea(Number(group.getAttribute("data-zone")));
  };
  const marker = svg.querySelector(".movingPin");
  return {
    move: (fraction: number) =>
      marker?.setAttribute(
        "transform",
        "translate(" + dx * fraction + " " + dy * fraction + ")",
      ),
    pick: (x: number, y: number) => {
      if (mode === "Plan") {
        const k = nearestEdge(pts, x, y, f.grid.pairs);
        if (k >= 0) state.pickRoad(f.grid.ids[k]);
      } else if (mode === "Districts" || mode === "Decision") {
        const dist = (p: Point) => Math.hypot(p[0] - x, p[1] - y);
        const node = pts.reduce(
          (best, p, i) => (dist(p) < dist(pts[best]) ? i : best),
          0,
        );
        if (mode === "Decision") state.inspect(node);
        else state.pickArea(districtOf(node));
      }
    },
  };
}
