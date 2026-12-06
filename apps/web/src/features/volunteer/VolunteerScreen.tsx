import { Check, CircleCheck, Hand, Inbox, MapPin, QrCode } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  reportResourceStatus,
  type ResourceStatus,
  setTaskState,
  useDeviceId,
  useIncidents,
  useResources,
  useTasks,
  voteIncident,
} from '@/api';
import { useVolunteerAvailability } from '@/data';
import { formatDistance } from '@/features/map/nearest';
import { Button } from '@/ui/Button';
import { cn } from '@/ui/cn';
import { STATUS_ICONS } from '@/ui/icons';
import { useGeo } from '@/ui/geolocation';
import { LinkRow, ListGroup } from '@/ui/List';
import { toast } from '@/ui/toast';
import { sortTasks, tasksFor, type TaskView } from './sortTasks';
import { VolunteerName } from './VolunteerName';

/** Volunteer mode `/wolontariusz` (PLAN.md F8): nearby tasks, take → done. */
export function VolunteerScreen() {
  const { t } = useTranslation();
  const allTasks = useTasks();
  const availability = useVolunteerAvailability();
  const deviceId = useDeviceId();
  const tasks = useMemo(() => tasksFor(allTasks, deviceId), [allTasks, deviceId]);
  const incidents = useIncidents();
  const resources = useResources();
  const position = useGeo((s) => s.position);
  const [showDone, setShowDone] = useState(false);

  const list = useMemo(
    () => sortTasks(tasks, incidents, resources ?? [], position),
    [tasks, incidents, resources, position],
  );
  const active = list.filter((v) => v.task.state === 'open' || v.task.state === 'taken');
  const finished = list.filter((v) => v.task.state === 'done');

  return (
    <div className="flex flex-col gap-6 p-4">
      <ListGroup>
        <LinkRow
          to="/wolontariusz/moje"
          icon={<Inbox aria-hidden size={18} />}
          title={t('nav.myReports')}
        />
        <LinkRow
          to="/wolontariusz/kanaly/qr"
          icon={<QrCode aria-hidden size={18} />}
          title={t('volunteer.handOver')}
          subtitle={t('volunteer.handOverHint')}
        />
        <LinkRow
          to="/wolontariusz/mapa"
          icon={<MapPin aria-hidden size={18} />}
          title={t('volunteer.confirmResource')}
        />
      </ListGroup>

      <VolunteerName />

      {availability && (
        <p role="status" className="text-sm text-muted">
          {t(`volunteer.availability.${availability}`)}
        </p>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-[17px] font-semibold">{t('volunteer.tasksTitle')}</h2>
        {active.length === 0 ? (
          <p className="rounded-2xl bg-surface p-4 text-[15px] text-muted">
            {t('volunteer.noTasks')}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {active.map((v) => (
              <li key={v.task.id}>
                <TaskCard view={v} onDone={() => setShowDone(true)} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {finished.length > 0 && (
        <section className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setShowDone((s) => !s)}
            aria-expanded={showDone}
            className="min-h-touch rounded-xl px-1 text-left text-[15px] font-medium text-accent-fg"
          >
            {t('volunteer.doneCount', { count: finished.length })}
          </button>
          {showDone && (
            <ul className="flex flex-col gap-3">
              {finished.map((v) => (
                <li key={v.task.id}>
                  <TaskCard view={v} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

/** What a volunteer checking a point can see there. */
const POINT_STATUSES = ['ok', 'queue', 'empty'] as const;

function TaskCard({ view, onDone }: { view: TaskView; onDone?: () => void }) {
  const { t, i18n } = useTranslation();
  const deviceId = useDeviceId();
  const { task, resource, distanceM } = view;
  const mine = task.assigneeDeviceId === deviceId;
  const urgent = task.priority >= 8;
  const [busy, setBusy] = useState(false);

  async function vote(kind: 'outdated' | 'false_alarm') {
    if (!task.incidentId) return;
    setBusy(true);
    try {
      await voteIncident(task.incidentId, kind);
      toast('volunteer.voteToast');
    } catch (err) {
      console.error(err);
      toast('common.saveFailed', 'warning');
    } finally {
      setBusy(false);
    }
  }

  async function confirm(status: ResourceStatus) {
    if (!resource) return;
    setBusy(true);
    try {
      // Checked on site: a stronger signal than a passer-by (PLAN.md F8).
      const sent = await reportResourceStatus(resource, status, { onSite: true });
      toast(sent ? 'resource.reported' : 'resource.thanks');
    } catch (err) {
      console.error(err);
      toast('common.saveFailed', 'warning');
    } finally {
      setBusy(false);
    }
  }

  async function change(state: 'taken' | 'done') {
    setBusy(true);
    try {
      await setTaskState(task.id, state);
      if (state === 'done') onDone?.();
      toast(state === 'taken' ? 'volunteer.takenToast' : 'volunteer.doneToast');
    } catch (err) {
      console.error(err);
      toast('common.saveFailed', 'warning');
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      className={cn(
        'flex flex-col gap-3 rounded-2xl bg-surface p-4',
        urgent && task.state !== 'done' && 'ring-2 ring-danger',
      )}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
        {urgent && task.state !== 'done' && (
          <span className="rounded-full bg-danger-strong px-2 py-0.5 text-on-danger">
            {t('volunteer.urgent')}
          </span>
        )}
        <span className="rounded-full bg-surface-2 px-2 py-0.5">
          {t(`taskState.${task.state}`)}
        </span>
        {distanceM !== null && (
          <span className="ml-auto flex items-center gap-1 text-sm font-medium text-muted">
            <MapPin aria-hidden size={14} />
            {formatDistance(distanceM, i18n.language)}
          </span>
        )}
      </div>
      <h3 className="text-[15px] leading-snug font-semibold">{task.title}</h3>
      {task.state === 'open' && (
        <Button
          variant="primary"
          block
          disabled={busy}
          icon={<Hand aria-hidden size={18} />}
          onClick={() => void change('taken')}
        >
          {t('volunteer.take')}
        </Button>
      )}
      {task.state === 'taken' &&
        (mine ? (
          <Button
            variant="primary"
            block
            disabled={busy}
            icon={<Check aria-hidden size={18} />}
            onClick={() => void change('done')}
          >
            {t('volunteer.done')}
          </Button>
        ) : (
          <p className="text-sm text-muted">{t('volunteer.takenByOther')}</p>
        ))}
      {task.state === 'taken' && mine && resource && (
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted">{t('resource.askOnSite')}</p>
          <div className="grid grid-cols-3 gap-2">
            {POINT_STATUSES.map((status) => {
              const Icon = STATUS_ICONS[status];
              return (
                <Button
                  key={status}
                  variant={status}
                  disabled={busy}
                  onClick={() => void confirm(status)}
                  className="flex-col !gap-1 px-1 text-sm"
                >
                  <Icon aria-hidden size={20} strokeWidth={2.4} />
                  {t(`resource.action.${status}`)}
                </Button>
              );
            })}
          </div>
        </div>
      )}
      {task.state === 'taken' && mine && task.incidentId && (
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted">{t('volunteer.voteHint')}</p>
          <div className="grid grid-cols-2 gap-2">
            <Button disabled={busy} onClick={() => void vote('outdated')} className="text-sm">
              {t('volunteer.voteOutdated')}
            </Button>
            <Button disabled={busy} onClick={() => void vote('false_alarm')} className="text-sm">
              {t('volunteer.voteFalse')}
            </Button>
          </div>
        </div>
      )}
      {task.state === 'done' && (
        <p className="flex items-center gap-2 text-sm font-medium text-ok-fg">
          <CircleCheck aria-hidden size={16} />
          {t('volunteer.completed')}
        </p>
      )}
    </article>
  );
}
