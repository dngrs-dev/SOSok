import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';

/**
 * Hold-to-confirm (PLAN.md F3: SOS needs a 2-second press so it is never
 * triggered by accident). Works with touch, mouse and keyboard (Space/Enter).
 * Progress is driven by requestAnimationFrame so it also shows when CSS
 * transitions are disabled (battery saver).
 */
export function useLongPress(onComplete: () => void, durationMs = 2000) {
  const [progress, setProgress] = useState(0);
  const start = useRef<number | null>(null);
  const frame = useRef<number | null>(null);
  const done = useRef(onComplete);
  useLayoutEffect(() => {
    done.current = onComplete;
  });

  const cancel = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    start.current = null;
    setProgress(0);
  }, []);

  const begin = useCallback(() => {
    if (start.current !== null) return;
    start.current = performance.now();
    navigator.vibrate?.(30);
    const step = () => {
      if (start.current === null) return;
      const p = Math.min(1, (performance.now() - start.current) / durationMs);
      setProgress(p);
      if (p >= 1) {
        start.current = null;
        frame.current = null;
        navigator.vibrate?.(200);
        done.current();
        setTimeout(() => setProgress(0), 400);
        return;
      }
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, [durationMs]);

  useEffect(() => cancel, [cancel]);

  const handlers = {
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return;
      begin();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    onKeyDown: (e: KeyboardEvent) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        begin();
      }
    },
    onKeyUp: (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') cancel();
    },
  };

  return { progress, handlers };
}
