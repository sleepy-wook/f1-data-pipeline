import { useNavigate, useParams } from "react-router-dom";
import type { Session } from "../api";
import { SessionPicker } from "../SessionPicker";
import { useApi } from "../useApi";

export function GrandPrix() {
  const { sessionKey } = useParams();
  const navigate = useNavigate();
  const sessions = useApi<Session[]>("/sessions");
  const key = sessionKey ? Number(sessionKey) : null;
  const session = sessions.data?.find((s) => s.session_key === key);
  return (
    <section>
      <h1>그랑프리 리뷰</h1>
      {sessions.error && <p role="alert">세션 목록을 불러오지 못했어요 ({sessions.error})</p>}
      {sessions.data && (
        <SessionPicker sessions={sessions.data} value={key} onChange={(k) => navigate(`/grand-prix/${k}`)} />
      )}
      {session && (
        <p>
          {session.year} {session.country_name} · {session.circuit_short_name} · {session.session_name}
        </p>
      )}
    </section>
  );
}
