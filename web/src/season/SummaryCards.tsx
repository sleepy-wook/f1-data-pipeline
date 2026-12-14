import { DriverName, lastName } from "../DriverName";
import { Team } from "../Team";
import { pointsText, seasonLeaders, type SummaryRow } from "./season";

/** The champion and who led each count. */
export function SummaryCards({ summary, year }: { summary: SummaryRow[]; year: number }) {
  const champion = summary[0];
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>포인트 1위</h2>
      </header>
      {champion && (
        <div className="champion">
          <div className="who">
            <DriverName full={champion.full_name} acronym={champion.name_acronym} colour={champion.team_colour} photo={champion.headshot_url ?? null} size={40} short />
          </div>
          <div className="points">{pointsText(champion.points)}점</div>
          <div className="team">
            <Team name={champion.team_name} year={year} />
          </div>
        </div>
      )}
      <header className="panel-head">
        <h2>부문별 1위</h2>
      </header>
      <dl className="leaders">
        {seasonLeaders(summary).map((l) => (
          <div key={l.label}>
            <dt>{l.label}</dt>
            {l.drivers.length ? (
              <>
                <dd>{l.drivers.map((d) => lastName(d.full_name, d.name_acronym)).join(" · ")}</dd>
                <dd className="value">{l.value}번</dd>
              </>
            ) : (
              <dd className="none">없음</dd>
            )}
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Every driver's season in one table. */
export function SeasonTable({ summary, year }: { summary: SummaryRow[]; year: number }) {
  return (
      <section className="panel">
      <header className="panel-head">
        <h2>드라이버별 시즌</h2>
      </header>
      <div className="table-scroll">
      <table className="standings season-table" aria-label="드라이버별 시즌">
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
      </section>
  );
}
