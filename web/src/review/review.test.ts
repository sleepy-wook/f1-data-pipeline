import type { Driver } from "../api";
import type { Car, Replay } from "../replay/replay";
import { carStatus, isMajor, lapAt, lapEnds, latestMessage, secondsAtLap, standingsAt, trackStatus, type Message } from "./review";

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

test("a car's status: retired once it has stopped, in the pit lane while a stop lasts, disqualified only at the end", () => {
  const who = (result: Driver["result"]) => ({ driver_number: 41, result }) as Driver;
  const pits = [{ driver_number: 41, start: 100, end: 121 }];
  expect(carStatus(who("dnf"), 360, 359, 10, [], false)).toBeNull();
  expect(carStatus(who("dnf"), 360, 360, 10, [], false)).toBe("retired");
  expect(carStatus(who("dnf"), null, 360, 10, [], false)).toBeNull();
  expect([99, 100, 120, 121].map((s) => carStatus(who(null), null, 0, s, pits, false))).toEqual([null, "pit", "pit", null]);
  expect(carStatus(who("dns"), null, 0, 0, [], false)).toBe("dns");
  expect([false, true].map((last) => carStatus(who("dsq"), null, 0, 0, [], last))).toEqual([null, "dsq"]);
});

test("the track is under a safety car from its call until about a lap after it is called in; a virtual one until it ends", () => {
  const say = (s: number, message: string, category = "SafetyCar", flag: string | null = null) =>
    ({ session_seconds: s, message, category, flag, scope: flag ? "Track" : null }) as Message;
  const messages = [
    say(100, "VSC DEPLOYED"),
    say(160, "VSC ENDING"),
    say(300, "SAFETY CAR DEPLOYED"),
    say(500, "SAFETY CAR IN THIS LAP"),
    say(900, "RED FLAG", "Flag", "RED"),
    say(1500, "GREEN LIGHT - PIT EXIT OPEN", "Flag", "GREEN"),
  ];
  expect([99, 100, 159, 160, 300, 589, 590, 900, 1499, 1500].map((s) => trackStatus(messages, s)?.kind ?? null)).toEqual([
    null, "vsc", "vsc", null, "sc", "sc", null, "red", "red", null,
  ]);
});

test("major events are safety cars, red and double yellow flags, new penalties and the finish", () => {
  const major = (category: string, flag: string | null, message: string) => isMajor({ category, flag, message } as Message);
  expect(major("SafetyCar", null, "VSC DEPLOYED")).toBe(true);
  expect(major("Flag", "RED", "RED FLAG")).toBe(true);
  expect(major("Flag", "DOUBLE YELLOW", "DOUBLE YELLOW IN TRACK SECTOR 22")).toBe(true);
  expect(major("Flag", "CHEQUERED", "CHEQUERED FLAG")).toBe(true);
  expect(major("Other", null, "FIA STEWARDS: 5 SECOND TIME PENALTY FOR CAR 10 (GAS) - CAUSING A COLLISION")).toBe(true);
  expect(major("Other", null, "FIA STEWARDS: PENALTY SERVED - 5 SECOND TIME PENALTY FOR CAR 10 (GAS)")).toBe(false);
  expect(major("Flag", "YELLOW", "YELLOW IN TRACK SECTOR 21")).toBe(false);
  expect(major("Flag", "BLUE", "WAVED BLUE FLAG FOR CAR 11 (PER)")).toBe(false);
});
