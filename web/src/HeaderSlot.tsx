import { type ReactNode, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

export const HEADER_SLOT = "header-slot";

/** Puts a page's own pickers into the bar at the top, after the links to the screens. */
export function HeaderSlot({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setSlot(document.getElementById(HEADER_SLOT)), []);
  return slot && createPortal(children, slot);
}
