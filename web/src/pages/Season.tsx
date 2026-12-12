import { useNavigate, useParams } from "react-router-dom";
import { PointsRace } from "../season/PointsRace";
import type { PointsRow, SummaryRow } from "../season/season";
import { SummaryCards } from "../season/SummaryCards";
import { useApi } from "../useApi";

export function Season() {
  const params = useParams();
  const navigate = useNavigate();
  const seasons = useApi<number[]>("/seasons");
  const year = params.year ? Number(params.year) : (seasons.data?.[0] ?? null);
  return (
    <section>
      <div className="page-head">
      <h1>시즌</h1>
      {seasons.data && (
        <label>
          시즌{" "}
          <select value={year ?? ""} onChange={(e) => navigate(`/season/${e.target.value}`)}>
            {seasons.data.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      )}
      </div>
      {seasons.error && <p role="alert">시즌 목록을 불러오지 못했어요 ({seasons.error})</p>}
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
      <PointsRace rows={points.data} />
      <SummaryCards summary={summary.data} />
      <p className="footnote">수집한 경주와 스프린트 결과로 계산한 값이에요. 공식 기록과 다를 수 있어요.</p>
    </>
  );
}
