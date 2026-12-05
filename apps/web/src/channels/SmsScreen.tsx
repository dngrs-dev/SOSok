import { ChevronLeft, MessageSquareText } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { useMyReports } from '@/api';
import { loadPoiResources } from '@/features/map/poi';
import { Button } from '@/ui/Button';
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
  const navigate = useNavigate();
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
    <div className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-black">{t('channel.smsTitle')}</h1>
      {!report ? (
        <p className="rounded-3xl bg-surface p-4 text-lg">{t('channels.smsMissing')}</p>
      ) : (
        <>
          <p className="text-lg">{t('channels.smsIntro')}</p>
          <label className="flex flex-col gap-1 text-lg font-bold">
            {t('channels.smsNumber')}
            <input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              value={number}
              placeholder="+48…"
              onChange={(e) => changeNumber(e.target.value)}
              className="min-h-touch rounded-2xl border-2 border-line bg-surface px-4 text-xl font-normal"
            />
          </label>
          {sms ? (
            <>
              <p className="text-3xl font-black">{t('channels.smsWeight', { count: sms.bytes })}</p>
              <code className="block rounded-2xl bg-surface p-3 text-base break-all">
                {sms.message}
              </code>
              <a
                href={sms.href}
                className="inline-flex min-h-touch w-full items-center justify-center gap-2 rounded-2xl border-2 border-accent bg-accent px-4 py-4 text-xl font-bold text-on-accent"
              >
                <MessageSquareText aria-hidden size={28} />
                {t('channels.sendSms')}
              </a>
              <p className="text-base text-muted">{t('channels.smsAfter')}</p>
            </>
          ) : (
            poiIds && <p className="text-lg">{t('channels.smsError')}</p>
          )}
        </>
      )}
      <Button
        variant="ghost"
        block
        icon={<ChevronLeft aria-hidden size={24} />}
        onClick={() => navigate(-1)}
      >
        {t('common.back')}
      </Button>
    </div>
  );
}
