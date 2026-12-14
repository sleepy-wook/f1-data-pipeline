import { useClock } from "../useClock";
import { pointsText, seasonEvents, standingsAfter, type PointsRow } from "./season";

const ROW = 24; // px per driver

/** The championship as bars that grow event by event. The clock counts events, one a second. */
export function PointsRace({ rows }: { rows: PointsRow[] }) {
  const events = seasonEvents(rows);
  const clock = useClock(0, events.length, events.length);
  const bars = standingsAfter(rows, clock.time);
  const most = Math.max(1, ...standingsAfter(rows, events.length).map((b) => b.points));
  const at = events[Math.min(events.length - 1, Math.max(0, Math.ceil(clock.time) - 1))];
  const replay = () => {
    if (clock.time >= events.length) clock.seek(0);
    clock.setPlaying(!clock.playing);
  };
  return (
    <figure className="panel points-race">
      <figcaption className="panel-head">
        <h2>포인트 누적</h2>
      </figcaption>
      <div className="transport">
        <button type="button" className="play" aria-label={clock.playing ? "멈춤" : "재생"} onClick={replay}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            {clock.playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M4 2l10 6-10 6z" />}
          </svg>
        </button>
        <input
          type="range"
          aria-label="경주 순서"
          min={0}
          max={events.length}
          step={1}
          value={Math.round(clock.time)}
          onChange={(e) => clock.seek(Number(e.target.value))}
        />
        <span className="time">
          {clock.time <= 0 || !at ? "시즌 시작 전" : `${Math.ceil(clock.time)} / ${events.length} · ${at.location} ${at.session_name}`}
        </span>
      </div>
      {/* rows are keyed by driver and moved with a transform, so a change of place slides */}
      <ol style={{ height: bars.length * ROW }}>
        {[...bars]
          .sort((a, b) => a.driver - b.driver)
          .map((b) => (
            <li key={b.driver} style={{ transform: `translateY(${b.rank * ROW}px)` }}>
              <span className="place">{b.rank + 1}</span>
              <span className="name">{b.name}</span>
              <span className="track">
                <span className="bar" style={{ width: `${(b.points / most) * 100}%`, background: `#${b.colour}` }} />
                <span className="value">{pointsText(b.points)}</span>
              </span>
            </li>
          ))}
      </ol>
    </figure>
  );
}
