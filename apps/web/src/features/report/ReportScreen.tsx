import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { submitReport } from '@/api';
import { cn } from '@/ui/cn';
import { locate } from '@/ui/geolocation';
import { CATEGORY_ICONS } from '@/ui/icons';
import { toast } from '@/ui/toast';
import { GRID_CATEGORIES, NEED_CATEGORIES, SOS_CATEGORIES, type SosCategory } from './categories';
import { bestEffortLocation } from './reportLocation';
import { SosButton } from './SosButton';

/**
 * Report screen (PLAN.md F3): tap a category, then "Send" — 2 taps.
 * GPS starts as soon as the screen opens, so the fix is usually ready by
 * the time the user confirms.
 */
export function ReportScreen({ basePath = '' }: { basePath?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [sending, setSending] = useState(false);

  useEffect(() => {
    void locate();
  }, []);

  async function sendSos(category: SosCategory) {
    setSending(true);
    try {
      const loc = await bestEffortLocation();
      const report = await submitReport({
        category,
        severity: 3,
        lat: loc.lat,
        lon: loc.lon,
        accuracyM: loc.accuracyM,
      });
      navigate(`${basePath}/moje?nowe=${report.id}`);
    } catch (err) {
      console.error(err);
      toast('common.saveFailed', 'warning');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 p-4">
      <section aria-labelledby="sos-title" className="flex flex-col gap-2">
        <h2 id="sos-title" className="text-[17px] font-semibold">
          {t('report.sosTitle')}
        </h2>
        <div className="grid grid-cols-2 gap-3">
          {SOS_CATEGORIES.map((c) => (
            <SosButton key={c} category={c} onTrigger={(x) => void sendSos(x)} disabled={sending} />
          ))}
        </div>
        <p id="sos-hint" className="text-sm text-muted">
          {sending ? t('report.sosSending') : t('report.sosHoldHint')}
        </p>
      </section>

      <section aria-labelledby="needs-title" className="flex flex-col gap-2">
        <h2 id="needs-title" className="text-[17px] font-semibold">
          {t('report.needsTitle')}
        </h2>
        <div className="grid grid-cols-2 gap-3">
          {NEED_CATEGORIES.map((category) => {
            const Icon = CATEGORY_ICONS[category];
            return (
              <button
                key={category}
                type="button"
                onClick={() => navigate(`${basePath}/zglos/${category}`)}
                className="flex min-h-touch items-center gap-2 rounded-xl bg-surface px-3 py-2 text-left font-semibold text-accent-fg"
              >
                <Icon aria-hidden size={20} className="shrink-0" />
                {t(`category.${category}`)}
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="cat-title" className="flex flex-col gap-2">
        <h2 id="cat-title" className="text-[17px] font-semibold">
          {t('report.whatHappened')}
        </h2>
        <ul className="grid grid-cols-2 gap-3">
          {GRID_CATEGORIES.map(({ category }, i) => {
            const Icon = CATEGORY_ICONS[category];
            const last = i === GRID_CATEGORIES.length - 1 && GRID_CATEGORIES.length % 2 === 1;
            return (
              <li key={category} className={cn(last && 'col-span-2')}>
                <button
                  type="button"
                  onClick={() => navigate(`${basePath}/zglos/${category}`)}
                  className="flex min-h-[5.5rem] w-full flex-col items-start justify-between gap-2 rounded-2xl bg-surface p-3 text-left active:bg-surface-2"
                >
                  <span className="flex size-9 items-center justify-center rounded-full bg-surface-2">
                    <Icon aria-hidden size={20} strokeWidth={2} />
                  </span>
                  <span className="text-[15px] leading-tight font-semibold">
                    {t(`category.${category}`)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
