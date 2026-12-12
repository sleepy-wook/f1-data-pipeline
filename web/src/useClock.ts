import { useCallback, useEffect, useRef, useState } from "react";

export type Clock = {
  /** The exact time, for drawing every frame without re-rendering. */
  now: { current: number };
  /** The same time a few times a second, for text and sliders. */
  time: number;
  playing: boolean;
  speed: number;
  setPlaying: (playing: boolean) => void;
  setSpeed: (speed: number) => void;
  seek: (seconds: number) => void;
};

/** A playback clock in session seconds that runs from `start` to `end` and stops there. */
export function useClock(start: number, end: number, initial: number): Clock {
  const now = useRef(initial);
  const [time, setTime] = useState(initial);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    now.current = initial;
    setTime(initial);
    setPlaying(false);
  }, [start, end, initial]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    let shown = 0;
    const tick = (t: number) => {
      now.current = Math.min(end, now.current + ((t - last) / 1000) * speed);
      last = t;
      if (t - shown > 200) {
        shown = t;
        setTime(now.current);
      }
      if (now.current >= end) {
        setTime(end);
        setPlaying(false);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, end]);

  const seek = useCallback(
    (seconds: number) => {
      now.current = Math.max(start, Math.min(end, seconds));
      setTime(now.current);
    },
    [start, end],
  );
  return { now, time, playing, speed, setPlaying, setSpeed, seek };
}

/** 83.4 -> "1:23", -3 -> "-0:03". */
export function clockText(seconds: number): string {
  const whole = Math.floor(Math.abs(seconds));
  return `${seconds < 0 ? "-" : ""}${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
