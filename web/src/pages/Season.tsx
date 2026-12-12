import { useApi } from "../useApi";

export function Season() {
  const seasons = useApi<number[]>("/seasons");
  return (
    <section>
      <h1>시즌</h1>
      {seasons.error && <p role="alert">시즌 목록을 불러오지 못했어요 ({seasons.error})</p>}
      {seasons.data && <p>시즌: {seasons.data.join(", ")}</p>}
    </section>
  );
}
