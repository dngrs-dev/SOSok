/** Sending a volunteer and following the task, shared by the incident and resource panels. */
import { Truck } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { GeoPoint, Task } from '@sosok/shared';
import { formatDistance } from '@/features/map/nearest';
import { Button } from '@/ui/Button';
import { cn } from '@/ui/cn';
import { toast } from '@/ui/toast';
import { StaffAuthError } from './actions';
import { rankVolunteers, type Volunteer, volunteerName } from './model';

/** Runs a staff action with a busy flag and a toast for the outcome. */
export function useAction() {
  const [busy, setBusy] = useState<string>();
  async function run(name: string, action: () => Promise<unknown>, done?: string) {
    setBusy(name);
    try {
      await action();
      if (done) toast(done);
      return true;
    } catch (error) {
      toast(error instanceof StaffAuthError ? 'staff.unauthorized' : 'staff.error', 'warning');
      return false;
    } finally {
      setBusy(undefined);
    }
  }
  return { busy, run };
}

export function DispatchForm({
  place,
  defaultTitle,
  hint,
  volunteers,
  busy,
  onSend,
}: {
  /** Where the volunteer has to go: volunteers are ranked by distance to it. */
  place: GeoPoint;
  defaultTitle: string;
  /** What the form is for; the incident hint when left out. */
  hint?: string;
  volunteers: readonly Volunteer[];
  busy: boolean;
  onSend(deviceId: string | undefined, title: string): Promise<boolean>;
}) {
  const { t, i18n } = useTranslation();
  // Nearest first (PLAN.md F8): phones share a position rounded to ~100 m.
  const { lat, lon } = place;
  const ranked = useMemo(() => rankVolunteers(volunteers, { lat, lon }), [volunteers, lat, lon]);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const deviceId = String(fields.get('volunteer') ?? '') || undefined;
        const title = String(fields.get('title') ?? '').trim();
        void onSend(deviceId, title || defaultTitle);
      }}
    >
      <p className="text-[17px]">{hint ?? t('staff.next.dispatchHint')}</p>
      <label className="flex flex-col gap-1">
        <span className="font-medium">
          {t('staff.next.who')}{' '}
          <span className="font-normal text-muted">
            ({t('staff.next.onDuty', { count: volunteers.length })})
          </span>
        </span>
        <select name="volunteer" defaultValue="" className="staff-input">
          <option value="">{t('staff.next.anyone')}</option>
          {ranked.map((volunteer) => (
            <option key={volunteer.deviceId} value={volunteer.deviceId}>
              {`${volunteer.name} · ${
                volunteer.distanceM === undefined
                  ? t('staff.next.noLocation')
                  : formatDistance(volunteer.distanceM, i18n.language)
              }`}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-medium">{t('staff.next.what')}</span>
        <input name="title" className="staff-input" defaultValue={defaultTitle} />
      </label>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        icon={<Truck aria-hidden size={20} />}
        disabled={busy}
      >
        {t('staff.next.send')}
      </Button>
    </form>
  );
}

const TASK_STEPS = ['open', 'taken', 'done'] as const;

export function TaskProgress({
  task,
  volunteers,
  busy,
  onCancel,
}: {
  task: Task;
  volunteers: readonly Volunteer[];
  busy: boolean;
  onCancel(): void;
}) {
  const { t } = useTranslation();
  const who = task.assigneeDeviceId
    ? (volunteers.find((v) => v.deviceId === task.assigneeDeviceId)?.name ??
      volunteerName(task.assigneeDeviceId, t('staff.volunteer')))
    : t('staff.next.anyone');
  const reached = task.state === 'cancelled' ? -1 : TASK_STEPS.indexOf(task.state);
  return (
    <li className="rounded-xl bg-surface-2 p-3">
      <p className="font-semibold">{task.title}</p>
      <p className="text-sm text-muted">{who}</p>
      {task.state === 'cancelled' ? (
        <p className="mt-1 text-sm">{t('staff.steps.cancelled')}</p>
      ) : (
        <ol className="mt-2 flex items-center gap-1 text-sm" aria-label={t('staff.tasks')}>
          {TASK_STEPS.map((state, index) => (
            <li
              key={state}
              aria-current={index === reached ? 'step' : undefined}
              className={cn(
                'flex-1 rounded-lg px-2 py-1 text-center font-semibold',
                index <= reached ? 'bg-accent text-on-accent' : 'bg-surface text-muted',
              )}
            >
              {t(`staff.steps.${state}`)}
            </li>
          ))}
        </ol>
      )}
      {task.state !== 'done' && task.state !== 'cancelled' && (
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="mt-2 min-h-touch text-sm font-semibold text-danger"
        >
          {t('staff.next.cancelTask')}
        </button>
      )}
    </li>
  );
}
