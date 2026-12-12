import { useEffect, useMemo, useRef, useState } from "react";
import type { SessionDetail } from "../api";
import type { Clock } from "../useClock";
import { followed, poseAt, stepAt, type Replay } from "./replay";
import type { CarNow, Scene, View } from "./scene";
import { stageSideways, startLine } from "./staging";
import { makeTrack, project, type Point } from "./track";

type Props = {
  session: SessionDetail;
  replay: Replay;
  outline: Point[];
  clock: Clock;
  /** Driver number the camera follows; null follows the leader. */
  chosen: string | null;
};

const GREY = "888888";
const VIEWS: [View, string][] = [
  ["chase", "뒤에서 쫓아가기"],
  ["high", "높이서"],
  ["tv", "트랙 옆 중계"],
];

export function ReplayView({ session, replay, outline, clock, chosen }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const whoRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>("chase");
  const [failed, setFailed] = useState(false);
  const track = useMemo(() => makeTrack(outline), [outline]);
  const standingGrid = session.is_rolling_start === false;
  const sideways = useMemo(() => stageSideways(track, replay, standingGrid), [track, replay, standingGrid]);
  const colours = useMemo(() => {
    const team = Object.fromEntries(session.drivers.map((d) => [String(d.driver_number), d.team_colour ?? GREY]));
    return Object.fromEntries(Object.keys(replay.cars).map((id) => [id, team[id] ?? GREY]));
  }, [session.drivers, replay]);
  const names = useMemo(
    () => Object.fromEntries(session.drivers.map((d) => [String(d.driver_number), d.name_acronym])),
    [session.drivers],
  );
  const following = useRef(chosen);
  following.current = chosen;
  const viewNow = useRef(view);
  viewNow.current = view;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let scene: Scene | null = null;
    let stopped = false;
    let frame = 0;
    const hints: Record<string, number | undefined> = {};
    const headings: Record<string, number> = {};
    const draw = () => {
      const [k, f] = stepAt(replay, clock.now.current);
      const cars: CarNow[] = [];
      for (const [id, car] of Object.entries(replay.cars)) {
        const pose = poseAt(car, k, f, headings[id]);
        if (!pose) continue;
        headings[id] = pose.heading;
        const at = project(track, pose.x, pose.y, hints[id]);
        hints[id] = at.index;
        const lat = sideways[id]!;
        const offset = lat[k]! + ((lat[Math.min(k + 1, replay.steps - 1)] ?? lat[k]!) - lat[k]!) * f;
        cars.push({ id, x: pose.x + at.nx * offset, y: pose.y + at.ny * offset, heading: pose.heading, speed: car.v[k] ?? 0 });
      }
      const target = followed(replay, k, following.current);
      scene?.draw(cars, target, viewNow.current);
      if (mapRef.current) drawMapOn(mapRef.current, cars, target);
      const me = cars.find((c) => c.id === target);
      if (whoRef.current) whoRef.current.textContent = me ? `${names[me.id] ?? me.id} · ${Math.round(me.speed)} km/h` : "";
      frame = requestAnimationFrame(draw);
    };
    let drawMapOn: (map: HTMLCanvasElement, cars: CarNow[], target: string | null) => void = () => {};
    // three.js is loaded only when a replay is shown
    import("./scene")
      .then(async ({ makeScene, drawMap }) => {
        const made = await makeScene(canvas, track, standingGrid ? startLine(track, replay) : null, colours);
        if (stopped) return made.dispose();
        scene = made;
        drawMapOn = (map, cars, target) => drawMap(map, track, cars, target, colours);
        frame = requestAnimationFrame(draw);
      })
      .catch(() => setFailed(true));
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      scene?.dispose();
    };
  }, [track, replay, sideways, standingGrid, colours, names, clock.now]);

  return (
    <figure className="replay">
      <div className="stage">
        <canvas ref={canvasRef} className="view" aria-label="경주 다시 보기" />
        <canvas ref={mapRef} className="map" width={300} height={300} aria-label="서킷 전체 지도" />
        <div ref={whoRef} className="who" />
        {failed && <p className="notice">이 브라우저에서는 3D 화면을 그릴 수 없어요.</p>}
      </div>
      <figcaption>
        <label>
          카메라{" "}
          <select value={view} onChange={(e) => setView(e.target.value as View)}>
            {VIEWS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <details className="staged-note">
          <summary>
            <span>
              <b>좌우 위치는 연출</b>이에요.
            </span>
          </summary>
          <p>
            좌표에 좌우 정보가 없어서 두 줄 출발 대형과 나란히 달리는 모습은 규칙으로 그렸어요. 앞뒤 위치는 실제
            그대로예요.
          </p>
          <p>
            출발선은 출발 대형 바로 앞에 맞춰 그렸고, 도로 폭·관중석·나무도 실제와 달라요. 높낮이와 피트 레인은
            없어요.
          </p>
        </details>
      </figcaption>
    </figure>
  );
}
