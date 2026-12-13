import { useSearchParams } from "react-router-dom";
import { type Layer, type LayerInfo, type TableInfo, LAYERS, NOTES, count, readers, size } from "../data/catalog";
import { useApi } from "../useApi";

const ORDER: Layer[] = ["bronze", "silver", "gold"];

/** How the data gets from OpenF1 to the screens: the three layers, and every table in the one that is picked. */
export function Data() {
  const catalog = useApi<LayerInfo[]>("/catalog");
  // the picked layer lives in the address, so the first screen can link straight to one
  const [params, setParams] = useSearchParams();
  const layer = ORDER.find((name) => name === params.get("layer")) ?? "bronze";
  const setLayer = (name: Layer) => setParams({ layer: name }, { replace: true });
  if (catalog.error) return <p role="alert">데이터 목록을 불러오지 못했어요 ({catalog.error})</p>;
  if (!catalog.data) return <p className="status">불러오는 중…</p>;
  const tables = (name: Layer) => catalog.data?.find((entry) => entry.layer === name)?.tables ?? [];
  const shown = tables(layer);
  return (
    <section className="data">
      <header className="event">
        <h1>데이터</h1>
        <p className="subtitle">OpenF1에서 받은 기록이 세 단계를 거쳐 화면까지 와요. 단계를 누르면 그 안의 표가 나와요.</p>
      </header>
      <ol className="flow" aria-label="데이터가 흐르는 순서">
        <li className="end">
          <b>OpenF1 API</b>
          <span>2023년부터의 세션 기록</span>
        </li>
        {ORDER.map((name) => {
          const all = tables(name);
          const total = all.reduce((sum, t) => sum + t.bytes, 0);
          const rows = all.reduce((sum, t) => sum + (t.rows ?? 0), 0);
          return (
            <li key={name}>
              <button type="button" aria-pressed={name === layer} onClick={() => setLayer(name)}>
                <b>{name}</b>
                <span>{LAYERS[name].title}</span>
                <span className="figures">
                  {name === "bronze" ? `자료 ${all.length}종` : `표 ${all.length}개`} · {size(total)}
                  {rows > 0 && <> · {count(rows)}줄</>}
                </span>
              </button>
            </li>
          );
        })}
        <li className="end">
          <b>화면</b>
          <span>그랑프리 리뷰, 드라이버 비교, 시즌</span>
        </li>
      </ol>

      <h2>
        {layer} <span className="hint">{LAYERS[layer].title}</span>
      </h2>
      <ul className="rules">
        {LAYERS[layer].rules.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
      <ul className="tables">
        {shown.map((table) => (
          <Row key={`${layer}.${table.name}`} layer={layer} table={table} />
        ))}
      </ul>
    </section>
  );
}

function Row({ layer, table }: { layer: Layer; table: TableInfo }) {
  const note = NOTES[layer][table.name];
  const next = readers(layer, table.name);
  const before = layer === "silver" ? "bronze" : "silver";
  const head = (
    <>
      <code className="name">{table.name}</code>
      <span className="what">{note?.what ?? ""}</span>
      <span className="figures">
        {table.rows !== undefined && <b>{count(table.rows)}줄</b>}
        <span>
          {layer === "bronze" || table.files > 1 ? `파일 ${table.files.toLocaleString("ko-KR")}개 · ` : ""}
          {size(table.bytes)}
        </span>
      </span>
    </>
  );
  const links = (
    <p className="links">
      {note?.from && (
        <span>
          <i>재료</i>
          {note.from.map((source) => (
            <code key={source}>{source.includes(".") ? source : `${before}.${source}`}</code>
          ))}
        </span>
      )}
      {layer !== "gold" && (
        <span>
          <i>쓰는 곳</i>
          {next.length ? next.map((reader) => <code key={reader}>{reader}</code>) : <em>{note?.direct ?? "아직 쓰지 않음"}</em>}
        </span>
      )}
      {note?.screens && (
        <span>
          <i>쓰는 화면</i>
          {note.screens.map((screen) => (
            <em key={screen}>{screen}</em>
          ))}
        </span>
      )}
      {!!table.partitions && (
        <span>
          <i>파티션</i>
          <em>session_key {table.partitions}개</em>
        </span>
      )}
    </p>
  );
  if (!table.columns) {
    return (
      <li>
        <div className="head">{head}</div>
        {links}
      </li>
    );
  }
  return (
    <li>
      <details>
        <summary className="head">{head}</summary>
        <ul className="columns" aria-label={`${table.name}의 열`}>
          {table.columns.map((column) => (
            <li key={column.name}>
              <code>{column.name}</code>
              <span>{column.type}</span>
            </li>
          ))}
        </ul>
      </details>
      {links}
    </li>
  );
}
