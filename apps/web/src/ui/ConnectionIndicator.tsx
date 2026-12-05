import { CloudOff, RefreshCw, Wifi } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSyncStatus } from '@/api';
import { cn } from './cn';

/** "Online / Offline / Syncing / N queued" pill (PLAN.md F1). */
export function ConnectionIndicator() {
  const { t } = useTranslation();
  const { online, syncing, queued } = useSyncStatus();
  const Icon = syncing ? RefreshCw : online ? Wifi : CloudOff;
  const label = syncing ? t('sync.syncing') : online ? t('sync.online') : t('sync.offline');
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex min-h-11 items-center gap-2 rounded-full border-2 px-3 text-base font-bold',
        online ? 'border-ok' : 'border-queue',
      )}
    >
      <Icon aria-hidden size={20} className={cn(syncing && 'animate-spin')} />
      <span>{label}</span>
      {queued > 0 && (
        <span className="rounded-full bg-queue px-2 text-black">
          {t('sync.queued', { count: queued })}
        </span>
      )}
    </div>
  );
}
