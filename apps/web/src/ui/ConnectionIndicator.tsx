import { CloudOff, Loader, Wifi } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSyncStatus } from '@/api';
import { cn } from './cn';

/** Small connection icon for the app bar (details are in the strip below it). */
export function ConnectionIcon() {
  const { t } = useTranslation();
  const { online, syncing } = useSyncStatus();
  const Icon = syncing ? Loader : online ? Wifi : CloudOff;
  const label = syncing ? t('sync.syncing') : online ? t('sync.online') : t('sync.offline');
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        'flex size-9 items-center justify-center rounded-full',
        online ? 'text-ok-fg' : 'bg-surface-2 text-warn-fg',
      )}
    >
      <Icon aria-hidden size={20} className={cn(syncing && 'animate-spin')} />
    </span>
  );
}

/**
 * One plain sentence under the app bar, only when it matters: no internet,
 * or reports still waiting to leave the phone (PLAN.md F1 status indicator).
 */
export function ConnectionStrip() {
  const { t } = useTranslation();
  const { online, syncing, queued } = useSyncStatus();
  let text: string | null = null;
  if (!online)
    text = queued > 0 ? t('sync.offlineQueued', { count: queued }) : t('sync.offlineInfo');
  else if (syncing && queued > 0) text = t('sync.sending', { count: queued });
  else if (queued > 0) text = t('sync.waiting', { count: queued });
  if (!text) return null;
  return (
    <p
      role="status"
      aria-live="polite"
      className={cn(
        'px-4 py-2 text-sm font-medium',
        online ? 'bg-surface text-fg' : 'bg-queue text-black',
      )}
    >
      {text}
    </p>
  );
}
