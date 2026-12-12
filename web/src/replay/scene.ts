// Draws one moment of the replay: the circuit and its surroundings, the cars, and the corner map.
// Everything is in whole canvas pixels with smoothing off; CSS scales the canvas up.

import { type Scenery, type Stack } from "./sprites";
import { corners, pointAt, type Point, type Track } from "./track";

/** Pixels per unit at which scenery is drawn 1:1 and a car (48 px) is about 2.5 times its real size. */
export const REF_SCALE = 0.33;
/** The road is drawn about 2.5 times its real width so the oversized cars fit on it. */
const ROAD = 380;

export type Placed = { x: number; y: number; rot: number; room: number; stack: Stack };

export type Circuit = {
  track: Track;
  corners: Point[][];
  scenery: Placed[];
  box: Box;
  /** Where the chequered line is drawn, as distance along the lap; null draws none. */
  line: number | null;
};
type Box = { x0: number; x1: number; y0: number; y1: number };

/** Where stands, the pit building and trees go: worked out from the outline, not from the real circuit. */
export function makeCircuit(track: Track, art: Scenery, line: number | null): Circuit {
  const P = track.points;
  const N = P.length;
  const xs = P.map((p) => p[0]);
  const ys = P.map((p) => p[1]);
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const scenery: Placed[] = [];
  const near = (x: number, y: number) => Math.sqrt(Math.min(...P.map((p) => (p[0] - x) ** 2 + (p[1] - y) ** 2)));
  const dir = (i: number) => {
    const a = P[(i - 1 + N) % N]!;
    const b = P[(i + 1) % N]!;
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  };
  const straight = (i: number) =>
    [-4, -2, 0, 2, 4].every((k) => {
      const d = dir((i + k + 1 + N) % N) - dir((i + k - 1 + N) % N);
      return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) < 0.05;
    });
  const free = (x: number, y: number, room: number) =>
    scenery.every((o) => (o.x - x) ** 2 + (o.y - y) ** 2 >= (o.room + room) ** 2);
  // side +1 is the left of the driving direction
  const put = (i: number, side: number, off: number, room: number, stack: Stack) => {
    const t = dir(i);
    const x = P[i]![0] - Math.sin(t) * off * side;
    const y = P[i]![1] + Math.cos(t) * off * side;
    if (near(x, y) < off - 40 || !free(x, y, room)) return; // another part of the track, or something there
    scenery.push({ x, y, rot: (t * 180) / Math.PI + (side > 0 ? 0 : 180), room, stack });
  };
  put((N - 8 + N) % N, -1, 415, 340, art.pit); // beside the starting grid
  for (let i = N - 30; i < N + 12; i++) if (straight((i + N) % N)) put((i + N) % N, 1, 425, 200, art.stand);
  for (let i = 40; i < N - 60; i++)
    if (Math.floor(i / 16) % 3 === 0 && straight(i)) put(i, Math.floor(i / 16) % 2 ? 1 : -1, 425, 200, art.stand);
  let seed = 23;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 2500; n++) {
    const x = box.x0 - 1500 + rnd() * (box.x1 - box.x0 + 3000);
    const y = box.y0 - 1500 + rnd() * (box.y1 - box.y0 + 3000);
    if (near(x, y) > 560 && free(x, y, 50)) scenery.push({ x, y, rot: 0, room: 50, stack: art.trees[n % 3]! });
  }
  scenery.sort((a, b) => b.y - a.y);
  return { track, corners: corners(track), scenery, box, line };
}

export type CarNow = { id: string; x: number; y: number; heading: number; stack: Stack; colour: string };

export type View = { cx: number; cy: number; scale: number };

function drawStack(ctx: CanvasRenderingContext2D, stack: Stack, x: number, y: number, degrees: number, size: number) {
  stack.forEach((layer, z) => {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y - z * size));
    ctx.rotate((-degrees * Math.PI) / 180);
    if (size !== 1) ctx.scale(size, size);
    ctx.drawImage(layer, -layer.width / 2, -layer.height / 2);
    ctx.restore();
  });
}

export function drawScene(canvas: HTMLCanvasElement, circuit: Circuit, art: Scenery, cars: CarNow[], view: View) {
  const ctx = canvas.getContext("2d")!;
  const { cx, cy, scale } = view;
  const P = circuit.track.points;
  const sx = (x: number) => canvas.width / 2 + (x - cx) * scale;
  const sy = (y: number) => canvas.height / 2 - (y - cy) * scale;
  ctx.imageSmoothingEnabled = false;

  // grass: a tile that moves with the camera
  ctx.save();
  ctx.translate(-(((Math.round(cx * scale) % 32) + 32) % 32), -(((Math.round(-cy * scale) % 32) + 32) % 32));
  ctx.fillStyle = ctx.createPattern(art.grass, "repeat")!;
  ctx.fillRect(0, 0, canvas.width + 32, canvas.height + 32);
  ctx.restore();

  const W = Math.max(3, ROAD * scale);
  const edge = Math.max(1, Math.round(W / 14));
  const line = (points: Point[], closed: boolean) => {
    ctx.beginPath();
    points.forEach((p, k) => (k ? ctx.lineTo(sx(p[0]), sy(p[1])) : ctx.moveTo(sx(p[0]), sy(p[1]))));
    if (closed) ctx.closePath();
    ctx.stroke();
  };
  // beside the road: a wall, a mown verge inside it, and gravel traps where the track turns
  const verge = W + 300 * scale;
  const trap = W + 660 * scale;
  const both = (colour: string, extra: number) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = verge + extra;
    line(P, true);
    for (const run of circuit.corners) {
      ctx.lineWidth = trap + extra;
      line(run, false);
    }
  };
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  both("#2f3136", edge * 5);
  both("#e3e5ea", edge * 3);
  ctx.strokeStyle = "#6faa63";
  ctx.lineWidth = verge;
  line(P, true);
  ctx.strokeStyle = "#cdbb7d";
  for (const run of circuit.corners) {
    ctx.lineWidth = trap;
    line(run, false);
  }
  ctx.lineCap = "butt";
  if (W > 8) {
    // kerbs in the corners
    const k = Math.max(3, Math.round(W / 5));
    ctx.lineWidth = W + edge * 6;
    ctx.setLineDash([k, k]);
    for (const run of circuit.corners) {
      ctx.strokeStyle = "#d8362f";
      ctx.lineDashOffset = 0;
      line(run, false);
      ctx.strokeStyle = "#f4f1e6";
      ctx.lineDashOffset = k;
      line(run, false);
    }
    ctx.setLineDash([]);
  }
  ctx.strokeStyle = "#f4f1e6";
  ctx.lineWidth = W + edge * 2;
  line(P, true);
  ctx.strokeStyle = "#474a52";
  ctx.lineWidth = W;
  line(P, true);
  ctx.strokeStyle = "#51545d";
  ctx.lineWidth = Math.max(1, W * 0.45);
  line(P, true);
  if (W > 8 && circuit.line !== null) {
    // chequered start line
    const c = W / 6;
    const at = pointAt(circuit.track, circuit.line);
    ctx.save();
    ctx.translate(sx(at.x), sy(at.y));
    ctx.rotate(-at.dir);
    for (let r = 0; r < 2; r++)
      for (let n = 0; n < 6; n++) {
        ctx.fillStyle = (r + n) % 2 ? "#17181c" : "#f4f1e6";
        ctx.fillRect(r * c, -W / 2 + n * c, c + 0.5, c + 0.5);
      }
    ctx.restore();
  }

  const s = scale / REF_SCALE;
  if (s > 0.3)
    for (const it of circuit.scenery) {
      const X = sx(it.x);
      const Y = sy(it.y);
      if (X < -130 * s || X > canvas.width + 130 * s || Y < -130 * s || Y > canvas.height + 150 * s) continue;
      drawStack(ctx, it.stack, X, Y, it.rot, s);
    }
  for (const car of [...cars].sort((a, b) => b.y - a.y)) drawStack(ctx, car.stack, sx(car.x), sy(car.y), car.heading, 1);

  // corner map: the whole circuit, one dot per car, and a frame for what the big view shows
  const m = 120;
  const { box } = circuit;
  const k = (m * 0.9) / Math.max(box.x1 - box.x0, box.y1 - box.y0);
  const ox = canvas.width - m - 6;
  const oy = 6;
  const mx = (box.x0 + box.x1) / 2;
  const my = (box.y0 + box.y1) / 2;
  const px = (x: number) => ox + m / 2 + (x - mx) * k;
  const py = (y: number) => oy + m / 2 - (y - my) * k;
  ctx.fillStyle = "rgba(20,30,22,.75)";
  ctx.fillRect(ox, oy, m, m);
  ctx.strokeStyle = "#c9c9c9";
  ctx.lineWidth = 2;
  ctx.beginPath();
  P.forEach((p, n) => (n ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1]))));
  ctx.closePath();
  ctx.stroke();
  for (const car of cars) {
    ctx.fillStyle = car.colour;
    ctx.fillRect(Math.round(px(car.x)) - 1, Math.round(py(car.y)) - 1, 3, 3);
  }
  const hw = (canvas.width / 2 / scale) * k;
  const hh = (canvas.height / 2 / scale) * k;
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1;
  ctx.strokeRect(px(cx) - hw, py(cy) - hh, hw * 2, hh * 2);
}
