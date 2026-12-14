import { useMemo } from "react";
import type { Driver, Pit } from "../api";
import { fullName, Tag } from "../DriverName";
import { parkedFrom, stepAt, type Replay } from "../replay/replay";
import { carStatus, standingsAt, type CarStatus } from "./review";

const STATUS: Record<Exclude<CarStatus, null>, string> = { retired: "리타이어", dns: "출발 못 함", dsq: "실격", pit: "피트" };

type Props = {
  replay: Replay;
  drivers: Driver[];
  pits: Pit[];
  /** In a race the stops so far are counted; in qualifying going in and out means little. */
  race: boolean;
  time: number;
  chosen: string | null;
  onChoose: (id: string | null) => void;
};

/** Who is where right now. Pressing a row makes the replay follow that car; pressing it again follows the leader. */
export function Standings({ replay, drivers, pits, race, time, chosen, onChoose }: Props) {
  const [k] = stepAt(replay, time);
  const parked = useMemo(
    () => Object.fromEntries(Object.entries(replay.cars).map(([id, car]) => [id, parkedFrom(car, replay.steps, replay.step)])),
    [replay],
  );
  const last = k >= replay.steps - 2;
  return (
    <section className="panel board">
      <header className="panel-head">
        <h2>지금 순위</h2>
        <span className="hint">누르면 그 차를 따라가요</span>
      </header>
      <div className="board-scroll">
    <table className="standings" aria-label="지금 순위">
      <thead>
        <tr>
          <th scope="col" className="num">
            순위
          </th>
          <th scope="col" className="code">
            드라이버
          </th>
          <td />
          <th scope="col" className="team">
            팀
          </th>
          {race && (
            <th scope="col" className="num">
              피트
            </th>
          )}
          <th scope="col" className="num">
            km/h
          </th>
        </tr>
      </thead>
      <tbody>
        {standingsAt(replay, k, drivers).map((row) => {
          const status = carStatus(row.driver, parked[row.id] ?? null, k, time, pits, last);
          const out = status !== null && status !== "pit";
          return (
          <tr
            key={row.id}
            className={[row.id === chosen && "chosen", out && "out"].filter(Boolean).join(" ") || undefined}
            aria-selected={row.id === chosen}
            tabIndex={0}
            onClick={() => onChoose(row.id === chosen ? null : row.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onChoose(row.id === chosen ? null : row.id);
              }
            }}
          >
            <td className="num">{row.position ?? "–"}</td>
            <td className="code">
              <Tag acronym={row.driver?.name_acronym ?? row.id} colour={row.driver?.team_colour} />
            </td>
            <td className="name">{fullName(row.driver?.full_name, row.driver?.name_acronym ?? row.id)}</td>
            <td className="team">{row.driver?.team_name}</td>
            {race && <td className="num stops">{pits.filter((p) => String(p.driver_number) === row.id && p.end > 0 && p.start <= time).length || ""}</td>}
            <td className={status ? "num status" : "num"}>{status ? <span className={`chip ${status}`}>{STATUS[status]}</span> : row.speed == null ? "–" : Math.round(row.speed)}</td>
          </tr>
          );
        })}
      </tbody>
    </table>
      </div>
    </section>
  );
}
