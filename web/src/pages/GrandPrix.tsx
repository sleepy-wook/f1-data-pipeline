import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { Session, SessionDetail } from "../api";
import type { Replay } from "../replay/replay";
import { ReplayView } from "../replay/ReplayView";
import { usableOutline, type Point } from "../replay/track";
import { PositionChart } from "../review/PositionChart";
import { RaceControl } from "../review/RaceControl";
import type { LapPosition, Message } from "../review/review";
import { Standings } from "../review/Standings";
import { SessionPicker } from "../SessionPicker";
import { useApi } from "../useApi";
import { clockText, useClock } from "../useClock";

/** The replay is stored from 10 s before the start; it is shown from 3 s before. */
const LEAD_IN = -3;

export function GrandPrix() {
  const { sessionKey } = useParams();
  const navigate = useNavigate();
  const sessions = useApi<Session[]>("/sessions");
  const key = sessionKey ? Number(sessionKey) : null;
  return (
    <section>
      <div className="page-head">
        <h1>그랑프리 리뷰</h1>
        {sessions.data && (
          <SessionPicker sessions={sessions.data} value={key} onChange={(k) => navigate(`/grand-prix/${k}`)} />
        )}
      </div>
      {sessions.error && <p role="alert">세션 목록을 불러오지 못했어요 ({sessions.error})</p>}
      {key !== null && <Review key={key} sessionKey={key} />}
    </section>
  );
}

function Review({ sessionKey }: { sessionKey: number }) {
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
      <p className="subtitle">
        {s.year} {s.country_name} · {s.circuit_short_name} · {s.session_name}
      </p>
      {!drawable && <p>이 세션은 위치 좌표나 서킷 선이 없어서 다시 보기를 그릴 수 없어요.</p>}
      {drawable && !replay.data && <p className="status">다시 보기를 불러오는 중…</p>}
      {drawable && replay.data && (
        <>
          <ReplayView session={s} replay={replay.data} outline={outline.data} clock={clock} chosen={chosen} />
          <div className="transport replay-controls">
            <button type="button" className="primary" onClick={() => clock.setPlaying(!clock.playing)}>
              {clock.playing ? "멈춤" : "재생"}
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
              {clockText(clock.time)} / {clockText(end)}
            </span>
            <label>
              속도{" "}
              <select value={clock.speed} onChange={(event) => clock.setSpeed(Number(event.target.value))}>
                {[1, 4, 16, 60].map((x) => (
                  <option key={x} value={x}>
                    {x}배
                  </option>
                ))}
              </select>
            </label>
            <label>
              따라갈 차{" "}
              <select value={chosen ?? ""} onChange={(event) => setChosen(event.target.value || null)}>
                <option value="">선두</option>
                {s.drivers.map((d) => (
                  <option key={d.driver_number} value={d.driver_number}>
                    {d.name_acronym}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="beside">
            <Standings replay={replay.data} drivers={s.drivers} time={clock.time} chosen={chosen} onChoose={setChosen} />
            {messages.data && <RaceControl messages={messages.data} time={clock.time} onSeek={clock.seek} />}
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
