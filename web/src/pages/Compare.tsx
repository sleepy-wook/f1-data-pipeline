import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { Driver, Session, SessionDetail } from "../api";
import { gapAfter, lapText, pairColours, segmentColours, segmentWinners, type Lap } from "../compare/compare";
import { SegmentMap } from "../compare/SegmentMap";
import { SpeedChart } from "../compare/SpeedChart";
import { SessionPicker } from "../SessionPicker";
import { useApi } from "../useApi";

export function Compare() {
  const { sessionKey } = useParams();
  const navigate = useNavigate();
  const sessions = useApi<Session[]>("/sessions");
  const key = sessionKey ? Number(sessionKey) : null;
  return (
    <section>
      <div className="page-head">
        <h1>드라이버 비교</h1>
        {sessions.data && <SessionPicker sessions={sessions.data} value={key} onChange={(k) => navigate(`/compare/${k}`)} />}
      </div>
      {sessions.error && <p role="alert">세션 목록을 불러오지 못했어요 ({sessions.error})</p>}
      {key !== null && <Laps key={key} sessionKey={key} />}
    </section>
  );
}

function Laps({ sessionKey }: { sessionKey: number }) {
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
  const name = (id: string) => byNumber.get(id)?.name_acronym ?? id;
  const colours = pairColours(byNumber.get(a)?.team_colour, byNumber.get(b)?.team_colour);
  const winners = segmentWinners(segments.data[a] ?? [], segments.data[b] ?? []);
  const painted = segmentColours(winners, colours);
  const lapA = laps.data[a]!;
  const lapB = laps.data[b]!;
  const diff = lapB.lap_duration - lapA.lap_duration;
  const choose = (side: "a" | "b", other: string, label: string) => (
    <label>
      {label}{" "}
      <select value={side === "a" ? a : b} onChange={(event) => setPicked({ a, b, [side]: event.target.value })}>
        {order
          .filter((id) => id !== other)
          .map((id) => (
            <option key={id} value={id}>
              {name(id)} {lapText(laps.data![id]!.lap_duration)}
            </option>
          ))}
      </select>
    </label>
  );
  const card = (id: string, lap: Lap, colour: string, driver: Driver | undefined, won: number) => (
    <div className="lap-card">
      <span className="swatch" style={{ background: `#${colour}` }} />
      <b>{name(id)}</b> <span className="team">{driver?.team_name ?? ""}</span>
      <div className="lap-time">{lapText(lap.lap_duration)}</div>
      <div className="team">
        {lap.lap_number}랩 · {winners.length}구간 중 {won}구간 우세
      </div>
    </div>
  );
  return (
    <>
      <p className="subtitle">
        {session.data.year} {session.data.country_name} · {session.data.circuit_short_name} · {session.data.session_name}
      </p>
      <div className="transport">
        {choose("a", b, "드라이버 A")}
        {choose("b", a, "드라이버 B")}
      </div>
      <div className="lap-cards">
        {card(a, lapA, colours.a, byNumber.get(a), winners.filter((w) => w === "a").length)}
        {card(b, lapB, colours.b, byNumber.get(b), winners.filter((w) => w === "b").length)}
        <div className="lap-card">
          <span className="label">차이</span>
          <div className="lap-time">{Math.abs(diff).toFixed(3)}초</div>
          <div className="team">{diff === 0 ? "같음" : `${name(diff > 0 ? a : b)}가 빠름`}</div>
        </div>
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
