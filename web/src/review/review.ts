// What the tables and the chart beside the replay show at one moment. No drawing here.

import type { Driver } from "../api";
import type { Replay } from "../replay/replay";

export type Standing = { id: string; position: number | null; driver: Driver | undefined; speed: number | null };

/** Every car at step k, first place first; cars without a position last, by number. */
export function standingsAt(replay: Replay, k: number, drivers: Driver[]): Standing[] {
  const byNumber = new Map(drivers.map((d) => [String(d.driver_number), d]));
  return Object.entries(replay.cars)
    .map(([id, car]) => ({ id, position: car.p[k] ?? null, driver: byNumber.get(id), speed: car.v[k] ?? null }))
    .sort((a, b) => (a.position ?? 999) - (b.position ?? 999) || Number(a.id) - Number(b.id));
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
