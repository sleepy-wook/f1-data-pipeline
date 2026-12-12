// The circuit as a closed line, and where a position sits on it.
// Coordinates are OpenF1's (1 unit = 0.1 m).

export type Point = [number, number];

export type Track = {
  points: Point[];
  /** Distance along the lap at each point; one more entry than points (the last is the lap length). */
  cum: number[];
  lap: number;
};

export type Projection = {
  /** Distance along the lap. */
  s: number;
  /** Unit vector pointing to the left of the driving direction. */
  nx: number;
  ny: number;
  /** Signed distance from the line (+ = left of the driving direction). */
  d: number;
  /** Index of the outline segment, to pass as the next call's hint. */
  index: number;
};

/** An outline that jumps (a lap with missing coordinates) cannot be drawn as a road. */
export function usableOutline(points: Point[], maxStep = 600): boolean {
  if (points.length < 50) return false;
  return points.every((p, i) => {
    const q = points[(i + 1) % points.length]!;
    return Math.hypot(q[0] - p[0], q[1] - p[1]) <= maxStep;
  });
}

export function makeTrack(points: Point[]): Track {
  const cum = [0];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    cum.push(cum[i]! + Math.hypot(q[0] - p[0], q[1] - p[1]));
  });
  return { points, cum, lap: cum[points.length]! };
}

const NEAR = 15; // segments each side of the hint to try first
const LOST = 300 * 300; // further than 30 m from those: search the whole lap

/** Closest place on the outline. `hint` is the segment the same car was on a moment ago. */
export function project(track: Track, x: number, y: number, hint?: number): Projection {
  const { points, cum } = track;
  const n = points.length;
  let best = Infinity;
  let out: Projection = { s: 0, nx: 0, ny: 1, d: 0, index: 0 };
  const consider = (i: number) => {
    const a = points[i]!;
    const b = points[(i + 1) % n]!;
    const vx = b[0] - a[0];
    const vy = b[1] - a[1];
    const len2 = vx * vx + vy * vy || 1;
    const u = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / len2));
    const dx = x - a[0] - u * vx;
    const dy = y - a[1] - u * vy;
    const d = dx * dx + dy * dy;
    if (d < best) {
      best = d;
      const len = Math.sqrt(len2);
      out = { s: cum[i]! + u * len, nx: -vy / len, ny: vx / len, d: (vx * dy - vy * dx) / len, index: i };
    }
  };
  if (hint !== undefined) {
    for (let k = -NEAR; k <= NEAR; k++) consider((((hint + k) % n) + n) % n);
    if (best <= LOST) return out;
  }
  for (let i = 0; i < n; i++) consider(i);
  return out;
}

/** The place `s` along the lap, and the driving direction there (radians). */
export function pointAt(track: Track, s: number): { x: number; y: number; dir: number } {
  const { points, cum, lap } = track;
  const at = ((s % lap) + lap) % lap;
  let i = 0;
  while (i < points.length - 1 && cum[i + 1]! <= at) i++;
  const a = points[i]!;
  const b = points[(i + 1) % points.length]!;
  const u = (at - cum[i]!) / (cum[i + 1]! - cum[i]! || 1);
  return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, dir: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

/** How far `a` is in front of `b` along the lap (negative when behind), the short way round. */
export function ahead(track: Track, a: number, b: number): number {
  return ((a - b + track.lap * 1.5) % track.lap) - track.lap / 2;
}

/** Runs of outline points where the track turns: where kerbs and gravel go. */
export function corners(track: Track, bend = 0.3): Point[][] {
  const { points } = track;
  const n = points.length;
  const runs: Point[][] = [];
  let run: Point[] | null = null;
  points.forEach((p, i) => {
    const a = points[(i - 3 + n) % n]!;
    const b = points[(i + 3) % n]!;
    const d = Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0]);
    if (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > bend) (run ??= []).push(p);
    else if (run) {
      if (run.length > 2) runs.push(run);
      run = null;
    }
  });
  return runs;
}
