import { useMemo } from "react";
import { type Layer, type LayerInfo, LAYERS, SCREENS, arrows, count, path, size } from "./catalog";

// The map is drawn in its own units and scaled to the page: four columns of boxes, arrows between them.
const W = 1160;
const ROW = 34;
const BOX = 26;
const COLUMNS = { bronze: { x: 0, w: 236 }, silver: { x: 318, w: 226 }, gold: { x: 626, w: 226 }, screen: { x: 980, w: 180 } } as const;
type Column = keyof typeof COLUMNS;

// Top to bottom so that the arrows cross as little as they can; what is collected but not used yet comes last.
const ORDER: Record<Layer, string[]> = {
  bronze: ["sessions", "race_control", "position", "laps", "car_data", "location", "drivers", "session_result", "meetings", "pit"],
  silver: ["sessions", "race_control", "position", "laps", "telemetry", "drivers", "session_result", "meetings", "pit"],
  gold: ["sessions", "race_control", "replay", "lap_positions", "fastest_laps", "track_outline", "lap_segments", "season_points", "season_summary"],
};

type Box = { id: string; column: Column; label: string; figure: string; y: number; idle: boolean };

type Props = {
  catalog: LayerInfo[];
  layer: Layer;
  onLayer: (layer: Layer) => void;
  /** The box whose path is lit, as "silver.telemetry" or "screen.시즌"; null lights nothing. */
  picked: string | null;
  onPick: (id: string | null) => void;
};

/** Every table and screen as a box, with an arrow from each table to what is built from it. Pressing a box lights its whole path. */
export function Lineage({ catalog, layer, onLayer, picked, onPick }: Props) {
  const all = useMemo(arrows, []);
  const boxes = useMemo(() => {
    const out: Box[] = [];
    const used = new Set(all.flat());
    for (const { layer: name, tables } of catalog) {
      const rank = (table: string) => (ORDER[name].indexOf(table) + 1 || 99) + (used.has(`${name}.${table}`) ? 0 : 100);
      [...tables]
        .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name))
        .forEach((table, i) =>
          out.push({
            id: `${name}.${table.name}`,
            column: name,
            label: table.name,
            figure: table.rows !== undefined ? `${count(table.rows)}줄` : size(table.bytes),
            y: i * ROW,
            idle: !used.has(`${name}.${table.name}`),
          }),
        );
    }
    SCREENS.forEach((screen, i) => out.push({ id: `screen.${screen}`, column: "screen", label: screen, figure: "", y: i * ROW * 3, idle: false }));
    return out;
  }, [catalog, all]);
  const at = useMemo(() => new Map(boxes.map((box) => [box.id, box])), [boxes]);
  const lit = useMemo(() => (picked && at.has(picked) ? path(picked, all) : null), [picked, at, all]);
  const height = Math.max(...boxes.map((box) => box.y)) + BOX;

  const line = ([from, to]: [string, string]) => {
    const a = at.get(from);
    const b = at.get(to);
    if (!a || !b) return null;
    const y0 = a.y + BOX / 2;
    const y1 = b.y + BOX / 2;
    const x0 = COLUMNS[a.column].x + COLUMNS[a.column].w;
    const on = lit ? lit.has(from) && lit.has(to) : false;
    // within one column the arrow leaves and comes back on the right
    const d =
      a.column === b.column
        ? `M${x0},${y0} C${x0 + 34},${y0} ${x0 + 34},${y1} ${x0 + 5},${y1}`
        : `M${x0},${y0} C${(x0 + COLUMNS[b.column].x) / 2},${y0} ${(x0 + COLUMNS[b.column].x) / 2},${y1} ${COLUMNS[b.column].x - 5},${y1}`;
    return <path key={`${from}>${to}`} d={d} className={on ? "on" : lit ? "off" : undefined} markerEnd={`url(#${on ? "tip-on" : "tip"})`} />;
  };

  const total = (name: Layer) => {
    const tables = catalog.find((entry) => entry.layer === name)?.tables ?? [];
    const rows = tables.reduce((sum, t) => sum + (t.rows ?? 0), 0);
    return `${name === "bronze" ? `자료 ${tables.length}종` : `표 ${tables.length}개`} · ${size(tables.reduce((sum, t) => sum + t.bytes, 0))}${rows ? ` · ${count(rows)}줄` : ""}`;
  };

  return (
    <div className="lineage">
      <p className="lineage-wide">지도가 화면보다 넓어요. 옆으로 밀어서 보세요 →</p>
      <div className="lineage-inner">
        <div className="lineage-heads">
          {(["bronze", "silver", "gold"] as const).map((name) => (
            <button key={name} type="button" aria-pressed={name === layer} onClick={() => onLayer(name)} style={{ left: `${(COLUMNS[name].x / W) * 100}%`, width: `${(COLUMNS[name].w / W) * 100}%` }}>
              <b>{name}</b>
              <span>{LAYERS[name].title}</span>
              <span className="figures">{total(name)}</span>
            </button>
          ))}
          <div className="end" style={{ left: `${(COLUMNS.screen.x / W) * 100}%`, width: `${(COLUMNS.screen.w / W) * 100}%` }}>
            <b>화면</b>
            <span>API가 읽어서 보여 줘요</span>
          </div>
        </div>
        <svg viewBox={`-1 -1 ${W + 2} ${height + 2}`} role="group" aria-label="표에서 표로, 화면까지 이어지는 길">
          <defs>
            <marker id="tip" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M0,0 L6,3 L0,6 z" />
            </marker>
            <marker id="tip-on" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M0,0 L6,3 L0,6 z" />
            </marker>
          </defs>
          <g className="arrows">{all.map(line)}</g>
          {boxes.map((box) => {
            const { x, w } = COLUMNS[box.column];
            const state = [box.column, box.idle && "idle", lit && (lit.has(box.id) ? "on" : "off"), box.id === picked && "picked"].filter(Boolean).join(" ");
            const press = () => onPick(box.id === picked ? null : box.id);
            return (
              <g
                key={box.id}
                className={`box ${state}`}
                transform={`translate(${x},${box.y})`}
                role="button"
                tabIndex={0}
                aria-pressed={box.id === picked}
                aria-label={`${box.column === "screen" ? "화면" : box.column} ${box.label}${box.idle ? ", 아직 쓰지 않음" : ""}`}
                onClick={press}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    press();
                  }
                }}
              >
                <rect width={w} height={BOX} rx="3" />
                <text x="10" y={BOX / 2} className="name">
                  {box.label}
                </text>
                <text x={w - 10} y={BOX / 2} className="figure">
                  {box.idle ? "아직 안 씀" : box.figure}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
