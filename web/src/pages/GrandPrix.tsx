import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import type { Session, SessionDetail } from "../api";
import type { Replay } from "../replay/replay";
import { CircuitPicture, ReplayView } from "../replay/ReplayView";
import { usableOutline, type Point } from "../replay/track";
import { PositionChart } from "../review/PositionChart";
import { RaceControl } from "../review/RaceControl";
import { trackStatus, type LapPosition, type Message } from "../review/review";
import { Standings } from "../review/Standings";
import { Seg } from "../Seg";
import { EventHeader, latest, rounds, SessionPicker } from "../SessionPicker";
import { fullName } from "../DriverName";
import { useApi } from "../useApi";
import { clockText, useClock } from "../useClock";

/** The replay is stored from 10 s before the start; it is shown from 3 s before. */
const LEAD_IN = -3;
const SPEEDS: [number, string][] = [1, 4, 16, 60].map((x) => [x, `${x}×`]);

/** The number of the weekend a session belongs to within its year. */
export const roundOf = (sessions: Session[] | undefined, key: number) =>
  rounds(sessions ?? []).find((r) => r.sessions.some((s) => s.session_key === key))?.number ?? null;

export function GrandPrix() {
  const { sessionKey } = useParams();
  const navigate = useNavigate();
  const sessions = useApi<Session[]>("/sessions");
  const key = sessionKey ? Number(sessionKey) : null;
  const first = key === null && sessions.data ? latest(sessions.data, "Race") : undefined;
  if (first) return <Navigate replace to={`/grand-prix/${first.session_key}`} />;
  return (
    <section>
      {sessions.error && <p role="alert">세션 목록을 불러오지 못했어요 ({sessions.error})</p>}
      {sessions.data && (
        <SessionPicker sessions={sessions.data} value={key} prefer="Race" onChange={(k) => navigate(`/grand-prix/${k}`)} />
      )}
      {key !== null && <Review key={key} sessionKey={key} round={roundOf(sessions.data, key)} />}
    </section>
  );
}

function Review({ sessionKey, round }: { sessionKey: number; round: number | null }) {
  const session = useApi<SessionDetail>(`/sessions/${sessionKey}`);
  const outline = useApi<Point[]>(`/sessions/${sessionKey}/outline`);
  const drawable = session.data?.has_location && outline.data && usableOutline(outline.data);
  const replay = useApi<Replay>(drawable ? `/sessions/${sessionKey}/replay` : null);
  const messages = useApi<Message[]>(`/sessions/${sessionKey}/race-control`);
  const laps = useApi<LapPosition[]>(`/sessions/${sessionKey}/lap-positions`);
  const end = replay.data ? replay.data.t0 + (replay.data.steps - 1) * replay.data.step : 0;
  const clock = useClock(LEAD_IN, end, LEAD_IN);
  const [chosen, setChosen] = useState<string | null>(null);

  const failed = session.error ?? outline.error ?? replay.error;
  if (failed) return <p role="alert">이 세션을 불러오지 못했어요 ({failed})</p>;
  if (!session.data || !outline.data) return <p className="status">불러오는 중…</p>;
  const s = session.data;
  return (
    <>
      <EventHeader session={s} round={round} picture={false} />
      {!drawable && <p className="status">이 세션은 위치 좌표나 서킷 선이 없어서 다시 보기를 그릴 수 없어요.</p>}
      {drawable && !replay.data && (
        <div className="watch">
          <figure className="replay">
            <div className="stage">
              <CircuitPicture outline={outline.data} />
              <div className="who" role="status">
                다시 보기를 불러오는 중…
              </div>
            </div>
          </figure>
        </div>
      )}
      {drawable && replay.data && (
        <>
          <div className="watch">
            <div className="watch-main">
              <ReplayView session={s} replay={replay.data} outline={outline.data} clock={clock} chosen={chosen} status={messages.data ? trackStatus(messages.data, clock.time) : null} />
              <div className="transport replay-controls">
                <button
                  type="button"
                  className="primary play"
                  aria-label={clock.playing ? "멈춤" : "재생"}
                  onClick={() => clock.setPlaying(!clock.playing)}
                >
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    {clock.playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M4 2l10 6-10 6z" />}
                  </svg>
                </button>
                <input
                  type="range"
                  aria-label="시간"
                  min={LEAD_IN}
                  max={end}
                  step={0.25}
                  value={clock.time}
                  onChange={(event) => clock.seek(Number(event.target.value))}
                />
                <span className="time">
                  {clockText(clock.time)} <span>/ {clockText(end)}</span>
                </span>
                <Seg label="속도" options={SPEEDS} value={clock.speed} onChange={clock.setSpeed} />
                <label>
                  따라갈 차
                  <select value={chosen ?? ""} onChange={(event) => setChosen(event.target.value || null)}>
                    <option value="">선두</option>
                    {s.drivers.map((d) => (
                      <option key={d.driver_number} value={d.driver_number}>
                        {fullName(d.full_name, d.name_acronym)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {messages.data && <RaceControl messages={messages.data} time={clock.time} onSeek={clock.seek} />}
            </div>
            <Standings replay={replay.data} drivers={s.drivers} pits={s.pits} year={s.year} time={clock.time} chosen={chosen} onChoose={setChosen} />
          </div>
          {laps.data && laps.data.length > 0 && (
            <PositionChart
              rows={laps.data}
              drivers={s.drivers}
              time={clock.time}
              chosen={chosen}
              onChoose={setChosen}
              onSeek={clock.seek}
            />
          )}
        </>
      )}
    </>
  );
}
