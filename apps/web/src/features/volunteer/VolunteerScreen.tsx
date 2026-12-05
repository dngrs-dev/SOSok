import { CircleCheck, Hand, MapPin, QrCode, Send } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { setTaskState, useDeviceId, useIncidents, useResources, useTasks } from '@/api';
import { formatDistance } from '@/features/map/nearest';
import { Button } from '@/ui/Button';
import { cn } from '@/ui/cn';
import { useGeo } from '@/ui/geolocation';
import { toast } from '@/ui/toast';
import { shortDeviceId } from '@/features/staff/model';
import { sortTasks, tasksFor, type TaskView } from './sortTasks';

/** Volunteer mode `/wolontariusz` (PLAN.md F8): nearby tasks, take → done. */
export function VolunteerScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const allTasks = useTasks();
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
    <div className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <Button
        variant="primary"
        size="lg"
        block
        icon={<QrCode aria-hidden size={28} />}
        onClick={() => navigate('/kanaly/qr')}
      >
        {t('volunteer.handOver')}
      </Button>
      <Button
        block
        icon={<MapPin aria-hidden size={24} />}
        onClick={() => navigate('/wolontariusz/mapa')}
      >
        {t('volunteer.confirmResource')}
      </Button>

      <h1 className="text-2xl font-black">{t('volunteer.tasksTitle')}</h1>
      {deviceId && (
        <p className="text-base text-muted">
          {t('volunteer.myId', { id: shortDeviceId(deviceId) })}
        </p>
      )}
      {active.length === 0 ? (
        <p className="rounded-3xl bg-surface p-4 text-lg">{t('volunteer.noTasks')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {active.map((v) => (
            <li key={v.task.id}>
              <TaskCard view={v} />
            </li>
          ))}
        </ul>
      )}

      {finished.length > 0 && (
        <section>
          <button
            type="button"
            onClick={() => setShowDone((s) => !s)}
            aria-expanded={showDone}
            className="min-h-touch w-full rounded-2xl bg-surface-2 px-4 text-left text-lg font-bold"
          >
            {t('volunteer.doneCount', { count: finished.length })}
          </button>
          {showDone && (
            <ul className="mt-3 flex flex-col gap-3">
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

function TaskCard({ view }: { view: TaskView }) {
  const { t, i18n } = useTranslation();
  const deviceId = useDeviceId();
  const { task, distanceM } = view;
  const mine = task.assigneeDeviceId === deviceId;
  const urgent = task.priority >= 8;

  async function change(state: 'taken' | 'done') {
    await setTaskState(task.id, state);
    toast(state === 'taken' ? 'volunteer.takenToast' : 'volunteer.doneToast');
  }

  return (
    <article
      className={cn(
        'flex flex-col gap-3 rounded-3xl border-2 bg-surface p-4',
        urgent && task.state !== 'done' ? 'border-danger' : 'border-line',
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        {urgent && (
          <span className="rounded-full bg-danger-strong px-3 py-0.5 font-black text-on-danger">
            {t('volunteer.urgent')}
          </span>
        )}
        <span className="rounded-full bg-surface-2 px-3 py-0.5 font-bold">
          {t(`taskState.${task.state}`)}
        </span>
        {distanceM !== null && (
          <span className="ml-auto flex items-center gap-1 font-bold">
            <MapPin aria-hidden size={18} />
            {formatDistance(distanceM, i18n.language)}
          </span>
        )}
      </div>
      <h2 className="text-lg font-bold leading-snug">{task.title}</h2>
      {task.state === 'open' && (
        <Button
          variant="primary"
          block
          icon={<Hand aria-hidden size={24} />}
          onClick={() => void change('taken')}
        >
          {t('volunteer.take')}
        </Button>
      )}
      {task.state === 'taken' &&
        (mine ? (
          <Button
            variant="ok"
            block
            icon={<CircleCheck aria-hidden size={24} />}
            onClick={() => void change('done')}
          >
            {t('volunteer.done')}
          </Button>
        ) : (
          <p className="font-bold text-muted">{t('volunteer.takenByOther')}</p>
        ))}
      {task.state === 'done' && (
        <p className="flex items-center gap-2 font-bold text-ok-fg">
          <Send aria-hidden size={20} />
          {t('volunteer.completed')}
        </p>
      )}
    </article>
  );
}
