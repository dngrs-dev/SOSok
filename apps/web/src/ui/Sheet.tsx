import { X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from './cn';

function useSheetDrag(expanded: boolean, setExpanded: (expanded: boolean) => void) {
  const pointer = useRef<{ id: number; y: number } | null>(null);
  const [offset, setOffset] = useState<number | null>(null);

  function reset() {
    pointer.current = null;
    setOffset(null);
  }

  return {
    style: {
      transform: offset === null ? undefined : `translateY(${offset}px)`,
      transition: offset === null ? 'transform 180ms ease-out' : 'none',
    },
    handle: {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        if (e.button !== 0 || pointer.current) return;
        pointer.current = { id: e.pointerId, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        setOffset(0);
      },
      onPointerMove(e: PointerEvent<HTMLButtonElement>) {
        if (pointer.current?.id !== e.pointerId) return;
        setOffset(Math.max(-120, Math.min(120, e.clientY - pointer.current.y)));
      },
      onPointerUp(e: PointerEvent<HTMLButtonElement>) {
        if (pointer.current?.id !== e.pointerId) return;
        const distance = e.clientY - pointer.current.y;
        reset();
        if (Math.abs(distance) < 6) setExpanded(!expanded);
        else if (Math.abs(distance) > 30) setExpanded(distance < 0);
      },
      onLostPointerCapture: reset,
      onPointerCancel: reset,
    },
  };
}

function Handle({
  expanded,
  toggle,
  events,
}: {
  expanded: boolean;
  toggle: () => void;
  events: ReturnType<typeof useSheetDrag>['handle'];
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-label={expanded ? t('common.showLess') : t('common.showMore')}
      {...events}
      onClick={(event) => {
        if (event.detail === 0) toggle();
      }}
      className="flex h-6 w-full shrink-0 touch-none items-center justify-center"
    >
      <span aria-hidden className="h-1.5 w-10 rounded-full bg-line" />
    </button>
  );
}

/**
 * Native bottom sheet: grab handle, title row, small close button.
 * Escape closes it. `floating` pins it to the bottom of the parent.
 */
export function Sheet({
  title,
  onClose,
  children,
  className,
  floating = true,
}: {
  title: ReactNode;
  onClose?: () => void;
  children: ReactNode;
  className?: string;
  floating?: boolean;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);

  const [expanded, setExpanded] = useState(false);
  const drag = useSheetDrag(expanded, setExpanded);

  useEffect(() => ref.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="false"
      aria-label={typeof title === 'string' ? title : undefined}
      tabIndex={-1}
      style={drag.style}
      className={cn(
        'z-20 overflow-y-auto rounded-t-2xl bg-surface px-4 pb-4 shadow-[0_-8px_30px_rgb(0_0_0/0.25)] outline-none',
        floating && 'absolute inset-x-0 bottom-0',
        expanded ? 'min-h-[65dvh] max-h-[75dvh]' : 'max-h-[62dvh]',
        className,
      )}
    >
      <Handle expanded={expanded} toggle={() => setExpanded(!expanded)} events={drag.handle} />
      <div className="mt-2 mb-3 flex items-start gap-3">
        <div className="min-w-0 flex-1 text-lg font-semibold">{title}</div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted"
            aria-label={t('common.close')}
          >
            <X aria-hidden size={20} />
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

/**
 * Bottom sheet with two snap points: `peek` (a small summary over the map)
 * and expanded. Drag the handle up/down or tap it to switch.
 */
export function SnapSheet({
  peek,
  children,
  expanded: controlled,
  onExpandedChange,
  label,
  className,
}: {
  peek: ReactNode;
  children: ReactNode;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  label: string;
  className?: string;
}) {
  const [own, setOwn] = useState(false);
  const expanded = controlled ?? own;
  const setExpanded = onExpandedChange ?? setOwn;
  const drag = useSheetDrag(expanded, setExpanded);

  return (
    <section
      aria-label={label}
      className={cn(
        'safe-bottom absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-2xl bg-surface shadow-[0_-8px_30px_rgb(0_0_0/0.25)]',
        expanded ? 'max-h-[70vh]' : 'max-h-[40vh]',
        className,
      )}
      style={drag.style}
    >
      <Handle expanded={expanded} toggle={() => setExpanded(!expanded)} events={drag.handle} />
      <div className="min-h-0 overflow-y-auto px-4 pb-4">{expanded ? children : peek}</div>
    </section>
  );
}
