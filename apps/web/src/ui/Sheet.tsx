import { X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from './cn';

/** The grab handle at the top of a bottom sheet. */
function Handle() {
  return <span aria-hidden className="mx-auto block h-1.5 w-10 rounded-full bg-line" />;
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

  useEffect(() => {
    ref.current?.focus();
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
      className={cn(
        'safe-bottom sheet-in z-20 overflow-y-auto rounded-t-2xl bg-surface px-4 pb-4 pt-2 shadow-[0_-8px_30px_rgb(0_0_0/0.25)] outline-none',
        floating ? 'absolute inset-x-0 bottom-0 max-h-[80%]' : 'max-h-[70vh]',
        className,
      )}
    >
      <Handle />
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
  const { t } = useTranslation();
  const [own, setOwn] = useState(false);
  const expanded = controlled ?? own;
  const setExpanded = (v: boolean) => (onExpandedChange ? onExpandedChange(v) : setOwn(v));
  const start = useRef<number | null>(null);
  const [drag, setDrag] = useState(0);

  function down(e: PointerEvent) {
    start.current = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (start.current === null) return;
    setDrag(Math.max(-120, Math.min(120, e.clientY - start.current)));
  }
  function up() {
    if (start.current === null) return;
    if (drag < -30) setExpanded(true);
    else if (drag > 30) setExpanded(false);
    else if (Math.abs(drag) < 6) setExpanded(!expanded);
    start.current = null;
    setDrag(0);
  }

  return (
    <section
      aria-label={label}
      className={cn(
        'safe-bottom absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-2xl bg-surface shadow-[0_-8px_30px_rgb(0_0_0/0.25)]',
        expanded ? 'max-h-[70vh]' : 'max-h-[40vh]',
        className,
      )}
      style={drag ? { transform: `translateY(${Math.max(0, drag)}px)` } : undefined}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={expanded ? t('common.showLess') : t('common.showMore')}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClick={(e) => {
          // Keyboard activation (Enter/Space) has no pointer events.
          if (e.detail === 0) setExpanded(!expanded);
        }}
        className="flex h-6 w-full shrink-0 touch-none items-center justify-center"
      >
        <Handle />
      </button>
      <div className="min-h-0 overflow-y-auto px-4 pb-4">{expanded ? children : peek}</div>
    </section>
  );
}
