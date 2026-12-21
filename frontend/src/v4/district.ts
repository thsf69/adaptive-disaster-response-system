import * as T from "three";
import { parks, type Frame, roadType, xOf, zOf, xs, zs, sites } from "./model";

// Compact instance batches keep thousands of architectural details in a few draws.
export class Batch {
  mesh!: T.InstancedMesh;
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
    this.mesh = mesh;
    scene.add(mesh);
  }
}
import { landmark, wooded, restriction } from "./cities.ts";
export function build(scene: T.Scene, city: number, grid: Frame["grid"]) {
  const bridges = grid.spans.map((n) => n % 12),
    links = grid.pairs;
  let seed = 8329 + city * 123;
  const rnd = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const pick = (colors: string[]) => colors[Math.floor(rnd() * colors.length)];
  const mass = new Batch(new T.BoxGeometry()),
    detail = new Batch(new T.BoxGeometry()),
    leaf = new Batch(new T.IcosahedronGeometry(1, 0)),
    roof = new Batch(new T.ConeGeometry(0.71, 1, 4));
  const batches = [mass, detail, leaf, roof];
  const ranges: { b: number; start: number[]; end: number[]; stage: number }[] =
    [];
  const counts = () => batches.map((b) => b.colors.length);
  const lamps = new Batch(new T.BoxGeometry());
  const litBlocks: number[] = [];
  let block = -1;
  function glow(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const i = litBlocks.length;
    lamps.add(x, y, z, w, h, d, i % 5 === 0 ? "#c6e4ff" : "#ffce84");
    litBlocks.push(block);
  }
  const box = mass.add.bind(mass),
    trim = detail.add.bind(detail);
  const tree = (x: number, z: number, s = 0.075) => {
    // Cluster the crown around an exposed trunk. Do not consume the lot RNG.
    if (block >= 0)
      for (const side of [-1, 1]) {
        leaf.add(
          x + side * s * 0.44,
          0.064 + s * 0.78,
          z + side * s * 0.2,
          s * 0.56,
          s * 0.69,
          s * 0.48,
          side < 0 ? "#307258" : "#679749",
          x + side * z,
        );
      }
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
  const water = "#126c88",
    lawn = "#81a66c",
    concrete = "#bdbbb2",
    road = "#404957";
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
  // Preserve the district layout formerly seeded after 400 water strokes.
  for (let j = 0; j < 1600; j++) rnd();
  for (let j = 0; j < 5; j++) {
    const x = [0.24, 1.55, 4.38, 7.73, 10.9][j],
      z = 3.55 + (j % 2 ? 0.21 : -0.21);
    box(x, -0.106, z, 0.31, 0.045, 0.089, "#d9e3de");
    box(x, -0.064, z, 0.16, 0.049, 0.07, "#f6ede0");
    trim(x + 0.037, 0.021, z, 0.007, 0.135, 0.007, "#25334a");
    trim(x + 0.012, 0.068, z, 0.052, 0.029, 0.006, "#f28f46");
    for (const side of [-1, 1])
      trim(x, -0.064, z + side * 0.036, 0.108, 0.024, 0.004, "#14546e");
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
    if (block >= 0) {
      trim(x, 0.062, z + d * 0.5, 0.036, 0.082, 0.011, "#735343");
      trim(x, 0.108, z + d * 0.5 + 0.009, 0.064, 0.008, 0.029, "#faefd6");
      trim(x, 0.026, z + d * 0.5 + 0.013, 0.065, 0.012, 0.042, "#aaa99c");
      for (const side of [-1, 1])
        trim(
          x + 0.5 * w * side,
          h * 0.54 + 0.022,
          z,
          0.01,
          0.046,
          d * 0.36,
          "#43647b",
        );
    }
    if ((x * 173) % 1 < 0.66)
      glow(x + w * 0.27, 0.02 + h * 0.5, z + d * 0.5, 0.04, 0.034, 0.011);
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
      for (let k = -1; k <= 1; k++) {
        if (Math.abs(Math.sin(x * 745 + z * 6 + k * 2 + j * 0.73)) > 0.69)
          glow(
            x + (k + 0.5) * w * 0.222,
            y,
            z + d / 2,
            0.127 * w,
            0.026,
            0.012,
          );
        if (Math.abs(Math.cos(z * 87 - k + j * 53)) > 0.77)
          glow(
            x + w / 2,
            y,
            z + (k + 0.5) * d * 0.222,
            0.012,
            0.026,
            0.108 * d,
          );
      }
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
    if (block >= 0) {
      // Recessed entrances, a street canopy, roof services and solar collectors.
      trim(x, 0.065, z + d * 0.5, w * 0.37, 0.09, 0.014, "#244051");
      trim(
        x,
        0.116,
        z + d * 0.5 + 0.006,
        w * 0.48,
        0.012,
        0.051,
        glass ? "#47878e" : "#d8b571",
      );
      for (const side of [-1, 1]) {
        trim(
          x + side * w * 0.17,
          0.068,
          z + d * 0.5 + 0.021,
          0.012,
          0.094,
          0.012,
          "#d6e3de",
        );
        trim(
          x + side * w * 0.36,
          0.064,
          z + d * 0.5,
          w * 0.22,
          0.057,
          0.012,
          glass ? "#183e55" : "#3e5564",
        );
        trim(
          x + side * w * 0.46,
          h + 0.057,
          z,
          0.012,
          0.04,
          d * 0.91,
          "#c8d3d4",
        );
      }
      for (let j = 0; j < 4; j++)
        trim(
          x - w * 0.26,
          h + 0.061,
          z + d * (0.085 * j - 0.045),
          w * 0.29,
          0.013,
          d * 0.073,
          "#244c69",
        );
      if (glass) {
        for (const side of [-1, 1])
          trim(
            x + side * w * 0.41,
            h * 0.52,
            z + d * 0.502,
            0.015,
            h * 0.94,
            0.017,
            "#98dce6",
          );
        trim(x, h + 0.117, z, w * 0.65, 0.022, d * 0.61, "#77aaba");
      } else
        for (let j = 1; j < levels; j += 2) {
          trim(
            x,
            0.052 + j * 0.085,
            z + d * 0.5,
            w * 0.61,
            0.013,
            0.047,
            "#d9d0bb",
          );
          trim(
            x,
            0.075 + j * 0.085,
            z + d * 0.5 + 0.021,
            w * 0.61,
            0.029,
            0.004,
            "#859fa4",
          );
        }
    }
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
      block = j * 11 + i;
      const park = parks.includes(block);
      box(x, 0.005, z, w + 0.06, 0.027, d + 0.06, concrete);
      box(x, 0.019, z, w, 0.006, d, park || j > 4 || i < 3 ? lawn : "#b4b8b8");
      const start = counts();
      const use = landmark(city, block);
      if (use === "Hospital" || use === "School") {
        const clinic = use === "Hospital",
          height = clinic ? 0.44 : 0.22;
        const wall = clinic ? "#e1eeee" : "#d68759";
        const front = z - d * 0.2;
        box(x, height / 2 + 0.02, front, w * 0.86, height, d * 0.42, wall);
        box(
          x - w * 0.25,
          height * 0.38 + 0.02,
          z + d * 0.18,
          w * 0.36,
          height * 0.76,
          d * 0.43,
          wall,
        );
        // Side wing and main entrance face the approach from the river.
        for (let floor = 0; floor < (clinic ? 3 : 2); floor++) {
          const level = 0.071 + floor * 0.094;
          trim(
            x - w * 0.25,
            level,
            z + d * 0.18,
            w * 0.371,
            0.041,
            d * 0.442,
            "#427184",
          );
          trim(
            x - w * 0.25,
            level - 0.023,
            z + d * 0.18,
            w * 0.389,
            0.011,
            d * 0.457,
            "#baccce",
          );
          trim(x, level, front, w * 0.867, 0.042, d * 0.389, "#416174");
          glow(x - w * 0.35, level, z + d * 0.403, w * 0.085, 0.033, 0.008);
        }
        trim(
          x - w * 0.25,
          0.025 + height * 0.76,
          z + d * 0.18,
          w * 0.387,
          0.013,
          d * 0.467,
          "#c3cecc",
        );
        trim(
          x - w * 0.25,
          0.053 + height * 0.76,
          z + d * 0.18,
          w * 0.21,
          0.048,
          d * 0.18,
          "#8a9ca5",
        );
        for (const side of [-1, 1])
          trim(
            x - w * 0.25 + side * 0.044,
            0.08 + height * 0.76,
            z + d * 0.18,
            0.055,
            0.01,
            0.062,
            "#476575",
          );
        for (let j = 0; j < (clinic ? 4 : 2); j++) {
          for (const side of [-1, 1]) {
            const face = front + side * d * 0.211;
            trim(x, 0.085 + j * 0.1, face, w * 0.79, 0.052, 0.008, "#366885");
            for (const offset of [-0.32, -0.15, 0.03, 0.19, 0.32]) {
              trim(
                x + offset * w,
                0.085 + j * 0.1,
                face,
                0.012,
                0.066,
                0.014,
                wall,
              );
              if (rnd() > 0.6)
                glow(
                  x + (offset - 0.05) * w,
                  0.086 + j * 0.1,
                  face + side * 0.006,
                  w * 0.08,
                  0.042,
                  0.007,
                );
            }
          }
        }
        if (clinic) {
          // Covered hospital entrance, unmistakable when seen from the street.
          trim(x, 0.078, front - d * 0.21, w * 0.27, 0.114, 0.025, "#1a566d");
          trim(
            x,
            0.139,
            front - d * 0.265,
            w * 0.4,
            0.017,
            d * 0.14,
            "#12878c",
          );
          for (const side of [-1, 1])
            trim(
              x + w * 0.18 * side,
              0.081,
              front - d * 0.325,
              0.015,
              0.122,
              0.015,
              "#ededdb",
            );
          trim(x, 0.31, front - d * 0.222, 0.125, 0.125, 0.018, "#fff8e9");
          for (const j of [0, 1])
            trim(
              x,
              0.31,
              front - d * 0.222 - 0.011,
              j ? 0.025 : 0.092,
              j ? 0.092 : 0.025,
              0.007,
              "#d92433",
            );

          box(x, 0.47, front, w * 0.88, 0.02, d * 0.44, "#f4f6f1");
          for (const k of [0, 1])
            trim(
              x,
              0.49,
              front,
              k ? 0.062 : 0.21,
              0.017,
              k ? 0.21 : 0.062,
              "#e52f37",
            );
          trim(
            x + w * 0.2,
            0.028,
            z + d * 0.23,
            w * 0.42,
            0.013,
            d * 0.37,
            "#367476",
          );
          for (const a of [-1, 1])
            trim(
              x + w * (0.2 + 0.075 * a),
              0.038,
              z + d * 0.23,
              0.027,
              0.008,
              d * 0.23,
              "#fff1b2",
            );
          trim(
            x + w * 0.2,
            0.039,
            z + d * 0.23,
            w * 0.16,
            0.008,
            0.022,
            "#fff1b2",
          );
        } else {
          trim(x, 0.25, front, w * 0.9, 0.025, d * 0.45, "#983e2e");
          trim(
            x + w * 0.19,
            0.031,
            z + d * 0.24,
            w * 0.48,
            0.014,
            d * 0.37,
            "#fff8da",
          );
          for (const a of [-1, 1])
            trim(
              x + w * (0.19 + 0.116 * a),
              0.04,
              z + d * 0.24,
              w * 0.22,
              0.008,
              d * 0.34,
              "#4a9b91",
            );
          tree(x + w * 0.45, z + 0.02);
        }
      } else if (use === "Industry") {
        // Steel gantry above the container yard.
        for (const sign of [-1, 1]) {
          trim(
            x + sign * 0.43 * w,
            0.211,
            z + 0.32 * d,
            0.023,
            0.38,
            0.029,
            "#ff983e",
          );
          trim(
            x + sign * 0.43 * w,
            0.046,
            z + 0.32 * d,
            0.048,
            0.064,
            0.15,
            "#2e4654",
          );
        }
        trim(x, 0.395, z + 0.32 * d, w * 0.94, 0.036, 0.042, "#e68a3b");
        trim(x + 0.17 * w, 0.358, z + 0.32 * d, 0.09, 0.077, 0.069, "#f0bf62");
        trim(
          x + 0.17 * w,
          0.365,
          z + 0.32 * d + 0.036,
          0.072,
          0.041,
          0.006,
          "#29566d",
        );
        trim(x, 0.332, z + 0.32 * d, 0.008, 0.102, 0.008, "#383c44");
        box(x, 0.03, z, w, 0.021, d, "#91999d");
        for (const side of [-1, 1]) {
          const px = x + w * 0.21 * side;
          box(px, 0.14, z - d * 0.14, w * 0.39, 0.22, d * 0.52, "#aa7958");
          for (let j = -3; j <= 3; j++)
            trim(
              px + j * w * 0.055,
              0.257,
              z - d * 0.14,
              w * 0.056,
              j % 2 ? 0.015 : 0.023,
              d * 0.55,
              "#9eb4bb",
            );
          for (let j = 0; j < 4; j++)
            trim(
              px,
              0.064 + 0.047 * j,
              z + d * (0.22 + 0.105 * (j % 2)),
              w * 0.28,
              0.044,
              d * 0.1,
              ["#a03328", "#156888", "#d8773e", "#47586b"][j],
            );
        }
        for (let j = 0; j < 6; j++)
          trim(
            x - w * 0.32,
            0.288 + 0.061 * j,
            z - 0.17,
            0.07,
            0.063,
            0.07,
            j % 2 ? "#e1dbd2" : "#b34934",
          );
      } else if (wooded(city, block)) {
        box(x, 0.021, z, w, 0.02, d, lawn);
        house(x + w * 0.12, z, w * 0.38, d * 0.41);
        for (let j = 0; j < 14; j++)
          tree(
            x + w * (rnd() - 0.5),
            z + (j % 2 ? -1 : 1) * d * (0.24 + 0.19 * rnd()),
            0.084 + 0.075 * rnd(),
          );
      } else if (park) {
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
        for (const s of [-1, 1]) {
          for (let i = -1; i <= 1; i++) {
            trim(
              x + w * 0.47 * s,
              0.079,
              z + d * 0.285 * i,
              0.023,
              0.118,
              0.024,
              "#44565c",
            );
            glow(
              x + w * 0.47 * s,
              0.133,
              z + d * 0.285 * i,
              0.026,
              0.026,
              0.081,
            );
          }
          trim(x + w * 0.379 * s, 0.043, z, 0.01, 0.004, d * 0.81, "#e4edce");
          trim(x, 0.043, z + d * 0.4 * s, w * 0.76, 0.004, 0.01, "#e4edce");
          trim(x, 0.044, z + d * 0.29 * s, 0.226, 0.005, 0.009, "#e4edce");
          for (const side of [-1, 1])
            trim(
              x + 0.11 * side,
              0.044,
              z + d * 0.35 * s,
              0.008,
              0.005,
              d * 0.113,
              "#e4edce",
            );
        }
        for (let q = 0; q < 20; q++) {
          const phi = (q * Math.PI) / 10;
          trim(
            x + 0.069 * Math.cos(phi),
            0.045,
            z + 0.069 * Math.sin(phi),
            0.009,
            0.005,
            0.023,
            "#fafcf4",
            -phi,
          );
        }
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
      ranges.push({ b: block, start, end: counts(), stage: 0 });
    }
  block = -1;
  links.forEach(([a, b], k) => {
    const x = (xOf(a) + xOf(b)) / 2,
      z = (zOf(a) + zOf(b)) / 2,
      horizontal = b - a === 1;
    const length = horizontal ? xOf(b) - xOf(a) : zOf(b) - zOf(a);
    const bridge = roadType[k] === "Bridge",
      w = roadType[k] === "Local" ? 0.132 : 0.181;
    if (roadType[k] !== "Local") {
      const u = x + (horizontal ? 0 : 0.104),
        v = z + (horizontal ? 0.104 : 0);
      trim(u, 0.103, v, 0.009, 0.171, 0.009, "#4d555c");
      glow(u, 0.19, v, 0.029, 0.014, 0.029);
    }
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
    if (restriction(city, a, b)) {
      if (city === 2) {
        for (let i = -2; i <= 2; i++) tree(x, z + i * length * 0.146, 0.105);
      } else {
        for (let j = -4; j <= 4; j++)
          strip(0, j * 0.025, 0.164, 0.018, 0.018, 0.014, "#644639");
        for (const j of [-1, 1])
          strip(j * 0.047, 0, 0.018, 0.26, 0.031, 0.017, "#353f48");
      }
      return;
    }
    if (!bridge)
      for (const side of [-1, 1]) {
        strip(
          0,
          side * (w / 2 + 0.018),
          length - 0.215,
          0.036,
          0.012,
          0.013,
          "#c4c4b8",
        );
        if (roadType[k] === "Avenue" && (k + side) % 5 === 0) {
          for (const u of [-0.081, 0.081])
            strip(u, side * 0.108, 0.009, 0.009, 0.067, 0.111, "#384e59");
          strip(0, side * 0.112, 0.204, 0.062, 0.128, 0.013, "#2c8b93");
          strip(0, side * 0.115, 0.161, 0.034, 0.049, 0.013, "#966e4a");
          strip(0, side * 0.132, 0.161, 0.008, 0.072, 0.03, "#876449");
          glow(
            x + (horizontal ? 0 : side * 0.108),
            0.118,
            z + (horizontal ? side * 0.108 : 0),
            0.015,
            0.01,
            0.015,
          );
        }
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
        for (let j = -6; j <= 6; j++) {
          strip(j * 0.079, side * 0.096, 0.006, 0.007, 0.052, 0.067, "#dae3da");
          if (j % 3 === 0)
            glow(x + side * 0.096, 0.091, z + j * 0.079, 0.014, 0.015, 0.014);
        }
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
  // Civic buildings on the perimeter, outside the simulated road graph.
  for (const [x, z] of [
    [2.3, -0.7],
    [9.1, 7.9],
  ]) {
    box(x, 0.18, z, 0.81, 0.37, 0.48, "#f4f1e9");
    box(x, 0.38, z, 0.85, 0.035, 0.52, "#e1e4da");
    for (let j = 0; j < 3; j++)
      trim(x, 0.06 + j * 0.11, z, 0.813, 0.055, 0.484, "#598ba1");
    for (const w of [0.07, 0.28])
      trim(x, 0.405, z, w, 0.012, 0.35 - w, "#ed5247");
  }
  mass.bake(scene);
  const { key, sky } = lightDistrict(scene);
  detail.bake(scene, false);
  leaf.bake(scene);
  roof.bake(scene);
  lamps.bake(scene, false);
  const windows = new T.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
  });
  (lamps.mesh.material as T.Material).dispose();
  lamps.mesh.material = windows;
  lamps.mesh.frustumCulled = false;
  const rubble = new T.Color("#786354"),
    tint = new T.Color(),
    flat = new T.Matrix4();
  let lastLight = -1;
  return (damage: number[], night: number, rain: number) => {
    key.color
      .set("#ffeed4")
      .lerp(new T.Color("#ff9654"), Math.sin(night * Math.PI))
      .lerp(new T.Color("#94bfff"), night);
    const dusk = Math.sin(night * Math.PI);
    key.position.set(-3, 12 - 6.8 * dusk, 8 - 12 * dusk);
    key.intensity = (2.43 - 1.97 * night) * (1 - 0.46 * rain);
    key.shadow.camera.far = 45;
    key.shadow.camera.updateProjectionMatrix();
    sky.color.set("#f2fbff").lerp(new T.Color("#81b5fd"), night);
    sky.intensity = 1.66 - 1.12 * night;
    (scene.background as T.Color)
      .set("#aecad7")
      .lerp(new T.Color("#122441"), night);
    scene
      .fog!.color.copy(scene.background as T.Color)
      .lerp(new T.Color("#e6a075"), dusk * 0.45);
    windows.opacity = Math.min(1, night * 1.35);
    lamps.mesh.visible = night > 0;
    const shifted = lastLight !== night;
    let changed = false;
    for (const group of ranges) {
      const stage = damage[group.b] === 1 ? 2 : damage[group.b] > 0.28 ? 1 : 0;
      if (stage === group.stage) continue;
      group.stage = stage;
      changed = true;
      batches.forEach((batch, j) => {
        for (let i = group.start[j]; i < group.end[j]; i++) {
          const height =
            stage === 2
              ? 0.08 + 0.13 * Math.sin(i * 0.86) ** 2
              : stage === 1
                ? 0.87
                : 1;
          flat.makeScale(1, height, 1);
          flat.elements[13] = 0.02 * (1 - height);
          batch.mesh.setMatrixAt(i, flat.multiply(batch.transforms[i]));
          batch.mesh.setColorAt(
            i,
            tint.copy(batch.colors[i]).lerp(rubble, stage * 0.43),
          );
        }
        batch.mesh.instanceMatrix.needsUpdate = true;
        batch.mesh.instanceColor!.needsUpdate = true;
      });
    }
    if (night > 0 && (changed || lastLight <= 0)) {
      lamps.mesh.count = 0;
      litBlocks.forEach((b, i) => {
        if (b >= 0 && damage[b] > 0.28) return;
        const j = lamps.mesh.count++;
        lamps.mesh.setMatrixAt(j, lamps.transforms[i]);
        lamps.mesh.setColorAt(j, lamps.colors[i]);
      });
      lamps.mesh.instanceMatrix.needsUpdate = true;
      lamps.mesh.instanceColor!.needsUpdate = true;
    }
    lastLight = night;
    return changed || shifted;
  };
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
  const sky = new T.HemisphereLight(0xf2fbff, 0xc0cad9, 1.66);
  scene.add(key, key.target, sky);
  return { key, sky };
}
