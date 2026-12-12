import { useEffect, useRef } from "react";
import { clockText } from "../useClock";
import { latestMessage, type Message } from "./review";

type Props = { messages: Message[]; time: number; onSeek: (seconds: number) => void };

const FLAG: Record<string, string> = {
  GREEN: "#3fa34d",
  CLEAR: "#3fa34d",
  YELLOW: "#f2c14e",
  "DOUBLE YELLOW": "#f2c14e",
  RED: "#d8362f",
  BLUE: "#4d9de0",
  CHEQUERED: "#f4f1e6",
  "BLACK AND WHITE": "#f4f1e6",
};

/** Race control messages in time order; the latest one at the replay's time is marked. Pressing one jumps there. */
export function RaceControl({ messages, time, onSeek }: Props) {
  const now = latestMessage(messages, time);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const item = list.current?.children[now] as HTMLElement | undefined;
    if (item && list.current) list.current.scrollTop = item.offsetTop - list.current.clientHeight / 2;
  }, [now]);
  return (
    <section className="race-control">
      <h2>레이스 컨트롤</h2>
      {messages.length === 0 && <p>이 세션에는 메시지가 없어요.</p>}
      <ol ref={list}>
        {messages.map((m, i) => (
          <li key={i} className={i === now ? "now" : i > now ? "later" : undefined}>
            <button type="button" onClick={() => onSeek(m.session_seconds)}>
              <span className="when">{clockText(m.session_seconds)}</span>
              <span className="flag" style={{ background: (m.flag && FLAG[m.flag]) || "transparent" }} title={m.flag ?? ""} />
              <span className="text">{m.message}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
