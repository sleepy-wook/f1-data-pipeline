// What the tables and the chart beside the replay show at one moment. No drawing here.

import type { Driver, Pit } from "../api";
import type { Replay } from "../replay/replay";

export type Standing = { id: string; position: number | null; driver: Driver | undefined; speed: number | null };

/** Every car at step k, first place first; cars without a position last, by number. */
export function standingsAt(replay: Replay, k: number, drivers: Driver[]): Standing[] {
  const byNumber = new Map(drivers.map((d) => [String(d.driver_number), d]));
  return Object.entries(replay.cars)
    .map(([id, car]) => ({ id, position: car.p[k] ?? null, driver: byNumber.get(id), speed: car.v[k] ?? null }))
    .sort((a, b) => (a.position ?? 999) - (b.position ?? 999) || Number(a.id) - Number(b.id));
}

export type CarStatus = "retired" | "dns" | "dsq" | "pit" | null;

/**
 * What to say about a car instead of its speed. `parked` is the step from which the car has stopped for good
 * (null: it keeps moving), `last` whether this is the replay's final moment.
 * A retirement shows once the car has stopped, a disqualification only at the end: it is decided after the session.
 */
export function carStatus(driver: Driver | undefined, parked: number | null, k: number, seconds: number, pits: Pit[], last: boolean): CarStatus {
  if (driver?.result === "dns") return "dns";
  if (driver?.result === "dsq" && last) return "dsq";
  if (driver?.result === "dnf" && parked !== null && k >= parked) return "retired";
  if (driver && pits.some((p) => p.driver_number === driver.driver_number && seconds >= p.start && seconds < p.end)) return "pit";
  return null;
}

export type TrackStatus = { kind: "sc" | "vsc" | "red"; text: string } | null;

const SC_IN = 90; // seconds a safety car needs to get back to the pit lane once it is called in (about a lap)

/** Whether the whole track is under a safety car, a virtual one or a red flag at `seconds`, read from race control. */
export function trackStatus(messages: Message[], seconds: number): TrackStatus {
  let now: TrackStatus = null;
  let until = Infinity;
  for (const m of messages) {
    if (m.session_seconds > seconds) break;
    if (m.session_seconds >= until) [now, until] = [null, Infinity];
    const text = m.message.toUpperCase();
    if (m.category === "SafetyCar") {
      const virtual = text.includes("VIRTUAL") || text.includes("VSC");
      if (text.includes("DEPLOYED")) [now, until] = [virtual ? { kind: "vsc", text: "가상 세이프티카" } : { kind: "sc", text: "세이프티카" }, Infinity];
      else if (virtual && text.includes("ENDING")) [now, until] = [null, Infinity];
      else if (text.includes("IN THIS LAP")) [now, until] = [{ kind: "sc", text: "세이프티카 · 이번 랩에 들어가요" }, m.session_seconds + SC_IN];
    } else if (m.flag === "RED" && m.scope === "Track") [now, until] = [{ kind: "red", text: "적기 · 중단" }, Infinity];
    else if (now?.kind === "red" && m.flag === "GREEN" && m.scope === "Track") [now, until] = [null, Infinity];
    else if (text === "SESSION FINISHED") [now, until] = [null, Infinity];
  }
  return seconds >= until ? null : now;
}

export type Message = {
  session_seconds: number;
  lap_number: number | null;
  category: string | null;
  flag: string | null;
  scope: string | null;
  sector: number | null;
  driver_number: number | null;
  message: string;
};

export type MessageKind = "sc" | "vsc" | "red" | "yellow" | "penalty" | "finish";

/** What a message is about, for its label; null for the many that are only notes (blue flags, deleted laps). */
export function messageKind(m: Message): MessageKind | null {
  const text = m.message.toUpperCase();
  if (m.category === "SafetyCar") return text.includes("VIRTUAL") || text.includes("VSC") ? "vsc" : "sc";
  if (m.flag === "RED") return "red";
  if (m.flag === "YELLOW" || m.flag === "DOUBLE YELLOW") return "yellow";
  if (m.flag === "CHEQUERED") return "finish";
  return text.includes("PENALTY FOR CAR") && !text.includes("PENALTY SERVED") ? "penalty" : null;
}

/** The messages that changed the session: all of the kinds above but a single yellow flag, which comes and goes. */
export const isMajor = (m: Message) => messageKind(m) !== null && m.flag !== "YELLOW";

/** Index of the latest message at or before `seconds` (-1 before the first). Messages are in time order. */
export function latestMessage(messages: Message[], seconds: number): number {
  let lo = 0;
  let hi = messages.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (messages[mid]!.session_seconds <= seconds) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export type LapPosition = { driver_number: number; lap_number: number; position: number | null; session_seconds: number | null };

/** When each lap ended for the first car to finish it: index = lap number. Lap 0 (the grid) is the start. */
export function lapEnds(rows: LapPosition[]): number[] {
  const ends: number[] = [0];
  for (const row of rows) {
    if (row.lap_number < 1 || row.session_seconds == null) continue;
    const seen = ends[row.lap_number];
    if (seen === undefined || row.session_seconds < seen) ends[row.lap_number] = row.session_seconds;
  }
  for (let lap = 1; lap < ends.length; lap++) ends[lap] ??= ends[lap - 1]!;
  return ends;
}

/** The lap (with a fraction) the leader is on at `seconds`: 1.5 = halfway through lap 2. */
export function lapAt(ends: number[], seconds: number): number {
  if (seconds <= 0 || ends.length < 2) return 0;
  for (let lap = 1; lap < ends.length; lap++) {
    if (seconds < ends[lap]!) {
      const from = ends[lap - 1]!;
      return lap - 1 + (seconds - from) / (ends[lap]! - from || 1);
    }
  }
  return ends.length - 1;
}

/** The moment lap `lap` (may have a fraction) is reached: the inverse of lapAt. */
export function secondsAtLap(ends: number[], lap: number): number {
  const whole = Math.max(0, Math.min(ends.length - 1, Math.floor(lap)));
  const next = ends[Math.min(ends.length - 1, whole + 1)]!;
  return ends[whole]! + (next - ends[whole]!) * Math.max(0, Math.min(1, lap - whole));
}
