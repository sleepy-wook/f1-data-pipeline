// Two drivers' fastest laps side by side. No drawing here.

/** One sample of a lap: [distance_m, speed km/h, seconds into the lap, x, y]. */
export type Sample = [number, number, number, number, number];
export type Lap = { lap_number: number; lap_duration: number; points: Sample[] };

/**
 * How far round the lap each sample is, 0..1. Distance is speed added up over time, so two laps of the same
 * circuit come out a few metres different; fractions put them on the same axis. The lap's length is the last
 * sample's distance plus what the car covers from there to the line.
 */
export function fractions(lap: Lap): number[] {
  const last = lap.points[lap.points.length - 1];
  if (!last) return [];
  const length = last[0] + (last[1] / 3.6) * Math.max(0, lap.lap_duration - last[2]);
  return lap.points.map((p) => p[0] / (length || 1));
}

/** Value number `column` of the samples at lap fraction `f`, between the two samples around it. */
export function valueAt(lap: Lap, at: number[], f: number, column: 1 | 3 | 4): number | null {
  if (!lap.points.length) return null;
  let i = 0;
  while (i < at.length - 1 && at[i + 1]! <= f) i++;
  const a = lap.points[i]!;
  const b = lap.points[i + 1];
  if (!b || f <= at[i]!) return a[column];
  const u = Math.min(1, (f - at[i]!) / (at[i + 1]! - at[i]! || 1));
  return a[column] + (b[column] - a[column]) * u;
}

export type Winner = "a" | "b" | "tie";

/** Who was quicker through each equal part of the lap (seconds spent there; fewer is quicker). */
export function segmentWinners(a: number[], b: number[]): Winner[] {
  return a.slice(0, b.length).map((seconds, i) => (seconds < b[i]! ? "a" : seconds > b[i]! ? "b" : "tie"));
}

/** B's time minus A's after each part of the lap: positive means A is ahead by that much. */
export function gapAfter(a: number[], b: number[]): number[] {
  let gap = 0;
  return a.slice(0, b.length).map((seconds, i) => (gap += b[i]! - seconds));
}

export const TIE = "8a8f98";
const SECOND = "f4f1e6";

/** A colour for each driver (hex without #). Two drivers of one team share a colour, so B gets off-white. */
export function pairColours(a: string | null | undefined, b: string | null | undefined): { a: string; b: string } {
  const first = a ?? "888888";
  const second = b ?? "bbbbbb";
  return { a: first, b: second.toLowerCase() === first.toLowerCase() ? SECOND : second };
}

/** The colour a part of the lap is painted: the quicker driver's. */
export function segmentColours(winners: Winner[], colours: { a: string; b: string }): string[] {
  return winners.map((w) => (w === "tie" ? TIE : colours[w]));
}

/** 87.335 -> "1:27.335". */
export function lapText(seconds: number): string {
  const whole = Math.floor(seconds / 60);
  return `${whole}:${(seconds - whole * 60).toFixed(3).padStart(6, "0")}`;
}
