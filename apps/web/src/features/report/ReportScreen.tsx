import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { submitReport } from '@/api';
import { locate } from '@/ui/geolocation';
import { CATEGORY_ICONS } from '@/ui/icons';
import { GRID_CATEGORIES, SOS_CATEGORIES, type SosCategory } from './categories';
import { bestEffortLocation } from './reportLocation';
import { SosButton } from './SosButton';
import { cn } from '@/ui/cn';

/**
 * Report screen (PLAN.md F3): tap a category, then "Send" — 2 taps.
 * GPS starts as soon as the screen opens, so the fix is usually ready by
 * the time the user confirms.
 */
export function ReportScreen() {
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
      navigate(`/moje?nowe=${report.id}`);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <section aria-labelledby="sos-title" className="flex flex-col gap-2">
        <h1 id="sos-title" className="text-2xl font-black">
          {t('report.sosTitle')}
        </h1>
        <div className="grid grid-cols-2 gap-3">
          {SOS_CATEGORIES.map((c) => (
            <SosButton key={c} category={c} onTrigger={(x) => void sendSos(x)} disabled={sending} />
          ))}
        </div>
        <p id="sos-hint" className="text-base font-bold text-muted">
          {sending ? t('report.sosSending') : t('report.sosHoldHint')}
        </p>
      </section>

      <section aria-labelledby="cat-title" className="flex flex-col gap-2">
        <h2 id="cat-title" className="text-2xl font-black">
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
                  onClick={() => navigate(`/zglos/${category}`)}
                  className="flex min-h-24 w-full flex-col items-center justify-center gap-1 rounded-3xl border-2 border-line bg-surface p-3 text-center text-lg font-bold active:scale-[0.97]"
                >
                  <Icon aria-hidden size={36} strokeWidth={2.25} />
                  <span className="leading-tight">{t(`category.${category}`)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
