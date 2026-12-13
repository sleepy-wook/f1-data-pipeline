// What f1-api answers (src/f1_dashboard/api.py). Coordinates are OpenF1's: 1 unit = 0.1 m.

export type Session = {
  session_key: number;
  year: number;
  location: string;
  country_name: string;
  circuit_short_name: string;
  session_name: string;
  session_type: string;
  start_time: string;
  end_time: string;
  /** Null for sessions that have no race start (qualifying). */
  is_rolling_start: boolean | null;
  has_location: boolean;
  has_outline: boolean;
  /** The weekend's name and OpenF1's addresses of a flag and a circuit picture (formula1.com); null when not collected. */
  meeting_name: string | null;
  country_flag: string | null;
  circuit_image: string | null;
};

export type Driver = {
  driver_number: number;
  name_acronym: string;
  full_name: string;
  team_name: string;
  team_colour: string | null;
  /** OpenF1's address of the driver's photo (formula1.com); null for some. */
  headshot_url: string | null;
  /** How the session ended for them when not classified: retired, did not start, disqualified. */
  result: "dnf" | "dns" | "dsq" | null;
};

/** One stay in the pit lane, in seconds from the start. */
export type Pit = { driver_number: number; start: number; end: number };

export type SessionDetail = Session & { drivers: Driver[]; pits: Pit[] };

export async function get<T>(path: string): Promise<T> {
  const answer = await fetch(`/api${path}`);
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  return (await answer.json()) as T;
}
