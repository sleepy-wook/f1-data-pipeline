import { useCallback, useState } from "react";

/** The width of an element in px, kept up to date: charts are drawn to it, so their text never shrinks with them. */
export function useWidth(initial: number): [number, (element: Element | null) => (() => void) | undefined] {
  const [width, setWidth] = useState(initial);
  const ref = useCallback((element: Element | null) => {
    if (!element) return undefined;
    const watch = new ResizeObserver(([entry]) => entry && setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  return [width, ref];
}
