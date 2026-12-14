import { useEffect, useMemo, useRef, useState } from "react";
import type { SessionDetail } from "../api";
import type { Clock } from "../useClock";
import { lastName } from "../DriverName";
import { followed, parkedFrom, poseAt, steadiedCar, stepAt, type Car, type Replay } from "./replay";
import { makeTrack, type Point, type Track } from "./track";

type Props = {
  session: SessionDetail;
  replay: Replay;
  outline: Point[];
  clock: Clock;
  /** Driver number the map marks; null marks the leader. */
  chosen: string | null;
};

type Driver = { colour: string; name: string; photo: string | null; retired: boolean };
type Dot = { id: string; x: number; y: number; speed: number; tail: [number, number][]; parked: boolean };
const TAIL = [0.2, 0.4, 0.6, 0.8, 1, 1.2]; // seconds back along a car's path that its tail is drawn

const GREY = "888888";
const PAD = 42; // px kept free around the circuit, for labels of cars on its edge and the name in the corner

/** The whole circuit with every car as a dot in its team's colour, moving as the session went. */
export function ReplayView({ session, replay: received, outline, clock, chosen }: Props) {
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

/** Draw one moment. The circuit is turned a quarter when that draws it clearly larger. */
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
  const fit = (across: number, down: number) => Math.min((w - 2 * PAD) / (across || 1), (h - 2 * PAD) / (down || 1));
  const turned = fit(y1 - y0, x1 - x0) > fit(x1 - x0, y1 - y0) * 1.15;
  const scale = turned ? fit(y1 - y0, x1 - x0) : fit(x1 - x0, y1 - y0);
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
    g.strokeStyle = here ? "#ffffff" : "#17181b";
    g.stroke();
    g.globalAlpha = 1;
  }
  g.font = '600 12px "Pretendard Variable", system-ui, sans-serif';
  g.textBaseline = "middle";
  g.lineWidth = 3;
  g.strokeStyle = "#17181bcc";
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

/**
 * The circuit from above as a picture: the road, arrowheads for the direction, the line where a lap is timed
 * and a 500 m bar. The road's width is not data: it is drawn wider than it is, to be seen.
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

  g.lineJoin = g.lineCap = "round";
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  g.closePath();
  g.strokeStyle = "#3b3e45";
  g.lineWidth = road + 2;
  g.stroke();
  g.strokeStyle = "#2b2d32";
  g.lineWidth = road;
  g.stroke();

  // which way round: a small arrowhead on the road eight times a lap
  g.strokeStyle = "#6b7079";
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

  // the line where a lap is timed (the outline's first point), across the road
  g.save();
  g.translate(pt(0)[0], pt(0)[1]);
  g.rotate(Math.atan2(pt(1)[1] - pt(0)[1], pt(1)[0] - pt(0)[0]));
  g.fillStyle = "#eeeeee";
  g.fillRect(-1.5, -road / 2 - 4, 3, road + 8);
  g.restore();

  // how big it is: a bar of 500 m
  g.fillStyle = "#8b8f96";
  g.fillRect(w - 16 - bar, h - 16, bar, 1.5);
  g.fillRect(w - 16 - bar, h - 20, 1.5, 5.5);
  g.fillRect(w - 17.5, h - 20, 1.5, 5.5);
  g.font = "500 11px system-ui, sans-serif";
  g.textAlign = "right";
  g.textBaseline = "bottom";
  g.fillText("500 m", w - 16, h - 22);
  return picture;
}
