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
      className="pointer-events-none fixed inset-x-0 top-16 z-50 flex flex-col items-center gap-2 px-3"
    >
      {list.map((x) => {
        const Icon = ICONS[x.kind];
        return (
          <div
            key={x.id}
            role="status"
            className={cn(
              'flex max-w-md items-center gap-2 rounded-2xl border-2 px-4 py-3 font-bold shadow-xl',
              x.kind === 'success' && 'border-ok bg-surface text-fg',
              x.kind === 'info' && 'border-info bg-surface text-fg',
              x.kind === 'warning' && 'border-queue bg-surface text-fg',
            )}
          >
            <Icon aria-hidden size={22} className="shrink-0" />
            {t(x.message, x.values ?? {})}
          </div>
        );
      })}
    </div>
  );
}
