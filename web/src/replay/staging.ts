// SIDEWAYS POSITION IS STAGED. OpenF1 puts every car on one line: on track a car is within 0.1 m of the
// circuit outline in the median (0.4 m at the 90th percentile; measured on 14 races), so there is no left
// or right to read. The replay invents it:
//   - a standing grid is two staggered columns, in the order the cars stand in when the race starts. Cars
//     take that side while they are still rolling into their places (10 s before the start most grids are
//     not formed yet) and keep it until the start;
//   - while racing there are three places across the road: the line, SIDE to its left, SIDE to its right
//     (two places are not enough: with three cars in a row the middle one has nowhere to go). A car that
//     is on the same place as one of the two cars in front of it within GAP moves to the nearest place
//     that neither they nor the car close behind it are on. A car closing fast moves earlier;
//   - with nobody within GAP for HOLD steps, a car drifts back to the line;
//   - a car further than OFF_TRACK from the outline is somewhere else (pit lane: 12 m or more away) and is
//     left where it is: no staging, and the cars on track ignore it;
//   - the start line is drawn LINE_AHEAD in front of the first car of a standing grid. The outline's first
//     point is where a timed lap begins in the data, and the pole car stands anywhere from 143 m behind it
//     to 363 m past it depending on the circuit (59 standing grids measured), so it is not the line.
// Distance along the track stays as measured. The screen must say that sideways position is staged.

import type { Replay } from "./replay";
import { ahead, project, type Track } from "./track";

/** The car as drawn, at its real size (5.6 m by 3.7 m). */
export const CAR_LENGTH = 56;
/** Closer than this to the car in front (12 m, centre to centre), a car may not be on the same place. */
export const GAP = 120;
/** Wider than the car, so two cars side by side do not touch; the outer edge stays on a 15 m road. */
export const SIDE = 42;
const HOLD = 16;
const LOOK = 1.5;
/** From the centre of the front car to the start line: clear of its nose. */
export const LINE_AHEAD = 50;
const EASE = 0.5;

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
  const work = stagingSideways(track, replay, standingGrid);
  for (;;) {
    const next = work.next();
    if (next.done) return next.value;
  }
}

/** `stageSideways` in pieces of 500 steps (a whole race is half a second of work), for a screen that must not freeze. */
export function* stagingSideways(track: Track, replay: Replay, standingGrid: boolean): Generator<void, Record<string, Float32Array>> {
  const out: Record<string, Float32Array> = {};
  const place: Record<string, number> = {}; // -1 right, 0 on the line, 1 left
  const lat: Record<string, number> = {};
  const since: Record<string, number> = {};
  const hint: Record<string, number | undefined> = {};
  for (const d of Object.keys(replay.cars)) out[d] = new Float32Array(replay.steps);
  const start = standingGrid ? startStep(replay) : -1;
  const gridded = new Set<string>();
  if (standingGrid) {
    onTrack(track, replay, start).forEach(([d], i) => {
      place[d] = i % 2 ? -1 : 1;
      lat[d] = place[d]! * SIDE;
      gridded.add(d);
    });
  }

  for (let k = 0; k < replay.steps; k++) {
    if (k % 500 === 499) yield;
    const here = onTrack(track, replay, k, hint);
    const forming = k <= start;
    // the place of the car `o` positions from car i, if the two are within `reach` of each other. The car
    // behind sees further the faster it is closing (LOOK seconds ahead), or it would reach a slow car
    // before it has moved aside.
    const near = (i: number, o: number, reach: number): number | null => {
      const a = here[Math.min(i, i + o)];
      const b = here[Math.max(i, i + o)];
      if (!a || !b) return null;
      const closing = ((replay.cars[b[0]]!.v[k] ?? 0) - (replay.cars[a[0]]!.v[k] ?? 0)) / 0.36; // units per second
      return ahead(track, a[1], b[1]) < reach + Math.max(0, closing) * LOOK ? place[here[i + o]![0]]! : null;
    };
    here.forEach(([d], i) => {
      place[d] ??= 0;
      lat[d] ??= 0;
      since[d] = (since[d] ?? HOLD) + 1;
      if (forming && gridded.has(d)) {
        lat[d] = place[d]! * SIDE;
      } else {
        if (!forming) {
          const front = near(i, -1, GAP);
          const taken = [front, near(i, -2, CAR_LENGTH * 1.5), near(i, 1, GAP)];
          if (taken.every((l) => l === null)) {
            if (since[d]! > HOLD) place[d] = 0;
          } else {
            since[d] = 0;
            const now = place[d]!;
            if (now === front || now === taken[1]) {
              const nearest = (ls: number[]) => ls.sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0];
              place[d] =
                nearest([-1, 0, 1].filter((l) => !taken.includes(l))) ??
                nearest([-1, 0, 1].filter((l) => l !== front && l !== taken[1])) ??
                nearest([-1, 0, 1].filter((l) => l !== front))!;
            }
          }
        }
        lat[d] = lat[d]! + (place[d]! * SIDE - lat[d]!) * EASE;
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
