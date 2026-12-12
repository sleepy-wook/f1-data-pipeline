import { pointsText, seasonLeaders, type SummaryRow } from "./season";

/** The champion, who led each count, and every driver's season in one table. */
export function SummaryCards({ summary }: { summary: SummaryRow[] }) {
  const champion = summary[0];
  return (
    <>
      <div className="lap-cards">
        {champion && (
          <div className="lap-card">
            <div className="label">포인트 1위</div>
            <div className="lap-time">
              <span className="swatch" style={{ background: `#${champion.team_colour ?? "888888"}` }} />
              {champion.name_acronym}
            </div>
            <div className="team">
              {pointsText(champion.points)}점 · {champion.team_name}
            </div>
          </div>
        )}
        {seasonLeaders(summary).map((l) => (
          <div className="lap-card" key={l.label}>
            <div className="label">{l.label}</div>
            <div className="lap-time">{l.drivers.length ? l.drivers.map((d) => d.name_acronym).join(" · ") : "없음"}</div>
            <div className="team">{l.drivers.length ? `${l.value}번` : "이 시즌에는 없어요"}</div>
          </div>
        ))}
      </div>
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
                <span className="swatch" style={{ background: `#${s.team_colour ?? "888888"}` }} />
                {s.name_acronym}
              </td>
              <td className="team">{s.team_name}</td>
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
    </>
  );
}
