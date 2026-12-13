import { useEffect, useMemo, useRef, useState } from "react";
import type { SessionDetail } from "../api";
import type { Clock } from "../useClock";
import { lastName } from "../DriverName";
import type { TrackStatus } from "../review/review";
import { followed, parkedFrom, poseAt, steadiedCar, stepAt, type Car, type Replay } from "./replay";
import { makeTrack, type Point, type Track } from "./track";

type Props = {
  session: SessionDetail;
  replay: Replay;
  outline: Point[];
  clock: Clock;
  /** Driver number the map marks; null marks the leader. */
  chosen: string | null;
  /** Safety car, virtual safety car or red flag at this moment; shown over the map. */
  status?: TrackStatus;
};

type Driver = { colour: string; name: string; photo: string | null; retired: boolean };
type Dot = { id: string; x: number; y: number; speed: number; tail: [number, number][]; parked: boolean };
const TAIL = [0.2, 0.4, 0.6, 0.8, 1, 1.2]; // seconds back along a car's path that its tail is drawn

const GREY = "888888";
const PAD = 42; // px kept free around the circuit, for gravel, labels of cars on its edge and the name in the corner

/** The whole circuit with every car as a dot in its team's colour, moving as the session went. */
export function ReplayView({ session, replay: received, outline, clock, chosen, status }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const whoRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const track = useMemo(() => makeTrack(outline), [outline]);
  const drivers = useMemo(() => {
    const known = Object.fromEntries(session.drivers.map((d) => [String(d.driver_number), d]));
    return Object.fromEntries(
      Object.keys(received.cars).map((id): [string, Driver] => {
        const d = known[id];
        return [id, { colour: `#${d?.team_colour ?? GREY}`, name: d ? lastName(d.full_name, d.name_acronym) : id, photo: d?.headshot_url ?? null, retired: d?.result === "dnf" }];
      }),
    );
  }, [session.drivers, received]);
  // The cars are evened out before anything is drawn: half a second of work for a race, done a car at a
  // time so the page keeps answering.
  const [ready, setReady] = useState<{ from: Replay; replay: Replay } | null>(null);
  useEffect(() => {
    let stopped = false;
    void (async () => {
      const cars: Record<string, Car> = {};
      for (const [id, car] of Object.entries(received.cars)) {
        cars[id] = steadiedCar(track, car, received.steps);
        await new Promise((go) => setTimeout(go));
        if (stopped) return;
      }
      setReady({ from: received, replay: { ...received, cars } });
    })();
    return () => {
      stopped = true;
    };
  }, [track, received]);
  const replay = ready?.from === received ? ready.replay : null;
  // In a race a car that stops for good has retired; in qualifying cars sit in the garage for other reasons.
  const parked = useMemo(() => {
    if (!replay || session.session_type !== "Race") return {};
    return Object.fromEntries(Object.entries(replay.cars).map(([id, car]) => [id, parkedFrom(car, replay.steps, replay.step)]));
  }, [replay, session.session_type]);
  const faceRef = useRef<HTMLImageElement>(null);
  const marked = useRef(chosen);
  marked.current = chosen;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // until the cars are ready the circuit is already there
    if (!replay) return drawCircuit(canvas, track, [], null, {});
    let frame = 0;
    const headings: Record<string, number> = {};
    const draw = () => {
      const [k, f] = stepAt(replay, clock.now.current);
      const dots: Dot[] = [];
      for (const [id, car] of Object.entries(replay.cars)) {
        const pose = poseAt(car, k, f, headings[id]);
        if (!pose) continue;
        headings[id] = pose.heading;
        const from = parked[id];
        const stopped = from != null && k >= from;
        const tail = stopped ? [] : TAIL.flatMap((back): [number, number][] => {
          const [kb, fb] = stepAt(replay, clock.now.current - back);
          const was = poseAt(car, kb, fb);
          return was ? [[was.x, was.y]] : [];
        });
        dots.push({ id, x: pose.x, y: pose.y, speed: car.v[k] ?? 0, tail, parked: stopped });
      }
      const target = followed(replay, k, marked.current);
      drawCircuit(canvas, track, dots, target, drivers);
      const me = dots.find((c) => c.id === target);
      if (whoRef.current && textRef.current) {
        whoRef.current.hidden = !me;
        textRef.current.textContent = me ? `${drivers[me.id]?.name ?? me.id} · ${me.parked ? (drivers[me.id]?.retired ? "리타이어" : "멈춤") : `${Math.round(me.speed)} km/h`}` : "";
        const photo = (me && drivers[me.id]?.photo) || "";
        const face = faceRef.current;
        if (face && face.dataset.src !== photo) {
          face.dataset.src = photo;
          face.hidden = !photo;
          if (photo) face.src = photo;
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [track, replay, drivers, parked, clock.now]);

  return (
    <figure className="replay">
      <div className="stage">
        <canvas ref={canvasRef} className="view" aria-label="서킷 위 차들의 위치" />
        <div ref={whoRef} className="who" hidden>
          <img ref={faceRef} alt="" hidden onError={(e) => (e.currentTarget.hidden = true)} />
          <span ref={textRef} />
        </div>
        {status && (
          <div className={`track-status ${status.kind}`} role="status">
            {status.text}
          </div>
        )}
      </div>
    </figure>
  );
}

/** The circuit alone, with no cars: the same picture the replay is drawn on. */
export function CircuitPicture({ outline }: { outline: Point[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const track = useMemo(() => makeTrack(outline), [outline]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => drawCircuit(canvas, track, [], null, {});
    draw();
    const watch = new ResizeObserver(draw);
    watch.observe(canvas);
    return () => watch.disconnect();
  }, [track]);
  return <canvas ref={canvasRef} className="view" aria-hidden="true" />;
}

/** Draw one moment. The circuit is turned a quarter when that lets it fill more of the canvas. */
function drawCircuit(canvas: HTMLCanvasElement, track: Track, dots: Dot[], target: string | null, drivers: Record<string, Driver>): void {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const g = canvas.getContext("2d");
  if (!g || !w || !h) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, w, h);

  const { x0, x1, y0, y1 } = bounds(track);
  const turned = x1 - x0 < y1 - y0 !== w < h;
  const across = turned ? y1 - y0 : x1 - x0;
  const down = turned ? x1 - x0 : y1 - y0;
  const scale = Math.min((w - 2 * PAD) / (across || 1), (h - 2 * PAD) / (down || 1));
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  // north is up; turned, north is to the left
  const px = (x: number, y: number) => w / 2 + (turned ? -(y - cy) : x - cx) * scale;
  const py = (x: number, y: number) => h / 2 - (turned ? x - cx : y - cy) * scale;

  const at = (p: readonly [number, number]): [number, number] => [px(p[0], p[1]), py(p[0], p[1])];

  // everything that stands still is painted once for this size and kept
  const road = Math.max(8, Math.min(w, h) / 44);
  const key = `${w}x${h}@${ratio}`;
  let kept = grounds.get(track);
  if (kept?.key !== key) {
    kept = { key, picture: ground(track.points.map(at), w, h, ratio, road, 5000 * scale) };
    grounds.set(track, kept);
  }
  g.drawImage(kept.picture, 0, 0, w, h);
  g.lineJoin = "round";

  // each car's last second of road behind it, fading out
  g.lineCap = "butt";
  for (const c of dots) {
    let from: [number, number] = [c.x, c.y];
    c.tail.forEach((p, j) => {
      if (Math.hypot(p[0] - from[0], p[1] - from[1]) < 400) {
        g.beginPath();
        g.moveTo(...at(from));
        g.lineTo(...at(p));
        g.strokeStyle = drivers[c.id]?.colour ?? `#${GREY}`;
        g.globalAlpha = 0.85 * (1 - j / c.tail.length);
        g.lineWidth = 3;
        g.stroke();
      }
      from = p;
    });
  }
  g.globalAlpha = 1;

  // the marked car on top; its label first, and a label that would cover another is left out
  const order = [...dots].sort((a, b) => Number(a.id === target) - Number(b.id === target));
  for (const c of order) {
    const here = c.id === target;
    g.beginPath();
    g.arc(px(c.x, c.y), py(c.x, c.y), here ? 7 : c.parked ? 4 : 5, 0, 7);
    g.fillStyle = drivers[c.id]?.colour ?? `#${GREY}`;
    g.globalAlpha = c.parked && !here ? 0.45 : 1; // a car that has stopped for good is drawn faint
    g.fill();
    g.lineWidth = here ? 2.5 : 1.5;
    g.strokeStyle = here ? "#ffffff" : "#0b0c0e";
    g.stroke();
    g.globalAlpha = 1;
  }
  g.font = '600 11px "Pretendard Variable", system-ui, sans-serif';
  g.textBaseline = "middle";
  g.lineWidth = 3;
  g.strokeStyle = "#0b0c0ecc";
  const taken: [number, number, number, number][] = [];
  for (const c of order.reverse()) {
    if (c.parked && c.id !== target) continue;
    const label = drivers[c.id]?.name ?? c.id;
    const tw = g.measureText(label).width;
    const x = px(c.x, c.y);
    const y = py(c.x, c.y);
    // right of the dot, else left, above, below
    const spot = ([[x + 10, y], [x - 10 - tw, y], [x - tw / 2, y - 14], [x - tw / 2, y + 14]] as const).find(
      ([lx, ly]) => lx > 2 && lx + tw < w - 2 && ly > 8 && ly < h - 8 && !taken.some(([ax, ay, aw, ah]) => lx < ax + aw + 3 && lx + tw + 3 > ax && Math.abs(ly - ay) < ah),
    );
    if (!spot) continue;
    taken.push([spot[0], spot[1], tw, 13]);
    g.strokeText(label, spot[0], spot[1]);
    g.fillStyle = c.id === target ? "#ffffff" : "#e6e9ee";
    g.fillText(label, spot[0], spot[1]);
  }
}

const boxes = new WeakMap<Track, { x0: number; x1: number; y0: number; y1: number }>();
function bounds(track: Track) {
  let box = boxes.get(track);
  if (!box) {
    const xs = track.points.map((p) => p[0]);
    const ys = track.points.map((p) => p[1]);
    box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    boxes.set(track, box);
  }
  return box;
}

const grounds = new WeakMap<Track, { key: string; picture: HTMLCanvasElement }>();

/** A small repeatable random source, so the scenery is the same every time. */
function random(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/**
 * The circuit from above as a picture: grass, gravel on the outside of corners, a verge, white edges with
 * red and white kerbs in corners, the road, arrowheads for the direction, the line where a lap is timed,
 * grandstands on the longest straights, trees, and a 500 m bar. Only the road's line is data: its width
 * (drawn about twice too wide, to be seen), the gravel, the stands and the trees are decoration.
 */
function ground(pts: [number, number][], w: number, h: number, ratio: number, road: number, bar: number): HTMLCanvasElement {
  const picture = document.createElement("canvas");
  picture.width = Math.round(w * ratio);
  picture.height = Math.round(h * ratio);
  const g = picture.getContext("2d");
  if (!g) return picture;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  const n = pts.length;
  const pt = (i: number) => pts[((i % n) + n) % n]!;
  const rnd = random(11);

  // grass, mottled
  g.fillStyle = "#5f9a52";
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < (w * h) / 900; i++) {
    g.fillStyle = rnd() < 0.5 ? "#5a9450" : "#659f57";
    g.beginPath();
    g.ellipse(rnd() * w, rnd() * h, 6 + rnd() * 16, 4 + rnd() * 9, rnd() * 3, 0, 7);
    g.fill();
  }

  // where the road bends, and how wide the gravel is there (eased in and out)
  const bends = pts.map((_, i) => {
    const d = Math.atan2(pt(i + 3)[1] - pt(i)[1], pt(i + 3)[0] - pt(i)[0]) - Math.atan2(pt(i)[1] - pt(i - 3)[1], pt(i)[0] - pt(i - 3)[0]);
    return Math.atan2(Math.sin(d), Math.cos(d));
  });
  const count = (flags: boolean[], i: number, reach: number) => {
    let c = 0;
    for (let k = -reach; k <= reach; k++) if (flags[(((i + k) % n) + n) % n]) c++;
    return c;
  };
  const bent = bends.map((b) => Math.abs(b) > 0.22);
  const corner = bent.map((_, i) => count(bent, i, 3) > 0);
  const gravel = corner.map((_, i) => (count(corner, i, 5) / 11) * road * 1.5);
  const normal = (i: number): [number, number] => {
    const dx = pt(i + 1)[0] - pt(i - 1)[0];
    const dy = pt(i + 1)[1] - pt(i - 1)[1];
    const l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  };
  // how far a spot is from the road's line
  const clear = (x: number, y: number) => {
    let best = Infinity;
    for (const p of pts) best = Math.min(best, Math.hypot(p[0] - x, p[1] - y));
    return best;
  };
  const whole = () => {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.closePath();
  };

  g.lineJoin = g.lineCap = "round";
  // gravel: on the outside of the bend
  g.strokeStyle = "#e2d5a8";
  for (let i = 0; i < n; i++) {
    if (gravel[i]! < 1) continue;
    const side = bends.slice(Math.max(0, i - 4), i + 5).reduce((s, b) => s + b, 0) > 0 ? -1 : 1; // away from the side it bends to
    const [nx, ny] = normal(i);
    const out = (road / 2 + gravel[i]! / 2) * side;
    g.lineWidth = gravel[i]! + road * 0.6;
    g.beginPath();
    g.moveTo(pt(i)[0] + nx * out, pt(i)[1] + ny * out);
    g.lineTo(pt(i + 1)[0] + nx * out, pt(i + 1)[1] + ny * out);
    g.stroke();
  }
  // verge, white edge, kerbs in the corners, road
  whole();
  g.strokeStyle = "#9fcf86";
  g.lineWidth = road + 9;
  g.stroke();
  g.strokeStyle = "#f2f2ee";
  g.lineWidth = road + 3;
  g.stroke();
  g.strokeStyle = "#e4472f";
  g.lineCap = "butt";
  g.setLineDash([3.5, 3.5]);
  for (let i = 0; i < n; i++) {
    if (!corner[i]) continue;
    g.beginPath();
    g.moveTo(pt(i)[0], pt(i)[1]);
    g.lineTo(pt(i + 1)[0], pt(i + 1)[1]);
    g.stroke();
  }
  g.setLineDash([]);
  g.lineCap = "round";
  whole();
  g.strokeStyle = "#3f4349";
  g.lineWidth = road;
  g.stroke();

  // which way round: a small arrowhead on the road eight times a lap
  g.strokeStyle = "#8d949e";
  g.lineWidth = 1.5;
  for (let j = 0; j < 8; j++) {
    const i = Math.floor(((j + 0.5) / 8) * n);
    const turn = Math.atan2(pt(i + 1)[1] - pt(i)[1], pt(i + 1)[0] - pt(i)[0]);
    const size = road * 0.32;
    g.beginPath();
    g.moveTo(pt(i)[0] - Math.cos(turn - 0.9) * size, pt(i)[1] - Math.sin(turn - 0.9) * size);
    g.lineTo(pt(i)[0], pt(i)[1]);
    g.lineTo(pt(i)[0] - Math.cos(turn + 0.9) * size, pt(i)[1] - Math.sin(turn + 0.9) * size);
    g.stroke();
  }

  // the line where a lap is timed (the outline's first point), chequered across the road
  {
    const cell = (road + 3) / 4;
    g.save();
    g.translate(pt(0)[0], pt(0)[1]);
    g.rotate(Math.atan2(pt(1)[1] - pt(0)[1], pt(1)[0] - pt(0)[0]));
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 2; col++) {
        g.fillStyle = (row + col) % 2 ? "#15171b" : "#f2f2ee";
        g.fillRect((col - 1) * cell, (row - 2) * cell, cell, cell);
      }
    }
    g.restore();
  }

  // grandstands beside the four longest straights: a roof at the back, rows of spectators towards the road
  const runs: [number, number][] = [];
  for (let i = 0, from = -1; i <= n; i++) {
    if (i < n && !corner[i]) {
      if (from < 0) from = i;
    } else if (from >= 0) {
      runs.push([from, i - 1]);
      from = -1;
    }
  }
  const taken: [number, number, number][] = [];
  const shirts = ["#d9483b", "#f0c23b", "#3f7fd9", "#f2f2ee", "#2b2f36", "#e07b2e", "#48a868"];
  runs
    .sort((a, b) => b[1] - b[0] - (a[1] - a[0]))
    .slice(0, 4)
    .forEach(([a, b], k) => {
      const mid = Math.floor((a + b) / 2);
      const long = Math.min(Math.hypot(pt(b)[0] - pt(a)[0], pt(b)[1] - pt(a)[1]) * 0.45, road * 7);
      const deep = road * 1.3;
      const [nx, ny] = normal(mid);
      for (const side of k % 2 ? [1, -1] : [-1, 1]) {
        const x = pt(mid)[0] + nx * side * (road / 2 + 8 + deep / 2);
        const y = pt(mid)[1] + ny * side * (road / 2 + 8 + deep / 2);
        const far = [pt(mid)[0] + nx * side * (road + deep * 2), pt(mid)[1] + ny * side * (road + deep * 2)] as const;
        if (long < road * 2.5 || clear(far[0], far[1]) < road + deep || x < long / 2 || x > w - long / 2 || y < 30 || y > h - 20) continue;
        g.save();
        g.translate(x, y);
        g.rotate(Math.atan2(ny * side, nx * side) - Math.PI / 2); // +y points away from the road
        g.fillStyle = "#00000033";
        g.fillRect(-long / 2 + 2, -deep / 2 + 2, long, deep);
        g.fillStyle = "#b4b8be";
        g.fillRect(-long / 2, -deep / 2, long, deep);
        for (let cx = -long / 2 + 1; cx < long / 2 - 2; cx += 2.5) {
          for (let cy = -deep / 2 + 1; cy < deep * 0.1; cy += 2.5) {
            g.fillStyle = shirts[Math.floor(rnd() * shirts.length)]!;
            g.fillRect(cx, cy, 1.8, 1.8);
          }
        }
        g.fillStyle = "#eceeea";
        g.fillRect(-long / 2, deep * 0.12, long, deep * 0.38);
        g.restore();
        taken.push([x, y, long / 2 + 6]);
        break;
      }
    });

  // trees, clear of the road, the gravel and the stands
  for (let i = 0; i < (w * h) / 1500; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = 2.5 + rnd() * 2.5;
    if (clear(x, y) < road * 2.4 + r || taken.some(([sx, sy, reach]) => Math.hypot(sx - x, sy - y) < reach + r)) continue;
    if (x > w - bar - 40 && y > h - 40) continue; // the bar's corner
    if (x < 180 && y < 44) continue; // the name and speed's corner
    g.fillStyle = "#00000030";
    g.beginPath();
    g.arc(x + 1.5, y + 2, r, 0, 7);
    g.fill();
    g.fillStyle = "#3b7a3a";
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
    g.fillStyle = "#56984b";
    g.beginPath();
    g.arc(x - r * 0.25, y - r * 0.3, r * 0.55, 0, 7);
    g.fill();
  }

  // how big it is: a bar of 500 m
  g.fillStyle = "#15171bcc";
  g.fillRect(w - 26 - bar, h - 38, bar + 20, 30);
  g.fillStyle = "#eceef1";
  g.fillRect(w - 16 - bar, h - 16, bar, 1.5);
  g.fillRect(w - 16 - bar, h - 20, 1.5, 5.5);
  g.fillRect(w - 17.5, h - 20, 1.5, 5.5);
  g.font = "500 10px system-ui, sans-serif";
  g.textAlign = "right";
  g.textBaseline = "bottom";
  g.fillText("500 m", w - 16, h - 22);
  return picture;
}
