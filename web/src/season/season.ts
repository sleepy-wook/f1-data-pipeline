// The season screen's arithmetic: who has how many points after each race or sprint.
import { lastName } from "../DriverName";

/** One driver in one race or sprint, as /api/seasons/{year}/points sends it. */
export type PointsRow = {
  event_order: number;
  session_key: number;
  location: string;
  session_name: string;
  driver_number: number;
  name_acronym: string;
  /** From silver; missing when silver has no driver row for that session. */
  full_name?: string | null;
  team_name: string | null;
  team_colour: string | null;
  position: number | null;
  points: number;
  total_points: number;
};

/** One driver's season, as /api/seasons/{year}/summary sends it. */
export type SummaryRow = {
  standing: number;
  driver_number: number;
  name_acronym: string;
  full_name?: string | null;
  headshot_url?: string | null;
  team_name: string | null;
  team_colour: string | null;
  points: number;
  races: number;
  wins: number;
  podiums: number;
  poles: number;
  sprint_wins: number;
  fastest_laps: number;
  dnfs: number;
  best_finish: number | null;
};

export type SeasonEvent = { order: number; session_key: number; location: string; session_name: string };
export type Bar = { driver: number; name: string; team: string | null; colour: string; points: number; rank: number };

const GREY = "888888";

/** The season's races and sprints in the order they were run. */
export function seasonEvents(rows: PointsRow[]): SeasonEvent[] {
  const seen = new Map<number, SeasonEvent>();
  for (const r of rows) {
    if (!seen.has(r.event_order)) seen.set(r.event_order, { order: r.event_order, session_key: r.session_key, location: r.location, session_name: r.session_name });
  }
  return [...seen.values()].sort((a, b) => a.order - b.order);
}

/**
 * The standings `done` events into the season, most points first. `done` may be a fraction: 2.5 is half
 * way through the third event, with half of its points counted, so the bars can grow between events.
 * A driver who missed an event keeps their total; name and team come from their latest event so far.
 */
export function standingsAfter(rows: PointsRow[], done: number): Bar[] {
  const events = seasonEvents(rows);
  const index = new Map(events.map((e, i) => [e.order, i]));
  const bars = new Map<number, Bar & { latest: number }>();
  for (const r of rows) {
    const i = index.get(r.event_order)!;
    const share = Math.max(0, Math.min(1, done - i));
    const bar = bars.get(r.driver_number) ?? { driver: r.driver_number, name: lastName(r.full_name, r.name_acronym), team: r.team_name, colour: r.team_colour ?? GREY, points: 0, rank: 0, latest: -1 };
    bar.points += r.points * share;
    if (i > bar.latest && (share > 0 || bar.latest < 0)) {
      bar.latest = share > 0 ? i : -1;
      bar.name = lastName(r.full_name, r.name_acronym);
      bar.team = r.team_name;
      bar.colour = r.team_colour ?? GREY;
    }
    bars.set(r.driver_number, bar);
  }
  return [...bars.values()]
    .sort((a, b) => b.points - a.points || a.driver - b.driver)
    .map(({ latest: _latest, ...bar }, rank) => ({ ...bar, rank }));
}

export type Leader = { label: string; value: number; drivers: SummaryRow[] };

/** For each count in the summary, the driver or drivers with the most (nobody when the most is zero). */
export function seasonLeaders(summary: SummaryRow[]): Leader[] {
  const counts: [string, keyof SummaryRow][] = [
    ["우승", "wins"],
    ["포디움", "podiums"],
    ["폴 포지션", "poles"],
    ["스프린트 우승", "sprint_wins"],
    ["가장 빠른 랩", "fastest_laps"],
    ["리타이어", "dnfs"],
  ];
  return counts.map(([label, field]) => {
    const value = Math.max(0, ...summary.map((s) => Number(s[field] ?? 0)));
    return { label, value, drivers: value > 0 ? summary.filter((s) => Number(s[field] ?? 0) === value) : [] };
  });
}

/** Points without a trailing ".0". */
export const pointsText = (points: number) => String(Math.round(points * 10) / 10);
