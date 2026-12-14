import { useEffect, useRef, useState } from "react";
import { Seg } from "../Seg";
import { clockText } from "../useClock";
import { isMajor, latestMessage, messageKind, type Message, type MessageKind } from "./review";

type Props = { messages: Message[]; time: number; onSeek: (seconds: number) => void };

const LABEL: Record<MessageKind, string> = { sc: "SC", vsc: "VSC", red: "적기", yellow: "황색기", penalty: "페널티", finish: "종료" };

/** Race control messages in time order; the latest one at the replay's time is marked. Pressing one jumps there. */
export function RaceControl({ messages, time, onSeek }: Props) {
  const [show, setShow] = useState<"all" | "major">("all");
  const shown = show === "all" ? messages : messages.filter(isMajor);
  const now = latestMessage(shown, time);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const item = list.current?.children[now] as HTMLElement | undefined;
    if (item && list.current) list.current.scrollTop = item.offsetTop - list.current.clientHeight / 2;
  }, [now, show]);
  return (
    <section className="panel race-control">
      <header className="panel-head">
        <h2>레이스 컨트롤</h2>
        <Seg
          label="메시지"
          options={[
            ["all", "전체"],
            ["major", "주요 사건"],
          ]}
          value={show}
          onChange={setShow}
        />
      </header>
      {shown.length === 0 && <p className="status">{messages.length ? "이 세션에는 주요 사건이 없어요." : "이 세션에는 메시지가 없어요."}</p>}
      <ol ref={list}>
        {shown.map((m, i) => {
          const kind = messageKind(m);
          return (
            <li key={i} className={i === now ? "now" : i > now ? "later" : undefined}>
              <button type="button" onClick={() => onSeek(m.session_seconds)}>
                <span className="text">{m.message}</span>
                {kind && <span className={`chip ${kind}`}>{LABEL[kind]}</span>}
                <span className="when">
                  {!!m.lap_number && `${m.lap_number}랩 · `}
                  {clockText(m.session_seconds)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
