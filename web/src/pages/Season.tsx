import { useNavigate, useParams } from "react-router-dom";
import { PointsRace } from "../season/PointsRace";
import type { PointsRow, SummaryRow } from "../season/season";
import { SeasonTable, SummaryCards } from "../season/SummaryCards";
import { HeaderSlot } from "../HeaderSlot";
import { useApi } from "../useApi";

export function Season() {
  const params = useParams();
  const navigate = useNavigate();
  const seasons = useApi<number[]>("/seasons");
  const year = params.year ? Number(params.year) : (seasons.data?.[0] ?? null);
  return (
    <section>
      {seasons.error && <p role="alert">시즌 목록을 불러오지 못했어요 ({seasons.error})</p>}
      {seasons.data && (
        <HeaderSlot>
        <div className="picker">
          <select aria-label="시즌" className="year" value={year ?? ""} onChange={(event) => navigate(`/season/${event.target.value}`)}>
            {seasons.data.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        </HeaderSlot>
      )}
      {year !== null && <Year key={year} year={year} />}
    </section>
  );
}

function Year({ year }: { year: number }) {
  const points = useApi<PointsRow[]>(`/seasons/${year}/points`);
  const summary = useApi<SummaryRow[]>(`/seasons/${year}/summary`);
  const failed = points.error ?? summary.error;
  if (failed) return <p role="alert">이 시즌을 불러오지 못했어요 ({failed})</p>;
  if (!points.data || !summary.data) return <p className="status">불러오는 중…</p>;
  return (
    <>
      <header className="meta-bar">
        <h1>{year} 시즌</h1>
        <p className="facts">수집한 경주와 스프린트 결과로 계산한 값이에요. 공식 기록과 다를 수 있어요.</p>
      </header>
      <div className="season-top">
        <SummaryCards summary={summary.data} year={year} />
        <PointsRace rows={points.data} />
      </div>
      <SeasonTable summary={summary.data} year={year} />
    </>
  );
}
