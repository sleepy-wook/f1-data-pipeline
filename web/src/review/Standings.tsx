import { useMemo } from "react";
import type { Driver, Pit } from "../api";
import { DriverName } from "../DriverName";
import { Team } from "../Team";
import { parkedFrom, stepAt, type Replay } from "../replay/replay";
import { carStatus, standingsAt, type CarStatus } from "./review";

const STATUS: Record<Exclude<CarStatus, null>, string> = { retired: "리타이어", dns: "출발 못 함", dsq: "실격", pit: "피트" };

type Props = {
  replay: Replay;
  drivers: Driver[];
  pits: Pit[];
  year: number;
  time: number;
  chosen: string | null;
  onChoose: (id: string | null) => void;
};

/** Who is where right now. Pressing a row makes the replay follow that car; pressing it again follows the leader. */
export function Standings({ replay, drivers, pits, year, time, chosen, onChoose }: Props) {
  const [k] = stepAt(replay, time);
  const parked = useMemo(
    () => Object.fromEntries(Object.entries(replay.cars).map(([id, car]) => [id, parkedFrom(car, replay.steps, replay.step)])),
    [replay],
  );
  const last = k >= replay.steps - 2;
  return (
    <div className="standings-panel">
    <table className="standings">
      <caption>
        지금 순위<span className="hint">누르면 그 차를 따라가요</span>
      </caption>
      <thead>
        <tr>
          <th scope="col" className="num">
            순위
          </th>
          <th scope="col">드라이버</th>
          <th scope="col">팀</th>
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
            <td>
              <DriverName full={row.driver?.full_name} acronym={row.driver?.name_acronym ?? row.id} colour={row.driver?.team_colour} photo={row.driver?.headshot_url ?? null} />
            </td>
            <td className="team">
              <Team name={row.driver?.team_name} year={year} />
            </td>
            <td className={status ? "num status" : "num"}>{status ? STATUS[status] : row.speed == null ? "–" : Math.round(row.speed)}</td>
          </tr>
          );
        })}
      </tbody>
    </table>
    </div>
  );
}
