import type { ReactNode } from "react";
import type { Session } from "./api";
import { HeaderSlot } from "./HeaderSlot";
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
    <HeaderSlot>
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
    </HeaderSlot>
  );
}

/** "2026-12-06T13:03:31" (UTC, as stored) -> "2026. 12. 6. 22:03" in Korea. */
const koreanTime = (utc: string) =>
  new Date(`${utc.replace(/Z$/, "")}Z`).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

type HeaderProps = { session: Session; round: number | null; facts?: string[]; children?: ReactNode };

/** The bar over a session: the weekend's name with its flag, what is known about it, and what the page adds on the right. */
export function EventHeader({ session: s, round, facts = [], children }: HeaderProps) {
  return (
    <header className="meta-bar">
      <h1>
        {s.country_flag && <img className="flag" src={s.country_flag} alt="" onError={hide} />}
        {s.year} {s.meeting_name ?? s.location}
      </h1>
      <ul className="facts">
        {[round !== null && `라운드 ${round}`, sessionName(s.session_name), s.circuit_short_name, `${koreanTime(s.start_time)} 한국 시간`, ...facts].filter(Boolean).map((fact) => (
          <li key={String(fact)}>{fact}</li>
        ))}
      </ul>
      {children && <div className="meta-more">{children}</div>}
    </header>
  );
}
