import { CircleCheck, Inbox, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { hideMyReport, useMyReports, useSyncStatus, type MyReport } from '@/api';
import { cn } from '@/ui/cn';
import { CATEGORY_ICONS } from '@/ui/icons';
import { toast } from '@/ui/toast';
import { formatAgo, useNow } from '@/ui/time';
import { NoNetworkPanel } from './NoNetworkPanel';
import { PROGRESS_STEPS, progressIndex } from './progress';

const DOT: Record<MyReport['progress'], string> = {
  queued: 'bg-queue',
  sent: 'bg-accent',
  verified: 'bg-accent',
  in_progress: 'bg-ok',
  resolved: 'bg-ok',
};

/**
 * "My reports" (PLAN.md F3). Each report says in one sentence where it is
 * (waiting for internet → reached HQ → HQ confirmed → help on the way →
 * closed); the full step list opens on tap.
 */
export function MyReportsScreen({ basePath = '' }: { basePath?: string }) {
  const { t } = useTranslation();
  const reports = useMyReports().filter((report) => !report.hidden);
  const { online } = useSyncStatus();
  const [params, setParams] = useSearchParams();
  const [waiting, setWaiting] = useState(false);
  const freshId = params.get('nowe');
  const fresh = reports.find((r) => r.report.id === freshId);

  return (
    <div className="flex flex-col gap-4 p-4">
      {fresh && (
        <div role="status" className="flex items-center gap-3 rounded-2xl bg-surface p-4">
          <CircleCheck aria-hidden size={28} className="shrink-0 text-ok-fg" />
          <p className="text-[15px] font-medium">
            {fresh.progress === 'queued' ? t('myReports.savedQueued') : t('myReports.savedSent')}
          </p>
        </div>
      )}
      {fresh && fresh.progress === 'queued' && !online && !waiting && (
        <NoNetworkPanel
          basePath={basePath}
          reportId={fresh.report.id}
          onWait={() => {
            setWaiting(true);
            setParams({}, { replace: true });
          }}
        />
      )}

      {reports.length === 0 ? (
        <div className="mt-10 flex flex-col items-center gap-3 text-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-surface">
            <Inbox aria-hidden size={30} className="text-muted" />
          </span>
          <p className="text-[17px] font-semibold">{t('myReports.empty')}</p>
          <p className="max-w-xs text-[15px] text-muted">{t('myReports.emptyHint')}</p>
          <Link
            to={`${basePath}/zglos`}
            className="mt-2 flex min-h-touch items-center gap-2 rounded-xl bg-accent px-5 font-semibold text-on-accent"
          >
            <Plus aria-hidden size={20} />
            {t('myReports.newReport')}
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">
          {reports.map((r) => (
            <li key={r.report.id}>
              <ReportItem item={r} highlight={r.report.id === freshId} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReportItem({ item, highlight }: { item: MyReport; highlight: boolean }) {
  const { t, i18n } = useTranslation();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const { report, progress } = item;
  const Icon = CATEGORY_ICONS[report.category];
  const current = progressIndex(progress);
  const sos = report.severity === 3;
  return (
    <article className={cn('relative', highlight && 'bg-surface-2')}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-start gap-3 py-3 pr-14 pl-4 text-left"
      >
        <span
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-full',
            sos ? 'bg-danger-strong text-on-danger' : 'bg-surface-2',
          )}
        >
          <Icon aria-hidden size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
              {t(`category.${report.category}`)}
            </span>
            <span className="shrink-0 text-xs text-muted">
              {formatAgo(item.statusAt, now, i18n.language)}
            </span>
          </span>
          <span className="mt-0.5 flex items-center gap-2 text-sm">
            <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[progress])} />
            {t(`progress.sentence.${progress}`)}
          </span>
          {report.text && <span className="mt-1 block text-sm text-muted">{report.text}</span>}
        </span>
      </button>
      <button
        type="button"
        onClick={() =>
          void hideMyReport(report.id).catch(() => toast('common.saveFailed', 'warning'))
        }
        aria-label={t('myReports.hide', { category: t(`category.${report.category}`) })}
        className="absolute top-2 right-2 flex size-10 items-center justify-center rounded-full text-muted hover:bg-surface-2"
      >
        <X aria-hidden size={18} />
      </button>
      {open && (
        <ol aria-label={t('progress.label')} className="flex flex-col gap-1 px-4 pb-3 pl-[4.25rem]">
          {PROGRESS_STEPS.map((step, i) => (
            <li
              key={step}
              aria-current={i === current ? 'step' : undefined}
              className={cn(
                'flex items-center gap-2 text-sm',
                i <= current ? 'text-fg' : 'text-muted',
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'size-2.5 rounded-full',
                  i <= current ? DOT[PROGRESS_STEPS[Math.min(i, current)]!] : 'bg-surface-2',
                )}
              />
              {t(`progress.${step}`)}
              {i <= current && <span className="sr-only">✓</span>}
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}
