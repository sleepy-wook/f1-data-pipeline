import { lastName } from "../DriverName";
import { useMemo, useState } from "react";
import { useWidth } from "../useWidth";
import type { Driver } from "../api";
import { lapAt, lapEnds, secondsAtLap, type LapPosition } from "./review";

type Props = {
  rows: LapPosition[];
  drivers: Driver[];
  time: number;
  chosen: string | null;
  onChoose: (id: string | null) => void;
  onSeek: (seconds: number) => void;
};

const ROW = 17;
const LEFT = 44;
const RIGHT = 92;
const TOP = 10;
const BOTTOM = 26;

/** Position of every car at the end of every lap. Lap 0 is the grid. The upright line is the replay's time. */
export function PositionChart({ rows, drivers, time, chosen, onChoose, onSeek }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const [W, ref] = useWidth(960);
  const { lines, laps, places, ends } = useMemo(() => {
    const byDriver = new Map<string, LapPosition[]>();
    let laps = 1;
    let places = 1;
    for (const row of rows) {
      if (row.position == null) continue;
      const id = String(row.driver_number);
      if (!byDriver.has(id)) byDriver.set(id, []);
      byDriver.get(id)!.push(row);
      laps = Math.max(laps, row.lap_number);
      places = Math.max(places, row.position);
    }
    return { lines: [...byDriver.entries()], laps, places, ends: lapEnds(rows) };
  }, [rows]);
  // the second car of a team is dashed: both share the team's colour
  const style = useMemo(() => {
    const seen = new Set<string>();
    const out = new Map<string, { colour: string; dashed: boolean; name: string }>();
    for (const d of drivers) {
      const colour = `#${d.team_colour ?? "888888"}`;
      out.set(String(d.driver_number), { colour, dashed: seen.has(d.team_name), name: lastName(d.full_name, d.name_acronym) });
      seen.add(d.team_name);
    }
    return out;
  }, [drivers]);

  const H = TOP + (places - 1) * ROW + BOTTOM;
  const x = (lap: number) => LEFT + (lap / laps) * (W - LEFT - RIGHT);
  const y = (place: number) => TOP + (place - 1) * ROW;
  const lit = hover ?? chosen;
  const every = laps > 40 || W < 600 ? 10 : 5;
  const now = lapAt(ends, time);

  // names sit at the end of each line; two that end on the same lap and place are moved apart
  const labelY = new Map<string, number>();
  const taken = new Map<number, number>();
  for (const [id, points] of [...lines].sort((a, b) => a[1].at(-1)!.position! - b[1].at(-1)!.position!)) {
    const last = points.at(-1)!;
    const at = Math.max(y(last.position!) + 4, (taken.get(last.lap_number) ?? -Infinity) + 12);
    taken.set(last.lap_number, at);
    labelY.set(id, at);
  }
  return (
    <figure className="panel position-chart">
      <figcaption className="panel-head">
        <h2>랩별 순위</h2>
        <span className="hint">선을 누르면 그 차를 따라가고, 빈 곳을 누르면 그 랩으로 가요</span>
      </figcaption>
      <div className="plot">
      <div ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="랩별 순위 변화"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const lap = (((event.clientX - box.left) / box.width) * W - LEFT) / ((W - LEFT - RIGHT) / laps);
          onSeek(secondsAtLap(ends, Math.max(0, Math.min(laps, lap))));
        }}
      >
        {Array.from({ length: places }, (_, i) => i + 1).map((place) => (
          <g key={place}>
            <line className="grid" x1={LEFT} x2={W - RIGHT} y1={y(place)} y2={y(place)} />
            <text className="axis" x={LEFT - 8} y={y(place) + 4} textAnchor="end">
              {place}
            </text>
          </g>
        ))}
        {Array.from({ length: Math.floor(laps / every) + 1 }, (_, i) => i * every).map((lap) => (
          <text key={lap} className="axis" x={x(lap)} y={H - 8} textAnchor="middle">
            {lap === 0 ? "출발" : `${lap}랩`}
          </text>
        ))}
        {lines.map(([id, points]) => {
          const labelAt = labelY.get(id)!;
          const s = style.get(id) ?? { colour: "#888888", dashed: false, name: id };
          const last = points[points.length - 1]!;
          const dim = lit !== null && lit !== id;
          return (
            <g
              key={id}
              opacity={dim ? 0.18 : lit === id ? 1 : 0.8}
              onMouseEnter={() => setHover(id)}
              onMouseLeave={() => setHover(null)}
              onClick={(event) => {
                event.stopPropagation();
                onChoose(id === chosen ? null : id);
              }}
            >
              <title>
                {s.name}: {points[0]!.position}위 출발, {last.lap_number}랩에 {last.position}위
              </title>
              <polyline
                fill="none"
                stroke={s.colour}
                strokeWidth={lit === id ? 3.5 : 2}
                strokeDasharray={s.dashed ? "5 3" : undefined}
                strokeLinejoin="round"
                points={points.map((p) => `${x(p.lap_number).toFixed(1)},${y(p.position!)}`).join(" ")}
              />
              {/* a wider invisible line so the thin one is easy to point at */}
              <polyline
                fill="none"
                stroke="transparent"
                strokeWidth={10}
                points={points.map((p) => `${x(p.lap_number).toFixed(1)},${y(p.position!)}`).join(" ")}
              />
              <circle cx={x(last.lap_number)} cy={y(last.position!)} r={3.5} fill={s.colour} />
              <text className="label" x={x(last.lap_number) + 8} y={labelAt}>
                {s.name}
              </text>
            </g>
          );
        })}
        <line className="now" x1={x(now)} x2={x(now)} y1={TOP - 6} y2={H - BOTTOM + 8} />
      </svg>
      </div>
      </div>
    </figure>
  );
}
