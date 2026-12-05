import { CircleCheck, Inbox, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useMyReports, useSyncStatus, type MyReport } from '@/api';
import { cn } from '@/ui/cn';
import { CATEGORY_ICONS } from '@/ui/icons';
import { formatAgo, useNow } from '@/ui/time';
import { NoNetworkPanel } from './NoNetworkPanel';
import { PROGRESS_STEPS, progressIndex } from './progress';

/** "My reports" (PLAN.md F3): queued → sent → verified → in progress → resolved. */
export function MyReportsScreen() {
  const { t } = useTranslation();
  const reports = useMyReports();
  const { online } = useSyncStatus();
  const [params, setParams] = useSearchParams();
  const [waiting, setWaiting] = useState(false);
  const freshId = params.get('nowe');
  const fresh = reports.find((r) => r.report.id === freshId);

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      {fresh && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-3xl border-2 border-ok bg-surface p-4 text-lg font-bold"
        >
          <CircleCheck aria-hidden size={32} className="shrink-0 text-ok-fg" />
          {fresh.progress === 'queued' ? t('myReports.savedQueued') : t('myReports.savedSent')}
        </div>
      )}
      {fresh && fresh.progress === 'queued' && !online && !waiting && (
        <NoNetworkPanel
          reportId={fresh.report.id}
          onWait={() => {
            setWaiting(true);
            setParams({}, { replace: true });
          }}
        />
      )}

      <h1 className="text-2xl font-black">{t('myReports.title')}</h1>
      {reports.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-3xl bg-surface p-6 text-center">
          <Inbox aria-hidden size={48} />
          <p className="text-lg">{t('myReports.empty')}</p>
          <Link
            to="/zglos"
            className="flex min-h-touch items-center gap-2 rounded-2xl bg-accent px-5 text-lg font-bold text-on-accent"
          >
            <Plus aria-hidden size={24} />
            {t('myReports.newReport')}
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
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
  const { report, progress } = item;
  const Icon = CATEGORY_ICONS[report.category];
  const current = progressIndex(progress);
  const sos = report.severity === 3;
  return (
    <article
      className={cn(
        'flex flex-col gap-3 rounded-3xl border-2 bg-surface p-4',
        highlight ? 'border-accent' : sos ? 'border-danger' : 'border-line',
      )}
    >
      <div className="flex items-center gap-3">
        <Icon aria-hidden size={32} className="shrink-0" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold leading-tight">{t(`category.${report.category}`)}</h2>
          <p className="text-base text-muted">{formatAgo(item.createdAt, now, i18n.language)}</p>
        </div>
        {sos && (
          <span className="rounded-full bg-danger-strong px-3 py-1 font-black text-on-danger">
            SOS
          </span>
        )}
      </div>
      {report.text && <p className="text-lg">{report.text}</p>}
      <div>
        <p className="mb-1 text-lg font-bold">
          {t(`progress.${progress}`)}{' '}
          <span className="font-normal text-muted">
            {t('progress.step', { n: current + 1, total: PROGRESS_STEPS.length })}
          </span>
        </p>
        <ol className="grid grid-cols-5 gap-1" aria-label={t('progress.label')}>
          {PROGRESS_STEPS.map((step, i) => (
            <li
              key={step}
              aria-current={i === current ? 'step' : undefined}
              title={t(`progress.${step}`)}
              className={cn('h-3 rounded-full', i <= current ? 'bg-ok' : 'bg-surface-2')}
            >
              <span className="sr-only">
                {t(`progress.${step}`)}
                {i <= current ? ` ✓` : ''}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </article>
  );
}
