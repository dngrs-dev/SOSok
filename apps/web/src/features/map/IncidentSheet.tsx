import { Clock, HandHelping, Users } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { submitReport, voteIncident } from '@/api';
import { Button } from '@/ui/Button';
import { cn } from '@/ui/cn';
import { CATEGORY_ICONS } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';
import { formatAgo } from '@/ui/time';
import { toast } from '@/ui/toast';
import { formatDistance } from './nearest';
import type { ProblemPoint } from './problems';

const STATE_STYLE: Record<ProblemPoint['state'], string> = {
  unverified: 'bg-unknown',
  probable: 'bg-queue',
  confirmed: 'bg-empty',
  resolved: 'bg-ok',
};

/**
 * A reported problem on the public map: what, how many people reported it,
 * whether HQ confirmed it and whether help is on the way. Never who reported
 * it. "Me too" adds this person's own report; volunteers can also vote.
 */
export function IncidentSheet({
  point,
  now,
  distanceM,
  onSite,
  onClose,
}: {
  point: ProblemPoint;
  now: number;
  distanceM?: number;
  onSite?: boolean;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const Icon = CATEGORY_ICONS[point.category];
  const title = point.sos ? t('problems.sosLabel') : t(`category.${point.category}`);

  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast(done);
    } catch (err) {
      console.error(err);
      toast('common.saveFailed', 'warning');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      floating={false}
      onClose={onClose}
      title={
        <span className="flex items-center gap-3">
          <span
            className={cn(
              'flex size-10 shrink-0 items-center justify-center rounded-full text-black',
              STATE_STYLE[point.state],
            )}
          >
            <Icon aria-hidden size={20} />
          </span>
          <span className="min-w-0">
            <span className="block truncate">{title}</span>
            {distanceM !== undefined && (
              <span className="block text-sm font-normal text-muted">
                {formatDistance(distanceM, i18n.language)}
              </span>
            )}
          </span>
        </span>
      }
    >
      <div className="flex flex-col gap-3">
        <span
          className={cn(
            'w-fit rounded-full px-3 py-1 text-[15px] font-semibold text-black',
            STATE_STYLE[point.state],
          )}
        >
          {t(`problems.state.${point.state}`)}
        </span>
        <p className="flex items-center gap-2 text-[15px] text-muted">
          <Users aria-hidden size={16} className="shrink-0" />
          {t('problems.reports', { count: point.reports })}
        </p>
        <p className="flex items-center gap-2 text-[15px] text-muted">
          <Clock aria-hidden size={16} className="shrink-0" />
          {t('problems.last', { ago: formatAgo(point.lastSeen, now, i18n.language) })}
        </p>
        {point.helpOnTheWay && (
          <p className="flex items-center gap-2 text-[15px] font-medium text-ok-fg">
            <HandHelping aria-hidden size={18} className="shrink-0" />
            {t('problems.helpOnTheWay')}
          </p>
        )}
        {point.state !== 'resolved' && (
          <Button
            variant="primary"
            block
            disabled={busy}
            onClick={() =>
              void act(
                () =>
                  submitReport({
                    category: point.category,
                    severity: point.sos ? 3 : 1,
                    lat: point.lat,
                    lon: point.lon,
                  }),
                'problems.meTooDone',
              )
            }
          >
            {t('problems.meToo')}
          </Button>
        )}
        {onSite && point.incidentId && point.state !== 'resolved' && (
          <div className="grid grid-cols-2 gap-2">
            <Button
              disabled={busy}
              className="text-sm"
              onClick={() =>
                void act(() => voteIncident(point.incidentId!, 'outdated'), 'volunteer.voteToast')
              }
            >
              {t('volunteer.voteOutdated')}
            </Button>
            <Button
              disabled={busy}
              className="text-sm"
              onClick={() =>
                void act(
                  () => voteIncident(point.incidentId!, 'false_alarm'),
                  'volunteer.voteToast',
                )
              }
            >
              {t('volunteer.voteFalse')}
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
