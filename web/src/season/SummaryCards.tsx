import { DriverName, lastName } from "../DriverName";
import { Team } from "../Team";
import { pointsText, seasonLeaders, type SummaryRow } from "./season";

/** The champion and who led each count. */
export function SummaryCards({ summary, year }: { summary: SummaryRow[]; year: number }) {
  const champion = summary[0];
  return (
      <div className="lap-cards">
        {champion && (
          <div className="lap-card">
            <div className="label">포인트 1위</div>
            <div className="lap-time">
              <DriverName full={champion.full_name} acronym={champion.name_acronym} colour={champion.team_colour} photo={champion.headshot_url ?? null} size={40} short />
            </div>
            <div className="team">
              {pointsText(champion.points)}점 · <Team name={champion.team_name} year={year} />
            </div>
          </div>
        )}
        {seasonLeaders(summary).map((l) => (
          <div className="lap-card" key={l.label}>
            <div className="label">{l.label}</div>
            <div className="lap-time">{l.drivers.length ? l.drivers.map((d) => lastName(d.full_name, d.name_acronym)).join(" · ") : "없음"}</div>
            <div className="team">{l.drivers.length ? `${l.value}번` : "이 시즌에는 없어요"}</div>
          </div>
        ))}
      </div>
  );
}

/** Every driver's season in one table. */
export function SeasonTable({ summary, year }: { summary: SummaryRow[]; year: number }) {
  return (
      <div className="table-scroll">
      <table className="standings season-table">
        <caption>드라이버별 시즌</caption>
        <thead>
          <tr>
            <th className="num">순위</th>
            <th>드라이버</th>
            <th>팀</th>
            {["포인트", "경주", "우승", "포디움", "폴", "스프린트 우승", "빠른 랩", "리타이어", "최고 순위"].map((h) => (
              <th className="num" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {summary.map((s) => (
            <tr key={s.driver_number}>
              <td className="num">{s.standing}</td>
              <td>
                <DriverName full={s.full_name} acronym={s.name_acronym} colour={s.team_colour} photo={s.headshot_url ?? null} />
              </td>
              <td className="team">
                <Team name={s.team_name} year={year} />
              </td>
              {[pointsText(s.points), s.races, s.wins, s.podiums, s.poles, s.sprint_wins, s.fastest_laps, s.dnfs, s.best_finish ?? "-"].map((v, i) => (
                <td className="num" key={i}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
  );
}
