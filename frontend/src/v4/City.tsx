import { landmark, wooded } from "./cities.ts";
import { useEffect, useRef } from "react";
import { drawOverlay, type MapState } from "./mapLayers";
import { links, sites, nodes, type Run } from "./model";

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
  const cx = mix(start[0], end[0], progress),
    cy = mix(start[1], end[1], progress);
  const depth = (x: number, y: number) => (x - cx) * si + (y - cy) * co;
  const tilt = top ? 1 : 0.61,
    h = top ? 0 : 0.793;
  const scale =
    (following ? 2.5 : 1) *
    Math.min(
      930 / (12 * Math.abs(co) + 8 * Math.abs(si)),
      540 / ((12 * Math.abs(si) + 8 * Math.abs(co)) * tilt + 1.25 * h),
    );
  const p = ([x, y, z]: V) => [
    480 + scale * ((x - cx) * co - (y - cy) * si),
    303 + scale * (depth(x, y) * tilt - z * h),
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
    const upper = face(x, y, w, d, z),
      lower = face(x, y, w, d, 0);
    for (const i of [si > 0 ? 1 : 3, co > 0 ? 2 : 0]) {
      const j = (i + 1) % 4;
      path([lower[i], lower[j], upper[j], upper[i]], i % 2 ? left : right);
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
  path(face(-0.52, 3.15, 12.04, 0.7, 0), "#137da0");
  ctx.lineCap = "round";
  links.forEach(([u, v], k) => {
    const r = f.roads[k];
    const pts = [base(u), base(v)];
    path(pts, "", "#273e53", scale * 0.19);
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
  for (const [x, y, k] of [...buildings].sort(
    ([x, y], [u, v]) => depth(x, y) - depth(u, v),
  )) {
    if (y === 3) continue;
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
    } else if (k % 9 === 4) {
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
  // A marker represents a persistent resident ID. Small offsets separate coincident residents.
  if (night > 0) {
    ctx.fillStyle = "rgba(0,7,25," + night * 0.46 + ")";
    ctx.fillRect(0, 0, 960, 606);
  }
  if (heat) {
    const counts = nodes.map(() => 0);
    for (const n of f.positions) if (n >= 0) counts[n]++;
    counts.forEach((count, i) => {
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
  if (layer)
    f.positions.forEach((n, i) => {
      if (n < 0 || f.riding[i] >= 0 || i % Math.ceil(run.people.length / 1800))
        return;
      const person = run.people[i],
        to = run.frames[t + 1]?.positions[i] ?? n;
      const end = base(to < 0 ? person.node : to),
        start = base(n);
      const [x, y] = p([
        mix(start[0], end[0], progress) + 0.113 * Math.sin(i * 24.47),
        mix(start[1], end[1], progress) + 0.113 * Math.cos(i * 33.37),
        0.055,
      ]);
      ctx.fillStyle = person.slow ? "#d8afff" : "#f3faff";
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    });
  f.lights.forEach((signal, i) => {
    if (signal < 2) return;
    const [x, y] = p(base(i));
    ctx.fillStyle = signal === 3 ? "#77fca7" : "#ffb360";
    for (let d = -1; d <= 1; d++) ctx.fillRect(x - 8 + 4 * d, y - 10, 2, 6);
  });
  const queue = nodes.map(() => 0);
  f.traffic.forEach((v) => {
    const a = base(v.node),
      b = base(v.to);
    const [x, y] = p([
      mix(a[0], b[0], progress),
      mix(a[1], b[1], progress),
      0.05,
    ]);
    ctx.fillStyle = v.wait >= 2 ? "#ff7851" : v.bike ? "#f0d38a" : "#78d8ff";
    ctx.fillRect(
      x - 3 - (v.to === v.node ? 7 * queue[v.node]++ : 0),
      y - 2,
      v.bike ? 3 : 6,
      4,
    );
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
    const color = closed ? "#ff856e" : "#54edd0";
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
