import type { Session } from "./api";
import { Seg } from "./Seg";
import { hide } from "./Team";

const NAMES: Record<string, string> = {
  Race: "레이스",
  Qualifying: "예선",
  Sprint: "스프린트",
  "Sprint Qualifying": "스프린트 예선",
  "Sprint Shootout": "스프린트 예선",
};

export const sessionName = (name: string) => NAMES[name] ?? name;

export type Round = { year: number; number: number; name: string; location: string; country_name: string; sessions: Session[] };

/** The sessions as race weekends: oldest first, numbered within their year, each weekend's sessions in time order. */
export function rounds(sessions: Session[]): Round[] {
  const out: Round[] = [];
  for (const s of [...sessions].sort((a, b) => a.start_time.localeCompare(b.start_time))) {
    let round = out.find((r) => r.year === s.year && r.location === s.location);
    if (!round) {
      round = {
        year: s.year,
        number: out.filter((r) => r.year === s.year).length + 1,
        name: s.meeting_name ?? s.location,
        location: s.location,
        country_name: s.country_name,
        sessions: [],
      };
      out.push(round);
    }
    round.sessions.push(s);
  }
  return out;
}

/** The session to open in a weekend: the kind this screen is about, or else the weekend's last one. */
const pick = (round: Round, prefer: string) =>
  round.sessions.find((s) => s.session_name === prefer) ?? round.sessions[round.sessions.length - 1]!;

/** The newest session of the kind a screen is about, to open when none is chosen. */
export function latest(sessions: Session[], prefer: string): Session | undefined {
  const all = rounds(sessions);
  const last = all[all.length - 1];
  return last && pick(last, prefer);
}

type Props = { sessions: Session[]; value: number | null; prefer: string; onChange: (sessionKey: number) => void };

/** Pick a session in three steps: the year and the weekend from lists (both grow), the session from buttons. */
export function SessionPicker({ sessions, value, prefer, onChange }: Props) {
  const all = rounds(sessions);
  const round = all.find((r) => r.sessions.some((s) => s.session_key === value)) ?? all[all.length - 1];
  if (!round) return null;
  const years = [...new Set(all.map((r) => r.year))].sort((a, b) => b - a);
  const inYear = all.filter((r) => r.year === round.year);
  const open = (r: Round | undefined) => r && onChange(pick(r, prefer).session_key);
  return (
    <div className="picker">
      <select
        aria-label="연도"
        className="year"
        value={round.year}
        onChange={(event) => {
          const ofYear = all.filter((r) => r.year === Number(event.target.value));
          open(ofYear[ofYear.length - 1]);
        }}
      >
        {years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
      <select
        aria-label="그랑프리"
        value={round.number}
        onChange={(event) => open(inYear.find((r) => r.number === Number(event.target.value)))}
      >
        {inYear.map((r) => (
          <option key={r.number} value={r.number}>
            {r.number}. {r.name}
          </option>
        ))}
      </select>
      <Seg
        label="세션"
        options={round.sessions.map((s) => [s.session_key, sessionName(s.session_name)])}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}

/** What is being looked at: the weekend's name with its flag, where it is, and the circuit's picture (left out where the page draws the circuit itself: the two are not turned the same way). */
export function EventHeader({ session: s, round, note, picture = true }: { session: Session; round: number | null; note?: string; picture?: boolean }) {
  return (
    <header className="event with-circuit">
      <div>
        <p className="kicker">
          {s.year}
          {round !== null && ` · 라운드 ${round}`} · {sessionName(s.session_name)}
        </p>
        <h1>
          {s.country_flag && <img className="flag" src={s.country_flag} alt="" onError={hide} />}
          {s.meeting_name ?? s.location}
        </h1>
        <p className="subtitle">{[s.meeting_name && s.location, s.country_name, s.circuit_short_name, note].filter(Boolean).join(" · ")}</p>
      </div>
      {picture && s.circuit_image && <img className="circuit" src={s.circuit_image} alt="" onError={hide} />}
    </header>
  );
}
