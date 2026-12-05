import { Camera, ChevronLeft, Crosshair, Loader, Send, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams } from 'react-router';
import { submitReport } from '@/api';
import { MapView } from '@/features/map/MapView';
import type { LatLon } from '@/features/map/nearest';
import { Button } from '@/ui/Button';
import { cn } from '@/ui/cn';
import { locate, useGeo } from '@/ui/geolocation';
import { CATEGORY_ICONS } from '@/ui/icons';
import { useSettings } from '@/ui/settings';
import { toast } from '@/ui/toast';
import { defaultSeverity, isGridCategory, MAX_TEXT } from './categories';
import { makeThumbnail } from './photo';

/** Step 2 of the report: confirm location (tap the map to adjust) and send. */
export function ReportConfirm() {
  const { category } = useParams();
  if (!isGridCategory(category)) return <Navigate to="/zglos" replace />;
  return <ReportConfirmForm category={category} />;
}

function ReportConfirmForm({ category }: { category: Parameters<typeof defaultSeverity>[0] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lowData = useSettings((s) => s.lowData);
  const geoStatus = useGeo((s) => s.status);
  const position = useGeo((s) => s.position);
  const [manual, setManual] = useState<LatLon | null>(null);
  const [lifeThreat, setLifeThreat] = useState(defaultSeverity(category) === 3);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const Icon = CATEGORY_ICONS[category];

  useEffect(() => {
    void locate();
  }, []);

  const location = manual ?? position;
  const accuracy = manual ? undefined : position?.accuracyM;

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoBusy(true);
    try {
      setPhoto(await makeThumbnail(file));
    } catch {
      toast('report.photoFailed', 'warning');
    } finally {
      setPhotoBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function send() {
    if (!location) return;
    setSending(true);
    try {
      const severity = lifeThreat ? 3 : Math.min(defaultSeverity(category), 2);
      const report = await submitReport({
        category,
        severity: severity as 1 | 2 | 3,
        lat: location.lat,
        lon: location.lon,
        accuracyM: accuracy,
        text: text.trim() || undefined,
        photoThumb: !lowData && photo ? photo : undefined,
      });
      navigate(`/moje?nowe=${report.id}`, { replace: true });
    } finally {
      setSending(false);
    }
  }

  let locationText: string;
  if (manual) locationText = t('report.locationManual');
  else if (position) locationText = t('report.locationGps', { m: position.accuracyM ?? '?' });
  else if (geoStatus === 'locating') locationText = t('report.locationSearching');
  else locationText = t('report.locationTapMap');

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 p-4 pb-8">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate('/zglos')}
          className="flex size-touch shrink-0 items-center justify-center rounded-full bg-surface-2"
          aria-label={t('common.back')}
        >
          <ChevronLeft aria-hidden size={30} />
        </button>
        <Icon aria-hidden size={36} className="shrink-0" />
        <h1 className="text-2xl font-black leading-tight">{t(`category.${category}`)}</h1>
      </div>

      <section aria-labelledby="loc-title" className="flex flex-col gap-2">
        <h2 id="loc-title" className="text-xl font-bold">
          {t('report.whereTitle')}
        </h2>
        <div className="relative h-64 overflow-hidden rounded-3xl border-2 border-line">
          <MapView
            pick={{ value: location ?? null, onChange: setManual }}
            userLocation={position}
            initialZoom={16}
            ariaLabel={t('report.mapAria')}
          />
        </div>
        <p className="flex items-center gap-2 text-lg" role="status">
          {geoStatus === 'locating' && !location ? (
            <Loader aria-hidden size={20} className="shrink-0 animate-spin" />
          ) : (
            <Crosshair aria-hidden size={20} className="shrink-0" />
          )}
          {locationText}
        </p>
        {manual && position && (
          <Button onClick={() => setManual(null)} icon={<Crosshair aria-hidden size={22} />}>
            {t('report.useGps')}
          </Button>
        )}
      </section>

      <label
        className={cn(
          'flex min-h-touch items-center gap-3 rounded-2xl border-2 p-3 text-lg font-bold',
          lifeThreat ? 'border-danger bg-surface-2' : 'border-line bg-surface',
        )}
      >
        <input
          type="checkbox"
          checked={lifeThreat}
          onChange={(e) => setLifeThreat(e.target.checked)}
          className="size-7 accent-[var(--sos-danger)]"
        />
        <TriangleAlert aria-hidden size={24} className="shrink-0" />
        {t('report.lifeThreat')}
      </label>

      <details className="rounded-2xl border-2 border-line bg-surface p-3">
        <summary className="min-h-11 cursor-pointer text-lg font-bold">
          {t('report.addDetails')}
        </summary>
        <div className="mt-2 flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-bold">{t('report.textLabel')}</span>
            <textarea
              value={text}
              maxLength={MAX_TEXT}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              className="rounded-xl border-2 border-line bg-bg p-2 text-lg text-fg"
              placeholder={t('report.textPlaceholder')}
            />
            <span className="self-end text-base text-muted" aria-live="polite">
              {text.length}/{MAX_TEXT}
            </span>
          </label>
          {lowData ? (
            <p className="text-base text-muted">{t('report.photoLowData')}</p>
          ) : photo ? (
            <div className="flex items-center gap-3">
              <img src={photo} alt={t('report.photoAlt')} className="h-24 rounded-xl" />
              <Button onClick={() => setPhoto(null)} icon={<Trash2 aria-hidden size={22} />}>
                {t('report.photoRemove')}
              </Button>
            </div>
          ) : (
            <>
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                id="report-photo"
                onChange={(e) => void onPhoto(e.target.files?.[0])}
              />
              <label
                htmlFor="report-photo"
                className="flex min-h-touch cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-line bg-surface-2 font-bold"
              >
                {photoBusy ? (
                  <Loader aria-hidden size={22} className="animate-spin" />
                ) : (
                  <Camera aria-hidden size={22} />
                )}
                {t('report.photoAdd')}
              </label>
            </>
          )}
        </div>
      </details>

      <Button
        variant="primary"
        size="lg"
        block
        disabled={!location || sending}
        onClick={() => void send()}
        icon={<Send aria-hidden size={26} />}
      >
        {location ? t('report.send') : t('report.needLocation')}
      </Button>
    </div>
  );
}
