// SIDEWAYS POSITION IS STAGED. OpenF1 puts every car on one line: on track a car is within 0.1 m of the
// circuit outline in the median (0.4 m at the 90th percentile; measured on 14 races), so there is no left
// or right to read. The replay invents it:
//   - a standing grid is two staggered columns, in the order the cars stand in when the race starts. Cars
//     take that side while they are still rolling into their places (10 s before the start most grids are
//     not formed yet) and keep it until the start;
//   - two cars closer than GAP_FAR on the same side: one moves to the other side (the one behind if that
//     does not put it beside its next neighbour, else the one in front), fully across by GAP_NEAR, and
//     then keeps that side for at least HOLD steps;
//   - with nobody near, a car drifts back to the line;
//   - a car further than OFF_TRACK from the outline is somewhere else (pit lane: 12 m or more away) and is
//     left where it is: no staging, and the cars on track ignore it;
//   - the start line is drawn LINE_AHEAD in front of the first car of a standing grid. The outline's first
//     point is where a timed lap begins in the data, and the pole car stands anywhere from 143 m behind it
//     to 363 m past it depending on the circuit (59 standing grids measured), so it is not the line.
// Distance along the track stays as measured. The screen must say that sideways position is staged.

import type { Replay } from "./replay";
import { ahead, project, type Track } from "./track";

export const GAP_FAR = 200;
export const GAP_NEAR = 120;
export const SIDE = 75;
const HOLD = 16;
/** From the centre of the front car to the start line: clear of the car as drawn (about 14 m long). */
export const LINE_AHEAD = 120;
const EASE = 0.2;

/** Further from the outline than this (6 m) a car is not on the track. */
export const OFF_TRACK = 60;

/** The step at which the session starts (clamped to the replay). */
export function startStep(replay: Replay): number {
  return Math.max(0, Math.min(replay.steps - 1, Math.round(-replay.t0 / replay.step)));
}

/** Cars on the track at step k with their distance along the lap, the one in front first. */
function onTrack(track: Track, replay: Replay, k: number, hint?: Record<string, number | undefined>): [string, number][] {
  const here: [string, number][] = [];
  for (const [d, car] of Object.entries(replay.cars)) {
    const x = car.x[k];
    const y = car.y[k];
    if (x == null || y == null) continue;
    const at = project(track, x, y, hint?.[d]);
    if (hint) hint[d] = at.index;
    if (Math.abs(at.d) <= OFF_TRACK) here.push([d, at.s]);
  }
  const ref = here[0]?.[1] ?? 0;
  return here.sort((a, b) => ahead(track, b[1], ref) - ahead(track, a[1], ref));
}

/** Sideways offset (units, + = left of the driving direction) of every car at every step. */
export function stageSideways(track: Track, replay: Replay, standingGrid: boolean): Record<string, Float32Array> {
  const out: Record<string, Float32Array> = {};
  const side: Record<string, number> = {};
  const lat: Record<string, number> = {};
  const since: Record<string, number> = {};
  const hint: Record<string, number | undefined> = {};
  for (const d of Object.keys(replay.cars)) out[d] = new Float32Array(replay.steps);
  const start = standingGrid ? startStep(replay) : -1;
  const gridded = new Set<string>();
  if (standingGrid) {
    onTrack(track, replay, start).forEach(([d], i) => {
      side[d] = i % 2 ? -1 : 1;
      lat[d] = side[d]! * SIDE;
      gridded.add(d);
    });
  }

  for (let k = 0; k < replay.steps; k++) {
    const here = onTrack(track, replay, k, hint);
    const forming = k <= start;
    for (const [d] of here) {
      side[d] ??= 1;
      lat[d] ??= 0;
      since[d] = (since[d] ?? HOLD) + 1;
    }
    // gap from car i to the car behind it
    const gapTo = (i: number) => (i < 0 || i >= here.length - 1 ? Infinity : ahead(track, here[i]![1], here[i + 1]![1]));
    // may car i change side without ending up beside its other neighbour (o = +1 behind it, -1 in front)?
    const canFlip = (i: number, o: number) => {
      const me = here[i]![0];
      const other = here[i + o];
      if (since[me]! <= HOLD) return false;
      return !other || gapTo(o > 0 ? i : i - 1) >= GAP_FAR || side[other[0]] === side[me];
    };
    for (let i = 1; i < here.length && !forming; i++) {
      const front = here[i - 1]![0];
      const d = here[i]![0];
      if (gapTo(i - 1) >= GAP_FAR || side[front] !== side[d]) continue;
      const who = canFlip(i, 1) ? d : canFlip(i - 1, -1) ? front : null;
      if (who) {
        side[who] = -side[who]!;
        since[who] = 0;
      }
    }
    here.forEach(([d], i) => {
      if (forming && gridded.has(d)) {
        lat[d] = side[d]! * SIDE;
      } else {
        const gap = Math.min(gapTo(i - 1), gapTo(i));
        const close = Math.max(0, Math.min(1, (GAP_FAR - gap) / (GAP_FAR - GAP_NEAR)));
        lat[d] = lat[d]! + (side[d]! * SIDE * close - lat[d]!) * EASE;
      }
      out[d]![k] = lat[d]!;
    });
  }
  return out;
}

/** Distance along the lap where the start line is drawn: just ahead of the grid. Null without cars. */
export function startLine(track: Track, replay: Replay): number | null {
  const front = onTrack(track, replay, startStep(replay))[0];
  return front ? (front[1] + LINE_AHEAD) % track.lap : null;
}

/** Move a position sideways by `offset` along the track's left direction there. */
export function shifted(track: Track, x: number, y: number, offset: number): [number, number] {
  const at = project(track, x, y);
  return [x + at.nx * offset, y + at.ny * offset];
}
