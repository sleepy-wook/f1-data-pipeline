import { followed, leader, poseAt, steadied, stepAt, turn, type Car, type Replay } from "./replay";
import { CAR_LENGTH, LINE_AHEAD, SIDE, shifted, stageSideways, startLine } from "./staging";
import { makeTrack, pointAt, project, usableOutline, type Point } from "./track";

/** A 4 km square lap, a point every 10 m, driven counter-clockwise from the origin along +x. */
const square: Point[] = [];
for (let i = 0; i < 100; i++) square.push([i * 100, 0]);
for (let i = 0; i < 100; i++) square.push([10000, i * 100]);
for (let i = 0; i < 100; i++) square.push([10000 - i * 100, 10000]);
for (let i = 0; i < 100; i++) square.push([0, 10000 - i * 100]);
const track = makeTrack(square);

const car = (xs: (number | null)[], p: number, h = 0): Car => ({
  x: xs,
  y: xs.map((x) => (x === null ? null : 0)),
  h: xs.map(() => h),
  v: xs.map(() => 100),
  p: xs.map(() => p),
});

/** Six cars standing 8 m apart on the bottom straight, the leader furthest along. */
const grid = (steps: number): Replay => ({
  t0: -10,
  step: 0.25,
  steps,
  cars: Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [String(n), car(Array(steps).fill(5000 - n * 80), n)])),
});

test("a standing grid alternates left and right from the front, a full column width apart", () => {
  const lat = stageSideways(track, grid(4), true);
  expect([1, 2, 3, 4, 5, 6].map((n) => Math.sign(lat[String(n)]![0]!))).toEqual([1, -1, 1, -1, 1, -1]);
  expect(Math.abs(lat["1"]![3]!)).toBeCloseTo(SIDE, 0);
});

test("the start line is drawn just ahead of the front car of the grid, not at the outline's first point", () => {
  const s = startLine(track, grid(2))!;
  expect(s).toBeCloseTo(5000 - 80 + LINE_AHEAD, 3);
  expect(pointAt(track, s)).toEqual({ x: s, y: 0, dir: 0 });
  expect(startLine(track, { t0: 0, step: 0.25, steps: 2, cars: {} })).toBeNull();
});

test("a car in the pit lane is left where it is and the grid ignores it", () => {
  const replay = grid(4);
  // 19 m to the right of the line and further along than the pole car
  replay.cars["99"] = { ...car(Array(4).fill(5100), 7), y: Array(4).fill(-190) };
  const lat = stageSideways(track, replay, true);
  expect(Array.from(lat["99"]!)).toEqual([0, 0, 0, 0]);
  expect([1, 2, 3, 4].map((n) => Math.sign(lat[String(n)]![0]!))).toEqual([1, -1, 1, -1]);
  expect(startLine(track, replay)).toBeCloseTo(5000 - 80 + LINE_AHEAD, 3);
});

test("grid sides come from the order at the start, also while cars are still rolling into place", () => {
  // t0 = -1 s: the start is step 4. Car 2 arrives late from behind car 3 and is in its place by step 3.
  const replay: Replay = {
    t0: -1,
    step: 0.25,
    steps: 6,
    cars: { "1": car(Array(6).fill(5000), 1), "2": car([4700, 4800, 4900, 4920, 4920, 4920], 2), "3": car(Array(6).fill(4840), 3) },
  };
  const lat = stageSideways(track, replay, true);
  for (const k of [0, 2, 4]) expect(["1", "2", "3"].map((n) => lat[n]![k])).toEqual([SIDE, -SIDE, SIDE]);
});

test("without a standing grid the cars start on the line", () => {
  const lat = stageSideways(track, grid(1), false);
  expect(Math.abs(lat["1"]![0]!)).toBeLessThan(SIDE / 2);
});

test("staging moves a car sideways only: its distance along the lap stays within one unit", () => {
  const lat = stageSideways(track, grid(40), true);
  for (const n of ["1", "2", "5"]) {
    const x = 5000 - Number(n) * 80;
    const [sx, sy] = shifted(track, x, 0, lat[n]![39]!);
    expect(Math.abs(project(track, sx, sy).s - project(track, x, 0).s)).toBeLessThanOrEqual(1);
    expect(Math.abs(sy)).toBeGreaterThan(SIDE / 2);
  }
});

test("a car with nobody near drifts back to the line; one that catches another moves aside", () => {
  const steps = 200;
  const lone = car(Array(steps).fill(9000), 1);
  const slow = car(Array(steps).fill(2000), 2);
  // starts 60 m behind the slow car and closes to half a car length
  const fast = car(Array.from({ length: steps }, (_, k) => Math.min(2000 - 600 + k * 10, 2000 - CAR_LENGTH / 2)), 3);
  const lat = stageSideways(track, { t0: 0, step: 0.25, steps, cars: { "1": lone, "2": slow, "3": fast } }, false);
  expect(Math.abs(lat["1"]![steps - 1]!)).toBeLessThan(1);
  expect(Math.abs(lat["2"]![0]!)).toBeLessThan(1);
  expect(Math.abs(lat["2"]![steps - 1]! - lat["3"]![steps - 1]!)).toBeGreaterThan(SIDE * 0.95);
});

test("three cars in a row closer than a car length each take a different place", () => {
  const steps = 60;
  const cars = Object.fromEntries([1, 2, 3].map((n) => [String(n), car(Array(steps).fill(3000 - n * 25), n)]));
  const lat = stageSideways(track, { t0: 0, step: 0.25, steps, cars }, false);
  const end = ["1", "2", "3"].map((n) => Math.round(lat[n]![steps - 1]! / SIDE));
  expect([...end].sort()).toEqual([-1, 0, 1]);
});

test("an outline with a jump in it is not usable", () => {
  expect(usableOutline(square)).toBe(true);
  expect(usableOutline([...square.slice(0, 150), ...square.slice(190)])).toBe(false);
  expect(usableOutline(square.slice(0, 10))).toBe(false);
});

test("a moment between two steps is interpolated, and headings turn the short way through 0", () => {
  const moving: Car = { x: [0, 10], y: [0, 20], h: [350, 10], v: [0, 0], p: [1, 1] };
  expect(poseAt(moving, 0, 0.5)).toEqual({ x: 5, y: 10, heading: 360 });
  expect(turn(359, 1)).toBe(2);
  expect(turn(1, 359)).toBe(-2);
  expect(poseAt({ ...moving, x: [null, 10] }, 0, 0.5)).toBeNull();
  expect(poseAt({ ...moving, x: [0, null] }, 0, 0.5)).toEqual({ x: 0, y: 0, heading: 350 });
  expect(poseAt({ ...moving, h: [null, null] }, 0, 0.5, 90)?.heading).toBe(90);
});

test("seconds map to a step and a fraction, clamped to the replay", () => {
  const replay = grid(5);
  expect(stepAt(replay, -10)).toEqual([0, 0]);
  expect(stepAt(replay, -9.625)).toEqual([1, 0.5]);
  expect(stepAt(replay, 99)).toEqual([3, 1]);
  expect(stepAt(replay, -99)).toEqual([0, 0]);
});

test("the camera follows the leader unless a driver with coordinates is chosen", () => {
  const replay: Replay = {
    t0: 0,
    step: 0.25,
    steps: 2,
    cars: { "4": car([0, 0], 2), "81": car([50, 50], 1), "63": car([null, null], 3) },
  };
  expect(leader(replay, 0)).toBe("81");
  expect(followed(replay, 0, null)).toBe("81");
  expect(followed(replay, 0, "4")).toBe("4");
  expect(followed(replay, 0, "63")).toBe("81");
});

test("a car whose positions come unevenly is drawn moving evenly, and an even one is left where it is", () => {
  // 10 m and 20 m steps in turn along the bottom straight: 15 m a step on average
  const uneven = Array.from({ length: 40 }, (_, k) => 1000 + k * 150 + (k % 2 ? 50 : 0));
  const even = Array.from({ length: 40 }, (_, k) => 1000 + k * 150);
  const replay: Replay = { t0: 0, step: 0.25, steps: 40, cars: { "1": car(uneven, 1, 30), "2": car(even, 2) } };
  const out = steadied(track, replay);
  const steps = (xs: (number | null)[]) => xs.slice(3, 37).map((x, i) => xs[i + 4]! - x!);
  for (const d of steps(out.cars["1"]!.x)) expect(Math.abs(d - 150)).toBeLessThan(15);
  for (let k = 0; k < 40; k++) expect(out.cars["2"]!.x[k]).toBeCloseTo(even[k]!, 6);
  expect(out.cars["1"]!.h[20]).toBeCloseTo(0, 6); // the heading is the way it travels, not the one it came with
});
