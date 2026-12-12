import type { Driver } from "../api";
import { stepAt, type Replay } from "../replay/replay";
import { standingsAt } from "./review";

type Props = {
  replay: Replay;
  drivers: Driver[];
  time: number;
  chosen: string | null;
  onChoose: (id: string | null) => void;
};

/** Who is where right now. Pressing a row makes the replay follow that car; pressing it again follows the leader. */
export function Standings({ replay, drivers, time, chosen, onChoose }: Props) {
  const [k] = stepAt(replay, time);
  return (
    <div className="standings-panel">
    <table className="standings">
      <caption>
        순위<span className="hint">누르면 그 차를 따라가요</span>
      </caption>
      <thead>
        <tr>
          <th scope="col">순위</th>
          <th scope="col">드라이버</th>
          <th scope="col">팀</th>
          <th scope="col" className="num">
            km/h
          </th>
        </tr>
      </thead>
      <tbody>
        {standingsAt(replay, k, drivers).map((row) => (
          <tr
            key={row.id}
            className={row.id === chosen ? "chosen" : undefined}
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
              <span className="swatch" style={{ background: `#${row.driver?.team_colour ?? "888888"}` }} />
              {row.driver?.name_acronym ?? row.id}
            </td>
            <td className="team">{row.driver?.team_name ?? ""}</td>
            <td className="num">{row.speed == null ? "–" : Math.round(row.speed)}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}
