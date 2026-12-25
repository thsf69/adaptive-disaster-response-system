import * as T from "three";
import { useState, useEffect, useRef } from "react";
import { sites, xOf, zOf, nodes, type Run } from "./model";
import { build } from "./district";
import { atmosphere } from "./atmosphere";
import {
  center,
  drive,
  landFaces,
  pedestrian,
  strideFor,
  type Place,
} from "./motion";
import { City } from "./City";

import { drawOverlay, type MapState } from "./mapLayers";
type Props = MapState & {
  reset: number;
  night: number;
  heat: boolean;
  cameraMode: "Map" | "Drone" | "Ride" | "Street" | "Tour" | "Place";
  place?: Place;
  wind: number;
  track: number;
  run: Run;
  t: number;
  angle: number;
  top: boolean;
  forecast: number;
  off: number;
  playing: boolean;
  duration: number;
  focus: number;
  select: (n: number) => void;
  zoom: number;
  layer: boolean;
};
const origin = new T.Vector3(5.65, 0, 3.56);
function setup(
  host: HTMLDivElement,
  renderer: T.WebGLRenderer,
  city: number,
  grid: Run["frames"][number]["grid"],
) {
  const scene = new T.Scene();
  scene.background = new T.Color("#aecad7");
  scene.fog = new T.Fog("#b9d6e0", 24, 36);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.setPixelRatio(Math.min(devicePixelRatio + 0.45, 2));
  const canvas = renderer.domElement;
  canvas.setAttribute(
    "aria-label",
    "Interactive river district. Select a street junction to inspect conditions.",
  );
  host.appendChild(canvas);
  const overlay = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  overlay.classList.add("mapInk");
  host.append(overlay);
  let pick: ReturnType<typeof drawOverlay> | undefined;
  const ortho = new T.OrthographicCamera(-7, 7, 5, -5, 0.01, 85);
  const drone = new T.PerspectiveCamera(23, 1, 0.014, 110);
  let camera: T.OrthographicCamera | T.PerspectiveCamera = ortho;
  const district = build(scene, city, grid);
  const air = atmosphere(scene);
  // Vertex alpha interpolates local flood intensity continuously between gauges.
  const surface = new T.PlaneGeometry(1, 1, 11, 7);
  surface.setIndex(landFaces());
  const vertices = surface.getAttribute("position");
  const rgba = new T.BufferAttribute(new Float32Array(96 * 4), 4);
  surface.setAttribute("color", rgba);
  for (const n of nodes) vertices.setXYZ(n, xOf(n), 0.04, zOf(n));
  const sheet = new T.Mesh(
    surface,
    new T.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      side: T.DoubleSide,
      depthWrite: false,
    }),
  );
  sheet.material.forceSinglePass = true;
  scene.add(sheet);

  const cube = new T.BoxGeometry(),
    sphere = new T.SphereGeometry(1, 6, 4),
    flame = new T.ConeGeometry(1, 1, 6);
  function pool(geom: T.BufferGeometry, n: number, opacity = 1) {
    const mesh = new T.InstancedMesh(
      geom,
      new T.MeshBasicMaterial({
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity === 1,
      }),
      n,
    );
    mesh.count = 0;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }
  const walkers = pool(cube, 1900),
    limbs = pool(cube, 7600),
    drops = pool(cube, 1800, 0.44),
    spray = pool(sphere, 180, 0.87),
    rubble = pool(cube, 2000),
    heads = pool(sphere, 1900),
    stripe = pool(cube, 1200),
    cars = pool(cube, 4700),
    tires = pool(new T.CylinderGeometry(1, 1, 1, 10).rotateX(Math.PI / 2), 800),
    accessories = pool(cube, 7600),
    highlights = pool(cube, 800),
    shades = pool(new T.CircleGeometry(1, 9).rotateX(-Math.PI / 2), 2100, 0.32),
    heatLayer = pool(new T.CylinderGeometry(1, 1, 1, 24), 120, 0.52),
    water = pool(cube, 500, 0.56),
    fire = pool(flame, 500),
    smoke = pool(sphere, 600, 0.32);
  const mat = new T.Matrix4(),
    col = new T.Color(),
    size = new T.Vector3();
  const turn = new T.Matrix4();
  function put(
    m: T.InstancedMesh,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    angle = 0,
    swing = 0,
  ) {
    mat.makeRotationY(angle);
    if (swing) mat.multiply(turn.makeRotationZ(swing));
    mat.scale(size.set(w, h, d));
    mat.setPosition(x, y, z);
    m.setMatrixAt(m.count, mat);
    m.setColorAt(m.count++, col.set(color));
  }
  const ring = new T.Mesh(
    new T.RingGeometry(0.17, 0.208, 40),
    new T.MeshBasicMaterial({
      color: 0xffe394,
      depthTest: false,
      transparent: true,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 20;
  scene.add(ring);
  const tags = sites.map((n, i) => {
    const tag = document.createElement("button");
    tag.className = "siteTag";
    tag.textContent = "ABCD"[i];
    tag.title = "Inspect shelter " + tag.textContent;
    tag.onclick = () => latest.select(n);
    host.append(tag);
    return tag;
  });
  let latest: Props,
    raf = 0,
    start = 0,
    width = 0,
    height = 0,
    radius = 0;
  const pan = new T.Vector3(),
    dir = new T.Vector3(),
    target = origin.clone();
  function cameraUpdate(u = 0) {
    width = host.clientWidth || 800;
    height = host.clientHeight || 500;
    if (
      canvas.clientWidth !== width ||
      canvas.clientHeight !== height ||
      canvas.width !== Math.floor(width * renderer.getPixelRatio())
    )
      renderer.setSize(width, height, false);
    const a = (latest.angle * Math.PI) / 180,
      pitch = latest.top ? 1.569 : 0.705;
    dir.set(
      Math.sin(a) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(a) * Math.cos(pitch),
    );
    const c = Math.abs(Math.cos(a)),
      s = Math.abs(Math.sin(a));
    const span =
      Math.max(
        12.7 * c + 8.55 * s,
        (((12.45 * s + 8.45 * c) * Math.sin(pitch) + 1.33) * width) / height,
      ) / latest.zoom;
    radius = span / width;
    target.copy(origin).add(pan);
    const unit = latest.run.frames[latest.t].responders[latest.track];
    if (unit) {
      target
        .set(
          T.MathUtils.lerp(xOf(unit.node), xOf(unit.to), u),
          0.12,
          T.MathUtils.lerp(zOf(unit.node), zOf(unit.to), u),
        )
        .add(pan);
    }
    camera = latest.top || latest.cameraMode === "Map" ? ortho : drone;
    if (camera === drone) {
      const ride = latest.cameraMode === "Ride" && unit;
      drone.aspect = width / height;
      drone.fov = ride ? 64 : 23;
      if (latest.place) {
        const bridge = latest.place.edge >= 0;
        const { x, z } = center(latest.place);
        target.set(x, bridge ? 0.13 : 0.18, z);
        const angle =
          (bridge ? 0.81 : -0.88) +
          a +
          0.32 * Math.sin(((latest.t + u) * Math.PI) / 15);
        const dist = (bridge ? 1.92 : 1.45) * Math.max(1, 1.23 / drone.aspect);
        drone.fov = bridge ? 43 : 46;
        drone.position.set(
          x + dist * Math.sin(angle),
          bridge ? 0.86 : 1.38,
          z + dist * Math.cos(angle),
        );
      } else if (latest.cameraMode === "Street") {
        const n = latest.focus < 0 ? 53 : latest.focus;
        const dir = n >= 48 ? -1 : 1;
        drone.fov = 73;
        drone.position.set(xOf(n) + 0.034, 0.151, zOf(n) + dir * 0.05);
        target.set(xOf(n), 0.21, zOf(n) + dir * 1.2);
      } else if (latest.cameraMode === "Tour") {
        const sweep = ((latest.t + u) * Math.PI) / 15 + a;
        drone.fov = 46;
        const distance = 7.7 + Math.cos(2 * sweep) * 0.9;
        drone.position.set(
          origin.x + distance * Math.sin(sweep),
          3.7 + 1.2 * Math.cos(sweep),
          origin.z + distance * Math.cos(sweep),
        );
        target.copy(origin);
        target.y = 0.13;
      } else if (ride) {
        let front = unit;
        for (let j = latest.t - 1; front.node === front.to && j >= 0; j--)
          front = latest.run.frames[j].responders[latest.track];
        const facing =
          front.node === front.to
            ? new T.Vector3(0, 0, -1)
            : new T.Vector3(
                xOf(front.to) - xOf(front.node),
                0,
                zOf(front.to) - zOf(front.node),
              ).normalize();
        drone.position.copy(target).addScaledVector(facing, -0.67);
        drone.position.y = unit.role === "Helicopter" ? 1.85 : 0.54;
        target.addScaledVector(facing, 0.51);
        target.y = unit.role === "Helicopter" ? 1.18 : 0.085;
      } else
        drone.position
          .copy(target)
          .addScaledVector(
            dir,
            (span /
              (2 * Math.tan((drone.fov * Math.PI) / 360) * drone.aspect)) *
              1.08,
          );
    } else camera.position.copy(target).addScaledVector(dir, 22);
    camera.lookAt(target);
    Object.assign(ortho, {
      left: -span / 2,
      right: span / 2,
      top: (radius * height) / 2,
      bottom: (-radius * height) / 2,
    });
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (latest.mode !== "City") {
      pick = drawOverlay(
        overlay,
        latest,
        latest.run,
        latest.t,
        nodes.map((n) => {
          const p = new T.Vector3(xOf(n), 0.035, zOf(n)).project(camera);
          return [((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2];
        }),
        width,
        height,
      );
    } else if (pick) {
      overlay.replaceChildren();
      pick = undefined;
    }
    tags.forEach((tag, i) => {
      tag.classList.toggle(
        "reinforced",
        latest.plan.team === i && latest.t >= latest.plan.from,
      );
      tag.style.pointerEvents = latest.mode === "City" ? "auto" : "none";
      const n = sites[i],
        p = new T.Vector3(xOf(n), 0.18, zOf(n)).project(camera);
      tag.hidden =
        !!latest.place ||
        latest.cameraMode === "Street" ||
        latest.cameraMode === "Ride" ||
        p.z > 1 ||
        p.z < -1;
      tag.style.left = (p.x + 1) * 50 + "%";
      tag.style.top = (1 - p.y) * 50 + "%";
      const service = latest.run.frames[latest.t].services?.sectors[i];
      tag.classList.toggle("limited11", service?.powered === false);
      tag.classList.toggle(
        "backup11",
        !!service?.generator || !!service?.battery,
      );
      tag.title =
        "Inspect shelter " +
        "ABCD"[i] +
        (service?.battery
          ? " · Shared reserve"
          : service?.generator
            ? " · Backup"
            : service?.powered === false
              ? " · Limited power"
              : "");
      tag.classList.toggle(
        "halt",
        (latest.t >= 5 && latest.off === i) ||
          latest.run.frames[latest.t].risk[n] >= 0.84,
      );
    });
  }
  function environment() {
    const { run, t, forecast, layer, focus } = latest,
      f = run.frames[t];
    if (district(f.damage, latest.night, f.rainfall))
      renderer.shadowMap.needsUpdate = true;
    heatLayer.count = 0;
    if (latest.heat) {
      const counts = f.counts;
      counts.forEach((total, i) => {
        const n = total / Math.max(1, run.people.length / 1200);
        if (!n) return;
        const r = 0.1 + Math.min(0.38, Math.sqrt(n) * 0.042);
        put(
          heatLayer,
          xOf(i),
          0.087,
          zOf(i),
          r,
          0.014,
          r,
          n >= 20 ? "#ff4c56" : n >= 8 ? "#ffb44e" : "#78faff",
        );
      });
    }
    dirty(heatLayer);
    rubble.count = 0;
    f.damage.forEach((stress, k) => {
      if (stress < 0.28) return;
      const n = Math.floor(k / 11) * 12 + (k % 11);
      const x = (xOf(n) + xOf(n + 1)) / 2,
        z = zOf(n);
      for (let i = 0; i < (stress === 1 ? 24 : 7); i++) {
        const scale = 0.038 + 0.066 * Math.abs(Math.cos(k + i * 27));
        put(
          rubble,
          x + 0.22 * Math.sin(17 * i + k),
          0.028 + scale * 0.32,
          z + (stress === 1 ? 0.12 : 0.17) + 0.14 * Math.cos(i * 21 + k),
          scale,
          scale * 0.75,
          scale * 1.34,
          i % 3 === 1 ? "#836555" : "#ba9c7e",
          i,
          k + i,
        );
      }
    });
    dirty(rubble);
    ring.visible = focus >= 0 && latest.track < 0;
    if (focus >= 0) ring.position.set(xOf(focus), 0.06, zOf(focus));
    for (const m of [stripe, water, fire, smoke]) m.count = 0;
    f.grid.pairs.forEach(([a, b], k) => {
      const r = f.roads[k],
        x = (xOf(a) + xOf(b)) / 2,
        z = (zOf(a) + zOf(b)) / 2,
        hor = b - a === 1,
        length = hor ? xOf(b) - xOf(a) : zOf(b) - zOf(a);
      if (!r.limit) {
        for (const side of [-1, 1]) {
          put(stripe, x, 0.07, z, 0.26, 0.049, 0.041, "#e53625", side * 0.78);
          put(
            stripe,
            x + (hor ? side * 0.29 : 0),
            0.052,
            z + (hor ? 0 : side * 0.29),
            hor ? 0.037 : 0.19,
            0.065,
            hor ? 0.19 : 0.037,
            "#ff5126",
          );
        }
      } else if (layer && (r.crew || r.flow)) {
        const d = r.crew ? 0.058 : 0.017 + 0.027 * (r.flow / r.limit);
        put(
          stripe,
          x,
          0.024,
          z,
          hor ? length - 0.11 : d,
          0.008,
          hor ? d : length - 0.11,
          r.crew ? "#ffbf30" : "#09f1cb",
        );
      }
    });
    f.hazards.forEach((h, i) => {
      const height =
        forecast === 4
          ? f.projection.water[i]
          : forecast
            ? Math.max(
                0,
                Math.min(
                  1,
                  h.water +
                    2 *
                      (h.water -
                        run.frames[Math.max(0, t - 1)].hazards[i].water),
                ),
              )
            : h.water;
      vertices.setY(i, 0.022 + 0.059 * height);
      rgba.setXYZW(
        i,
        0.005,
        0.51 - 0.28 * height,
        0.91,
        Math.min(0.78, Math.max(0, height - 0.12) * 1.3),
      );
    });
    vertices.needsUpdate = rgba.needsUpdate = true;
    baseStripes = stripe.count;
    dirty(stripe);
  }
  let baseStripes = 0;
  function effects(phase: number) {
    const { run, t, forecast, wind } = latest,
      f = run.frames[t];
    stripe.count = baseStripes;
    water.count = fire.count = smoke.count = 0;
    f.hazards.forEach((h, i) => {
      const x = xOf(i),
        z = zOf(i),
        v =
          forecast === 4
            ? f.projection.four[i]
            : forecast
              ? f.prediction[i]
              : f.risk[i];
      if (!forecast && h.smoke > 0.08)
        put(
          smoke,
          x,
          0.33 + h.smoke * 0.49 + Math.sin(phase * 2 + i) * 0.046,
          z,
          0.59 * h.smoke,
          0.45 * h.smoke,
          0.45 * h.smoke,
          "#675e60",
        );
      if (v < 0.16) return;
      const fireRisk = forecast === 4 ? f.projection.fire[i] : h.fire;
      const flood =
        forecast === 4
          ? f.projection.water[i] >= v
          : h.water >= v && h.water >= h.fire;
      if (flood) {
        for (let j = 0; j < 3; j++)
          put(
            water,
            x + 0.21 * Math.cos(i + j + phase * 0.84),
            0.029 + v * 0.065 + 0.004 * Math.sin(phase * 5 + i + j),
            z + 0.15 * Math.sin(i + 3 * j),
            0.115,
            0.004,
            0.015,
            "#c0fcff",
          );
      } else if (forecast === 4 ? fireRisk >= v : fireRisk > 0) {
        const strength = forecast ? v : fireRisk;
        for (let j = 0; j < 5; j++) {
          const px = x + 0.124 * Math.cos(i + 2.42 * j),
            pz = z + 0.121 * Math.sin(i + 2.42 * j);
          const hgt =
            strength *
            (0.29 +
              0.13 * Math.sin(phase * 12 + 1.3 * i + j * 2.1) +
              0.081 * Math.cos(phase * 17 + j));
          const lean = -wind * 0.23 + 0.13 * Math.sin(j + phase * 8);
          put(
            fire,
            px,
            0.033 + hgt / 2,
            pz,
            0.089,
            hgt,
            0.102,
            j % 2 ? "#ff5516" : "#ffbc34",
            0,
            lean,
          );
          if (j < 4) {
            const life = (phase * 0.58 + j * 0.25 + i * 0.067) % 1;
            const r = (0.085 + 0.19 * life) * strength;
            put(
              smoke,
              px + life * wind * 0.28 + 0.04 * Math.sin(phase + j),
              0.18 + life * 0.81 * strength,
              pz,
              r,
              r * 1.2,
              r,
              life < 0.55 ? "#473e3b" : "#8c8785",
            );
            put(
              highlights,
              px + wind * life * 0.19,
              0.061 + life * hgt * 1.4,
              pz,
              0.014,
              0.033,
              0.014,
              "#ffde78",
            );
          }
        }
      } else if (h.quake > 0 || forecast) {
        put(
          water,
          x,
          0.023,
          z,
          0.26 + v * 0.59,
          0.012,
          0.26 + v * 0.59,
          "#ff882d",
        );
        for (let j = 0; j < 5; j++)
          put(
            stripe,
            x + 0.132 * Math.cos(i + j),
            0.03,
            z + 0.11 * Math.sin(i + j),
            0.1 * v,
            0.133 * v,
            0.09 * v,
            j % 2 ? "#776051" : "#b69469",
            i + j,
          );
        if (v > 0.5)
          put(smoke, x, 0.19, z, 0.32 * v, 0.28 * v, 0.33 * v, "#dcad77");
      }
    });
    for (const m of [stripe, water, fire, smoke]) dirty(m);
  }
  function dirty(m: T.InstancedMesh) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  function draw() {
    const { t, run, playing, duration, layer } = latest,
      f = run.frames[t];
    const u = playing ? Math.min(1, (performance.now() - start) / duration) : 0;
    if (latest.track >= 0 || latest.cameraMode === "Tour" || latest.place)
      cameraUpdate(u);
    air(camera, t + u, latest.night, f.rainfall, latest.wind);
    accessories.count = tires.count = shades.count = highlights.count = 0;
    effects(t + u);
    pick?.move(u);
    walkers.count =
      heads.count =
      cars.count =
      limbs.count =
      spray.count =
      drops.count =
        0;
    const frac = (x: number) => x - Math.floor(x);
    for (let j = 0; j < 1650 * f.rainfall; j++) {
      const phase = frac(j * 0.5513 - 3 * (t + u));
      put(
        drops,
        frac(j * 0.317631) * 16 - 2 + phase * 0.32,
        phase * 3.5,
        frac(j * 0.87319) * 11 - 2,
        0.006,
        0.07,
        0.006,
        "#e6f8ff",
        0,
        -0.09,
      );
    }
    const close = camera === drone || latest.zoom >= 2;
    const every = strideFor(run.people.length);
    if (layer)
      for (let id = 0; id < f.positions.length; id += every) {
        if (f.positions[id] < 0 || f.riding[id] >= 0) continue;
        const person = run.people[id];
        const { x, z, stride, a } = pedestrian(run, t, id, u);
        const scale = close ? 0.55 + (0.065 * (id % 4)) / 3 : 1;
        const y = 0.021 + scale * (0.067 + 0.003 * Math.abs(stride));
        const shirt = person.slow
          ? ["#b277e6", "#d8a5ff"][id % 2]
          : ["#ffe4a9", "#fcf3dc", "#fffad6", "#e9f5ef"][id % 4];
        const skin = ["#edb58d", "#9b6046", "#d49365", "#f8cfab"][id % 4];
        const sin = Math.sin(a),
          cos = Math.cos(a);
        const body = (
          pool: T.InstancedMesh,
          dx: number,
          dy: number,
          dz: number,
          w: number,
          h: number,
          d: number,
          col: string,
          swing = 0,
        ) => {
          put(
            pool,
            x + (dx * cos + dz * sin) * scale,
            y + dy * scale,
            z + (dz * cos - dx * sin) * scale,
            w * scale,
            h * scale,
            d * scale,
            col,
            a,
            swing,
          );
        };
        put(shades, x, 0.019, z, 0.042 * scale, 1, 0.021 * scale, "#162633", a);
        body(walkers, 0, 0, 0, 0.026, 0.047, 0.034, shirt);
        body(heads, 0, 0.035, 0, 0.013, 0.015, 0.013, skin);
        if (close) {
          body(
            accessories,
            -0.002,
            0.044,
            0,
            0.024,
            0.012,
            0.025,
            ["#33232a", "#5c4335", "#262328"][id % 3],
          );
          if (id % 3 === 0)
            body(
              accessories,
              -0.015,
              0,
              0,
              0.013,
              0.035,
              0.03,
              person.slow ? "#664da4" : "#36747c",
            );
        }
        for (const side of [-1, 1]) {
          const swing = side * stride;
          body(
            limbs,
            swing * 0.011,
            -0.043,
            side * 0.009,
            0.012,
            0.052,
            0.012,
            "#233046",
            swing * 0.53,
          );
          body(
            limbs,
            -swing * 0.01,
            0.001,
            side * 0.021,
            0.01,
            0.039,
            0.01,
            shirt,
            -swing * 0.5,
          );
          if (close)
            body(
              accessories,
              -swing * 0.019,
              -0.019,
              side * 0.021,
              0.01,
              0.012,
              0.011,
              skin,
            );
        }
      }
    // Civilian traffic follows the exact accepted crossing of each turn.
    f.traffic.forEach(({ bike }, i) => {
      const { x, z, a, brake } = drive(run, t, i, u);
      put(
        shades,
        x,
        0.019,
        z,
        bike ? 0.07 : 0.114,
        1,
        bike ? 0.024 : 0.057,
        "#0e1a25",
        a,
      );
      const local = (
        mesh: T.InstancedMesh,
        dx: number,
        dy: number,
        dz: number,
        w: number,
        h: number,
        d: number,
        c: string,
      ) => {
        put(
          mesh,
          x + dx * Math.cos(a) + dz * Math.sin(a),
          dy,
          z - dx * Math.sin(a) + dz * Math.cos(a),
          w,
          h,
          d,
          c,
          a,
        );
      };
      const paint = [
        "#a8c4ca",
        "#e14f35",
        "#f5e1b5",
        "#2d4862",
        "#32b8c4",
        "#e4a244",
      ][i % 6];
      if (bike) {
        for (const d of [-1, 1])
          local(tires, 0.036 * d, 0.035, 0, 0.022, 0.022, 0.014, "#171f28");
        put(cars, x, 0.071, z, 0.085, 0.037, 0.035, paint, a);
        put(cars, x, 0.109, z, 0.027, 0.057, 0.035, "#394566", a);
        put(heads, x, 0.144, z, 0.018, 0.018, 0.018, "#fffdf3");
      } else {
        for (const side of [-1, 1]) {
          for (const axle of [-1, 1]) {
            local(
              tires,
              0.048 * axle,
              0.034,
              0.036 * side,
              0.021,
              0.021,
              0.012,
              "#141e2a",
            );
            local(
              cars,
              0.048 * axle,
              0.034,
              0.043 * side,
              0.015,
              0.015,
              0.003,
              "#abbacb",
            );
          }
          local(cars, 0, 0.078, 0.034 * side, 0.01, 0.037, 0.004, paint);
          local(cars, 0.035, 0.074, 0.04 * side, 0.012, 0.009, 0.015, paint);
          local(
            highlights,
            -0.079,
            0.052,
            0.025 * side,
            0.005,
            0.011,
            0.018,
            brake ? "#ff301e" : "#ac2f27",
          );
          local(
            highlights,
            0.079,
            0.052,
            0.024 * side,
            0.005,
            0.01,
            0.016,
            latest.night > 0.3 ? "#fff5c0" : "#d2e0e4",
          );
        }
        if (brake)
          local(highlights, -0.051, 0.083, 0, 0.006, 0.006, 0.024, "#ff472f");
        put(cars, x, 0.051, z, 0.155, 0.05, 0.074, paint, a);
        put(cars, x, 0.087, z, 0.093, 0.028, 0.068, "#23374f", a);
        put(cars, x, 0.104, z, 0.063, 0.009, 0.071, paint, a);
      }
    });
    f.lights.forEach((signal, n) => {
      if (signal < 0) return;
      const x = xOf(n) - 0.102,
        z = zOf(n) - 0.102;
      if (signal === 3)
        for (const side of [-1, 1])
          put(
            cars,
            x + 0.1,
            0.031,
            z + 0.1 + side * 0.135,
            0.18,
            0.008,
            0.02,
            "#86ffb1",
          );
      put(cars, x, 0.103, z, 0.014, 0.183, 0.014, "#4a505a");
      put(cars, x, 0.195, z, 0.032, 0.063, 0.028, "#1b2837");
      for (const side of [0, 1])
        put(
          cars,
          x,
          0.182 + side * 0.026,
          z,
          0.034,
          0.016,
          0.03,
          signal === 2 ? "#f5ad2f" : side === signal ? "#32f5aa" : "#f13a33",
        );
    });
    const vehicles = [
      ...f.vehicles.map((v) => ({
        ...v,
        role: "Crew",
        target: -1,
        status: "",
      })),
      ...f.responders,
    ];
    for (const [
      i,
      { node: n, to, role, target, status },
    ] of vehicles.entries()) {
      const x = T.MathUtils.lerp(xOf(n), xOf(to), u),
        z = T.MathUtils.lerp(zOf(n), zOf(to), u),
        a = Math.atan2(zOf(n) - zOf(to), xOf(to) - xOf(n));
      const bus = role === "Bus",
        truck = role === "Engine",
        medical = role === "Ambulance";
      const body = bus
        ? "#2a93ff"
        : truck
          ? "#e4422e"
          : medical
            ? "#fafbf6"
            : "#ffb434";
      const length = bus ? 0.41 : truck ? 0.35 : medical ? 0.284 : 0.218;
      const part = (
        dx: number,
        y: number,
        dz: number,
        w: number,
        h: number,
        d: number,
        color: string,
      ) => {
        put(
          cars,
          x + dx * Math.cos(a) + dz * Math.sin(a),
          y,
          z - dx * Math.sin(a) + dz * Math.cos(a),
          w,
          h,
          d,
          color,
          a,
        );
      };
      if (role === "Helicopter") {
        const h = 1.38 + 0.03 * Math.sin((t + u) * 4 + i);
        part(0, h, 0, 0.274, 0.134, 0.154, "#ffb124");
        part(0.103, h + 0.03, 0, 0.115, 0.099, 0.159, "#174766");
        part(-0.216, h, 0, 0.247, 0.041, 0.042, "#f6eee1");
        part(-0.33, h + 0.029, 0, 0.036, 0.116, 0.031, "#e0442f");
        part(0, h + 0.093, 0, 0.023, 0.077, 0.023, "#324353");
        for (const side of [-1, 1]) {
          part(0, h - 0.085, side * 0.064, 0.26, 0.014, 0.012, "#202e40");
          part(0, h - 0.054, side * 0.064, 0.02, 0.06, 0.017, "#202e40");
          put(
            cars,
            x,
            h + 0.13,
            z,
            0.61,
            0.012,
            0.027,
            "#273c4d",
            (t + u) * 17 + (side * Math.PI) / 4,
          );
        }
        continue;
      }
      part(0, 0.1, 0, length, 0.078, 0.133, body);
      part(-length / 2, 0.159, 0, 0.008, 0.042, 0.111, "#1c364d");
      for (const side of [-1, 1])
        part(-length / 2, 0.094, side * 0.049, 0.01, 0.025, 0.021, "#ff3c2e");
      part(-0.035, 0.153, 0, length - 0.078, 0.066, 0.134, body);
      part(length / 2 - 0.039, 0.151, 0, 0.069, 0.04, 0.128, "#173754");
      part(length / 2 - 0.039, 0.177, 0, 0.072, 0.014, 0.131, body);
      for (const side of [-1, 1]) {
        for (const dir of [-1, 1]) {
          const dx = dir * length * 0.29,
            dz = 0.066 * side;
          put(
            tires,
            x + dx * Math.cos(a) + dz * Math.sin(a),
            0.048,
            z - dx * Math.sin(a) + dz * Math.cos(a),
            0.034,
            0.034,
            0.021,
            "#132231",
            a,
          );
          part(dx, 0.048, side * 0.078, 0.026, 0.026, 0.004, "#acb5be");
        }
        part(
          0,
          0.114,
          0.068 * side,
          length * 0.99,
          0.021,
          0.006,
          medical ? "#ee3128" : "#fff5c2",
        );
        part(
          length / 2 - 0.04,
          0.2,
          0.037 * side,
          0.038,
          0.03,
          0.056,
          (Math.floor((t + u) * 3) + i) % 2 === Number(side > 0)
            ? "#5af6ff"
            : "#fc3323",
        );
        part(length / 2, 0.103, 0.042 * side, 0.007, 0.025, 0.028, "#fff3c3");
      }
      if (bus) {
        for (const side of [-1, 1])
          for (let j = 0; j < 6; j++)
            part(
              -0.17 + j * 0.049,
              0.157,
              side * 0.067,
              0.041,
              0.045,
              0.005,
              "#142e44",
            );
        part(-0.038, 0.191, 0, 0.19, 0.014, 0.077, "#d7e7ee");
      }
      if (medical) {
        part(-0.037, 0.19, 0, 0.106, 0.01, 0.032, "#e03027");
        part(-0.037, 0.19, 0, 0.032, 0.01, 0.102, "#e03027");
      }
      if (truck) {
        for (const side of [-1, 1])
          part(-0.04, 0.204, side * 0.033, 0.24, 0.017, 0.012, "#e0e8ed");
        for (let j = 0; j < 6; j++)
          part(-0.15 + 0.041 * j, 0.204, 0, 0.011, 0.008, 0.068, "#dee6f0");
        if (status === "Spraying")
          for (let j = 0; j < 25; j++) {
            const q = frac(j / 25 + u * 1.5);
            put(
              spray,
              T.MathUtils.lerp(x, xOf(target), q) + 0.02 * Math.sin(j),
              0.22 * (1 - q) + 1.55 * q * (1 - q),
              T.MathUtils.lerp(z, zOf(target), q) + 0.03 * Math.cos(j),
              0.018,
              0.017,
              0.018,
              "#8bf5ff",
            );
          }
      }
    }
    for (const m of [
      walkers,
      heads,
      limbs,
      cars,
      drops,
      spray,
      tires,
      accessories,
      shades,
      highlights,
    ])
      dirty(m);
    renderer.render(scene, camera);
    cancelAnimationFrame(raf);
    if (playing && u < 1) raf = requestAnimationFrame(draw);
  }
  let dragging = false,
    sx = 0,
    sy = 0,
    total = 0;
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    dragging = true;
    sx = e.clientX;
    sy = e.clientY;
    total = 0;
  };
  canvas.onpointermove = (e) => {
    if (
      !dragging ||
      ["Ride", "Street", "Tour", "Place"].includes(latest.cameraMode)
    )
      return;
    const dx = e.clientX - sx,
      dy = e.clientY - sy;
    total += Math.abs(dx) + Math.abs(dy);
    sx = e.clientX;
    sy = e.clientY;
    const a = (latest.angle * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a),
      v = dy / (latest.top ? 1 : 0.648);
    pan.x = T.MathUtils.clamp(pan.x - radius * (c * dx + s * v), -5.6, 5.6);
    pan.z = T.MathUtils.clamp(pan.z - radius * (-s * dx + c * v), -3.6, 3.6);
    cameraUpdate();
    draw();
  };
  canvas.onpointercancel = () => {
    dragging = false;
  };
  canvas.onpointerup = (e) => {
    dragging = false;
    if (total > 6) return;
    if (["Ride", "Street", "Tour"].includes(latest.cameraMode)) return;
    const rect = canvas.getBoundingClientRect();
    if (pick) {
      pick.pick(e.clientX - rect.left, e.clientY - rect.top);
      return;
    }
    const ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - rect.left) / width) * 2 - 1,
        1 - ((e.clientY - rect.top) / height) * 2,
      ),
      camera,
    );
    const hit = new T.Vector3();
    if (!ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), hit))
      return;
    const dist = (i: number) => Math.hypot(hit.x - xOf(i), hit.z - zOf(i));
    const n = nodes.reduce((a, b) => (dist(a) < dist(b) ? a : b));
    latest.select(dist(n) < 0.76 ? n : -1);
  };
  const resize = new ResizeObserver(() => {
    if (latest) {
      cameraUpdate();
      draw();
    }
  });
  resize.observe(host);
  return {
    update(p: Props) {
      if (
        !latest ||
        latest.run !== p.run ||
        latest.t !== p.t ||
        latest.playing !== p.playing ||
        latest.duration !== p.duration
      )
        start = performance.now();
      if (!latest || latest.reset !== p.reset || latest.track !== p.track)
        pan.set(0, 0, 0);
      latest = p;
      cameraUpdate();
      environment();
      draw();
    },
    destroy() {
      cancelAnimationFrame(raf);
      resize.disconnect();
      scene.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose();
          o.material.dispose();
          if (o instanceof T.InstancedMesh) o.dispose();
        }
        if (o instanceof T.DirectionalLight) o.shadow.dispose();
      });
      renderer.dispose();
      host.replaceChildren();
    },
  };
}
export function Waterfront(props: Props) {
  const ref = useRef<HTMLDivElement>(null),
    engine = useRef<ReturnType<typeof setup> | null>(null);
  const [fallback, set] = useState(false);
  useEffect(() => {
    try {
      engine.current = setup(
        ref.current!,
        new T.WebGLRenderer({
          antialias: true,
          powerPreference: "high-performance",
        }),
        props.run.city,
        props.run.frames[0].grid,
      );
    } catch {
      set(true);
    }
    return () => engine.current?.destroy();
  }, []);
  useEffect(() => {
    engine.current?.update(props);
  });
  return fallback ? (
    <>
      <City {...props} />
      <div className="fallback">Basic map · WebGL unavailable</div>
    </>
  ) : (
    <div className="harbor" ref={ref} />
  );
}
