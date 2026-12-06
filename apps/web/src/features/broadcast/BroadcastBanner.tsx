import { Info, Megaphone, ShieldCheck, TriangleAlert, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBroadcasts } from '@/data';
import { cn } from '@/ui/cn';
import { formatAgo, useNow } from '@/ui/time';
import { broadcastMessage, currentBroadcast } from './broadcast';

const DISMISSED_KEY = 'sosok.dismissedBroadcasts';

function loadDismissed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

const ICONS = { alert: TriangleAlert, resource_update: Megaphone, info: Info } as const;

/**
 * The latest HQ announcement (F7 "Broadcast message"). Only announcements
 * whose HQ signature checked out are stored, so this shows them as verified.
 */
export function BroadcastBanner() {
  const { t, i18n } = useTranslation();
  const rows = useBroadcasts();
  const now = useNow();
  const [dismissed, setDismissed] = useState(loadDismissed);
  const current = currentBroadcast(rows ?? [], dismissed, now);
  if (!current) return null;

  const Icon = ICONS[current.kind];
  const alert = current.kind === 'alert';
  function dismiss(id: string) {
    const next = new Set(dismissed).add(id);
    setDismissed(next);
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...next].slice(-50)));
  }

  return (
    <section
      role={alert ? 'alert' : 'status'}
      aria-label={t(`broadcast.${current.kind}`)}
      className={cn(
        'mx-3 mt-2 flex items-start gap-3 rounded-2xl px-3 py-2.5 shadow-sm',
        alert ? 'bg-danger-strong text-on-danger' : 'bg-surface text-fg',
      )}
    >
      <Icon aria-hidden size={22} className={cn('mt-0.5 shrink-0', !alert && 'text-accent-fg')} />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold opacity-90">
          {t(`broadcast.${current.kind}`)} · {formatAgo(current.receivedAt, now, i18n.language)}
          {current.channel === 'sound' && ` · ${t('broadcast.bySound')}`}
        </p>
        <p className="text-[15px] font-semibold break-words">{broadcastMessage(current.payload)}</p>
        <p className="mt-0.5 flex items-center gap-1 text-xs opacity-90">
          <ShieldCheck aria-hidden size={14} />
          {t('broadcast.verified')}
        </p>
      </div>
      <button
        type="button"
        onClick={() => dismiss(current.id)}
        aria-label={t('broadcast.dismiss')}
        className="-mr-1 flex size-9 shrink-0 items-center justify-center rounded-full"
      >
        <X aria-hidden size={18} />
      </button>
    </section>
  );
}
