import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { type Layer, type LayerInfo, type TableInfo, LAYERS, NOTES, count, path, readers, size } from "../data/catalog";
import { Lineage } from "../data/Lineage";
import { useApi } from "../useApi";

const ORDER: Layer[] = ["bronze", "silver", "gold"];

/** How the data gets from OpenF1 to the screens: the three layers, and every table in the one that is picked. */
export function Data() {
  const catalog = useApi<LayerInfo[]>("/catalog");
  // the picked layer lives in the address, so the first screen can link straight to one
  const [params, setParams] = useSearchParams();
  const layer = ORDER.find((name) => name === params.get("layer")) ?? "bronze";
  const setLayer = (name: Layer) => setParams({ layer: name }, { replace: true });
  const [picked, setPicked] = useState<string | null>(null);
  const reach = useMemo(() => (picked ? path(picked) : null), [picked]);
  // picking a table also shows its layer below
  const pick = (id: string | null) => {
    setPicked(id);
    const own = ORDER.find((name) => id?.startsWith(`${name}.`));
    if (own) setLayer(own);
  };
  if (catalog.error) return <p role="alert">데이터 목록을 불러오지 못했어요 ({catalog.error})</p>;
  if (!catalog.data) return <p className="status">불러오는 중…</p>;
  const tables = (name: Layer) => catalog.data?.find((entry) => entry.layer === name)?.tables ?? [];
  const shown = tables(layer);
  return (
    <section className="data">
      <header className="event">
        <h1>데이터</h1>
        <p className="subtitle">OpenF1 API에서 받은 기록이 세 단계를 거쳐 화면까지 와요.</p>
      </header>
      <Lineage catalog={catalog.data} layer={layer} onLayer={setLayer} picked={picked} onPick={pick} />
      <p className="lineage-note" role="status">
        {reach
          ? `${picked!.replace("screen.", "화면 ")}: 이어진 표 ${[...reach].filter((id) => id !== picked && !id.startsWith("screen.")).length}개${
              picked!.startsWith("screen.") ? "" : ` · 닿는 화면 ${[...reach].filter((id) => id.startsWith("screen.")).map((id) => id.slice(7)).join(", ") || "없음"}`
            }`
          : "상자를 누르면 그 표가 무엇으로 만들어지고 어디에 쓰이는지 길이 밝아져요. 단계 이름을 누르면 아래에 그 단계의 표가 나와요."}
      </p>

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
          <Row key={`${layer}.${table.name}`} layer={layer} table={table} picked={picked === `${layer}.${table.name}`} />
        ))}
      </ul>
    </section>
  );
}

function Row({ layer, table, picked }: { layer: Layer; table: TableInfo; picked: boolean }) {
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
      <li className={picked ? "picked" : undefined}>
        <div className="head">{head}</div>
        {links}
      </li>
    );
  }
  return (
    <li className={picked ? "picked" : undefined}>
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
