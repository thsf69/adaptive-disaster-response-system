import { center, drive, pedestrian, strideFor, type Place } from "./motion";
import { landmark, wooded } from "./cities.ts";
import { useEffect, useRef } from "react";
import { drawOverlay, type MapState } from "./mapLayers";
import { sites, nodes, parks, type Run } from "./model";

type V = [number, number, number];
const base = (n: number): V => [n % 12, Math.floor(n / 12), 0];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const rgb = (a: number[], b: number[], w: number) =>
  "rgb(" + a.map((v, i) => Math.round(mix(v, b[i], w))).join(",") + ")";
const buildings = Array.from({ length: 77 }, (_, k) => [
  k % 11,
  Math.floor(k / 11),
  k,
]);
function draw(
  ctx: CanvasRenderingContext2D,
  run: Run,
  t: number,
  progress: number,
  angle: number,
  top: boolean,
  forecast: number,
  off: number,
  track: number,
  layer: boolean,
  heat: boolean,
  night: number,
  focus: number,
  wind: number,
  place?: Place,
) {
  const f = run.frames[t],
    risk =
      forecast === 4 ? f.projection.four : forecast ? f.prediction : f.risk;
  const a = (angle * Math.PI) / 180,
    co = Math.cos(a),
    si = Math.sin(a);
  const following = f.responders[track],
    start = following ? base(following.node) : [5.5, 3.5],
    end = following ? base(following.to) : start;
  const view = place ? center(place, true) : undefined;
  const clock = t + progress;
  const cx = view?.x ?? mix(start[0], end[0], progress),
    cy = view?.z ?? mix(start[1], end[1], progress);
  const depth = (x: number, y: number) => (x - cx) * si + (y - cy) * co;
  const tilt = top ? 1 : 0.61,
    h = top ? 0 : 0.793;
  const scale =
    (place ? 4.35 : following ? 2.5 : 1) *
    Math.min(
      930 / (12 * Math.abs(co) + 8 * Math.abs(si)),
      540 / ((12 * Math.abs(si) + 8 * Math.abs(co)) * tilt + 1.25 * h),
    );
  const p = ([x, y, z]: V) => [
    480 + scale * ((x - cx) * co - (y - cy) * si),
    (place ? 335 : 303) + scale * (depth(x, y) * tilt - z * h),
  ];
  const path = (vs: V[], fill: string, line = "", width = 1) => {
    ctx.beginPath();
    vs.forEach((v, i) => {
      const [x, y] = p(v);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (line) {
      ctx.strokeStyle = line;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  };
  function face(x: number, y: number, w: number, d: number, z: number): V[] {
    return [
      [x, y, z],
      [x + w, y, z],
      [x + w, y + d, z],
      [x, y + d, z],
    ];
  }
  function box(
    x: number,
    y: number,
    w: number,
    d: number,
    z: number,
    roof: string,
    left: string,
    right: string,
  ) {
    if (z > 0.1 && !top)
      path(face(x + 0.09 * z, y + 0.13 * z, w, d, 0.005), "#04112470");
    const upper = face(x, y, w, d, z),
      lower = face(x, y, w, d, 0);
    for (const i of [si > 0 ? 1 : 3, co > 0 ? 2 : 0]) {
      const j = (i + 1) % 4;
      path([lower[i], lower[j], upper[j], upper[i]], i % 2 ? left : right);
      if (!top && z > 0.13 && w > 0.15) {
        const a = lower[i],
          b = lower[j],
          floors = Math.max(1, Math.floor(z * 11));
        const panes = place
          ? Math.max(2, Math.round(11 * Math.hypot(a[0] - b[0], a[1] - b[1])))
          : 1;
        const point = (u: number, v: number): V => [
          mix(a[0], b[0], u),
          mix(a[1], b[1], u),
          (v * z) / floors,
        ];
        for (let level = 0; level < floors; level++)
          for (let k = 0; k < panes; k++) {
            const u = (k + 0.12) / panes,
              end = (k + 0.88) / panes;
            const lit =
              night > 0.15 && Math.sin(x * 37 + y * 15 + level * 73 + k) > 0.24;
            path(
              [
                point(u, level + 0.27),
                point(end, level + 0.27),
                point(end, level + 0.72),
                point(u, level + 0.72),
              ],
              lit ? "#ffcf7d" : i === 2 ? "#93cee959" : "#87aed43d",
            );
          }
      }
    }
    path(upper, roof, "#dceaff24", 0.7);
  }
  ctx.clearRect(0, 0, 960, 606);
  for (let i = -9; i <= 21; i++) {
    path(
      [
        [i, -10, 0],
        [i, 22, 0],
      ],
      "",
      "#203446",
      0.7,
    );
    path(
      [
        [-10, i, 0],
        [22, i, 0],
      ],
      "",
      "#203446",
      0.7,
    );
  }
  box(-0.52, -0.52, 12.04, 8.04, -0.19, "#0a1524", "#172e45", "#182c40");
  path(face(-0.52, -0.52, 12.04, 8.04, 0), "#132437", "#4d6885", 1.2);
  path(face(-0.52, 3.15, 12.04, 0.7, 0), "#166986");
  for (const bank of [3.13, 3.81])
    path(face(-0.52, bank, 12.04, 0.063, 0.008), "#54849a");
  for (let i = 0; i < 230; i++) {
    const u = ((i * 0.61803 + clock * 0.012) % 1) * 11.92 - 0.48,
      v = 3.2 + 0.58 * ((i * 0.410773) % 1);
    path(
      face(u, v, 0.03 + 0.075 * (i % 3), 0.009, 0.01),
      night > 0.48 && i % 5 === 0 ? "#ffb876a9" : "#75e6f687",
    );
  }
  for (const i of f.grid.spans.map((n) => n % 12)) {
    path(face(i - 0.135, 3.12, 0.27, 0.77, 0.014), "#192e3c");
    for (const d of [-1, 1])
      path(face(i + d * 0.118, 3.12, 0.02, 0.77, 0.018), "#f0d5a6");
  }
  ctx.lineCap = "round";
  f.grid.pairs.forEach(([u, v], k) => {
    const r = f.roads[k];
    const pts = [base(u), base(v)];
    path(pts, "", "#47627a", scale * 0.216);
    path(pts, "", "#20344a", scale * 0.168);
    if (place) {
      ctx.setLineDash([scale * 0.05, scale * 0.035]);
      path(pts, "", "#dec481b3", 1.7);
      ctx.setLineDash([]);
      const a = base(u),
        b = base(v);
      for (const s of [0.126, 0.874])
        for (let i = -3; i <= 3; i++) {
          const x = mix(a[0], b[0], s),
            y = mix(a[1], b[1], s);
          path(
            v - u === 1
              ? face(x - 0.02, y + i * 0.02, 0.039, 0.011, 0.02)
              : face(x + i * 0.02, y - 0.02, 0.011, 0.039, 0.02),
            "#d2d9d4",
          );
        }
    }
    if (!r.limit) ctx.setLineDash([6, 5]);
    path(
      pts,
      "",
      !r.limit
        ? "#ff705f"
        : r.crew
          ? "#ffd264"
          : layer && r.flow
            ? "#41d9c7"
            : "#48637d",
      !r.limit || r.crew
        ? 4
        : layer && r.flow
          ? 1.5 + Math.min(4, r.flow * 0.2)
          : 1,
    );
    ctx.setLineDash([]);
  });
  risk.forEach((v, i) => {
    if (!v) return;
    const [x, y] = p(base(i)),
      g = ctx.createRadialGradient(x, y, 0, x, y, scale * 0.99);
    const h = f.hazards[i];
    const tint =
      h.water >= v
        ? "40,177,255"
        : h.fire >= v
          ? "255,106,30"
          : h.smoke * 0.55 >= v
            ? "167,161,156"
            : "255,94,48";
    g.addColorStop(0, "rgba(" + tint + "," + v * 0.78 + ")");
    g.addColorStop(1, "transparent");
    ctx.fillStyle = g;
    ctx.fillRect(x - scale, y - scale, 2 * scale, 2 * scale);
  });
  for (const bank of [3.31, 3.69]) {
    for (const side of [-1, 1]) {
      const x = 5 + side * 0.114;
      path(
        [
          [x, bank, 0],
          [x, bank, 0.38],
        ],
        "",
        "#f86b48",
        Math.max(2, scale * 0.026),
      );
      for (const z of [-0.152, -0.079, 0.079, 0.152])
        path(
          [
            [x, bank, 0.33],
            [x, bank + z, 0.05],
          ],
          "",
          "#d7e6ee",
          Math.max(0.6, scale * 0.005),
        );
    }
    path(
      [
        [4.886, bank, 0.322],
        [5.114, bank, 0.322],
      ],
      "",
      "#f98263",
      Math.max(2, scale * 0.026),
    );
  }
  for (const [x, y, k] of [...buildings].sort(
    ([x, y], [u, v]) => depth(x, y) - depth(u, v),
  )) {
    if (
      y === 3 ||
      (view && (Math.abs(x + 0.5 - cx) > 3.5 || Math.abs(y + 0.5 - cy) > 3.5))
    )
      continue;
    path(face(x + 0.107, y + 0.107, 0.786, 0.786, 0.004), "#415a6a");
    const n = x + 12 * y,
      v = (risk[n] + risk[n + 1] + risk[n + 12] + risk[n + 13]) / 4;
    if (f.damage[k] === 1) {
      box(
        x + 0.15,
        y + 0.15,
        0.67,
        0.69,
        0.06,
        "#a5866f",
        "#755849",
        "#533e38",
      );
      continue;
    }
    const lot = (u: number, w: number, b: number, d: number, z: number) => {
      box(
        x + u,
        y + w,
        b,
        d,
        z,
        rgb([77, 111, 141], [255, 119, 70], v),
        rgb([29, 54, 78], [157, 51, 39], v),
        rgb([41, 75, 100], [212, 72, 44], v),
      );
      if (z > 0.32)
        path(
          face(x + u + 0.04, y + w + 0.04, b * 0.38, d * 0.35, z + 0.006),
          "#d1e4ec5e",
        );
    };
    const use = landmark(run.city, k);
    if (use === "Hospital") {
      box(x + 0.14, y + 0.15, 0.71, 0.64, 0.4, "#e7eef0", "#54829b", "#427083");
      path(face(x + 0.28, y + 0.406, 0.42, 0.115, 0.41), "#e84641");
      path(face(x + 0.434, y + 0.25, 0.115, 0.42, 0.41), "#e84641");
    } else if (use === "School") {
      box(x + 0.15, y + 0.15, 0.7, 0.27, 0.3, "#f3b17e", "#a95846", "#754136");
      path(face(x + 0.17, y + 0.51, 0.66, 0.32, 0.02), "#52a794", "#cdefe8");
      path(face(x + 0.49, y + 0.51, 0.02, 0.32, 0.03), "#cdefe8");
    } else if (use === "Industry") {
      for (const dx of [0.16, 0.53])
        box(
          x + dx,
          y + 0.14,
          0.31,
          0.69,
          0.19,
          "#a99481",
          "#936345",
          "#724933",
        );
      box(x + 0.22, y + 0.22, 0.1, 0.1, 0.58, "#ffab78", "#ad604d", "#7e4940");
    } else if (wooded(run.city, k)) {
      path(face(x + 0.12, y + 0.12, 0.76, 0.76, 0.01), "#265449");
      for (const dx of [0.17, 0.49])
        for (const dy of [0.17, 0.49])
          box(
            x + dx,
            y + dy,
            0.25,
            0.25,
            0.23,
            "#428468",
            "#256554",
            "#225846",
          );
    } else if (k === 63) {
      path(
        face(x + 0.134, y + 0.132, 0.73, 0.73, 0.017),
        "#399174",
        "#dde2ca",
        1.6,
      );
      path(face(x + 0.135, y + 0.49, 0.73, 0.011, 0.019), "#dde2ca");
      for (const side of [0, 1]) {
        path(
          face(x + 0.35, y + 0.14 + 0.57 * side, 0.3, 0.14, 0.02),
          "",
          "#e1e5d5",
          1.6,
        );
        box(
          x + 0.42,
          y + 0.13 + 0.71 * side,
          0.16,
          0.04,
          0.062,
          "#f6efdf",
          "#cecfc8",
          "#7f929a",
        );
      }
    } else if (!parks.includes(k) && (x < 3 || (y >= 5 && x < 8) || x === 10)) {
      for (const dx of [0.16, 0.55])
        for (const dy of [0.16, 0.55]) {
          const u = x + dx,
            v = y + dy;
          box(u, v, 0.27, 0.26, 0.145, "#a85d49", "#6b8296", "#b5a692");
          const [a, b, c, d] = face(u - 0.01, v - 0.01, 0.29, 0.28, 0.15);
          const e: V = [u + 0.07, v + 0.13, 0.23],
            g: V = [u + 0.2, v + 0.13, 0.23];
          path([a, b, g, e], "#cf8961");
          path([b, c, g], "#a35c49");
          path([d, a, e], "#bd7958");
          path([c, d, e, g], "#9f5443");
        }
    } else if (parks.includes(k)) {
      path(
        face(x + 0.14, y + 0.14, 0.72, 0.72, 0),
        rgb([35, 91, 85], [240, 87, 43], v),
      );
      for (const i of [0.22, 0.49, 0.66]) lot(i, 0.27, 0.12, 0.12, 0.12);
    } else {
      lot(0.16, 0.16, 0.32, 0.68, 0.14 + (0.54 * ((k * 37) % 23)) / 23);
      lot(0.52, 0.16, 0.32, 0.34, 0.15 + (0.25 * (k % 4)) / 4);
      lot(0.52, 0.55, 0.32, 0.29, 0.09 + (0.16 * (k % 6)) / 6);
    }
  }
  // Synthetic canopy on the banks and in parks.
  for (let i = 0; i < 36; i++)
    for (const z of [3.095, 3.912]) {
      const x = 0.2 + i * 0.303;
      if ([2, 5, 9].some((n) => Math.abs(x - n) < 0.18)) continue;
      const [sx, sy] = p([x, z, 0.074]);
      ctx.fillStyle = i % 2 ? "#378575" : "#73af72";
      ctx.beginPath();
      ctx.arc(sx, sy, 0.039 * scale, 0, 2 * Math.PI);
      ctx.fill();
    }
  // A marker represents a persistent resident ID. Small offsets separate coincident residents.
  if (night > 0) {
    ctx.fillStyle = night < 0.75 ? "rgba(238,119,54,.12)" : "rgba(0,7,25,.36)";
    ctx.fillRect(0, 0, 960, 606);
  }
  if (heat) {
    const counts = f.counts;
    counts.forEach((total, i) => {
      const count = total / Math.max(1, run.people.length / 1200);
      if (!count) return;
      const [x, y] = p(base(i));
      ctx.fillStyle =
        count >= 20 ? "#ff4c56c9" : count >= 8 ? "#ffb44eca" : "#78faffaa";
      ctx.beginPath();
      ctx.arc(
        x,
        y,
        scale * Math.min(0.4, 0.1 + Math.sqrt(count) * 0.047),
        0,
        2 * Math.PI,
      );
      ctx.fill();
    });
  }
  if (focus >= 0) {
    const [x, y] = p(base(focus));
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, scale * 0.26, 0, 2 * Math.PI);
    ctx.stroke();
  }
  if (!forecast)
    f.hazards.forEach((haz, i) => {
      if (haz.fire < 0.09 && haz.smoke < 0.1) return;
      const [x, y] = p(base(i));
      if (haz.fire > 0.09) {
        for (let k = 0; k < 3; k++) {
          const size =
            scale * haz.fire * (0.21 + 0.042 * Math.sin(clock * 12 + k + i));
          ctx.fillStyle = ["#ed4929", "#ff9125", "#ffdc62"][k];
          ctx.beginPath();
          ctx.moveTo(x - size * 0.38, y);
          ctx.lineTo(x + 0.33 * size * wind, y - size * (1.3 - 0.28 * k));
          ctx.lineTo(x + size * 0.38, y);
          ctx.fill();
        }
      }
      if (!top)
        for (let k = 0; k < 3; k++) {
          const age = (clock * 0.57 + k / 3 + i * 0.16) % 1;
          ctx.fillStyle = "rgba(171,168,158," + 0.54 * (1 - age) + ")";
          ctx.beginPath();
          ctx.arc(
            x + scale * 0.21 * age * wind,
            y - (0.11 + age * 0.5) * scale,
            scale * haz.smoke * (0.055 + age * 0.12),
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
    });
  if (layer)
    for (
      let i = 0, every = strideFor(run.people.length);
      i < f.positions.length;
      i += every
    ) {
      if (f.positions[i] < 0 || f.riding[i] >= 0) continue;
      const m = pedestrian(run, t, i, progress, true);
      const [x, y] = p([m.x, m.z, 0.055]);
      const paint = run.people[i].slow ? "#d8afff" : "#fff4cf";
      if (place && !top) {
        ctx.strokeStyle = "#192433";
        ctx.lineWidth = 2;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + side * (1.4 + m.stride * 2.2), y + 5);
          ctx.stroke();
        }
        ctx.fillStyle = paint;
        ctx.fillRect(x - 2.5, y - 6, 5, 7);
        ctx.fillStyle = "#e9b782";
        ctx.beginPath();
        ctx.arc(x, y - 8, 2.6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = paint;
        ctx.beginPath();
        ctx.arc(x, y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  f.lights.forEach((signal, i) => {
    if (signal < 2) return;
    const [x, y] = p(base(i));
    ctx.fillStyle = signal === 3 ? "#77fca7" : "#ffb360";
    for (let d = -1; d <= 1; d++) ctx.fillRect(x - 8 + 4 * d, y - 10, 2, 6);
  });
  f.traffic.forEach((v, i) => {
    const m = drive(run, t, i, progress, true);
    const [x, y] = p([m.x, m.z, 0.05]);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(tilt * Math.sin(a - m.a), Math.cos(a - m.a)));
    const size = (v.bike ? 0.048 : 0.084) * scale;
    ctx.fillStyle = v.bike ? "#ffe094" : i % 3 ? "#75c9e2" : "#e5a061";
    ctx.fillRect(-size, -size * 0.4, 2 * size, size * 0.8);
    ctx.fillStyle = "#203f5d";
    ctx.fillRect(-size * 0.46, -size * 0.36, size * 0.98, size * 0.72);
    if (m.brake) {
      ctx.fillStyle = "#ff533c";
      ctx.fillRect(-size, -size * 0.36, size * 0.19, size * 0.72);
    }
    ctx.restore();
  });
  for (const unit of [...f.responders, ...f.vehicles]) {
    const start = base(unit.node),
      end = base(unit.to);
    const [x, y] = p([
      mix(start[0], end[0], progress),
      mix(start[1], end[1], progress),
      0.17,
    ]);
    const kind = "role" in unit ? unit.role : "Crew";
    if (kind === "Helicopter") {
      ctx.save();
      ctx.translate(x, y - 25);
      ctx.fillStyle = "#ffc45c";
      ctx.fillRect(-9, -5, 17, 11);
      ctx.fillRect(-18, -2, 12, 3);
      ctx.fillStyle = "#0f3146";
      ctx.fillRect(2, -4, 5, 8);
      ctx.rotate(progress * 15);
      ctx.fillStyle = "#e5efff";
      ctx.fillRect(-16, -1, 32, 2);
      ctx.fillRect(-1, -16, 2, 32);
      ctx.restore();
      continue;
    }
    ctx.fillStyle =
      kind === "Bus"
        ? "#45adff"
        : kind === "Crew"
          ? "#ffbd36"
          : kind === "Engine"
            ? "#ff482f"
            : "white";
    ctx.fillRect(x - 7, y - 6, 14, 12);
    ctx.fillStyle = kind === "Ambulance" ? "#dd3023" : "#101930";
    ctx.textAlign = "center";
    ctx.font = "bold 12px Arial";
    ctx.fillText(kind === "Ambulance" ? "+" : kind[0], x, y + 4);
  }
  sites.forEach((n, i) => {
    const [u, v] = base(n),
      closed = (off === i && t >= 5) || f.risk[n] >= 0.84;
    const sector = f.services?.sectors[i];
    const color = closed
      ? "#ff856e"
      : sector?.generator || sector?.battery
        ? "#91baff"
        : sector?.powered === false
          ? "#ffb16f"
          : "#54edd0";
    box(u - 0.21, v - 0.21, 0.42, 0.42, 0.22, color, "#146b68", "#239e8b");
    const [x, y] = p([u, v, 0.22]);
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 22);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x - 18, y - 46, 36, 28, 7);
    ctx.fill();
    ctx.fillStyle = "#071823";
    ctx.textAlign = "center";
    ctx.font = "bold 19px Arial";
    ctx.fillText(closed ? "×" : "ABCD"[i], x, y - 25);
  });
  for (let j = 0; j < 340 * f.rainfall; j++) {
    ctx.fillStyle = "#d8edff69";
    const phase = (clock * 1.37 + j * 0.791) % 1;
    ctx.fillRect((j * 191.51 + phase * 23) % 960, 606 * phase, 0.9, 4);
  }
  return nodes.map((n) => p(base(n)));
}
export function City({
  run,
  t,
  angle,
  top,
  forecast,
  off,
  playing,
  duration,
  track,
  layer,
  heat,
  night,
  focus,
  select,
  wind,
  place,
  ...map
}: MapState & {
  run: Run;
  t: number;
  angle: number;
  top: boolean;
  forecast: number;
  off: number;
  playing: boolean;
  duration: number;
  track: number;
  layer: boolean;
  heat: boolean;
  night: number;
  focus: number;
  wind: number;
  place?: Place;
  select: (n: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null),
    ink = useRef<SVGSVGElement>(null);
  const projection = useRef<number[][]>([]);
  const handler = useRef<ReturnType<typeof drawOverlay> | null>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    let id = 0;
    const start = performance.now();
    let refresh = true;
    function render() {
      const progress = playing
        ? Math.min((performance.now() - start) / duration, 1)
        : 0;
      const pts = draw(
        ctx,
        run,
        t,
        progress,
        angle,
        top,
        forecast,
        off,
        track,
        layer,
        heat,
        night,
        focus,
        wind,
        place,
      );
      projection.current = pts;
      if (map.mode !== "City" && ink.current) {
        if (refresh) {
          refresh = false;
          const w = ref.current!.clientWidth,
            h = ref.current!.clientHeight;
          handler.current = drawOverlay(
            ink.current,
            map,
            run,
            t,
            pts.map(([x, y]) => [(x * w) / 960, (y * h) / 606]),
            w,
            h,
          );
        }
        handler.current?.move(progress);
      } else if (ink.current && handler.current) {
        ink.current.replaceChildren();
        handler.current = null;
      }
      if (playing && progress < 1) id = requestAnimationFrame(render);
    }
    render();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(id);
      refresh = true;
      render();
    });
    observer.observe(ref.current!);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(id);
    };
  }, [
    run,
    t,
    angle,
    top,
    forecast,
    off,
    playing,
    duration,
    track,
    layer,
    heat,
    night,
    focus,
    wind,
    place,
    map.mode,
    map.alternative,
    map.edge,
    map.resident,
    map.plan,
    map.areas,
  ]);
  return (
    <div className="basicCity">
      <canvas
        onClick={(e) => {
          const x = e.nativeEvent.offsetX,
            y = e.nativeEvent.offsetY;
          if (handler.current) {
            handler.current.pick(x, y);
            return;
          }
          const w = e.currentTarget.clientWidth,
            h = e.currentTarget.clientHeight;
          const d = projection.current.map(([a, b]) =>
            Math.hypot((a * w) / 960 - x, (b * h) / 606 - y),
          );
          if (d.length) select(d.indexOf(Math.min(...d)));
        }}
        aria-label="City with animated residents, hazard intensity and road status"
        ref={ref}
        width={1920}
        height={1212}
      />
      <svg className="mapInk" ref={ink} />
    </div>
  );
}
