import { Clock, TriangleAlert, Users } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { updateResourceStatus, type Resource, type ResourceStatus } from '@/api';
import { Button } from '@/ui/Button';
import { RESOURCE_ICONS, STATUS_ICONS } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';
import { StatusBadge } from '@/ui/StatusBadge';
import { formatAgo } from '@/ui/time';
import { toast } from '@/ui/toast';
import { statusConfidence } from './ageing';
import { resourceName } from './labels';
import { formatDistance } from './nearest';

const ACTIONS: Array<{ status: ResourceStatus; variant: 'ok' | 'queue' | 'empty' }> = [
  { status: 'ok', variant: 'ok' },
  { status: 'queue', variant: 'queue' },
  { status: 'empty', variant: 'empty' },
];

/** Resource card (PLAN.md F2): status, freshness, and one-tap status report. */
export function ResourceCard({
  resource,
  distanceM,
  now,
  onSite,
  onClose,
}: {
  resource: Resource;
  distanceM?: number;
  now: number;
  /** Volunteer mode: confirmation made on site (stronger signal). */
  onSite?: boolean;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const Icon = RESOURCE_ICONS[resource.type];
  const { uncertain } = statusConfidence(resource, now);
  const confirmed = resource.status !== 'unknown' && resource.statusConfirmedAt > 0;

  async function report(status: ResourceStatus) {
    setBusy(true);
    try {
      await updateResourceStatus(resource.id, status, { onSite });
      toast('resource.thanks');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      floating={false}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <Icon aria-hidden size={28} className="shrink-0" />
          <span className="min-w-0">
            <span className="block truncate">{resourceName(resource, t)}</span>
            <span className="block text-base font-normal text-muted">
              {[
                resource.name ? t(`resourceType.${resource.type}`) : null,
                distanceM !== undefined ? formatDistance(distanceM, i18n.language) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
        </span>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={resource.status} uncertain={uncertain} large />
        </div>
        <p className="flex items-center gap-2 text-lg">
          <Clock aria-hidden size={20} className="shrink-0" />
          {confirmed
            ? t('resource.confirmed', {
                ago: formatAgo(resource.statusConfirmedAt, now, i18n.language),
                count: resource.confirmations.length,
              })
            : t('resource.neverConfirmed')}
        </p>
        {confirmed && uncertain && (
          <p className="flex items-center gap-2 rounded-2xl border-2 border-queue p-2 text-lg font-bold">
            <TriangleAlert aria-hidden size={22} className="shrink-0" />
            {t('resource.outdated')}
          </p>
        )}
        {resource.occupancy !== undefined && (
          <p className="flex items-center gap-2 text-lg">
            <Users aria-hidden size={20} />
            {resource.capacity
              ? t('resource.occupancyOf', { n: resource.occupancy, max: resource.capacity })
              : t('resource.occupancy', { n: resource.occupancy })}
          </p>
        )}
        <h3 className="mt-1 text-lg font-bold">
          {onSite ? t('resource.askOnSite') : t('resource.ask')}
        </h3>
        <div className="grid grid-cols-3 gap-2">
          {ACTIONS.map(({ status, variant }) => {
            const ActionIcon = STATUS_ICONS[status];
            return (
              <Button
                key={status}
                variant={variant}
                disabled={busy}
                onClick={() => void report(status)}
                className="flex-col !gap-1 px-1"
              >
                <ActionIcon aria-hidden size={26} strokeWidth={2.5} />
                {t(`resource.action.${status}`)}
              </Button>
            );
          })}
        </div>
      </div>
    </Sheet>
  );
}
