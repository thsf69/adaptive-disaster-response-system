import * as T from "three";
import { bridges, links, roadType, xOf, zOf, xs, zs, sites } from "./model";

// Compact instance batches keep thousands of architectural details in a few draws.
export class Batch {
  transforms: T.Matrix4[] = [];
  colors: T.Color[] = [];
  constructor(public geometry: T.BufferGeometry) {}
  add(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    rotation = 0,
  ) {
    const mat = new T.Matrix4().makeRotationY(rotation);
    mat.scale(new T.Vector3(w, h, d));
    mat.setPosition(x, y, z);
    this.transforms.push(mat);
    this.colors.push(new T.Color(color));
  }
  bake(scene: T.Scene, shadow = true) {
    const mesh = new T.InstancedMesh(
      this.geometry,
      new T.MeshLambertMaterial(),
      this.colors.length,
    );
    this.transforms.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, this.colors[i]);
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}
export function build(scene: T.Scene) {
  let seed = 8329;
  const rnd = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const pick = (colors: string[]) => colors[Math.floor(rnd() * colors.length)];
  const mass = new Batch(new T.BoxGeometry()),
    detail = new Batch(new T.BoxGeometry()),
    leaf = new Batch(new T.IcosahedronGeometry(1, 0)),
    roof = new Batch(new T.ConeGeometry(0.71, 1, 4));
  const box = mass.add.bind(mass),
    trim = detail.add.bind(detail);
  const tree = (x: number, z: number, s = 0.075) => {
    trim(x, 0.079, z, 0.019, 0.133, 0.019, "#715445");
    leaf.add(
      x,
      0.064 + s,
      z,
      s * 0.73,
      s,
      s * 0.73,
      pick(["#497e4a", "#2b7058", "#66964a", "#8da948", "#366842"]),
      rnd() * 4,
    );
  };
  const water = "#287e9b",
    lawn = "#8aa773",
    concrete = "#bdbbb2",
    road = "#474f59";
  // Surrounding terrain and a continuous river, with quays underneath each bridge.
  box(5, -0.29, 3.55, 110, 0.32, 110, water);
  for (const bank of [-1, 1]) {
    box(5, -0.275, 3.55 + bank * 25.43, 110, 0.53, 50, "#85a077");
    box(5, -0.088, 3.55 + bank * 0.46, 90, 0.18, 0.061, "#929390");
    box(5, 0.003, 3.55 + bank * 0.52, 90, 0.012, 0.1, concrete);
    for (let j = 0; j < 85; j++)
      if (!bridges.some((i) => Math.abs(xs[i] - (j * 0.22 - 3.6)) < 0.17))
        tree(j * 0.22 - 3.6, 3.55 + bank * 0.56, 0.055 + rnd() * 0.026);
  }
  for (let j = 0; j < 400; j++)
    trim(
      rnd() * 17 - 3,
      -0.127,
      3.55 + (rnd() - 0.5) * 0.8,
      0.018 + rnd() * 0.18,
      0.002,
      0.005,
      pick(["#65c5c8", "#3794b0", "#3aa2b2"]),
    );
  for (let j = 0; j < 5; j++) {
    const x = [0.24, 1.55, 4.38, 7.73, 10.9][j],
      z = 3.55 + (j % 2 ? 0.21 : -0.21);
    box(x, -0.106, z, 0.31, 0.045, 0.089, "#d9e3de");
    box(x, -0.064, z, 0.16, 0.049, 0.07, "#f6ede0");
    trim(x, -0.035, z, 0.11, 0.014, 0.065, "#b85032");
  }
  const homes = ["#ecc6a1", "#ebe2ce", "#dcd4bf", "#e6ede8", "#ccac92"];
  function house(x: number, z: number, w: number, d: number) {
    const h = 0.09 + rnd() * 0.11;
    box(x, 0.019 + h / 2, z, w, h, d, pick(homes));
    roof.add(
      x,
      0.019 + h + 0.037,
      z,
      w + 0.023,
      0.083,
      d + 0.023,
      pick(["#b65436", "#d27a50", "#993f36", "#647286", "#e69562"]),
      Math.PI / 4,
    );
    trim(x + w * 0.27, h + 0.069, z, 0.027, 0.08, 0.027, "#b89a80");
    for (const side of [-1, 1])
      for (const dx of [-0.27, 0.27])
        trim(
          x + dx * w,
          0.02 + h * 0.5,
          z + side * d * 0.5,
          0.048,
          0.043,
          0.008,
          "#384f5c",
        );
  }
  function tower(
    x: number,
    z: number,
    w: number,
    d: number,
    levels: number,
    glass: boolean,
  ) {
    const wall = glass
      ? pick(["#37627c", "#4a869a", "#387484", "#557996"])
      : pick(homes);
    const frame = glass ? "#8daeb9" : "#f1ede4";
    const h = levels * 0.085 + 0.03;
    box(x, h / 2 + 0.01, z, w, h, d, wall);
    for (let j = 0; j < levels; j++) {
      const y = 0.063 + j * 0.085;
      if (glass) trim(x, y, z, w + 0.008, 0.012, d + 0.008, frame);
      else {
        trim(x, y, z, w + 0.004, 0.037, d + 0.004, "#486170");
        trim(x, y - 0.022, z, w + 0.019, 0.01, d + 0.019, frame);
      }
    }
    for (let j = -2; j <= 2; j++) {
      const th = glass ? 0.007 : 0.021;
      trim(x + w * j * 0.222, h / 2 + 0.018, z, th, h, d + 0.012, frame);
      trim(x, h / 2 + 0.018, z + d * j * 0.222, w + 0.012, h, th, frame);
    }
    box(x, h + 0.023, z, w + 0.025, 0.028, d + 0.025, frame);
    trim(x, h + 0.039, z, w * 0.86, 0.008, d * 0.86, "#7b8589");
    box(x + w * 0.14, h + 0.072, z, w * 0.38, 0.068, d * 0.38, "#ccd2cd");
    trim(x - w * 0.24, h + 0.057, z - d * 0.22, 0.054, 0.039, 0.075, "#e0e7df");
    if (levels > 9) trim(x, h + 0.197, z, 0.01, 0.27, 0.01, "#36434a");
  }
  // Context outside the simulated district is decorative only.
  for (let j = -4; j < 11; j++)
    for (let i = -6; i < 17; i++) {
      if ((i >= 0 && i < 11 && j >= 0 && j < 7) || j === 3) continue;
      const x = i < 0 ? i + 0.5 : i >= 11 ? i + 0.8 : (xs[i] + xs[i + 1]) / 2;
      const z = j < 0 ? j + 0.5 : j >= 7 ? j + 0.62 : (zs[j] + zs[j + 1]) / 2;
      const w = i < 0 || i >= 11 ? 1 : xs[i + 1] - xs[i],
        d = j < 0 || j >= 7 ? 1 : zs[j + 1] - zs[j];
      trim(x, -0.003, z, w + 0.012, 0.01, d + 0.012, "#687379");
      trim(x, 0.005, z, w - 0.13, 0.011, d - 0.13, "#99ae88");
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          const u = x + a * w * 0.205,
            v = z + b * d * 0.2;
          if (rnd() < 0.6) tree(u, v, 0.13);
          else {
            const h = 0.09 + rnd() * 0.32;
            if (i >= -2 && i < 13 && j >= -2 && j < 9) {
              if (h < 0.23) house(u, v, w * 0.31, d * 0.29);
              else tower(u, v, w * 0.31, d * 0.29, Math.round(h * 10), false);
              continue;
            }
            box(
              u,
              h / 2,
              v,
              w * 0.31,
              h,
              d * 0.29,
              pick(["#a3aaac", "#b8b4ab", "#d4cab4", "#a5b6b6"]),
            );
            trim(u, h + 0.013, v, w * 0.33, 0.025, d * 0.32, "#d4d5cb");
          }
        }
    }
  for (let j = 0; j < 7; j++)
    for (let i = 0; i < 11; i++) {
      if (j === 3) continue;
      const x = (xs[i] + xs[i + 1]) / 2,
        z = (zs[j] + zs[j + 1]) / 2,
        w = xs[i + 1] - xs[i] - 0.24,
        d = zs[j + 1] - zs[j] - 0.24;
      const park = [1, 17, 29, 45, 59, 75].includes(j * 11 + i);
      box(x, 0.005, z, w + 0.06, 0.027, d + 0.06, concrete);
      box(x, 0.019, z, w, 0.006, d, park || j > 4 || i < 3 ? lawn : "#b4b8b8");
      if (park) {
        trim(x, 0.025, z, w, 0.005, 0.048, "#dfd8c1");
        trim(x, 0.025, z, 0.048, 0.005, d, "#dfd8c1");
        for (let k = 0; k < 21; k++) {
          const u = (rnd() - 0.5) * w,
            v = (rnd() - 0.5) * d;
          if (Math.min(Math.abs(u), Math.abs(v)) > 0.05)
            tree(x + u, z + v, rnd() * 0.09 + 0.06);
        }
      } else if (i === 8 && j === 5) {
        box(x, 0.025, z, w * 0.9, 0.01, d * 0.91, "#f4f1d3");
        trim(x, 0.035, z, w * 0.88, 0.012, d * 0.88, "#439259");
        trim(x, 0.043, z, w * 0.88, 0.005, 0.013, "#f4f1d3");
        for (const s of [-1, 1])
          box(x, 0.055, z + s * d * 0.435, 0.15, 0.05, 0.024, "#fafafa");
      } else if (i < 3 || (j >= 5 && i < 8) || i === 10) {
        for (const a of [-1, 1])
          for (const b of [-1, 1]) {
            house(x + w * 0.25 * a, z + d * 0.25 * b, w * 0.35, d * 0.32);
            tree(x + a * w * 0.42, z + b * d * 0.046);
          }
      } else if (i >= 4 && i <= 7 && j <= 2) {
        const levels = 4 + Math.floor(rnd() * 8);
        tower(x - w * 0.19, z + 0.04, w * 0.45, d * 0.6, levels, true);
        tower(
          x + w * 0.27,
          z - d * 0.15,
          w * 0.31,
          d * 0.46,
          Math.max(3, levels - 4),
          rnd() > 0.5,
        );
        for (let q = 0; q < 4; q++)
          tree(x + w * (0.14 + q * 0.085), z + d * 0.33, 0.067);
      } else {
        tower(
          x - w * 0.22,
          z,
          w * 0.37,
          d * 0.74,
          2 + Math.floor(rnd() * 4),
          false,
        );
        tower(
          x + w * 0.23,
          z - d * 0.13,
          w * 0.35,
          d * 0.5,
          2 + Math.floor(rnd() * 4),
          false,
        );
        tree(x + w * 0.29, z + d * 0.29);
      }
    }
  links.forEach(([a, b], k) => {
    const x = (xOf(a) + xOf(b)) / 2,
      z = (zOf(a) + zOf(b)) / 2,
      horizontal = b - a === 1;
    const length = horizontal ? xOf(b) - xOf(a) : zOf(b) - zOf(a);
    const bridge = roadType[k] === "Bridge",
      w = roadType[k] === "Local" ? 0.132 : 0.181;
    function strip(
      u: number,
      v: number,
      l: number,
      d: number,
      y: number,
      h: number,
      c: string,
    ) {
      trim(
        x + (horizontal ? u : v),
        y,
        z + (horizontal ? v : u),
        horizontal ? l : d,
        h,
        horizontal ? d : l,
        c,
      );
    }
    strip(0, 0, length + 0.013, w, 0.005, 0.012, road);
    for (let m = -3; m <= 3; m++)
      strip(
        m * length * 0.103,
        0,
        length * 0.049,
        0.006,
        0.013,
        0.002,
        "#f2cf83",
      );
    for (const side of [-1, 1]) {
      strip(
        0,
        side * (w / 2 - 0.012),
        length - 0.2,
        0.005,
        0.014,
        0.002,
        "#e5e5d9",
      );
      for (let n = -3; n <= 3; n++)
        strip(
          side * (length / 2 - 0.119),
          n * 0.015,
          0.035,
          0.009,
          0.014,
          0.002,
          "#e2e5de",
        );
      if (bridge) {
        if (a % 12 === 5) {
          // Twin pylons and stay cables on the central crossing.
          const red = "#e75d36";
          box(x, 0.325, z + side * 0.245, 0.275, 0.036, 0.039, red);
          for (const lateral of [-0.11, 0.11]) {
            const u = x + lateral;
            box(u, 0.18, z + side * 0.245, 0.034, 0.44, 0.039, red);
            for (let m = 1; m < 6; m++) {
              const dz = side * (m - 3) * 0.109,
                dy = 0.305 - 0.021 * Math.abs(m - 3);
              const beam = new T.Matrix4().makeRotationX(Math.atan2(-dz, dy));
              beam.scale(new T.Vector3(0.009, Math.hypot(dy, dz), 0.009));
              beam.setPosition(u, 0.055 + dy / 2, z + side * 0.245 + dz / 2);
              detail.transforms.push(beam);
              detail.colors.push(new T.Color("#fff5dc"));
            }
          }
        }
        strip(0, side * 0.101, length - 0.21, 0.016, 0.02, 0.051, "#e7dac2");
        strip(0, side * 0.101, length - 0.21, 0.019, 0.053, 0.016, "#b55b35");
        box(x, -0.069, z + side * 0.23, 0.174, 0.139, 0.094, "#b4b8ba");
      } else if (rnd() > 0.32) {
        const u = length * (rnd() * 0.51 - 0.255),
          v = side * w * 0.34;
        strip(
          u,
          v,
          0.093,
          0.038,
          0.032,
          0.034,
          pick(["#e6ded2", "#314659", "#c48042", "#7693a1"]),
        );
        strip(u, v, 0.055, 0.034, 0.052, 0.018, "#344754");
        strip(u, v, 0.035, 0.035, 0.063, 0.009, "#d3d3ce");
      }
    }
  });
  for (const n of sites) {
    const x = xOf(n) + (n % 12 === 0 ? -0.265 : 0.265),
      z = zOf(n);
    box(x, 0.052, z, 0.33, 0.113, 0.43, "#e1ebe2");
    box(x, 0.12, z, 0.36, 0.026, 0.45, "#008b79");
    trim(x, 0.136, z, 0.24, 0.007, 0.063, "white");
    trim(x, 0.136, z, 0.063, 0.007, 0.24, "white");
  }
  mass.bake(scene);
  lightDistrict(scene);
  detail.bake(scene, false);
  leaf.bake(scene);
  roof.bake(scene);
}
function lightDistrict(scene: T.Scene) {
  const key = new T.DirectionalLight(0xffeed4, 2.2);
  key.position.set(-3, 12, 8);
  key.target.position.set(5.6, 0, 3.5);
  key.castShadow = true;
  Object.assign(key.shadow.camera, {
    left: -8,
    right: 8,
    top: 7,
    bottom: -7,
    near: 1,
    far: 35,
  });
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.normalBias = 0.006;
  key.shadow.bias = -0.0003;
  scene.add(key, key.target, new T.HemisphereLight(0xf2fbff, 0xc0cad9, 1.66));
}
