import { CloudOff, FlaskConical, Loader, Wifi } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { setTestOffline, useSyncStatus } from '@/api';
import { cn } from './cn';
import { toast } from './toast';

/** How long the connection icon must be held to toggle test offline. */
const HOLD_MS = 1500;

/**
 * Small connection icon for the app bar (details are in the strip below it).
 * Hidden test switch: holding it for 1.5 s pretends there is no network, so
 * the offline flow can be shown without turning the network off.
 */
export function ConnectionIcon() {
  const { t } = useTranslation();
  const { online, syncing, testOffline } = useSyncStatus();
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
  const Icon = testOffline ? FlaskConical : syncing ? Loader : online ? Wifi : CloudOff;
  const label = testOffline
    ? t('sync.testOffline')
    : syncing
      ? t('sync.syncing')
      : online
        ? t('sync.online')
        : t('sync.offline');

  function startHold() {
    clearTimeout(hold.current);
    hold.current = setTimeout(() => {
      const next = !testOffline;
      setTestOffline(next);
      navigator.vibrate?.(60);
      toast(next ? 'sync.testOfflineOn' : 'sync.testOfflineOff', 'success');
    }, HOLD_MS);
  }
  const cancelHold = () => clearTimeout(hold.current);

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onContextMenu={(event) => event.preventDefault()}
      className={cn(
        'flex size-10 touch-none items-center justify-center rounded-full select-none',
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
  const { online, syncing, queued, testOffline } = useSyncStatus();
  let text: string | null = null;
  if (testOffline) text = t('sync.testOfflineStrip', { count: queued });
  else if (!online)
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
