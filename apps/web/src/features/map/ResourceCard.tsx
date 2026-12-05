import { BadgeCheck, Clock, TriangleAlert, Users } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { changeOccupancy, reportResourceStatus, type Resource, type ResourceStatus } from '@/api';
import { Button } from '@/ui/Button';
import { RESOURCE_ICONS, STATUS_ICONS } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';
import { StatusBadge } from '@/ui/StatusBadge';
import { formatAgo } from '@/ui/time';
import { toast } from '@/ui/toast';
import { statusConfidence } from './ageing';
import { resourceName } from './labels';
import { formatDistance } from './nearest';

/** People in / out of a shelter, counted by a volunteer at the door. */
const OCCUPANCY_STEPS = [-1, 1, 5] as const;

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
  const { uncertain, onSite: checkedOnSite } = statusConfidence(resource, now);
  const confirmed = resource.status !== 'unknown' && resource.statusConfirmedAt > 0;

  async function report(status: ResourceStatus) {
    setBusy(true);
    try {
      const sent = await reportResourceStatus(resource, status, { onSite });
      toast(sent ? 'resource.reported' : 'resource.thanks');
    } catch (err) {
      console.error(err);
      toast('common.saveFailed', 'warning');
    } finally {
      setBusy(false);
    }
  }

  async function count(delta: number) {
    setBusy(true);
    try {
      await changeOccupancy(resource.id, delta);
    } catch (err) {
      console.error(err);
      toast('common.saveFailed', 'warning');
    } finally {
      setBusy(false);
    }
  }

  const countsPeople = onSite && resource.type === 'shelter';
  const subtitle = [
    resource.name ? t(`resourceType.${resource.type}`) : null,
    distanceM !== undefined ? formatDistance(distanceM, i18n.language) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Sheet
      floating={false}
      onClose={onClose}
      title={
        <span className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-2">
            <Icon aria-hidden size={20} />
          </span>
          <span className="min-w-0">
            <span className="block truncate">{resourceName(resource, t)}</span>
            {subtitle && <span className="block text-sm font-normal text-muted">{subtitle}</span>}
          </span>
        </span>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={resource.status} uncertain={uncertain} large />
          {checkedOnSite && confirmed && (
            <span className="inline-flex items-center gap-1 text-sm text-ok-fg">
              <BadgeCheck aria-hidden size={16} />
              {t('resource.onSite')}
            </span>
          )}
        </div>
        <p className="flex items-center gap-2 text-[15px] text-muted">
          <Clock aria-hidden size={16} className="shrink-0" />
          {confirmed
            ? t('resource.confirmed', {
                ago: formatAgo(resource.statusConfirmedAt, now, i18n.language),
                count: resource.confirmations.length,
              })
            : t('resource.neverConfirmed')}
        </p>
        {confirmed && uncertain && (
          <p className="flex items-center gap-2 rounded-xl bg-surface-2 p-3 text-[15px]">
            <TriangleAlert aria-hidden size={18} className="shrink-0 text-warn-fg" />
            {t('resource.outdated')}
          </p>
        )}
        {(resource.occupancy !== undefined || countsPeople) && (
          <p className="flex items-center gap-2 text-[15px]">
            <Users aria-hidden size={16} />
            {resource.capacity
              ? t('resource.occupancyOf', { n: resource.occupancy ?? 0, max: resource.capacity })
              : t('resource.occupancy', { n: resource.occupancy ?? 0 })}
          </p>
        )}
        {countsPeople && (
          <div
            className="grid grid-cols-3 gap-2"
            role="group"
            aria-label={t('resource.countPeople')}
          >
            {OCCUPANCY_STEPS.map((delta) => (
              <Button
                key={delta}
                disabled={busy || (delta < 0 && (resource.occupancy ?? 0) <= 0)}
                onClick={() => void count(delta)}
                aria-label={t('resource.changeOccupancy', {
                  n: delta > 0 ? `+${delta}` : `${delta}`,
                })}
                className="text-lg"
              >
                {delta > 0 ? `+${delta}` : `−${-delta}`}
              </Button>
            ))}
          </div>
        )}
        <h3 className="mt-1 text-[15px] font-semibold">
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
                className="min-h-16 flex-col !gap-1 px-1 text-sm"
              >
                <ActionIcon aria-hidden size={22} strokeWidth={2.4} />
                {t(`resource.action.${status}`)}
              </Button>
            );
          })}
        </div>
      </div>
    </Sheet>
  );
}
