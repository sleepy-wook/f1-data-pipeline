import { fractions, type Lap } from "./compare";

type Props = { lap: Lap; segmentColours: string[] };

const SIZE = 360;
const PAD = 16;

/** The circuit as driver A drove it, each part painted in the colour of whoever was quicker there. */
export function SegmentMap({ lap, segmentColours }: Props) {
  const at = fractions(lap);
  const n = segmentColours.length;
  const xs = lap.points.map((p) => p[3]);
  const ys = lap.points.map((p) => p[4]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const scale = (SIZE - PAD * 2) / Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0, 1);
  const point = (i: number) => {
    const p = lap.points[i % lap.points.length]!;
    return `${(PAD + (p[3] - x0) * scale).toFixed(1)},${(SIZE - PAD - (p[4] - y0) * scale).toFixed(1)}`;
  };
  // one line per part of the lap, each running on to the first sample of the next so there are no gaps
  const pieces: string[][] = Array.from({ length: n }, () => []);
  lap.points.forEach((_, i) => {
    const s = Math.min(n - 1, Math.floor(at[i]! * n));
    pieces[s]!.push(point(i));
    const next = i + 1 < lap.points.length ? Math.min(n - 1, Math.floor(at[i + 1]! * n)) : 0;
    if (next !== s) pieces[s]!.push(point(i + 1));
  });
  return (
    <figure className="panel segment-map">
      <figcaption className="panel-head">
        <h2>구간별로 더 빨랐던 쪽</h2>
      </figcaption>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label="서킷 구간별 우세">
        {pieces.map((points, i) => (
          <polyline
            key={i}
            fill="none"
            stroke={`#${segmentColours[i]}`}
            strokeWidth={6}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={points.join(" ")}
          />
        ))}
      </svg>
    </figure>
  );
}
