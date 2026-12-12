// The replay drawn in 3D with three.js. Data coordinates are OpenF1's (1 unit = 0.1 m); the scene is in
// metres: X = x / 10, Z = -y / 10, Y up. Only the cars' places along the track are measured. The road's
// width, the kerbs, gravel, walls, grandstands and trees are placed by rule around the outline, the
// circuit is flat (no height in silver), and there is no pit lane.
// The car is one received model (web copy made by assets_src/car/web_model.py on the PC: nose to +X,
// 1 long, standing on 0), its red body repainted per team. The model's wheels are part of its one skin and
// cannot turn, so they are cut away here and wheels made in code take their place: those roll with the
// distance covered and the front pair steers with the bend of the path.

import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import carUrl from "./car.glb?url";
import { pointAt, project, type Track } from "./track";

export type CarNow = { id: string; x: number; y: number; /** degrees */ heading: number; speed: number };
export type View = "chase" | "high" | "tv";
export type Scene = {
  draw(cars: CarNow[], follow: string | null, view: View): void;
  dispose(): void;
};

const ROAD = 15; // metres; real circuits are 12 to 15
const CAR = 5.6; // metres long
const H = ROAD / 2;
const VERGE = 5; // grass between the road and the wall
const TRAP = 14; // gravel added beyond the verge in corners
const STEP = 20; // a point of the drawn circuit every 2 m
const GREY = "888888";
// The model's wheels, measured on the web copy (car 1 long): centre along and up, radius, and how far from
// the middle the inner and outer faces are.
const WHEELS = [
  { x: 0.2435, y: 0.106, r: 0.104, in: 0.16, out: 0.3, front: true },
  { x: -0.308, y: 0.131, r: 0.127, in: 0.14, out: 0.334, front: false },
];
const WHEELBASE = (WHEELS[0]!.x - WHEELS[1]!.x) * CAR;
const MAX_TURN = 0.5; // radians a wheel is drawn turning per frame: under half the gap between its marks

const at3 = (x: number, y: number, h = 0) => new THREE.Vector3(x / 10, h, -y / 10);
const colour = (hex: number) => new THREE.Color(hex);

/** A small repeatable random source, so the scenery is the same every time. */
function random(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

type Dense = { x: number; y: number; nx: number; ny: number };

/** The outline resampled every STEP, with the left direction, where it bends, and the edge of the run-off. */
function densify(track: Track) {
  const n = Math.max(8, Math.floor(track.lap / STEP));
  const raw = Array.from({ length: n }, (_, i) => pointAt(track, i * STEP));
  const pt = (i: number) => raw[((i % n) + n) % n]!;
  const dense: Dense[] = raw.map((p, i) => {
    const a = pt(i - 2);
    const b = pt(i + 2);
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: p.x, y: p.y, nx: -(b.y - a.y) / l, ny: (b.x - a.x) / l };
  });
  const bend = raw.map((_, i) => {
    const a = pt(i - 5);
    const b = pt(i);
    const c = pt(i + 5);
    const d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
    return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > 0.1;
  });
  const near = (flags: boolean[], i: number, reach: number) => {
    let count = 0;
    for (let k = -reach; k <= reach; k++) if (flags[(((i + k) % n) + n) % n]) count++;
    return count;
  };
  const corner = bend.map((_, i) => near(bend, i, 12) > 0);
  // the gravel's width eases in and out of a corner, so nothing ends in a step
  const trap = corner.map((_, i) => (near(corner, i, 15) / 31) * TRAP);
  const at = (i: number) => dense[((i % n) + n) % n]!;
  const edge = (i: number) => H + VERGE + trap[((i % n) + n) % n]!;
  return { n, at, corner, trap, edge };
}

function speckled(base: string, dots: number, strength = 0.5): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  const rnd = random(7);
  for (let i = 0; i < dots; i++) {
    const v = Math.floor(rnd() * 70);
    g.fillStyle = `rgba(${v},${v},${v},${strength})`;
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The model without the triangles of its four wheels. */
function withoutWheels(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source.clone();
  const pos = g.getAttribute("position");
  const keep: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const z = Math.abs(pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    if (!WHEELS.some((w) => z > w.in - 0.012 && Math.hypot(x - w.x, y - w.y) < w.r * 1.07)) keep.push(i, i + 1, i + 2);
  }
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const from = g.getAttribute(name);
    const data = new Float32Array(keep.length * from.itemSize);
    keep.forEach((v, k) => {
      for (let c = 0; c < from.itemSize; c++) data[k * from.itemSize + c] = from.getComponent(v, c);
    });
    out.setAttribute(name, new THREE.BufferAttribute(data, from.itemSize));
  }
  return out;
}

function canvasTexture(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// A wheel's outline from its axle outwards and across to the other side: [radius, across], both for a wheel
// of radius 1 and width 1. Between points: hub, spokes, rim lip, tyre wall, two of shoulder, tread, and back.
const WHEEL_OUTLINE: [number, number][] = [
  [0, -0.5], [0.14, -0.5], [0.6, -0.5], [0.66, -0.5], [0.9, -0.5], [0.97, -0.44], [1, -0.34],
  [1, 0.34], [0.97, 0.44], [0.9, 0.5], [0.66, 0.5], [0.6, 0.5], [0.14, 0.5], [0, 0.5],
];

/** A wheel with rounded shoulders, and its paint: five spokes, a compound stripe on the wall, six faint bars on the tread. */
function wheelParts(): { shape: THREE.BufferGeometry; look: THREE.Material } {
  const shape = new THREE.LatheGeometry(WHEEL_OUTLINE.map(([r, y]) => new THREE.Vector2(r, y)), 32);
  const bands = WHEEL_OUTLINE.length - 1;
  const W = 480;
  const B = 16; // px of texture per band; the texture's rows follow the outline, its columns go round the wheel
  const map = canvasTexture(W, bands * B, (g) => {
    const band = (k: number, fill: string) => {
      g.fillStyle = fill;
      for (const row of [k, bands - 1 - k]) g.fillRect(0, row * B, W, B);
    };
    const marks = (k: number, fill: string, count: number, share: number, inset = 0) => {
      g.fillStyle = fill;
      for (const row of [k, bands - 1 - k]) for (let i = 0; i < count; i++) g.fillRect((i * W) / count, row * B + inset, (W / count) * share, B - 2 * inset);
    };
    band(0, "#d8dbe0");
    band(1, "#26292e");
    marks(1, "#aab0ba", 5, 0.24);
    band(2, "#aab0ba");
    band(3, "#17181b");
    marks(3, "#f2c230", 2, 0.3, 5);
    band(4, "#17181b");
    band(5, "#17181b");
    band(6, "#1b1c1f");
    marks(6, "#40434a", 6, 0.16);
  });
  return { shape, look: new THREE.MeshStandardMaterial({ map, roughness: 0.8 }) };
}

/** The received texture with its red body in the team's colour and its blue wings in a darker shade of it. */
function painted(image: CanvasImageSource & { width: number; height: number }, hex: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = image.width;
  c.height = image.height;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(image, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height);
  const d = px.data;
  const team = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0) as [number, number, number];
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]! / 255;
    const gr = d[i + 1]! / 255;
    const b = d[i + 2]! / 255;
    const mx = Math.max(r, gr, b);
    const mn = Math.min(r, gr, b);
    if (mx <= 0.2 || (mx - mn) / mx <= 0.45) continue; // greys stay: tyres, metal
    let k: number;
    if (b >= r && b >= gr) k = 0.55; // wings
    else if (r > b && gr <= 0.6 * r) k = 1; // body
    else continue; // helmet
    const shade = Math.min(1.15, mx / 0.8) * k;
    d[i] = Math.min(255, team[0] * shade);
    d[i + 1] = Math.min(255, team[1] * shade);
    d[i + 2] = Math.min(255, team[2] * shade);
  }
  g.putImageData(px, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Build the scene on `canvas`. `line` is where the start line is drawn (distance along the lap) or null;
 * `colours` is each car's team colour (hex without #). Throws when the browser has no WebGL.
 */
export async function makeScene(
  canvas: HTMLCanvasElement,
  track: Track,
  line: number | null,
  colours: Record<string, string>,
): Promise<Scene> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.background = canvasTexture(4, 256, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, "#5f9bd8");
    sky.addColorStop(0.55, "#a9cdee");
    sky.addColorStop(1, "#dbe9f4");
    g.fillStyle = sky;
    g.fillRect(0, 0, 4, 256);
  });
  scene.fog = new THREE.Fog(0xcfe2f1, 300, 2200);
  // something for the paint to reflect, so the cars are not flat-coloured
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.3;
  pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.5, 4000);
  scene.add(new THREE.HemisphereLight(0xdcecff, 0x54683f, 1.25));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  // a small box around the followed car keeps its shadow sharp and under the wheels
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 400 });
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  const { n, at, corner, trap, edge } = densify(track);
  const offTrack = (x: number, y: number) => Math.abs(project(track, x, y).d) / 10; // metres from the line
  const xs = track.points.map((p) => p[0]);
  const ys = track.points.map((p) => p[1]);
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };

  // ---------- ground and the flat strips along the circuit
  const grass = speckled("#5d9150", 5000);
  grass.repeat.set(1500, 1500);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshStandardMaterial({ map: grass, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.copy(at3((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2));
  ground.receiveShadow = true;
  scene.add(ground);

  type Offset = number | ((i: number) => number);
  const value = (o: Offset, i: number) => (typeof o === "number" ? o : o(i));
  const corner3 = (i: number, off: number, h: number) => {
    const p = at(i);
    return [p.x / 10 + p.nx * off, h, -(p.y / 10 + p.ny * off)];
  };
  /** A strip between two sideways offsets (metres, + = left). `paint(i)` null leaves that piece out. */
  const strip = (a: Offset, b: Offset, order: number, paint: (i: number) => THREE.Color | null, map?: THREE.Texture) => {
    const pos: number[] = [];
    const col: number[] = [];
    const uv: number[] = [];
    for (let i = 0; i < n; i++) {
      const c = paint(i);
      if (!c) continue;
      const quad = [corner3(i, value(a, i), 0), corner3(i, value(b, i), 0), corner3(i + 1, value(b, i + 1), 0), corner3(i + 1, value(a, i + 1), 0)];
      // the texture runs along the road: across by the sideways offset, along by the distance, 4 m a tile
      const along = (i * STEP) / 40;
      const tile = [[value(a, i) / 4, along], [value(b, i) / 4, along], [value(b, i + 1) / 4, along + STEP / 40], [value(a, i + 1) / 4, along + STEP / 40]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(...quad[k]!);
        col.push(c.r, c.g, c.b);
        uv.push(...tile[k]!);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    // later strips lie on earlier ones at the same height: the offset keeps them from flickering
    const m = new THREE.Mesh(
      g,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: map ?? null,
        roughness: 0.92,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -order,
        polygonOffsetUnits: -order * 2,
      }),
    );
    m.receiveShadow = true;
    m.renderOrder = order;
    scene.add(m);
  };
  const sand = colour(0xc9b47c);
  const verge = colour(0x6ea35c);
  const white = colour(0xf1efe6);
  const red = colour(0xd3352d);
  const tarmac = colour(0xffffff); // the asphalt texture carries the colour
  const asphalt = speckled("#3f4248", 7000, 0.2);
  const kerb = (i: number) => (corner[i] ? (i % 2 ? red : white) : null);
  strip((i) => -edge(i), edge, 1, (i) => (trap[i]! > 0.2 ? sand : null));
  strip(-(H + VERGE), H + VERGE, 2, () => verge);
  strip(-(H + 0.3), H + 0.3, 3, () => white);
  strip(H, H + 1.5, 4, kerb);
  strip(-(H + 1.5), -H, 4, kerb);
  strip(-H, H, 5, () => tarmac, asphalt);

  // walls behind the run-off, left out where they would cross another part of the track
  for (const side of [1, -1]) {
    const off = (i: number) => (edge(i) + 0.5) * side;
    const clear = (i: number) => {
      const p = at(i);
      const o = off(i);
      return offTrack(p.x + p.nx * o * 10, p.y + p.ny * o * 10) > Math.abs(o) - 2;
    };
    const pos: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!clear(i) || !clear(i + 1)) continue;
      const quad = [corner3(i, off(i), 0), corner3(i + 1, off(i + 1), 0), corner3(i + 1, off(i + 1), 1.1), corner3(i, off(i), 1.1)];
      for (const k of [0, 1, 2, 0, 2, 3]) pos.push(...quad[k]!);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const wall = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xd9dde3, roughness: 0.8, side: THREE.DoubleSide }));
    wall.castShadow = wall.receiveShadow = true;
    scene.add(wall);
  }

  if (line !== null) {
    const c = document.createElement("canvas");
    c.width = 2;
    c.height = 16;
    const g = c.getContext("2d")!;
    for (let x = 0; x < 2; x++) {
      for (let y = 0; y < 16; y++) {
        g.fillStyle = (x + y) % 2 ? "#15161a" : "#f4f1e6";
        g.fillRect(x, y, 1, 1);
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    t.colorSpace = THREE.SRGBColorSpace;
    const p = pointAt(track, line);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, ROAD),
      new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }),
    );
    mesh.rotation.set(-Math.PI / 2, 0, p.dir);
    mesh.position.copy(at3(p.x, p.y, 0.01));
    mesh.receiveShadow = true;
    mesh.renderOrder = 6;
    scene.add(mesh);
  }

  // ---------- grandstands along the straights and trees away from the track
  const rnd = random(23);
  const TIERS = 10;
  const LEN = 48;
  const PER = 70; // people per tier
  const stands: { x: number; y: number; angle: number }[] = [];
  for (let i = 0, run = 0; i < n; i++) {
    run = corner[i] ? 0 : run + 1;
    if (run < 40 || run % 30 !== 0) continue;
    const p = at(i - 14);
    const side = Math.floor(i / 400) % 2 ? 1 : -1;
    const off = (H + VERGE + 7.5) * side;
    const x = p.x + p.nx * off * 10;
    const y = p.y + p.ny * off * 10;
    const a = at(i - 15);
    const b = at(i - 13);
    if (offTrack(x, y) > Math.abs(off) - 1.5) stands.push({ x, y, angle: Math.atan2(b.y - a.y, b.x - a.x) + (side > 0 ? 0 : Math.PI) });
  }
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const tiers = new THREE.InstancedMesh(unit, new THREE.MeshStandardMaterial({ color: 0x9a9ea8, roughness: 0.9 }), stands.length * (TIERS + 1));
  const roofs = new THREE.InstancedMesh(unit, new THREE.MeshStandardMaterial({ color: 0xf1efe6, roughness: 0.7 }), stands.length * 3);
  const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.75, 0.36), new THREE.MeshStandardMaterial({ roughness: 1 }), stands.length * TIERS * PER);
  const CROWD = [0xe8554d, 0xf2c14e, 0x4d9de0, 0xf4f1e6, 0x7bc67b, 0xe27ad0, 0xf08a3c, 0x3b3f4a, 0xd8362f, 0x2f6fd0];
  const m4 = new THREE.Matrix4();
  const base = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const still = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  let ti = 0;
  let ri = 0;
  let ci = 0;
  for (const s of stands) {
    base.compose(at3(s.x, s.y), q.setFromAxisAngle(up, s.angle), one);
    const put = (mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
      m4.compose(new THREE.Vector3(x, y, z), still, new THREE.Vector3(sx, sy, sz)).premultiply(base);
      mesh.setMatrixAt(index, m4);
    };
    for (let j = 0; j < TIERS; j++) {
      const h = 1.2 + j * 0.55;
      const z = 4.05 - j * 0.9; // the stand's own +Z points at the track
      put(tiers, ti++, 0, h / 2, z, LEN, h, 0.9);
      for (let k = 0; k < PER; k++) {
        put(crowd, ci, (rnd() - 0.5) * (LEN - 1), h + 0.37, z, 1, 0.85 + rnd() * 0.3, 1);
        crowd.setColorAt(ci++, colour(CROWD[Math.floor(rnd() * CROWD.length)]!));
      }
    }
    const top = 1.2 + (TIERS - 1) * 0.55;
    put(tiers, ti++, 0, (top + 3.6) / 2, 4.05 - TIERS * 0.9 + 0.3, LEN, top + 3.6, 0.3); // back wall
    put(roofs, ri++, 0, top + 3.7, -1.6, LEN + 1, 0.25, 7.5);
    put(roofs, ri++, 0, top + 3.45, 2.0, LEN + 1, 0.5, 0.3);
    put(roofs, ri++, 0, 0.6, 4.75, LEN, 1.2, 0.2); // fence in front
  }
  const spots: [number, number, number][] = [];
  for (let i = 0; i < 9000 && spots.length < 2600; i++) {
    const x = box.x0 - 2500 + rnd() * (box.x1 - box.x0 + 5000);
    const y = box.y0 - 2500 + rnd() * (box.y1 - box.y0 + 5000);
    if (offTrack(x, y) > H + VERGE + TRAP + 9 && stands.every((s) => Math.hypot(s.x - x, s.y - y) > 400)) spots.push([x, y, 0.7 + rnd() * 0.8]);
  }
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 1, 6), new THREE.MeshStandardMaterial({ color: 0x5f4630, roughness: 1 }), spots.length);
  const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), spots.length);
  spots.forEach(([x, y, k], i) => {
    const p = at3(x, y);
    m4.compose(new THREE.Vector3(p.x, 1.6 * k, p.z), still, new THREE.Vector3(k, 3.2 * k, k));
    trunks.setMatrixAt(i, m4);
    m4.compose(new THREE.Vector3(p.x, 5.2 * k, p.z), q.setFromAxisAngle(up, rnd() * 6), new THREE.Vector3(2.6 * k, 3.4 * k, 2.6 * k));
    crowns.setMatrixAt(i, m4);
    crowns.setColorAt(i, colour(0x2f6b3a).lerp(colour(0x4f9853), rnd()));
  });
  for (const mesh of [tiers, roofs, crowd, trunks, crowns]) {
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // ---------- cars
  const gltf = await new GLTFLoader().loadAsync(carUrl);
  const source = gltf.scene.getObjectByProperty("isMesh", true) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  const image = source.material.map!.image as CanvasImageSource & { width: number; height: number };
  const body = withoutWheels(source.geometry);
  const wheel = wheelParts();
  // a soft dark patch under each car: the sun's shadow alone leaves a car looking as if it hovers
  const patch = new THREE.MeshBasicMaterial({
    map: canvasTexture(64, 64, (g) => {
      const fade = g.createRadialGradient(32, 32, 4, 32, 32, 32);
      fade.addColorStop(0, "rgba(0,0,0,0.62)");
      fade.addColorStop(0.6, "rgba(0,0,0,0.38)");
      fade.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = fade;
      g.fillRect(0, 0, 64, 64);
    }),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -8,
    polygonOffsetUnits: -16,
  });
  const patchShape = new THREE.PlaneGeometry(CAR * 1.12, CAR * 0.78);
  const paints: Record<string, THREE.MeshStandardMaterial> = {};
  type Rig = { holder: THREE.Group; spin: THREE.Group[]; steer: THREE.Group[]; rolled: number; turned: number; last: THREE.Vector3 | null; heading: number };
  const rigs: Record<string, Rig> = {};
  for (const [id, hex] of Object.entries(colours)) {
    paints[hex] ??= new THREE.MeshStandardMaterial({ map: painted(image, hex), roughness: 0.38, metalness: 0.25 });
    const mesh = new THREE.Mesh(body, paints[hex]);
    mesh.scale.setScalar(CAR);
    mesh.castShadow = mesh.receiveShadow = true;
    const holder = new THREE.Group();
    holder.add(mesh);
    const under = new THREE.Mesh(patchShape, patch);
    under.rotation.x = -Math.PI / 2;
    under.position.set(-0.03 * CAR, 0.02, 0);
    under.renderOrder = 7;
    holder.add(under);
    const rig: Rig = { holder, spin: [], steer: [], rolled: 0, turned: 0, last: null, heading: 0 };
    for (const w of WHEELS) {
      for (const side of [1, -1]) {
        const tyre = new THREE.Mesh(wheel.shape, wheel.look);
        const width = (w.out - w.in + 0.01) * CAR;
        tyre.scale.set(w.r * CAR, width, w.r * CAR);
        tyre.rotation.x = Math.PI / 2; // the wheel's axle lies across the car
        tyre.castShadow = tyre.receiveShadow = true;
        const spin = new THREE.Group();
        spin.add(tyre);
        const steer = new THREE.Group();
        steer.position.set(w.x * CAR, w.r * CAR, side * ((w.in + w.out) / 2) * CAR);
        steer.add(spin);
        holder.add(steer);
        rig.spin.push(spin);
        if (w.front) rig.steer.push(steer);
      }
    }
    holder.visible = false;
    scene.add(holder);
    rigs[id] = rig;
  }

  // ---------- cameras
  const eye = new THREE.Vector3();
  const want = new THREE.Vector3();
  const look = new THREE.Vector3();
  let settled: View | null = null;
  let post: THREE.Vector3 | null = null;
  let aim = 0; // the direction the following cameras look along: it comes round to the car's heading smoothly
  let before = performance.now();

  return {
    draw(cars, follow, view) {
      for (const rig of Object.values(rigs)) rig.holder.visible = false;
      for (const car of cars) {
        const rig = rigs[car.id];
        if (!rig) continue;
        const { holder } = rig;
        const heading = (car.heading * Math.PI) / 180;
        const now = at3(car.x, car.y);
        // wheels: rolled by the distance since the last frame, steered by how much the path bent over it.
        // A jump (a seek) moves nothing; fast cars are drawn turning at most MAX_TURN a frame, which still
        // reads as forwards.
        const moved = rig.last ? rig.last.distanceTo(now) : 0;
        if (moved > 0.01 && moved < 40) {
          const bend = Math.atan2(Math.sin(heading - rig.heading), Math.cos(heading - rig.heading)) / moved;
          const lock = THREE.MathUtils.clamp(Math.atan(WHEELBASE * bend) * 2.2, -0.45, 0.45); // drawn 2.2 times the real lock
          rig.turned += (lock - rig.turned) * 0.18;
          rig.spin.forEach((spin, k) => {
            const radius = WHEELS[k >> 1]!.r * CAR;
            spin.rotation.z -= Math.min(moved / radius, MAX_TURN);
          });
          for (const steer of rig.steer) steer.rotation.y = rig.turned;
        }
        rig.last = (rig.last ?? new THREE.Vector3()).copy(now);
        rig.heading = heading;
        holder.visible = true;
        holder.position.copy(now);
        holder.rotation.y = heading;
      }
      const me = cars.find((c) => c.id === follow) ?? cars[0];
      if (me) {
        const p = at3(me.x, me.y);
        const angle = (me.heading * Math.PI) / 180;
        // The following cameras ride with the car: fixed to its place, and turning after it with a short
        // delay. (A camera that chased its own spot fell back and caught up with every change of speed.)
        const time = performance.now();
        const passed = Math.min(0.1, (time - before) / 1000);
        before = time;
        const fresh = settled !== view || eye.distanceTo(p) > 150; // a new view or a seek: no easing
        aim = fresh ? angle : aim + Math.atan2(Math.sin(angle - aim), Math.cos(angle - aim)) * (1 - Math.exp(-passed * 4));
        const fx = Math.cos(aim);
        const fz = -Math.sin(aim);
        if (view === "chase") {
          want.set(p.x - fx * 13, 4.6, p.z - fz * 13);
          look.set(p.x + fx * 8, 1, p.z + fz * 8);
          camera.fov = 48;
        } else if (view === "high") {
          want.set(p.x - fx * 46, 38, p.z - fz * 46);
          look.set(p.x + fx * 6, 0, p.z + fz * 6);
          camera.fov = 40;
        } else {
          // a fixed camera beside the track, 90 m ahead; the next one takes over when the car is 170 m away
          if (!post || settled !== "tv" || post.distanceTo(p) > 170) {
            const s = project(track, me.x, me.y).s + 900;
            const i = Math.floor((((s % track.lap) + track.lap) % track.lap) / STEP) % n;
            const d = at(i);
            // on the verge in front of the wall, at a camera operator's height
            const off = (H + 3) * (Math.floor(i / 300) % 2 ? 1 : -1);
            post = at3(d.x + d.nx * off * 10, d.y + d.ny * off * 10, 2.4);
          }
          want.copy(post);
          look.copy(p).setY(0.8);
          camera.fov = THREE.MathUtils.clamp(2 * THREE.MathUtils.radToDeg(Math.atan(8 / post.distanceTo(p))), 5, 42);
        }
        eye.copy(want);
        settled = view;
        camera.position.copy(eye);
        camera.lookAt(look);
        sun.target.position.copy(p);
        sun.position.set(p.x + 70, 110, p.z + 45);
      }
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const ratio = renderer.getPixelRatio();
      if (w > 0 && h > 0 && (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio))) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
      }
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    },
    dispose() {
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        mesh.material.map?.dispose();
        mesh.material.dispose();
      });
      scene.environment?.dispose();
      (scene.background as THREE.Texture).dispose();
      renderer.dispose();
    },
  };
}

/** The whole circuit with every car as a dot, for the corner of the view. */
export function drawMap(canvas: HTMLCanvasElement, track: Track, cars: CarNow[], follow: string | null, colours: Record<string, string>): void {
  const g = canvas.getContext("2d");
  if (!g) return;
  const xs = track.points.map((p) => p[0]);
  const ys = track.points.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const size = canvas.width;
  const k = (size * 0.9) / Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0, 1);
  const mx = (x: number) => size / 2 + (x - (x0 + Math.max(...xs)) / 2) * k;
  const my = (y: number) => size / 2 - (y - (y0 + Math.max(...ys)) / 2) * k;
  g.clearRect(0, 0, size, size);
  g.strokeStyle = "#d0d0d0";
  g.lineWidth = 3;
  g.beginPath();
  track.points.forEach((p, i) => (i ? g.lineTo(mx(p[0]), my(p[1])) : g.moveTo(mx(p[0]), my(p[1]))));
  g.closePath();
  g.stroke();
  for (const c of cars) {
    const r = c.id === follow ? 9 : 6;
    g.fillStyle = `#${colours[c.id] ?? GREY}`;
    g.fillRect(mx(c.x) - r / 2, my(c.y) - r / 2, r, r);
  }
}
