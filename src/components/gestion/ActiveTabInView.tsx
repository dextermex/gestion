"use client";

import { useEffect, useRef } from "react";

/**
 * A tab row wider than a phone scrolls sideways; the tab on screen is brought
 * into the row's view when the page opens, so the person sees where they are.
 * Only the row scrolls (its `scrollLeft`): the page itself does not move.
 * Placed as the row's first child; the row must be `relative`.
 */
export default function ActiveTabInView() {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const row = marker.current?.parentElement;
    const active = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !active) return;
    // The row is positioned (`relative`): a tab's offset is measured from the row itself.
    const start = active.offsetLeft;
    const end = start + active.offsetWidth;
    if (start < row.scrollLeft || end > row.scrollLeft + row.clientWidth) {
      row.scrollLeft = Math.max(0, start - (row.clientWidth - active.offsetWidth) / 2);
    }
  }, []);
  return <span ref={marker} hidden />;
}
