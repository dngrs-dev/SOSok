import { CircleCheck, Info, TriangleAlert } from 'lucide-react';

import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { cn } from './cn';

type ToastKind = 'success' | 'info' | 'warning';

interface Toast {
  id: number;
  kind: ToastKind;
  /** i18n key */
  message: string;
  values?: Record<string, string | number>;
}

const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }));
let nextId = 1;

export function toast(
  message: string,
  kind: ToastKind = 'success',
  values?: Toast['values'],
): void {
  const id = nextId++;
  useToasts.setState((s) => ({ list: [...s.list.slice(-2), { id, kind, message, values }] }));
  setTimeout(() => useToasts.setState((s) => ({ list: s.list.filter((x) => x.id !== id) })), 3000);
}

const ICONS = { success: CircleCheck, info: Info, warning: TriangleAlert };

export function Toaster() {
  const { t } = useTranslation();
  const list = useToasts((s) => s.list);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+3.5rem)] z-50 flex flex-col items-center gap-2 px-4"
    >
      {list.map((x) => {
        const Icon = ICONS[x.kind];
        return (
          <div
            key={x.id}
            role="status"
            className={cn(
              'flex max-w-sm items-center gap-2 rounded-full bg-fg px-4 py-2.5 text-sm font-medium text-bg shadow-lg',
            )}
          >
            <Icon
              aria-hidden
              size={18}
              className={cn(
                'shrink-0',
                x.kind === 'success' && 'text-ok',
                x.kind === 'warning' && 'text-queue',
              )}
            />
            {t(x.message, x.values ?? {})}
          </div>
        );
      })}
    </div>
  );
}
