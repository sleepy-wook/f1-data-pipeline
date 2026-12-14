import { type CSSProperties, useMemo, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import type { Session, SessionDetail } from "../api";
import { lapText, type Lap } from "../compare/compare";
import type { Replay } from "../replay/replay";
import { CircuitPicture, ReplayView } from "../replay/ReplayView";
import { usableOutline, type Point } from "../replay/track";
import { PositionChart } from "../review/PositionChart";
import { RaceControl } from "../review/RaceControl";
import { isMajor, lapAt, lapEnds, messageKind, trackStatus, type LapPosition, type Message } from "../review/review";
import { Standings } from "../review/Standings";
import { Seg } from "../Seg";
import { EventHeader, latest, rounds, SessionPicker } from "../SessionPicker";
import { fullName, lastName, Tag } from "../DriverName";
import { useApi } from "../useApi";
import { clockText, useClock, type Clock } from "../useClock";

/** The replay is stored from 10 s before the start; it is shown from 3 s before. */
const LEAD_IN = -3;
const JUMP = 15; // seconds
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
  const lapTimes = laps.data ? lapEnds(laps.data) : [];
  const total = lapTimes.length - 1;
  const status = messages.data ? trackStatus(messages.data, clock.time) : null;
  const followed = s.drivers.find((d) => String(d.driver_number) === chosen);
  return (
    <>
      <EventHeader session={s} round={round} facts={total > 0 ? [`${total}랩`] : []}>
        {replay.data && <FastestLap session={s} />}
        {followed && (
          <span className="pill follow">
            <Tag acronym={followed.name_acronym} colour={followed.team_colour} />
            {fullName(followed.full_name, followed.name_acronym)}
            <button type="button" aria-label="그만 따라가기" onClick={() => setChosen(null)}>
              <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                <path d="M2 2l8 8M10 2l-8 8" />
              </svg>
            </button>
          </span>
        )}
      </EventHeader>
      {!drawable && <p className="status">이 세션은 위치 좌표나 서킷 선이 없어서 다시 보기를 그릴 수 없어요.</p>}
      {drawable && (
        <div className="watch">
          <section className="panel circuit">
            <header className="panel-head">
              <h2>서킷</h2>
              {total > 0 && (
                <span className="lap">
                  <b>{Math.min(total, Math.floor(lapAt(lapTimes, clock.time)) + 1)}</b> / {total}랩
                </span>
              )}
              {status && (
                <span className={`chip ${status.kind}`} role="status">
                  {status.text}
                </span>
              )}
            </header>
            {replay.data ? (
              <ReplayView session={s} replay={replay.data} outline={outline.data} clock={clock} chosen={chosen} />
            ) : (
              <figure className="replay">
                <div className="stage">
                  <CircuitPicture outline={outline.data} />
                  <div className="who" role="status">
                    다시 보기를 불러오는 중…
                  </div>
                </div>
              </figure>
            )}
          </section>
          {replay.data && (
            <>
              <Playback clock={clock} end={end} messages={messages.data ?? []} />
              <Standings replay={replay.data} drivers={s.drivers} pits={s.pits} race={s.session_type === "Race"} time={clock.time} chosen={chosen} onChoose={setChosen} />
              {messages.data && <RaceControl messages={messages.data} time={clock.time} onSeek={clock.seek} />}
            </>
          )}
        </div>
      )}
      {replay.data && laps.data && laps.data.length > 0 && (
        <PositionChart rows={laps.data} drivers={s.drivers} time={clock.time} chosen={chosen} onChoose={setChosen} onSeek={clock.seek} />
      )}
    </>
  );
}

/** Play, jump, speed, and the whole session as one line with its major events marked on it. */
function Playback({ clock, end, messages }: { clock: Clock; end: number; messages: Message[] }) {
  const marks = useMemo(() => messages.filter((m) => isMajor(m) && m.session_seconds >= LEAD_IN && m.session_seconds <= end), [messages, end]);
  return (
    <div className="transport playback">
      <button type="button" className="step" aria-label={`${JUMP}초 뒤로`} onClick={() => clock.seek(clock.now.current - JUMP)}>
        −{JUMP}초
      </button>
      <button type="button" className="play" aria-label={clock.playing ? "멈춤" : "재생"} onClick={() => clock.setPlaying(!clock.playing)}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          {clock.playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M4 2l10 6-10 6z" />}
        </svg>
      </button>
      <button type="button" className="step" aria-label={`${JUMP}초 앞으로`} onClick={() => clock.seek(clock.now.current + JUMP)}>
        +{JUMP}초
      </button>
      <Seg label="속도" options={SPEEDS} value={clock.speed} onChange={clock.setSpeed} />
      <div className="line">
        {marks.map((m, i) => (
          <i key={i} className={messageKind(m)!} style={{ "--at": (m.session_seconds - LEAD_IN) / (end - LEAD_IN) } as CSSProperties} />
        ))}
        <input
          type="range"
          aria-label="시간"
          min={LEAD_IN}
          max={end}
          step={0.25}
          value={clock.time}
          onChange={(event) => clock.seek(Number(event.target.value))}
        />
      </div>
      <span className="time">
        <b>{clockText(clock.time)}</b> / {clockText(end)}
      </span>
    </div>
  );
}

/** The quickest lap of the session. */
function FastestLap({ session }: { session: SessionDetail }) {
  const laps = useApi<Record<string, Lap>>(`/sessions/${session.session_key}/fastest-laps`);
  const best = Object.entries(laps.data ?? {}).sort((a, b) => a[1].lap_duration - b[1].lap_duration)[0];
  const driver = best && session.drivers.find((d) => String(d.driver_number) === best[0]);
  if (!best || !driver) return null;
  return (
    <span className="pill">
      <span className="chip fastest">가장 빠른 랩</span>
      {lastName(driver.full_name, driver.name_acronym)} <b>{lapText(best[1].lap_duration)}</b> <span className="hint">{best[1].lap_number}랩</span>
    </span>
  );
}
