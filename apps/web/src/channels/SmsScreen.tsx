import { MessageSquareText } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { useMyReports } from '@/api';
import { loadPoiResources } from '@/features/map/poi';
import { isSmsNumber, prepareSms, smsPlatform } from './sms';

const NUMBER_KEY = 'sosok.smsNumber';
/** HQ gateway number baked in at build time (`VITE_SMS_NUMBER`), editable here. */
const DEFAULT_NUMBER = (import.meta.env.VITE_SMS_NUMBER as string | undefined) ?? '';

/** OSM resource ids in `poi.geojson` order: the SOS1 resource dictionary. */
function usePoiIds(): string[] | undefined {
  const [ids, setIds] = useState<string[]>();
  useEffect(() => {
    let cancelled = false;
    loadPoiResources()
      .then((resources) => !cancelled && setIds(resources.map((r) => r.id)))
      .catch(() => !cancelled && setIds([]));
    return () => {
      cancelled = true;
    };
  }, []);
  return ids;
}

/**
 * "Send by SMS" (PLAN.md F5): the report as one SOS1 text for the HQ SMS
 * gateway. Works with cellular service only, no data needed.
 */
export function SmsScreen() {
  const { t } = useTranslation();
  const { reportId } = useParams();
  const mine = useMyReports();
  const poiIds = usePoiIds();
  const [number, setNumber] = useState(() => localStorage.getItem(NUMBER_KEY) ?? DEFAULT_NUMBER);
  const report = mine.find((m) => m.report.id === reportId)?.report;

  const sms = useMemo(() => {
    if (!report || !poiIds || !isSmsNumber(number)) return undefined;
    try {
      return prepareSms(report, number, smsPlatform(navigator.userAgent), poiIds);
    } catch {
      return undefined;
    }
  }, [report, poiIds, number]);

  function changeNumber(value: string) {
    const next = value.replace(/[\s-]/g, '');
    setNumber(next);
    if (isSmsNumber(next)) localStorage.setItem(NUMBER_KEY, next);
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      {!report ? (
        <p className="rounded-2xl bg-surface p-4 text-[15px]">{t('channels.smsMissing')}</p>
      ) : (
        <>
          <p className="text-[15px] text-muted">{t('channels.smsIntro')}</p>
          <label className="flex flex-col gap-1.5">
            <span className="px-1 text-[13px] font-medium tracking-wide text-muted uppercase">
              {t('channels.smsNumber')}
            </span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              value={number}
              placeholder="+48…"
              onChange={(e) => changeNumber(e.target.value)}
              className="min-h-touch rounded-xl bg-surface px-4 text-[17px] placeholder:text-muted"
            />
          </label>
          {sms ? (
            <>
              <div className="rounded-2xl bg-surface p-4 text-center">
                <p className="text-[28px] leading-tight font-bold">
                  {t('channels.smsWeight', { count: sms.bytes })}
                </p>
                <code className="mt-2 block text-xs break-all text-muted">{sms.message}</code>
              </div>
              <a
                href={sms.href}
                className="inline-flex min-h-touch-lg w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-[17px] font-semibold text-on-accent"
              >
                <MessageSquareText aria-hidden size={20} />
                {t('channels.sendSms')}
              </a>
              <p className="text-sm text-muted">{t('channels.smsAfter')}</p>
            </>
          ) : !isSmsNumber(number) ? (
            // Nothing failed yet: the number is still missing or incomplete.
            <p className="text-[15px] text-muted">{t('channels.smsNeedNumber')}</p>
          ) : (
            poiIds && <p className="text-[15px]">{t('channels.smsError')}</p>
          )}
        </>
      )}
    </div>
  );
}
