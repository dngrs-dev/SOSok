import { Camera, Crosshair, Loader, Send, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams } from 'react-router';
import { submitReport } from '@/api';
import { AddressSearch } from '@/features/map/AddressSearch';
import { MapView, type MapFocus } from '@/features/map/MapView';
import { distanceMeters, type LatLon } from '@/features/map/nearest';
import { placeLabel, zoomFor, type Place } from '@/features/map/places';
import { Button } from '@/ui/Button';
import { locate, useGeo } from '@/ui/geolocation';
import { CATEGORY_ICONS } from '@/ui/icons';
import { ListGroup, SwitchRow } from '@/ui/List';
import { useSettings } from '@/ui/settings';
import { toast } from '@/ui/toast';
import { defaultSeverity, isGridCategory, isNeedCategory, MAX_TEXT } from './categories';
import { makeThumbnail } from './photo';

/** Rounds a coordinate to 4 decimals (about 10 m). */
const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

/** Step 2 of the report: confirm location (tap the map to adjust) and send. */
export function ReportConfirm({ basePath = '' }: { basePath?: string }) {
  const { category } = useParams();
  if (!isGridCategory(category) && !isNeedCategory(category)) {
    return <Navigate to={`${basePath}/zglos`} replace />;
  }
  return <ReportConfirmForm key={category} category={category} basePath={basePath} />;
}

function ReportConfirmForm({
  category,
  basePath,
}: {
  category: Parameters<typeof defaultSeverity>[0];
  basePath: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const saver = useSettings((s) => s.batterySaver);
  const geoStatus = useGeo((s) => s.status);
  const position = useGeo((s) => s.position);
  const [manual, setManual] = useState<LatLon | null>(null);
  // The address typed instead of tapping the map (cleared by a tap).
  const [chosen, setChosen] = useState<Place | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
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
        // The author marked the event elsewhere: keep where they stood (~10 m),
        // so HQ can weigh a report made from far away (PLAN.md F6).
        ...(manual && position && distanceMeters(manual, position) > 30
          ? { authorLat: round4(position.lat), authorLon: round4(position.lon) }
          : {}),
        text: text.trim() || undefined,
        photoThumb: !saver && photo ? photo : undefined,
      });
      navigate(`${basePath}/moje?nowe=${report.id}`, { replace: true });
    } catch (err) {
      console.error(err);
      toast('common.saveFailed', 'warning');
    } finally {
      setSending(false);
    }
  }

  let locationText: string;
  if (manual && chosen) locationText = t('search.chosen', { place: placeLabel(chosen) });
  else if (manual) locationText = t('report.locationManual');
  else if (position) locationText = t('report.locationGps', { m: position.accuracyM ?? '?' });
  else if (geoStatus === 'locating') locationText = t('report.locationSearching');
  else locationText = t('report.locationTapMap');

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex flex-1 flex-col gap-5 p-4">
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-surface">
            <Icon aria-hidden size={22} />
          </span>
          <h2 className="text-xl leading-tight font-semibold">{t(`category.${category}`)}</h2>
        </div>

        <section aria-labelledby="loc-title" className="flex flex-col gap-2">
          <h3 id="loc-title" className="text-[15px] font-semibold">
            {t('report.whereTitle')}
          </h3>
          <AddressSearch
            variant="inline"
            placeholder={t('search.report')}
            origin={position}
            onPick={(place) => {
              setManual({ lat: place.lat, lon: place.lon });
              setChosen(place);
              setFocus({
                lat: place.lat,
                lon: place.lon,
                zoom: zoomFor(place.kind),
                key: Date.now(),
              });
            }}
          />
          <div className="relative h-56 overflow-hidden rounded-2xl">
            <MapView
              pick={{
                value: location ?? null,
                onChange: (p) => {
                  setManual(p);
                  setChosen(null);
                },
              }}
              focus={focus}
              userLocation={position}
              initialZoom={16}
              ariaLabel={t('report.mapAria')}
            />
          </div>
          <p className="flex items-center gap-2 text-sm text-muted" role="status">
            {geoStatus === 'locating' && !location ? (
              <Loader aria-hidden size={16} className="shrink-0 animate-spin" />
            ) : (
              <Crosshair aria-hidden size={16} className="shrink-0" />
            )}
            {locationText}
          </p>
          {manual && position && (
            <Button
              variant="ghost"
              onClick={() => {
                setManual(null);
                setChosen(null);
              }}
              icon={<Crosshair aria-hidden size={18} />}
              className="self-start px-0"
            >
              {t('report.useGps')}
            </Button>
          )}
        </section>

        <ListGroup>
          <SwitchRow
            icon={<TriangleAlert aria-hidden size={18} />}
            tone="danger"
            title={t('report.lifeThreat')}
            subtitle={t('report.lifeThreatHint')}
            checked={lifeThreat}
            onChange={setLifeThreat}
          />
        </ListGroup>

        <details
          open={isNeedCategory(category) || undefined}
          className="group rounded-2xl bg-surface"
        >
          <summary className="flex min-h-touch cursor-pointer list-none items-center px-4 text-base text-accent-fg">
            {t('report.addDetails')}
          </summary>
          <div className="flex flex-col gap-3 px-4 pb-4">
            <label className="flex flex-col gap-1">
              <span className="text-sm text-muted">{t('report.textLabel')}</span>
              <textarea
                value={text}
                maxLength={MAX_TEXT}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                className="rounded-xl bg-surface-2 p-3 text-base text-fg placeholder:text-muted"
                placeholder={t('report.textPlaceholder')}
              />
              <span className="self-end text-xs text-muted" aria-live="polite">
                {text.length}/{MAX_TEXT}
              </span>
            </label>
            {saver ? (
              <p className="text-sm text-muted">{t('report.photoSaver')}</p>
            ) : photo ? (
              <div className="flex items-center gap-3">
                <img src={photo} alt={t('report.photoAlt')} className="h-20 rounded-xl" />
                <Button
                  variant="ghost"
                  onClick={() => setPhoto(null)}
                  icon={<Trash2 aria-hidden size={18} />}
                >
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
                  className="flex min-h-touch cursor-pointer items-center justify-center gap-2 rounded-xl bg-surface-2 font-medium"
                >
                  {photoBusy ? (
                    <Loader aria-hidden size={18} className="animate-spin" />
                  ) : (
                    <Camera aria-hidden size={18} />
                  )}
                  {t('report.photoAdd')}
                </label>
              </>
            )}
          </div>
        </details>
      </div>

      <div className="sticky bottom-0 bg-bg/95 p-4 backdrop-blur">
        <Button
          variant="primary"
          size="lg"
          block
          disabled={!location || sending}
          onClick={() => void send()}
          icon={<Send aria-hidden size={20} />}
        >
          {location ? t('report.send') : t('report.needLocation')}
        </Button>
      </div>
    </div>
  );
}
