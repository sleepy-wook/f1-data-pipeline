import { Team } from "../Team";
import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import type { Session, SessionDetail } from "../api";
import { gapAfter, lapText, pairColours, segmentColours, segmentWinners, type Lap } from "../compare/compare";
import { SegmentMap } from "../compare/SegmentMap";
import { SpeedChart } from "../compare/SpeedChart";
import { EventHeader, latest, SessionPicker } from "../SessionPicker";
import { Face, fullName, lastName } from "../DriverName";
import { roundOf } from "./GrandPrix";
import { useApi } from "../useApi";

export function Compare() {
  const { sessionKey } = useParams();
  const navigate = useNavigate();
  const sessions = useApi<Session[]>("/sessions");
  const key = sessionKey ? Number(sessionKey) : null;
  const first = key === null && sessions.data ? latest(sessions.data, "Qualifying") : undefined;
  if (first) return <Navigate replace to={`/compare/${first.session_key}`} />;
  return (
    <section>
      {sessions.data && (
        <SessionPicker sessions={sessions.data} value={key} prefer="Qualifying" onChange={(k) => navigate(`/compare/${k}`)} />
      )}
      {sessions.error && <p role="alert">세션 목록을 불러오지 못했어요 ({sessions.error})</p>}
      {key !== null && <Laps key={key} sessionKey={key} round={roundOf(sessions.data, key)} />}
    </section>
  );
}

function Laps({ sessionKey, round }: { sessionKey: number; round: number | null }) {
  const session = useApi<SessionDetail>(`/sessions/${sessionKey}`);
  const laps = useApi<Record<string, Lap>>(`/sessions/${sessionKey}/fastest-laps`);
  const segments = useApi<Record<string, number[]>>(`/sessions/${sessionKey}/lap-segments`);
  const [picked, setPicked] = useState<{ a?: string; b?: string }>({});

  const failed = session.error ?? laps.error ?? segments.error;
  if (failed) return <p role="alert">이 세션을 불러오지 못했어요 ({failed})</p>;
  if (!session.data || !laps.data || !segments.data) return <p className="status">불러오는 중…</p>;

  const byNumber = new Map(session.data.drivers.map((d) => [String(d.driver_number), d]));
  // quickest first; only drivers with a lap to show
  const order = Object.keys(laps.data)
    .filter((id) => laps.data![id]!.points.length > 1)
    .sort((p, q) => laps.data![p]!.lap_duration - laps.data![q]!.lap_duration);
  if (order.length < 2) return <p>이 세션에는 비교할 랩이 없어요.</p>;
  const a = picked.a && order.includes(picked.a) ? picked.a : order[0]!;
  const b = picked.b && order.includes(picked.b) && picked.b !== a ? picked.b : order.find((id) => id !== a)!;
  const name = (id: string) => lastName(byNumber.get(id)?.full_name, byNumber.get(id)?.name_acronym ?? id);
  const whole = (id: string) => fullName(byNumber.get(id)?.full_name, byNumber.get(id)?.name_acronym ?? id);
  const colours = pairColours(byNumber.get(a)?.team_colour, byNumber.get(b)?.team_colour);
  const winners = segmentWinners(segments.data[a] ?? [], segments.data[b] ?? []);
  const painted = segmentColours(winners, colours);
  const lapA = laps.data[a]!;
  const lapB = laps.data[b]!;
  const diff = lapB.lap_duration - lapA.lap_duration;
  const card = (side: "a" | "b", id: string, other: string, lap: Lap, won: number) => {
    const driver = byNumber.get(id);
    return (
      <section className="panel lap-card">
        <header className="panel-head">
          <label>
            <i style={{ background: `#${colours[side]}` }} />
            드라이버 {side.toUpperCase()}
            <select value={id} onChange={(event) => setPicked({ a, b, [side]: event.target.value })}>
              {order
                .filter((one) => one !== other)
                .map((one) => (
                  <option key={one} value={one}>
                    {whole(one)} · {lapText(laps.data![one]!.lap_duration)}
                  </option>
                ))}
            </select>
          </label>
        </header>
        <div className="body">
          <Face src={driver?.headshot_url ?? null} letter={name(id).charAt(0)} colour={driver?.team_colour} size={56} />
          <div>
            <div className="lap-time">{lapText(lap.lap_duration)}</div>
            <div className="team">
              <Team name={driver?.team_name} year={session.data!.year} /> · {lap.lap_number}랩 · {winners.length}구간 중 {won}구간 우세
            </div>
          </div>
        </div>
      </section>
    );
  };
  return (
    <>
      <EventHeader session={session.data} round={round} />
      <div className="lap-cards">
        {card("a", a, b, lapA, winners.filter((w) => w === "a").length)}
        {card("b", b, a, lapB, winners.filter((w) => w === "b").length)}
        <section className="panel lap-card">
          <header className="panel-head">
            <h2>차이</h2>
          </header>
          <div className="body">
            <div>
              <div className="lap-time">{Math.abs(diff).toFixed(3)}초</div>
              <div className="team">{diff === 0 ? "같음" : `${name(diff > 0 ? a : b)}가 빠름`}</div>
            </div>
          </div>
        </section>
      </div>
      <div className="compare-grid">
      <SpeedChart
        a={{ name: name(a), colour: `#${colours.a}`, lap: lapA }}
        b={{ name: name(b), colour: `#${colours.b}`, lap: lapB }}
        segmentColours={painted}
        gaps={gapAfter(segments.data[a] ?? [], segments.data[b] ?? [])}
      />
      {painted.length > 0 && session.data.has_location && lapA.points.every((p) => p[3] != null && p[4] != null) && (
        <SegmentMap lap={lapA} segmentColours={painted} />
      )}
      </div>
    </>
  );
}
