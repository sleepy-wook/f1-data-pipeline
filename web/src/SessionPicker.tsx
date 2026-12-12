import type { Session } from "./api";

type Props = { sessions: Session[]; value: number | null; onChange: (sessionKey: number) => void };

/** Pick a session, newest first, labelled by year, place and session name. */
export function SessionPicker({ sessions, value, onChange }: Props) {
  return (
    <label className="picker">
      세션{" "}
      <select value={value ?? ""} onChange={(event) => onChange(Number(event.target.value))}>
        {value === null && <option value="">고르세요</option>}
        {sessions.map((s) => (
          <option key={s.session_key} value={s.session_key}>
            {s.year} {s.location} · {s.session_name}
          </option>
        ))}
      </select>
    </label>
  );
}
