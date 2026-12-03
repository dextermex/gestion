"use client";

import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

/** The track's inner padding, as the stylesheet sets it: the thumb travels between the two. */
const PADDING = 4;
/** A finger that moved less than this tapped; past it, it drags the thumb. */
const DRAG_THRESHOLD = 8;

export interface SwitchOption<T extends string> {
  value: T;
  label: string;
  /** A few words under the label, for what the choice brings ("2 mois offerts"). */
  note?: string;
}

/**
 * Two choices side by side, with a thumb that slides under the one chosen.
 * It is a real radio group (two labelled inputs sharing a name), so a tap,
 * the arrow keys, a screen reader and a form all read it as one; dragging the
 * thumb across is an addition on top: it follows the finger and settles on
 * the nearer side when let go.
 */
export default function SegmentedSwitch<T extends string>({ name, label, options, value, onChange, disabled = false }: {
  name: string;
  /** What the choice is about, for a screen reader. */
  label: string;
  options: readonly [SwitchOption<T>, SwitchOption<T>];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; startX: number; origin: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);
  // The thumb's place in pixels while a finger holds it; null when it rests on a choice.
  const [held, setHeld] = useState<number | null>(null);
  const index = options[1].value === value ? 1 : 0;

  /** How far the thumb travels from the first choice to the second. */
  const travel = () => Math.max(0, ((track.current?.clientWidth ?? 0) - PADDING * 2) / 2);
  const placed = (event: ReactPointerEvent, origin: number, startX: number) => Math.min(travel(), Math.max(0, origin + event.clientX - startX));

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || (event.pointerType === "mouse" && event.button !== 0)) return;
    drag.current = { id: event.pointerId, startX: event.clientX, origin: index * travel(), moved: false };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    if (!d.moved) {
      if (Math.abs(event.clientX - d.startX) < DRAG_THRESHOLD) return;
      d.moved = true;
      // From here the gesture is the switch's own, wherever the finger goes.
      try { track.current?.setPointerCapture(event.pointerId); } catch { /* A pointer that is already gone: the drag ends on its own. */ }
    }
    setHeld(placed(event, d.origin, d.startX));
  };
  const settle = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    if (!d.moved) return;
    setHeld(null);
    if (cancelled) return;
    // The tap a browser may still report at the end of a drag is the drag's own: not a second choice.
    justDragged.current = true;
    setTimeout(() => { justDragged.current = false; }, 0);
    const next = options[placed(event, d.origin, d.startX) > travel() / 2 ? 1 : 0].value;
    if (next !== value) onChange(next);
  };

  return (
    <div
      ref={track}
      className="signup-switch"
      role="radiogroup"
      aria-label={label}
      data-dragging={held !== null || undefined}
      data-disabled={disabled || undefined}
      style={{ "--switch-x": held !== null ? `${held}px` : `${index * 100}%` } as CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => settle(event, false)}
      onPointerCancel={(event) => settle(event, true)}
      onClickCapture={(event) => {
        if (!justDragged.current) return;
        justDragged.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <span className="signup-switch-thumb" aria-hidden="true" />
      {options.map((option) => (
        <label key={option.value} className="signup-switch-option" data-selected={option.value === value}>
          <input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} disabled={disabled} />
          <span>{option.label}{option.note && <small>{option.note}</small>}</span>
        </label>
      ))}
    </div>
  );
}
