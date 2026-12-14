import type { PointerEvent } from "react";
import { useMemo, useState } from "react";
import { useWidth } from "../useWidth";
import { fractions, valueAt, type Lap } from "./compare";

type Side = { name: string; colour: string; lap: Lap };
type Props = { a: Side; b: Side; segmentColours: string[]; gaps: number[] };

const H = 340;
const LEFT = 44;
const RIGHT = 16;
const TOP = 12;
const STRIP = 14;
const BOTTOM = 26 + STRIP + 6;

/** Speed of both laps against distance round the lap, with a strip under it showing who was quicker where. */
export function SpeedChart({ a, b, segmentColours, gaps }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const [W, ref] = useWidth(960);
  const data = useMemo(() => {
    const fa = fractions(a.lap);
    const fb = fractions(b.lap);
    const last = a.lap.points[a.lap.points.length - 1];
    const length = last ? last[0] / (fa[fa.length - 1] || 1) : 0;
    const top = Math.ceil(Math.max(...a.lap.points.map((p) => p[1]), ...b.lap.points.map((p) => p[1]), 100) / 50) * 50;
    return { fa, fb, length, top };
  }, [a.lap, b.lap]);
  const x = (f: number) => LEFT + f * (W - LEFT - RIGHT);
  const y = (v: number) => TOP + (1 - v / data.top) * (H - TOP - BOTTOM);
  const path = (lap: Lap, at: number[]) => lap.points.map((p, i) => `${x(at[i]!).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ");
  const n = segmentColours.length;
  const km = Math.max(1, Math.floor(data.length / 1000));
  const va = hover === null ? null : valueAt(a.lap, data.fa, hover, 1);
  const vb = hover === null ? null : valueAt(b.lap, data.fb, hover, 1);
  const segment = hover === null ? null : Math.min(n - 1, Math.floor(hover * n));
  const gap = segment === null ? null : gaps[segment];

  // a mouse over the chart or a finger on it picks the place to read
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const f = (((event.clientX - box.left) / box.width) * W - LEFT) / (W - LEFT - RIGHT);
    setHover(f >= 0 && f <= 1 ? f : null);
  };
  return (
    <figure className="panel speed-chart">
      <figcaption className="panel-head">
        <h2>가장 빠른 랩의 속도 (km/h)</h2>
        <span className="legend">
          <span className="swatch" style={{ background: a.colour }} />
          {a.name}
          <span className="swatch" style={{ background: b.colour }} />
          {b.name}
        </span>
      </figcaption>
      <div className="plot">
      <div ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${a.name}와 ${b.name}의 가장 빠른 랩 속도`}
        onPointerDown={point}
        onPointerMove={point}
        onPointerLeave={(event) => event.pointerType === "mouse" && setHover(null)}
      >
        {Array.from({ length: data.top / 50 + 1 }, (_, i) => i * 50).map((v) => (
          <g key={v}>
            <line className="grid" x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} />
            <text className="axis" x={LEFT - 8} y={y(v) + 4} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        {Array.from({ length: km + 1 }, (_, i) => i).map((k) => (
          <text key={k} className="axis" x={x((k * 1000) / (data.length || 1))} y={H - 6} textAnchor="middle">
            {k} km
          </text>
        ))}
        <polyline fill="none" stroke={a.colour} strokeWidth={2} strokeLinejoin="round" points={path(a.lap, data.fa)} />
        <polyline fill="none" stroke={b.colour} strokeWidth={2} strokeLinejoin="round" points={path(b.lap, data.fb)} />
        {segmentColours.map((colour, i) => (
          <rect
            key={i}
            x={x(i / n) + 1}
            y={H - BOTTOM + 8}
            width={(W - LEFT - RIGHT) / n - 2}
            height={STRIP}
            rx={2}
            fill={`#${colour}`}
          />
        ))}
        {hover !== null && va !== null && vb !== null && (
          <g className="hover">
            <line x1={x(hover)} x2={x(hover)} y1={TOP} y2={H - BOTTOM + 8 + STRIP} />
            <circle cx={x(hover)} cy={y(va)} r={4} fill={a.colour} />
            <circle cx={x(hover)} cy={y(vb)} r={4} fill={b.colour} />
          </g>
        )}
      </svg>
      </div>
      <p className="readout" aria-live="off">
        {hover === null || va === null || vb === null
          ? "차트 위를 짚으면 그 지점의 속도가 나와요. 아래 띠는 구간마다 더 빨랐던 드라이버의 색이에요."
          : `${((hover * data.length) / 1000).toFixed(2)} km · ${a.name} ${Math.round(va)} km/h · ${b.name} ${Math.round(vb)} km/h` +
            (gap == null ? "" : ` · ${segment! + 1}구간까지 ${gap === 0 ? "같음" : `${gap > 0 ? a.name : b.name}가 ${Math.abs(gap).toFixed(3)}초 앞`}`)}
      </p>
      </div>
    </figure>
  );
}
