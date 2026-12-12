// The replay as f1-api sends it, and reading one moment out of it.

import { OFF_TRACK } from "./staging";
import { project, type Track } from "./track";

export type Car = {
  x: (number | null)[];
  y: (number | null)[];
  /** Heading in degrees, 0 = +x, counter-clockwise. */
  h: (number | null)[];
  /** Speed in km/h. */
  v: (number | null)[];
  /** Position in the session. */
  p: (number | null)[];
};

export type Replay = {
  /** Seconds from the real start at step 0 (negative: before the start). */
  t0: number;
  step: number;
  steps: number;
  cars: Record<string, Car>;
};

export type Pose = { x: number; y: number; heading: number };

/**
 * The same replay with every car moving evenly. OpenF1's positions were taken at uneven moments, so on the
 * replay's even steps a car covers 12 m in one quarter second and 18 m in the next (measured: a third of
 * the step length, every step), and a camera that follows it sees it lurch. Here each car's distance along
 * the track is averaged over five steps (about one second, weighted to the middle), the car is moved along
 * its own path to that distance, and its heading is taken from the path it then follows.
 * Steps off the track (pit lane) and steps without coordinates stay as they came.
 */
export function steadied(track: Track, replay: Replay): Replay {
  const cars = Object.fromEntries(Object.entries(replay.cars).map(([id, car]) => [id, steadiedCar(track, car, replay.steps)]));
  return { ...replay, cars };
}

/** One car of `steadied` (a whole race is half a second of work: the screen does it a car at a time). */
export function steadiedCar(track: Track, car: Car, steps: number): Car {
  const wrapped = (d: number) => ((((d + track.lap / 2) % track.lap) + track.lap) % track.lap) - track.lap / 2;
  {
    const x = car.x.slice();
    const y = car.y.slice();
    const h = car.h.slice();
    let k = 0;
    while (k < steps) {
      // a run of steps on the track, as distance along it (not wrapped at the line)
      const from = k;
      const along: number[] = [];
      let hint: number | undefined;
      for (; k < steps; k++) {
        const xk = car.x[k];
        const yk = car.y[k];
        if (xk == null || yk == null) break;
        const at = project(track, xk, yk, hint);
        if (Math.abs(at.d) > OFF_TRACK) break;
        const last = along[along.length - 1];
        const next = last === undefined ? at.s : last + wrapped(at.s - last);
        if (last !== undefined && Math.abs(next - last) > 600) break; // further than a car can go: a new run
        along.push(next);
        hint = at.index;
      }
      for (let i = 0; i < along.length; i++) {
        const reach = Math.min(2, i, along.length - 1 - i);
        let s = 0;
        let weights = 0;
        for (let j = -reach; j <= reach; j++) {
          const w = reach + 1 - Math.abs(j);
          s += along[i + j]! * w;
          weights += w;
        }
        // moved along its own path (the steps before and after), so it stays on the line it drove
        const before = from + Math.max(0, i - 1);
        const after = from + Math.min(along.length - 1, i + 1);
        const dx = car.x[after]! - car.x[before]!;
        const dy = car.y[after]! - car.y[before]!;
        const length = Math.hypot(dx, dy);
        if (length < 1) continue;
        const shift = s / weights - along[i]!;
        x[from + i] = car.x[from + i]! + (dx / length) * shift;
        y[from + i] = car.y[from + i]! + (dy / length) * shift;
      }
      if (k === from) k++;
    }
    for (let i = 0; i < steps; i++) {
      const a = x[i - 1] != null ? i - 1 : i;
      const b = x[i + 1] != null ? i + 1 : i;
      if (x[i] == null) continue;
      const dx = x[b]! - x[a]!;
      const dy = y[b]! - y[a]!;
      // a car that stands still keeps the heading it stopped with
      h[i] = Math.hypot(dx, dy) > 3 ? (Math.atan2(dy, dx) * 180) / Math.PI : (h[i - 1] ?? h[i] ?? null);
    }
    // and each heading leans a quarter towards the one before and the one after
    const path = h.slice();
    for (let i = 1; i < steps - 1; i++) {
      const [a, b, c] = [path[i - 1], path[i], path[i + 1]];
      if (a != null && b != null && c != null) h[i] = b + (turn(b, a) + turn(b, c)) / 4;
    }
    return { ...car, x, y, h };
  }
}

/** The step at or before `seconds`, and how far (0..1) towards the next one. */
export function stepAt(replay: Replay, seconds: number): [number, number] {
  const at = Math.max(0, Math.min(replay.steps - 1, (seconds - replay.t0) / replay.step));
  const k = Math.min(Math.floor(at), Math.max(0, replay.steps - 2));
  return [k, at - k];
}

/** Shortest way from heading `a` to `b`, in degrees (-180..180). */
export function turn(a: number, b: number): number {
  return ((((b - a) % 360) + 540) % 360) - 180;
}

/**
 * Where a car is between step k and k + 1. Null when it has no coordinates at step k.
 * A missing heading keeps `lastHeading` (the car's heading the last time it was drawn).
 */
export function poseAt(car: Car, k: number, f: number, lastHeading = 0): Pose | null {
  const x = car.x[k];
  const y = car.y[k];
  if (x == null || y == null) return null;
  const heading = car.h[k] ?? lastHeading;
  const x1 = car.x[k + 1];
  const y1 = car.y[k + 1];
  if (x1 == null || y1 == null) return { x, y, heading };
  const h1 = car.h[k + 1] ?? heading;
  return { x: x + (x1 - x) * f, y: y + (y1 - y) * f, heading: heading + turn(heading, h1) * f };
}

/** The car in first place at step k (looking back a little when the position is briefly unknown). */
export function leader(replay: Replay, k: number): string | null {
  for (let back = 0; back <= 40 && k - back >= 0; back++) {
    for (const [number, car] of Object.entries(replay.cars)) {
      if (car.p[k - back] === 1 && car.x[k] != null) return number;
    }
  }
  return null;
}

/** Whom the camera follows: the chosen driver while they have coordinates, else the leader. */
export function followed(replay: Replay, k: number, chosen: string | null): string | null {
  if (chosen !== null && replay.cars[chosen]?.x[k] != null) return chosen;
  return leader(replay, k);
}
