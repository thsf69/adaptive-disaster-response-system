import * as T from "three";
import { useState, useEffect, useRef } from "react";
import { sites, links, xOf, zOf, nodes, type Run } from "./model";
import { build } from "./district";
import { City } from "./City";

type Props = {
  reset: number;
  run: Run;
  t: number;
  angle: number;
  top: boolean;
  forecast: boolean;
  off: number;
  playing: boolean;
  duration: number;
  focus: number;
  select: (n: number) => void;
  zoom: number;
  layer: boolean;
};
const origin = new T.Vector3(5.65, 0, 3.56);
function setup(host: HTMLDivElement, renderer: T.WebGLRenderer) {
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
  const camera = new T.OrthographicCamera(-7, 7, 5, -5, 0.1, 70);
  build(scene);
  // Vertex alpha interpolates local flood intensity continuously between gauges.
  const surface = new T.PlaneGeometry(1, 1, 11, 7);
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
  const walkers = pool(sphere, 1900),
    heads = pool(sphere, 1900),
    stripe = pool(cube, 1200),
    cars = pool(cube, 120),
    water = pool(cube, 500, 0.56),
    fire = pool(flame, 500),
    smoke = pool(sphere, 600, 0.32);
  const mat = new T.Matrix4(),
    col = new T.Color(),
    size = new T.Vector3();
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
  ) {
    mat.makeRotationY(angle);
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
  function cameraUpdate() {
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
    camera.position.copy(target).addScaledVector(dir, 22);
    camera.lookAt(target);
    Object.assign(camera, {
      left: -span / 2,
      right: span / 2,
      top: (radius * height) / 2,
      bottom: (-radius * height) / 2,
    });
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    tags.forEach((tag, i) => {
      const n = sites[i],
        p = new T.Vector3(xOf(n), 0.18, zOf(n)).project(camera);
      tag.style.left = (p.x + 1) * 50 + "%";
      tag.style.top = (1 - p.y) * 50 + "%";
      tag.classList.toggle("halt", latest.t >= 5 && latest.off === i);
    });
  }
  function environment() {
    const { run, t, forecast, layer, focus } = latest,
      f = run.frames[t];
    ring.visible = focus >= 0;
    if (focus >= 0) ring.position.set(xOf(focus), 0.06, zOf(focus));
    for (const m of [stripe, water, fire, smoke]) m.count = 0;
    links.forEach(([a, b], k) => {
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
      const height = forecast
        ? Math.max(
            0,
            Math.min(
              1,
              h.water +
                2 * (h.water - run.frames[Math.max(0, t - 1)].hazards[i].water),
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
    f.hazards.forEach((h, i) => {
      const x = xOf(i),
        z = zOf(i),
        v = forecast ? f.prediction[i] : f.risk[i];
      if (v < 0.16) return;
      const flood = h.water >= h.quake && h.water >= h.fire;
      if (flood) {
        for (let j = 0; j < 3; j++)
          put(
            water,
            x + 0.21 * Math.cos(i + j),
            0.029 + v * 0.065,
            z + 0.15 * Math.sin(i + 3 * j),
            0.115,
            0.004,
            0.015,
            "#c0fcff",
          );
      } else if (h.fire > 0) {
        for (let j = 0; j < 4; j++) {
          const u = x + 0.17 * Math.cos(i + 2 * j),
            w = z + 0.17 * Math.sin(i + 2 * j);
          const heat = v * (0.32 + 0.25 * Math.sin(j + i) ** 2);
          put(
            fire,
            u,
            0.05 + heat / 2,
            w,
            0.094,
            heat,
            0.094,
            j % 2 ? "#ff641c" : "#ffbb19",
          );
          put(
            smoke,
            u + v * 0.09 * j,
            0.1 + heat + j * v * 0.16,
            w,
            0.21 * v,
            0.26 * v,
            0.22 * v,
            j % 2 ? "#5a4e50" : "#756968",
          );
        }
      } else {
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
    walkers.count = heads.count = cars.count = 0;
    if (layer)
      f.positions.forEach((n, id) => {
        if (n < 0) return;
        const person = run.people[id],
          to = run.frames[t + 1]?.positions[id] ?? n;
        const end = to < 0 ? person.node : to;
        const progress = Math.max(
          0,
          Math.min(1, (u - (0.1 * (id % 4)) / 4) / 0.93),
        );
        const x =
            xOf(n) +
            (xOf(end) - xOf(n)) * progress +
            0.079 * Math.sin(id * 4.8),
          z =
            zOf(n) +
            (zOf(end) - zOf(n)) * progress +
            0.077 * Math.cos(id * 13.1);
        const y = 0.102 + 0.006 * Math.sin(progress * Math.PI * 8 + id);
        put(
          walkers,
          x,
          y,
          z,
          0.022,
          0.039,
          0.022,
          person.slow ? "#bd6cff" : "#fffcdf",
        );
        put(
          heads,
          x,
          y + 0.05,
          z,
          0.017,
          0.019,
          0.017,
          person.slow ? "#f6dfff" : "#fffef8",
        );
      });
    for (const { node: n, to } of f.vehicles) {
      const x = xOf(n) + (xOf(to) - xOf(n)) * u,
        z = zOf(n) + (zOf(to) - zOf(n)) * u,
        hor = zOf(n) === zOf(to);
      put(
        cars,
        x,
        0.126,
        z,
        hor ? 0.205 : 0.105,
        0.086,
        hor ? 0.105 : 0.205,
        "#f9faf6",
      );
      put(
        cars,
        x,
        0.163,
        z,
        hor ? 0.213 : 0.11,
        0.028,
        hor ? 0.11 : 0.213,
        "#e73d2c",
      );
      put(cars, x, 0.19, z, 0.107, 0.037, 0.08, "#17427e");
      put(cars, x + 0.03, 0.216, z, 0.035, 0.014, 0.036, "#58dfff");
      put(cars, x - 0.03, 0.216, z, 0.035, 0.014, 0.036, "#ff2d15");
    }
    for (const m of [walkers, heads, cars]) dirty(m);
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
    if (!dragging) return;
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
    const rect = canvas.getBoundingClientRect();
    const ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - rect.left) / width) * 2 - 1,
        1 - ((e.clientY - rect.top) / height) * 2,
      ),
      camera,
    );
    const hit = new T.Vector3();
    ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), hit);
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
      if (!latest || latest.reset !== p.reset) pan.set(0, 0, 0);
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
