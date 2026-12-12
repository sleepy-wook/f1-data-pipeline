import { useEffect, useMemo, useRef } from "react";
import type { SessionDetail } from "../api";
import type { Clock } from "../useClock";
import { followed, poseAt, stepAt, type Replay } from "./replay";
import { drawScene, makeCircuit, REF_SCALE, type CarNow, type Circuit } from "./scene";
import { carStack, makeScenery, type Scenery, type Stack } from "./sprites";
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
let art: Scenery | null = null; // built on first use: it needs a canvas

export function ReplayView({ session, replay, outline, clock, chosen }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const track = useMemo(() => makeTrack(outline), [outline]);
  const standingGrid = session.is_rolling_start === false;
  const sideways = useMemo(() => stageSideways(track, replay, standingGrid), [track, replay, standingGrid]);
  const colours = useMemo(
    () => Object.fromEntries(session.drivers.map((d) => [String(d.driver_number), d.team_colour ?? GREY])),
    [session.drivers],
  );
  const following = useRef(chosen);
  following.current = chosen;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas?.getContext("2d")) return;
    art ??= makeScenery();
    const scenery = art;
    const circuit: Circuit = makeCircuit(track, scenery, standingGrid ? startLine(track, replay) : null);
    const stacks: Record<string, Stack> = {};
    for (const id of Object.keys(replay.cars)) stacks[id] = carStack(colours[id] ?? GREY);
    const hints: Record<string, number | undefined> = {};
    const headings: Record<string, number> = {};
    let camera: { x: number; y: number } | null = null;
    let frame = 0;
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
        cars.push({
          id,
          x: pose.x + at.nx * offset,
          y: pose.y + at.ny * offset,
          heading: pose.heading,
          stack: stacks[id]!,
          colour: `#${colours[id] ?? GREY}`,
        });
      }
      const target = cars.find((c) => c.id === followed(replay, k, following.current)) ?? cars[0];
      if (target) {
        // ease towards the target so changing driver glides; jump when it is far (a seek)
        const far = !camera || Math.hypot(target.x - camera.x, target.y - camera.y) > 3000;
        camera = far
          ? { x: target.x, y: target.y }
          : { x: camera!.x + (target.x - camera!.x) * 0.15, y: camera!.y + (target.y - camera!.y) * 0.15 };
      }
      const centre = camera ?? { x: (circuit.box.x0 + circuit.box.x1) / 2, y: (circuit.box.y0 + circuit.box.y1) / 2 };
      drawScene(canvas, circuit, scenery, cars, { cx: centre.x, cy: centre.y, scale: REF_SCALE });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [track, replay, sideways, standingGrid, colours, clock.now]);

  return (
    <figure className="replay">
      <canvas ref={canvasRef} width={640} height={420} aria-label="경주 다시 보기" />
      <figcaption>
        <span className="staged-note">
          <b>좌우 위치는 연출</b>이에요. 좌표에 좌우 정보가 없어서 두 줄 출발 대형과 나란히 달리는 모습은 규칙으로
          그렸어요. 앞뒤 위치는 실제 그대로예요. 출발선은 출발 대형 바로 앞에 맞춰 그렸어요.
        </span>
      </figcaption>
    </figure>
  );
}
