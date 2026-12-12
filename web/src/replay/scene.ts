// The replay drawn in 3D with three.js. Data coordinates are OpenF1's (1 unit = 0.1 m); the scene is in
// metres: X = x / 10, Z = -y / 10, Y up. Only the cars' places along the track are measured. The road's
// width, the kerbs, gravel, walls, grandstands and trees are placed by rule around the outline, the
// circuit is flat (no height in silver), and there is no pit lane.
// The car is one received model (web copy made by assets_src/car/web_model.py on the PC: nose to +X,
// 1 long, standing on 0), its red body repainted per team.

import * as THREE from "three";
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

function speckled(base: string, dots: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  const rnd = random(7);
  for (let i = 0; i < dots; i++) {
    const v = Math.floor(rnd() * 70);
    g.fillStyle = `rgba(${v},${v},${v},0.5)`;
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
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
  scene.background = colour(0xa9cdee);
  scene.fog = new THREE.Fog(0xb9d6ee, 350, 2200);
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.5, 4000);
  scene.add(new THREE.HemisphereLight(0xdcecff, 0x54683f, 1.25));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 400 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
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
  const strip = (a: Offset, b: Offset, order: number, paint: (i: number) => THREE.Color | null) => {
    const pos: number[] = [];
    const col: number[] = [];
    for (let i = 0; i < n; i++) {
      const c = paint(i);
      if (!c) continue;
      const quad = [corner3(i, value(a, i), 0), corner3(i, value(b, i), 0), corner3(i + 1, value(b, i + 1), 0), corner3(i + 1, value(a, i + 1), 0)];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(...quad[k]!);
        col.push(c.r, c.g, c.b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    // later strips lie on earlier ones at the same height: the offset keeps them from flickering
    const m = new THREE.Mesh(
      g,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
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
  const tarmac = colour(0x3d4046);
  const kerb = (i: number) => (corner[i] ? (i % 2 ? red : white) : null);
  strip((i) => -edge(i), edge, 1, (i) => (trap[i]! > 0.2 ? sand : null));
  strip(-(H + VERGE), H + VERGE, 2, () => verge);
  strip(-(H + 0.3), H + 0.3, 3, () => white);
  strip(H, H + 1.5, 4, kerb);
  strip(-(H + 1.5), -H, 4, kerb);
  strip(-H, H, 5, () => tarmac);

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
  const paints: Record<string, THREE.MeshStandardMaterial> = {};
  const holders: Record<string, THREE.Group> = {};
  for (const [id, hex] of Object.entries(colours)) {
    paints[hex] ??= new THREE.MeshStandardMaterial({ map: painted(image, hex), roughness: 0.45, metalness: 0.15 });
    const mesh = new THREE.Mesh(source.geometry, paints[hex]);
    mesh.scale.setScalar(CAR);
    mesh.castShadow = mesh.receiveShadow = true;
    const holder = new THREE.Group();
    holder.add(mesh);
    holder.visible = false;
    scene.add(holder);
    holders[id] = holder;
  }

  // ---------- cameras
  const eye = new THREE.Vector3();
  const want = new THREE.Vector3();
  const look = new THREE.Vector3();
  let settled: View | null = null;
  let post: THREE.Vector3 | null = null;

  return {
    draw(cars, follow, view) {
      for (const holder of Object.values(holders)) holder.visible = false;
      for (const car of cars) {
        const holder = holders[car.id];
        if (!holder) continue;
        holder.visible = true;
        holder.position.copy(at3(car.x, car.y));
        holder.rotation.y = (car.heading * Math.PI) / 180;
      }
      const me = cars.find((c) => c.id === follow) ?? cars[0];
      if (me) {
        const p = at3(me.x, me.y);
        const angle = (me.heading * Math.PI) / 180;
        const fx = Math.cos(angle);
        const fz = -Math.sin(angle);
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
            const off = (edge(i) + 4) * (Math.floor(i / 300) % 2 ? 1 : -1);
            post = at3(d.x + d.nx * off * 10, d.y + d.ny * off * 10, 5.5);
          }
          want.copy(post);
          look.copy(p).setY(0.8);
          camera.fov = THREE.MathUtils.clamp(2 * THREE.MathUtils.radToDeg(Math.atan(14 / post.distanceTo(p))), 9, 46);
        }
        // glide when the target changes a little; jump on a seek, a new view, or a fixed camera
        if (settled !== view || view === "tv" || eye.distanceTo(want) > 150) eye.copy(want);
        else eye.lerp(want, 0.12);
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
