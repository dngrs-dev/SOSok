/**
 * A water, shelter, power or hospital point picked on the HQ map: what the
 * phones say about it, how fresh that is, and a volunteer sent to check.
 */
import { BadgeCheck, Clock, MapPin, TriangleAlert, Users } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { type Report, type Resource, type Task, reportTime } from '@sosok/shared';
import { statusConfidence } from '@/features/map/ageing';
import { resourceName } from '@/features/map/labels';
import { RESOURCE_ICONS } from '@/ui/icons';
import { StatusBadge } from '@/ui/StatusBadge';
import { formatAgo } from '@/ui/time';
import { DispatchForm, TaskProgress, useAction } from './dispatch';
import { shortDeviceId, type Volunteer } from './model';

/** Tasks shown under a point: the newest first, cancelled ones left out. */
const TASKS_SHOWN = 3;
const REPORTS_SHOWN = 20;

export function ResourcePanel({
  resource,
  reports,
  tasks,
  volunteers,
  locale,
  now,
  onAssign,
  onCancelTask,
}: {
  resource: Resource;
  reports: readonly Report[];
  /** Every task; the panel keeps the ones for this point. */
  tasks: readonly Task[];
  volunteers: readonly Volunteer[];
  locale: string;
  now: number;
  onAssign(resource: Resource, deviceId: string | undefined, title: string): Promise<void>;
  onCancelTask(task: Task): Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const { busy, run } = useAction();
  const Icon = RESOURCE_ICONS[resource.type];
  const name = resourceName(resource, t);
  const { uncertain, onSite } = statusConfidence(resource, now);
  const confirmed = resource.status !== 'unknown' && resource.statusConfirmedAt > 0;
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });

  const about = useMemo(
    () =>
      reports
        .filter((report) => report.resourceId === resource.id)
        .sort((a, b) => reportTime(b) - reportTime(a)),
    [reports, resource.id],
  );
  // Task ids are ULIDs, so sorting them puts the newest first.
  const checks = useMemo(
    () =>
      tasks
        .filter((task) => task.resourceId === resource.id && task.state !== 'cancelled')
        .sort((a, b) => b.id.localeCompare(a.id))
        .slice(0, TASKS_SHOWN),
    [tasks, resource.id],
  );
  const active = checks.some((task) => task.state === 'open' || task.state === 'taken');

  return (
    <article className="flex flex-col gap-4 p-4">
      <header className="flex items-start gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-surface-2">
          <Icon aria-hidden size={28} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl leading-tight font-bold">{name}</h2>
          {resource.name && (
            <p className="text-[15px] text-muted">{t(`resourceType.${resource.type}`)}</p>
          )}
          <p className="mt-1.5 flex flex-wrap items-center gap-2">
            <StatusBadge status={resource.status} uncertain={uncertain} large />
            {confirmed && onSite && (
              <span className="inline-flex items-center gap-1 text-sm text-ok-fg">
                <BadgeCheck aria-hidden size={16} />
                {t('resource.onSite')}
              </span>
            )}
          </p>
        </div>
      </header>

      <div className="flex flex-col gap-2 text-[16px]">
        <p className="flex items-center gap-2 text-muted">
          <Clock aria-hidden size={18} className="shrink-0" />
          {confirmed
            ? t('resource.confirmed', {
                ago: formatAgo(resource.statusConfirmedAt, now, i18n.language),
                count: resource.confirmations.length,
              })
            : t('resource.neverConfirmed')}
        </p>
        {confirmed && uncertain && (
          <p className="flex items-center gap-2 rounded-xl bg-surface-2 p-3">
            <TriangleAlert aria-hidden size={18} className="shrink-0 text-warn-fg" />
            {t('resource.outdated')}
          </p>
        )}
        {resource.occupancy !== undefined && (
          <p className="flex items-center gap-2">
            <Users aria-hidden size={18} className="shrink-0" />
            {resource.capacity
              ? t('resource.occupancyOf', { n: resource.occupancy, max: resource.capacity })
              : t('resource.occupancy', { n: resource.occupancy })}
          </p>
        )}
        <p className="flex items-center gap-2 text-sm text-muted">
          <MapPin aria-hidden size={16} className="shrink-0" />
          {t(`staff.point.source.${resource.source}`)}
        </p>
      </div>

      <section className="staff-next" aria-labelledby="point-next">
        <h3 id="point-next" className="text-sm font-semibold tracking-wide text-muted uppercase">
          {t('staff.next.title')}
        </h3>
        {checks.length > 0 && (
          <ul className="flex flex-col gap-2">
            {checks.map((task) => (
              <TaskProgress
                key={task.id}
                task={task}
                volunteers={volunteers}
                busy={!!busy}
                onCancel={() => run('cancel', () => onCancelTask(task), 'staff.done.cancelled')}
              />
            ))}
          </ul>
        )}
        {!active && (
          <DispatchForm
            key={resource.id}
            place={resource}
            defaultTitle={t('staff.point.checkTitle', { name })}
            hint={t('staff.point.checkHint')}
            volunteers={volunteers}
            busy={!!busy}
            onSend={(deviceId, title) =>
              run('assign', () => onAssign(resource, deviceId, title), 'staff.done.task')
            }
          />
        )}
      </section>

      <section aria-labelledby="point-reports">
        <h3 id="point-reports" className="mb-2 text-lg font-semibold">
          {t('staff.point.reports')} ({about.length})
        </h3>
        {about.length === 0 ? (
          <p className="text-muted">{t('staff.point.noReports')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-2xl bg-surface">
            {about.slice(0, REPORTS_SHOWN).map((report) => (
              <li key={report.id} className="flex flex-col gap-1 px-3 py-2">
                <p className="text-sm text-muted">
                  {time.format(reportTime(report))} · {t(`staff.channel.${report.channel}`)} ·{' '}
                  {t('staff.phone', { id: shortDeviceId(report.deviceId) })} ·{' '}
                  {formatAgo(reportTime(report), now, i18n.language)}
                </p>
                {report.resourceStatus && (
                  <p>
                    <StatusBadge status={report.resourceStatus} compact />
                  </p>
                )}
                {report.text && <p className="text-[16px]">„{report.text}”</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
