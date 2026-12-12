// The replay as f1-api sends it, and reading one moment out of it.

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
