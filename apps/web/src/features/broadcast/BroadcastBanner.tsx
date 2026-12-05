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
        'flex items-start gap-3 border-b-2 px-3 py-2',
        alert ? 'border-danger-strong bg-danger-strong text-on-danger' : 'border-info bg-surface-2',
      )}
    >
      <Icon aria-hidden size={28} className="mt-1 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">
          {t(`broadcast.${current.kind}`)} · {formatAgo(current.receivedAt, now, i18n.language)}
        </p>
        <p className="text-lg font-bold break-words">{broadcastMessage(current.payload)}</p>
        <p className="flex items-center gap-1 text-sm">
          <ShieldCheck aria-hidden size={16} />
          {t('broadcast.verified')}
        </p>
      </div>
      <button
        type="button"
        onClick={() => dismiss(current.id)}
        aria-label={t('broadcast.dismiss')}
        className="flex min-h-touch min-w-touch shrink-0 items-center justify-center rounded-full"
      >
        <X aria-hidden size={24} />
      </button>
    </section>
  );
}
