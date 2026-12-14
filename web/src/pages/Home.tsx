import { Link } from "react-router-dom";
import type { Session } from "../api";
import { type Layer, type LayerInfo, LAYERS, count, size } from "../data/catalog";
import { CircuitPicture } from "../replay/ReplayView";
import { usableOutline, type Point } from "../replay/track";
import { latest } from "../SessionPicker";
import { useApi } from "../useApi";

const SCREENS = [
  { to: "/grand-prix", name: "그랑프리 리뷰", what: "서킷을 위에서 내려다보며 경주를 처음부터 다시 돌려 보기" },
  { to: "/compare", name: "드라이버 비교", what: "두 드라이버의 가장 빠른 랩을 겹쳐서 구간마다 누가 빨랐는지 보기" },
  { to: "/season", name: "시즌", what: "경주가 끝날 때마다 포인트가 쌓이는 모습과 드라이버별 시즌 기록" },
  { to: "/data", name: "데이터", what: "세 단계의 표마다 무엇으로 만들어서 어느 화면에 쓰는지" },
];
const ORDER: Layer[] = ["bronze", "silver", "gold"];
const CODE = "https://github.com/sleepy-wook/f1-data-pipeline";
const TOOLS = ["PySpark", "Parquet", "DuckDB", "FastAPI", "React"];

/** The first thing a visitor sees: what this is, how big the data is, where to go, and how it was built. */
export function Home() {
  const catalog = useApi<LayerInfo[]>("/catalog");
  const sessions = useApi<Session[]>("/sessions");
  const race = sessions.data ? latest(sessions.data, "Race") : undefined;
  const outline = useApi<Point[]>(race?.has_outline ? `/sessions/${race.session_key}/outline` : null);
  const circuit = race && outline.data && usableOutline(outline.data) ? outline.data : null;
  const tables = (name: Layer) => catalog.data?.find((entry) => entry.layer === name)?.tables ?? [];
  const table = (layer: Layer, name: string) => tables(layer).find((t) => t.name === name);
  const bytes = (name: Layer) => tables(name).reduce((sum, t) => sum + t.bytes, 0);
  const files = tables("bronze").reduce((sum, t) => sum + t.files, 0);
  const ready = !!catalog.data;
  const figures = [
    { value: ready ? size(bytes("bronze")) : "", label: "OpenF1에서 받은 원본", note: ready ? `JSON 파일 ${files.toLocaleString("ko-KR")}개` : "" },
    { value: ready ? `${count(table("silver", "telemetry")?.rows ?? 0)}줄` : "", label: "정리한 차 기록", note: "속도, 기어, 위치를 한 표로" },
    { value: ready ? `${table("gold", "replay")?.partitions ?? 0}개` : "", label: "다시 볼 수 있는 세션", note: "2023년부터의 예선, 스프린트, 레이스" },
  ];
  return (
    <section className="home">
      <div className="hero">
        <header className="pad">
          <h1>지난 F1 경주를 데이터로 다시 봐요</h1>
          <p className="lead">
            OpenF1이 공개하는 기록을 받아 PySpark로 세 단계에 걸쳐 정리하고, 그 결과를 읽어 경주를 다시 돌려 보고 드라이버를 견주는 화면을 만들었어요.
          </p>
          <p className="code">
            <a href={CODE}>GitHub에서 코드 보기</a>
            <span>수집, PySpark 변환, API, 화면이 한 저장소에 있어요</span>
          </p>
        </header>
        {race && circuit && (
          <figure className="panel replay">
            <Link to={`/grand-prix/${race.session_key}`} aria-label={`${race.year} ${race.meeting_name ?? race.location} 레이스 다시 보기`}>
              <div className="stage">
                <CircuitPicture outline={circuit} />
              </div>
              <figcaption>
                <b>
                  {race.year} {race.meeting_name ?? race.location}
                </b>
                가장 최근 레이스를 이 서킷 위에서 다시 봐요
              </figcaption>
            </Link>
          </figure>
        )}
      </div>
      {catalog.error && <p role="alert">데이터 크기를 불러오지 못했어요 ({catalog.error})</p>}
      <dl className="numbers">
        {figures.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd className={f.value ? "value" : "value waiting"}>{f.value || "–"}</dd>
            <dd className="note">{f.note}</dd>
          </div>
        ))}
      </dl>

      <header className="panel-head">
        <h2>화면</h2>
      </header>
      <ul className="doors">
        {SCREENS.map((s) => (
          <li key={s.to}>
            <Link to={s.to}>
              <b>{s.name}</b>
              <span>{s.what}</span>
            </Link>
          </li>
        ))}
      </ul>

      <header className="panel-head">
        <h2>만든 순서</h2>
      </header>
      <div className="pad">
      <ol className="flow" aria-label="데이터가 흐르는 순서">
        <li className="end">
          <b>OpenF1 API</b>
          <span>2023년부터의 세션 기록</span>
        </li>
        {ORDER.map((name) => (
          <li key={name}>
            <Link to={`/data?layer=${name}`}>
              <b>{name}</b>
              <span>{LAYERS[name].title}</span>
              <span className="figures">{ready ? size(bytes(name)) : "…"}</span>
            </Link>
          </li>
        ))}
        <li className="end">
          <b>화면</b>
          <span>API가 DuckDB로 읽어 답해요</span>
        </li>
      </ol>
      <p className="tools">
        쓴 것: {TOOLS.join(" · ")}
      </p>
      </div>
    </section>
  );
}
