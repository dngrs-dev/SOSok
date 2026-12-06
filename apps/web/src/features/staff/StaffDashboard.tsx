/**
 * HQ dashboard UI (M3). One job per column: the queue says what needs
 * attention, the map says where, the incident panel says what to do next.
 * Scores are explained in plain sentences; the raw numbers stay one click
 * away under "Score details".
 */
import {
  Ban,
  Check,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleDot,
  Flame,
  Info,
  List,
  Map as MapIcon,
  Megaphone,
  Radio,
  ShieldCheck,
  Truck,
  TriangleAlert,
  Volume2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { StyleSpecification } from 'maplibre-gl';
import {
  type Broadcast,
  ETER_MAX_TEXT_BYTES,
  type Incident,
  type IncidentReview,
  RESOURCE_TYPES,
  type Report,
  type ResourceType,
  type Resource,
  type ScoreBreakdown,
  type Task,
  type VerificationResult,
  reportTime,
} from '@sosok/shared';
import type { BroadcastRow } from '@/data';
import { broadcastMessage } from '@/features/broadcast/broadcast';
import { formatDistance } from '@/features/map/nearest';
import { AddressSearch } from '@/features/map/AddressSearch';
import { placeLabel, zoomFor, type Place } from '@/features/map/places';
import { Button } from '@/ui/Button';
import { cn } from '@/ui/cn';
import { CATEGORY_ICONS, RESOURCE_ICONS } from '@/ui/icons';
import { Segmented } from '@/ui/List';
import { formatAgo } from '@/ui/time';
import { toast } from '@/ui/toast';
import { StaffAuthError } from './actions';
import {
  credibilityLevel,
  deviceCount,
  displayStatus,
  type DisplayStatus,
  explainScore,
  groupQueue,
  isSos,
  matchesFilter,
  nextStep,
  queueCounts,
  type QueueFilter,
  queueGroup,
  rankVolunteers,
  shortDeviceId,
  type Volunteer,
  volunteerName,
} from './model';
import { INCIDENT_COLORS, StaffMap } from './StaffMap';
import './staff.css';

export interface StaffDashboardProps {
  verification: VerificationResult;
  reports: readonly Report[];
  resources: readonly Resource[];
  tasks: readonly Task[];
  volunteers: readonly Volunteer[];
  broadcasts: readonly BroadcastRow[];
  /** Server reachable and when this laptop last synced. */
  online: boolean;
  lastSyncAt?: number;
  now: number;
  mapStyle?: StyleSpecification;
  /** Incidents were computed on this computer (no server result yet). */
  local?: boolean;
  /** The server needs a staff key and this laptop does not have a working one. */
  keyMissing?: boolean;
  onSaveToken(token: string): Promise<void>;
  onReview(incident: Incident, status: IncidentReview): Promise<void>;
  /** `deviceId` undefined: any volunteer may take the task. */
  onAssign(incident: Incident, deviceId: string | undefined, title: string): Promise<void>;
  onCancelTask(task: Task): Promise<void>;
  onBroadcast(kind: Broadcast['kind'], message: string): Promise<number | undefined>;
  /** "Eter": play an announcement as sound. */
  onPlaySound(seq: number): Promise<void>;
}

type Pane = 'queue' | 'map' | 'detail';

const STATUS_ICONS: Record<DisplayStatus, LucideIcon> = {
  unverified: CircleHelp,
  probable: CircleDot,
  confirmed: CircleAlert,
  in_progress: Truck,
  resolved: CircleCheck,
  false_alarm: Ban,
};

function StatusPill({ status, large }: { status: DisplayStatus; large?: boolean }) {
  const { t } = useTranslation();
  const Icon = STATUS_ICONS[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full font-semibold whitespace-nowrap text-black',
        large ? 'px-3 py-1 text-[15px]' : 'px-2 py-0.5 text-sm',
      )}
      style={{ background: INCIDENT_COLORS[status] }}
    >
      <Icon aria-hidden size={large ? 18 : 15} strokeWidth={2.5} />
      {status === 'in_progress' ? t('staff.map.inProgress') : t(`staff.status.${status}`)}
    </span>
  );
}

function useAction() {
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

export function StaffDashboard(props: StaffDashboardProps) {
  const { t, i18n } = useTranslation();
  const { verification, reports, resources, tasks, volunteers, now } = props;
  const locale = i18n.language.startsWith('en') ? 'en-GB' : 'pl-PL';
  const [selectedId, setSelectedId] = useState<string>();
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [pane, setPane] = useState<Pane>('queue');
  const [focus, setFocus] = useState<{ lat: number; lon: number; zoom?: number }>();
  const [searched, setSearched] = useState<Place | null>(null);
  const [heatmap, setHeatmap] = useState(true);
  const [layers, setLayers] = useState<readonly ResourceType[]>([
    'water',
    'shelter',
    'power',
    'hospital',
  ]);
  const [showClosed, setShowClosed] = useState(false);
  const broadcastDialog = useRef<HTMLDialogElement>(null);

  const incidents = verification.incidents;
  const reportsById = useMemo(() => new Map(reports.map((r) => [r.id, r])), [reports]);
  const tasksByIncident = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of tasks) {
      if (!task.incidentId) continue;
      map.set(task.incidentId, [...(map.get(task.incidentId) ?? []), task]);
    }
    return map;
  }, [tasks]);
  const statusOf = (incident: Incident) =>
    displayStatus(incident, tasksByIncident.get(incident.id));
  const counts = queueCounts(incidents, statusOf);
  const filtered = incidents.filter((i) => matchesFilter(queueGroup(i, statusOf(i)), filter));
  const groups = groupQueue(filtered, statusOf);
  const selected =
    incidents.find((i) => i.id === selectedId) ?? groups[0]?.incidents[0] ?? incidents[0];

  const water = resources.filter((r) => r.type === 'water' && r.status !== 'unknown');
  const waterOk = water.filter((r) => r.status === 'ok').length;
  const sheltered = resources
    .filter((r) => r.type === 'shelter')
    .reduce((sum, r) => sum + (r.occupancy ?? 0), 0);

  function pick(incident: Incident) {
    setSelectedId(incident.id);
    setFocus({ lat: incident.lat, lon: incident.lon });
    setPane('detail');
  }

  const filters: { value: QueueFilter; count?: number; tone?: 'sos' }[] = [
    { value: 'all', count: incidents.length },
    { value: 'sos', count: counts.sos, tone: 'sos' },
    { value: 'review', count: counts.review },
    { value: 'help', count: counts.help },
    { value: 'closed', count: counts.closed },
  ];

  return (
    <div className="staff-shell bg-bg text-fg" data-pane={pane} lang={i18n.language}>
      <header className="staff-top border-b border-line bg-surface">
        <div className="flex min-w-0 items-center gap-3">
          <img src="/favicon.svg" alt="" width={34} height={34} />
          <div className="min-w-0">
            <h1 className="text-xl leading-tight font-bold">{t('staff.title')}</h1>
            <p className="text-sm text-muted">{t('staff.subtitle')}</p>
          </div>
        </div>
        <p className="staff-summary" title={t('staff.summaryHint')}>
          <span>{t('staff.reportsCount', { count: reports.length })}</span>
          <span aria-hidden className="text-muted">
            →
          </span>
          <strong>
            {t('staff.incidentsCount', {
              count: incidents.filter((i) => i.reportIds.length).length,
            })}
          </strong>
        </p>
        <div className="staff-resources text-sm">
          {water.length > 0 && (
            <span className="flex items-center gap-1.5">
              <RESOURCE_ICONS.water aria-hidden size={16} className="text-accent-fg" />
              {t('staff.resources.water', { ok: waterOk, total: water.length })}
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <RESOURCE_ICONS.shelter aria-hidden size={16} className="text-accent-fg" />
            {t('staff.resources.shelters', { count: sheltered })}
          </span>
        </div>
        <p className="flex items-center gap-2 text-sm" role="status">
          <span
            aria-hidden
            className={cn('size-2.5 rounded-full', props.online ? 'bg-ok' : 'bg-empty')}
          />
          {props.online
            ? `${t('staff.connection.online')}${
                props.lastSyncAt
                  ? ' · ' +
                    (now - props.lastSyncAt < 60_000
                      ? t('staff.connection.justNow')
                      : t('staff.connection.synced', {
                          ago: formatAgo(props.lastSyncAt, now, i18n.language),
                        }))
                  : ''
              }`
            : t('staff.connection.offline')}
        </p>
        <Button
          variant="primary"
          icon={<Megaphone aria-hidden size={20} />}
          onClick={() => broadcastDialog.current?.showModal()}
        >
          {t('staff.newBroadcast')}
        </Button>
      </header>

      {props.keyMissing && <KeyBar onSave={props.onSaveToken} />}
      {props.local && reports.length > 0 && (
        <p className="border-b border-line bg-surface px-4 py-2 text-sm text-warn-fg" role="status">
          {t('staff.localMode')}
        </p>
      )}

      <nav className="staff-filters border-b border-line" aria-label={t('staff.filters.label')}>
        {filters.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => {
              setFilter(f.value);
              if (f.value === 'closed') setShowClosed(true);
              setPane('queue');
            }}
            className={cn(
              'staff-filter',
              f.tone === 'sos' && (f.count ?? 0) > 0 && 'staff-filter--sos',
            )}
          >
            <span>{t(`staff.filters.${f.value}`)}</span>
            <strong>{f.count}</strong>
          </button>
        ))}
      </nav>

      <main className="staff-main">
        <section
          className="staff-col staff-col--queue"
          data-pane-section="queue"
          aria-label={t('staff.queue')}
        >
          {groups.length === 0 && <p className="p-4 text-muted">{t('staff.emptyQueue')}</p>}
          {groups.map(({ group, incidents: list }) => {
            const collapsed = group === 'closed' && !showClosed && filter !== 'closed';
            return (
              <div key={group} className="staff-group">
                <h2 className={cn('staff-group__title', group === 'sos' && 'text-danger')}>
                  {group === 'closed' ? (
                    <button
                      type="button"
                      aria-expanded={!collapsed}
                      onClick={() => setShowClosed(!showClosed)}
                      className="flex w-full items-center justify-between"
                    >
                      <span>{t(`staff.groups.${group}`)}</span>
                      <span>{list.length}</span>
                    </button>
                  ) : (
                    <>
                      <span>{t(`staff.groups.${group}`)}</span>
                      <span>{list.length}</span>
                    </>
                  )}
                </h2>
                {!collapsed && (
                  <ul>
                    {list.map((incident) => (
                      <li key={incident.id}>
                        <QueueRow
                          incident={incident}
                          status={statusOf(incident)}
                          breakdown={verification.breakdowns.get(incident.id)}
                          text={firstText(incident, reportsById)}
                          selected={selected?.id === incident.id}
                          now={now}
                          onPick={() => pick(incident)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </section>

        <section
          className="staff-col staff-col--map"
          data-pane-section="map"
          aria-label={t('staff.incidentMap')}
        >
          <div className="staff-map-tools">
            {(
              ['water', 'shelter', 'power', 'hospital'] as const satisfies readonly ResourceType[]
            ).map((type) => {
              const Icon = RESOURCE_ICONS[type];
              const on = layers.includes(type);
              return (
                <button
                  key={type}
                  type="button"
                  aria-pressed={on}
                  className="staff-chip"
                  onClick={() =>
                    setLayers(on ? layers.filter((l) => l !== type) : [...layers, type])
                  }
                >
                  <Icon aria-hidden size={16} />
                  {t(`resourceType.${type}`)}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={heatmap}
              className="staff-chip"
              onClick={() => setHeatmap(!heatmap)}
            >
              <Flame aria-hidden size={16} />
              {t('staff.heatmap')}
            </button>
          </div>
          <StaffMap
            incidents={filtered.map((incident) => ({ ...incident, mapStatus: statusOf(incident) }))}
            reports={reports}
            resources={resources.filter(
              (r) => layers.includes(r.type) && RESOURCE_TYPES.includes(r.type),
            )}
            selectedId={selected?.id}
            overlay={
              <AddressSearch
                className="staff-map-search"
                placeholder={t('search.staff')}
                onPick={(place) => {
                  setSearched(place);
                  setFocus({ lat: place.lat, lon: place.lon, zoom: zoomFor(place.kind) });
                  setPane('map');
                }}
                onClear={() => setSearched(null)}
              />
            }
            focus={focus}
            pin={
              searched
                ? { lat: searched.lat, lon: searched.lon, label: placeLabel(searched) }
                : null
            }
            visible={pane === 'map' || pane === 'detail'}
            heatmap={heatmap}
            onSelect={(id) => {
              const incident = incidents.find((i) => i.id === id);
              if (incident) pick(incident);
            }}
            label={t('staff.incidentMap')}
            unavailableLabel={t('staff.mapUnavailable')}
            style={props.mapStyle}
          />
          <ul className="staff-legend" aria-label={t('staff.map.status')}>
            {(Object.keys(STATUS_ICONS) as DisplayStatus[]).map((status) => (
              <li key={status}>
                <span aria-hidden style={{ background: INCIDENT_COLORS[status] }} />
                {status === 'in_progress' ? t('staff.map.inProgress') : t(`staff.status.${status}`)}
              </li>
            ))}
          </ul>
        </section>

        <section className="staff-col staff-col--detail" data-pane-section="detail">
          <button
            type="button"
            className="staff-back min-h-touch px-4 text-left font-semibold text-accent-fg"
            onClick={() => setPane('queue')}
          >
            ‹ {t('staff.tabs.queue')}
          </button>
          {selected ? (
            <IncidentPanel
              key={selected.id}
              incident={selected}
              status={statusOf(selected)}
              breakdown={verification.breakdowns.get(selected.id)}
              reportsById={reportsById}
              tasks={tasksByIncident.get(selected.id) ?? []}
              volunteers={volunteers}
              locale={locale}
              now={now}
              onReview={props.onReview}
              onAssign={props.onAssign}
              onCancelTask={props.onCancelTask}
            />
          ) : (
            <p className="p-4 text-muted">{t('staff.noSelection')}</p>
          )}
        </section>
      </main>

      <nav
        className="staff-tabs border-t border-line bg-surface"
        aria-label={t('staff.tabs.label')}
      >
        {(
          [
            ['queue', List],
            ['map', MapIcon],
          ] as const
        ).map(([value, Icon]) => (
          <button
            key={value}
            type="button"
            aria-pressed={pane === value || (value === 'queue' && pane === 'detail')}
            onClick={() => setPane(value)}
          >
            <Icon aria-hidden size={22} />
            {t(`staff.tabs.${value}`)}
          </button>
        ))}
        <button type="button" onClick={() => broadcastDialog.current?.showModal()}>
          <Megaphone aria-hidden size={22} />
          {t('staff.tabs.broadcast')}
        </button>
      </nav>

      <BroadcastDialog
        dialogRef={broadcastDialog}
        broadcasts={props.broadcasts}
        now={now}
        onBroadcast={props.onBroadcast}
        onPlaySound={props.onPlaySound}
      />
    </div>
  );
}

function firstText(incident: Incident, reports: ReadonlyMap<string, Report>): string | undefined {
  for (const id of incident.reportIds) {
    const text = reports.get(id)?.text;
    if (text) return text;
  }
  return undefined;
}

function QueueRow({
  incident,
  status,
  breakdown,
  text,
  selected,
  now,
  onPick,
}: {
  incident: Incident;
  status: DisplayStatus;
  breakdown?: ScoreBreakdown;
  text?: string;
  selected: boolean;
  now: number;
  onPick(): void;
}) {
  const { t, i18n } = useTranslation();
  const Icon = CATEGORY_ICONS[incident.category];
  const sos = isSos(incident);
  const level = credibilityLevel(incident.credibility, breakdown);
  const closed = status === 'resolved' || status === 'false_alarm';
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onPick}
      className={cn('staff-row', selected && 'staff-row--selected', closed && 'opacity-70')}
    >
      <span
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-xl',
          sos ? 'bg-danger-strong text-on-danger' : 'bg-surface-2 text-fg',
        )}
      >
        <Icon aria-hidden size={22} />
      </span>
      <span className="min-w-0 flex-1">
        <strong className="block text-[17px] leading-snug">
          {t(`category.${incident.category}`)}
        </strong>
        {text && <span className="block truncate text-[15px] text-muted">„{text}”</span>}
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
          <StatusPill status={status} />
          {!closed && level === 'suspicious' && (
            <span className="font-semibold text-warn-fg">
              <TriangleAlert aria-hidden size={14} className="mr-0.5 inline" />
              {t(`staff.level.${level}`)}
            </span>
          )}
          <span>
            {t('staff.rowMeta', {
              count: incident.reportIds.length,
              ago: formatAgo(incident.lastSeen, now, i18n.language),
            })}
          </span>
        </span>
      </span>
    </button>
  );
}

function IncidentPanel({
  incident,
  status,
  breakdown,
  reportsById,
  tasks,
  volunteers,
  locale,
  now,
  onReview,
  onAssign,
  onCancelTask,
}: {
  incident: Incident;
  status: DisplayStatus;
  breakdown?: ScoreBreakdown;
  reportsById: ReadonlyMap<string, Report>;
  tasks: readonly Task[];
  volunteers: readonly Volunteer[];
  locale: string;
  now: number;
  onReview: StaffDashboardProps['onReview'];
  onAssign: StaffDashboardProps['onAssign'];
  onCancelTask: StaffDashboardProps['onCancelTask'];
}) {
  const { t, i18n } = useTranslation();
  const { busy, run } = useAction();
  const [askFalse, setAskFalse] = useState(false);
  const Icon = CATEGORY_ICONS[incident.category];
  const step = nextStep(incident, tasks);
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });
  const reasons = explainScore(breakdown);
  const level = credibilityLevel(incident.credibility, breakdown);
  const sos = isSos(incident);

  const review = (decision: IncidentReview) =>
    run(decision, () => onReview(incident, decision), `staff.done.${decision}`);

  return (
    <article className="flex flex-col gap-4 p-4">
      <header className="flex items-start gap-3">
        <span
          className={cn(
            'flex size-12 shrink-0 items-center justify-center rounded-2xl',
            sos ? 'bg-danger-strong text-on-danger' : 'bg-surface-2',
          )}
        >
          <Icon aria-hidden size={28} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl leading-tight font-bold">{t(`category.${incident.category}`)}</h2>
          <p className="mt-1.5">
            <StatusPill status={status} large />
          </p>
          <p className="mt-1 text-[15px] text-muted">
            {t('staff.reportedBy', {
              count: incident.reportIds.length,
              devices: deviceCount(incident, reportsById),
              time: time.format(incident.firstSeen),
            })}
          </p>
        </div>
      </header>

      <section className="staff-next" aria-labelledby="next-step">
        <h3 id="next-step" className="text-sm font-semibold tracking-wide text-muted uppercase">
          {t('staff.next.title')}
        </h3>
        {step === 'decide' &&
          (askFalse ? (
            <div role="alertdialog" aria-labelledby="false-ask" className="flex flex-col gap-2">
              <p id="false-ask" className="font-medium">
                {t('staff.next.falseConfirm')}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="danger"
                  disabled={!!busy}
                  onClick={() => void review('false_alarm').then(() => setAskFalse(false))}
                >
                  {t('staff.next.falseYes')}
                </Button>
                <Button variant="secondary" onClick={() => setAskFalse(false)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-[17px]">{t('staff.next.decide')}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  size="lg"
                  icon={<Check aria-hidden size={20} />}
                  disabled={!!busy}
                  onClick={() => void review('confirmed')}
                >
                  {t('staff.next.confirm')}
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  icon={<X aria-hidden size={20} />}
                  onClick={() => setAskFalse(true)}
                >
                  {t('staff.next.falseAlarm')}
                </Button>
              </div>
            </>
          ))}
        {step === 'dispatch' && (
          <DispatchForm
            incident={incident}
            volunteers={volunteers}
            busy={!!busy}
            onSend={(deviceId, title) =>
              run('assign', () => onAssign(incident, deviceId, title), 'staff.done.task')
            }
          />
        )}
        {(step === 'follow' || step === 'close') && (
          <>
            <p className="text-[17px]">
              {step === 'follow' ? t('staff.next.followHint') : t('staff.next.closeHint')}
            </p>
            <ul className="flex flex-col gap-2">
              {tasks.map((task) => (
                <TaskProgress
                  key={task.id}
                  task={task}
                  volunteers={volunteers}
                  busy={!!busy}
                  onCancel={() => run('cancel', () => onCancelTask(task), 'staff.done.cancelled')}
                />
              ))}
            </ul>
            <Button
              variant={step === 'close' ? 'primary' : 'secondary'}
              size={step === 'close' ? 'lg' : 'md'}
              icon={<CircleCheck aria-hidden size={20} />}
              disabled={!!busy}
              onClick={() => void review('resolved')}
            >
              {t('staff.next.close')}
            </Button>
          </>
        )}
        {step === 'closed' && <p className="text-[17px]">{t('staff.next.closed')}</p>}
      </section>

      <section aria-labelledby="why">
        <h3 id="why" className="mb-2 text-lg font-semibold">
          {t('staff.why.title')}
          {status !== 'resolved' && status !== 'false_alarm' && (
            <span
              className={cn(
                'ml-2 text-base font-semibold',
                level === 'suspicious' && 'text-warn-fg',
                level === 'high' && 'text-ok-fg',
              )}
            >
              · {t(`staff.level.${level}`)}
            </span>
          )}
        </h3>
        <ul className="flex flex-col gap-1.5">
          {reasons.map((reason) => (
            <li key={reason.key} className="flex items-start gap-2 text-[16px]">
              {reason.good ? (
                <CircleCheck aria-hidden size={20} className="mt-0.5 shrink-0 text-ok-fg" />
              ) : (
                <TriangleAlert aria-hidden size={20} className="mt-0.5 shrink-0 text-warn-fg" />
              )}
              {t(`staff.why.${reason.key}`, { count: reason.count })}
            </li>
          ))}
          {breakdown?.review && breakdown.review !== 'volunteer' && (
            <li className="flex items-start gap-2 text-[16px]">
              <ShieldCheck aria-hidden size={20} className="mt-0.5 shrink-0 text-accent-fg" />
              {t('staff.score.review')}: {t(`staff.status.${breakdown.review}`)}
            </li>
          )}
        </ul>
        {breakdown && <ScoreDetails breakdown={breakdown} locale={locale} />}
      </section>

      <section aria-labelledby="reports">
        <h3 id="reports" className="mb-2 text-lg font-semibold">
          {t('staff.reports')} ({incident.reportIds.length})
        </h3>
        <ul className="flex flex-col divide-y divide-line rounded-2xl bg-surface">
          {incident.reportIds.slice(0, 30).map((id) => {
            const report = reportsById.get(id);
            if (!report) return null;
            return (
              <li key={id} className="px-3 py-2">
                <p className="text-sm text-muted">
                  {time.format(reportTime(report))} · {t(`staff.channel.${report.channel}`)} ·{' '}
                  {t('staff.phone', { id: shortDeviceId(report.deviceId) })} ·{' '}
                  {formatAgo(reportTime(report), now, i18n.language)}
                </p>
                {report.text && <p className="text-[16px]">„{report.text}”</p>}
                {report.photoThumb &&
                  /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(
                    report.photoThumb,
                  ) && (
                    <img
                      src={report.photoThumb}
                      alt={t('staff.photo')}
                      loading="lazy"
                      className="mt-1 max-h-40 rounded-lg"
                    />
                  )}
              </li>
            );
          })}
        </ul>
      </section>
    </article>
  );
}

function DispatchForm({
  incident,
  volunteers,
  busy,
  onSend,
}: {
  incident: Incident;
  volunteers: readonly Volunteer[];
  busy: boolean;
  onSend(deviceId: string | undefined, title: string): Promise<boolean>;
}) {
  const { t, i18n } = useTranslation();
  // Nearest first (PLAN.md F8): phones share a position rounded to ~100 m.
  const ranked = useMemo(() => rankVolunteers(volunteers, incident), [volunteers, incident]);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const deviceId = String(fields.get('volunteer') ?? '') || undefined;
        const title = String(fields.get('title') ?? '').trim();
        void onSend(deviceId, title || t(`category.${incident.category}`));
      }}
    >
      <p className="text-[17px]">{t('staff.next.dispatchHint')}</p>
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
        <input
          name="title"
          className="staff-input"
          defaultValue={t(`category.${incident.category}`)}
        />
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

function TaskProgress({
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

function ScoreDetails({ breakdown, locale }: { breakdown: ScoreBreakdown; locale: string }) {
  const { t } = useTranslation();
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
  const keys = [
    'devices',
    'reputation',
    'proximity',
    'photo',
    'votes',
    'spam',
    'timeMultiplier',
  ] as const;
  return (
    <details className="mt-3 rounded-xl bg-surface p-3">
      <summary className="min-h-touch cursor-pointer content-center font-semibold">
        {t('staff.why.details')}
      </summary>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-[15px]">
        {keys.map((key) => (
          <div key={key} className="contents">
            <dt className="text-muted">
              {t(`staff.score.${key}`)}
              {key === 'devices' && ` (${breakdown.independentDevices})`}
            </dt>
            <dd className="text-right tabular-nums">{percent.format(breakdown[key])}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function KeyBar({ onSave }: { onSave(token: string): Promise<void> }) {
  const { t } = useTranslation();
  const { busy, run } = useAction();
  return (
    <form
      className="flex flex-wrap items-end gap-3 border-b border-line bg-surface px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        const token = String(new FormData(event.currentTarget).get('token') ?? '').trim();
        if (token) void run('key', () => onSave(token), 'staff.done.keySaved');
      }}
    >
      <p role="alert" className="w-full text-warn-fg">
        {t('staff.key.missing')}
      </p>
      <label className="flex flex-col gap-1">
        <span className="font-medium">{t('staff.key.label')}</span>
        <input name="token" type="password" autoComplete="off" required className="staff-input" />
      </label>
      <Button type="submit" variant="primary" disabled={!!busy}>
        {t('staff.key.save')}
      </Button>
    </form>
  );
}

const KIND_ICONS = { alert: TriangleAlert, resource_update: Radio, info: Info } as const;

function BroadcastDialog({
  dialogRef,
  broadcasts,
  now,
  onBroadcast,
  onPlaySound,
}: {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  broadcasts: readonly BroadcastRow[];
  now: number;
  onBroadcast: StaffDashboardProps['onBroadcast'];
  onPlaySound: StaffDashboardProps['onPlaySound'];
}) {
  const { t, i18n } = useTranslation();
  const { busy, run } = useAction();
  const [kind, setKind] = useState<Broadcast['kind']>('alert');
  const [text, setText] = useState('');
  const bytes = new TextEncoder().encode(text.trim()).length;
  const fits = bytes <= ETER_MAX_TEXT_BYTES;
  const KindIcon = KIND_ICONS[kind];
  const sent = broadcasts.filter((b) => b.channel !== 'sound');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const close = (event: MouseEvent) => {
      if (event.target === dialog) dialog.close();
    };
    dialog.addEventListener('click', close);
    return () => dialog.removeEventListener('click', close);
  }, [dialogRef]);

  async function publish(play: boolean) {
    const message = text.trim();
    if (!message) return;
    const ok = await run(
      play ? 'publishPlay' : 'publish',
      async () => {
        const seq = await onBroadcast(kind, message);
        if (play && seq) await onPlaySound(seq);
      },
      play ? 'staff.done.played' : 'staff.done.broadcast',
    );
    if (ok) setText('');
  }

  return (
    <dialog ref={dialogRef} className="staff-dialog" aria-labelledby="broadcast-title">
      <div className="flex flex-col gap-4 p-5">
        <header className="flex items-center justify-between gap-3">
          <h2 id="broadcast-title" className="text-2xl font-bold">
            {t('staff.bc.title')}
          </h2>
          <button
            type="button"
            aria-label={t('common.close')}
            className="flex size-11 items-center justify-center rounded-full bg-surface-2"
            onClick={() => dialogRef.current?.close()}
          >
            <X aria-hidden size={22} />
          </button>
        </header>

        <Segmented
          label={t('staff.bc.kind')}
          value={kind}
          onChange={setKind}
          options={[
            { value: 'alert', label: t('staff.broadcast.alert') },
            { value: 'resource_update', label: t('staff.broadcast.resource_update') },
            { value: 'info', label: t('staff.broadcast.info') },
          ]}
        />
        <label className="flex flex-col gap-1">
          <span className="font-medium">{t('staff.bc.text')}</span>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={3}
            maxLength={280}
            className="staff-input py-2 text-[17px]"
          />
          <span className={cn('text-sm', fits ? 'text-muted' : 'text-warn-fg')}>
            {t(fits ? 'staff.bc.bytes' : 'staff.bc.tooLong', {
              used: bytes,
              max: ETER_MAX_TEXT_BYTES,
            })}
          </span>
        </label>

        {text.trim() && (
          <div>
            <p className="mb-1 text-sm text-muted">{t('staff.bc.preview')}</p>
            <div
              className={cn(
                'flex items-start gap-3 rounded-2xl px-3 py-2.5',
                kind === 'alert' ? 'bg-danger-strong text-on-danger' : 'bg-surface-2',
              )}
            >
              <KindIcon aria-hidden size={22} className="mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold opacity-90">{t(`broadcast.${kind}`)}</p>
                <p className="text-[15px] font-semibold break-words">{text.trim()}</p>
                <p className="mt-0.5 flex items-center gap-1 text-xs opacity-90">
                  <ShieldCheck aria-hidden size={14} />
                  {t('broadcast.verified')}
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            size="lg"
            icon={<Volume2 aria-hidden size={20} />}
            disabled={!!busy || !text.trim() || !fits}
            onClick={() => void publish(true)}
          >
            {busy === 'publishPlay' ? t('staff.bc.playing') : t('staff.bc.publishAndPlay')}
          </Button>
          <Button
            variant="secondary"
            size="lg"
            icon={<Megaphone aria-hidden size={20} />}
            disabled={!!busy || !text.trim()}
            onClick={() => void publish(false)}
          >
            {t('staff.bc.publish')}
          </Button>
        </div>
        <p className="text-sm text-muted">{t('staff.bc.soundHint')}</p>

        <section aria-labelledby="sent-title">
          <h3 id="sent-title" className="mb-2 text-lg font-semibold">
            {t('staff.bc.history')}
          </h3>
          {sent.length === 0 && <p className="text-muted">{t('staff.bc.none')}</p>}
          <ul className="flex flex-col divide-y divide-line rounded-2xl bg-surface">
            {sent.map((b) => {
              const Icon = KIND_ICONS[b.kind];
              return (
                <li key={b.id} className="flex items-center gap-3 px-3 py-2">
                  <Icon aria-hidden size={20} className="shrink-0 text-accent-fg" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-muted">
                      {t(`broadcast.${b.kind}`)} · {formatAgo(b.receivedAt, now, i18n.language)}
                    </p>
                    <p className="break-words">{broadcastMessage(b.payload)}</p>
                  </div>
                  <Button
                    variant="tinted"
                    icon={<Volume2 aria-hidden size={18} />}
                    disabled={!!busy}
                    onClick={() =>
                      void run(`play-${b.seq}`, () => onPlaySound(b.seq), 'staff.done.played')
                    }
                  >
                    {busy === `play-${b.seq}` ? t('staff.bc.playing') : t('staff.bc.play')}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </dialog>
  );
}
