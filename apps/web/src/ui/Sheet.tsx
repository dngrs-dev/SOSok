import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from './cn';

/** Bottom sheet used for resource cards and confirmations. Escape closes it. */
export function Sheet({
  title,
  onClose,
  children,
  className,
  floating = true,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** Absolutely positioned at the bottom of the parent (default) or in normal flow. */
  floating?: boolean;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.focus();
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
        'safe-bottom z-20 overflow-y-auto rounded-t-3xl',
        floating ? 'absolute inset-x-0 bottom-0 max-h-[75%]' : 'max-h-[70vh]',
        'border-t-2 border-line bg-surface p-4 shadow-2xl outline-none',
        className,
      )}
    >
      <div className="mb-3 flex items-start gap-3">
        <div className="min-w-0 flex-1 text-xl font-bold">{title}</div>
        <button
          type="button"
          onClick={onClose}
          className="-m-1 flex size-touch shrink-0 items-center justify-center rounded-full bg-surface-2"
          aria-label={t('common.close')}
        >
          <X aria-hidden size={26} />
        </button>
      </div>
      {children}
    </div>
  );
}
