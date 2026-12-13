import { followed, leader, parkedFrom, poseAt, steadiedCar, stepAt, turn, type Car, type Replay } from "./replay";
import { makeTrack, usableOutline, type Point } from "./track";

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
  const replay: Replay = { t0: -10, step: 0.25, steps: 5, cars: {} };
  expect(stepAt(replay, -10)).toEqual([0, 0]);
  expect(stepAt(replay, -9.625)).toEqual([1, 0.5]);
  expect(stepAt(replay, 99)).toEqual([3, 1]);
  expect(stepAt(replay, -99)).toEqual([0, 0]);
});

test("the map marks the leader unless a driver with coordinates is chosen", () => {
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
  const out = { cars: { "1": steadiedCar(track, car(uneven, 1, 30), 40), "2": steadiedCar(track, car(even, 2), 40) } };
  const steps = (xs: (number | null)[]) => xs.slice(3, 37).map((x, i) => xs[i + 4]! - x!);
  for (const d of steps(out.cars["1"]!.x)) expect(Math.abs(d - 150)).toBeLessThan(15);
  for (let k = 0; k < 40; k++) expect(out.cars["2"]!.x[k]).toBeCloseTo(even[k]!, 6);
  expect(out.cars["1"]!.h[20]).toBeCloseTo(0, 6); // the heading is the way it travels, not the one it came with
});

test("a car that stops for good counts as parked 20 s later; one that stops and goes on does not", () => {
  const steps = 2000; // 500 s at 0.25 s
  const drive = (until: number, again = steps) => Array.from({ length: steps }, (_, k) => (k < until ? k * 100 : k < again ? until * 100 : k * 100));
  expect(parkedFrom(car(drive(280), 20), steps, 0.25)).toBe(280 + 80);
  expect(parkedFrom(car(drive(280, 900), 5), steps, 0.25)).toBeNull();
  expect(parkedFrom(car(drive(steps), 1), steps, 0.25)).toBeNull();
});
