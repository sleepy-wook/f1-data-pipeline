import type { Driver } from "../api";
import type { Car, Replay } from "../replay/replay";
import { lapAt, lapEnds, latestMessage, secondsAtLap, standingsAt, type Message } from "./review";

const car = (p: (number | null)[], v = 100): Car => ({ x: p.map(() => 0), y: p.map(() => 0), h: p.map(() => 0), v: p.map(() => v), p });

test("standings are in position order at that step, cars without a position last", () => {
  const replay: Replay = { t0: 0, step: 0.25, steps: 2, cars: { "4": car([2, 1]), "81": car([1, 2]), "63": car([null, null]) } };
  const drivers = [{ driver_number: 81, name_acronym: "PIA" }] as Driver[];
  expect(standingsAt(replay, 0, drivers).map((s) => s.id)).toEqual(["81", "4", "63"]);
  expect(standingsAt(replay, 1, drivers).map((s) => s.id)).toEqual(["4", "81", "63"]);
  expect(standingsAt(replay, 0, drivers)[0]!.driver?.name_acronym).toBe("PIA");
});

test("the latest race control message is the last one at or before the time", () => {
  const messages = [-30, 10, 10, 95].map((s) => ({ session_seconds: s, message: "" }) as Message);
  expect([-60, -30, 9, 10, 94, 500].map((s) => latestMessage(messages, s))).toEqual([-1, 0, 0, 2, 2, 3]);
});

test("time maps to the leader's lap and back", () => {
  const ends = lapEnds([
    { driver_number: 1, lap_number: 0, position: 1, session_seconds: null },
    { driver_number: 1, lap_number: 1, position: 1, session_seconds: 100 },
    { driver_number: 4, lap_number: 1, position: 2, session_seconds: 103 },
    { driver_number: 4, lap_number: 2, position: 1, session_seconds: 190 },
    { driver_number: 1, lap_number: 2, position: 2, session_seconds: 192 },
  ]);
  expect(ends).toEqual([0, 100, 190]);
  expect([-5, 50, 100, 145, 999].map((s) => lapAt(ends, s))).toEqual([0, 0.5, 1, 1.5, 2]);
  expect([0, 0.5, 1.5, 2, 7].map((lap) => secondsAtLap(ends, lap))).toEqual([0, 50, 145, 190, 190]);
});
