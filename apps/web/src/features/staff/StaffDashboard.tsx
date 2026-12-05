import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { StyleSpecification } from 'maplibre-gl';
import {
  type Broadcast,
  type Incident,
  type IncidentReview,
  type Report,
  type Resource,
  type ScoreBreakdown,
  type Task,
  type VerificationResult,
  reportTime,
  reportProgress,
  INCIDENT_STATUSES,
  RESOURCE_TYPES,
  type ResourceType,
  type IncidentStatus,
} from '@sosok/shared';
import { StaffAuthError } from './actions.js';
import { staffMessages, type StaffLanguage } from './i18n.js';
import { useTranslation } from 'react-i18next';
import { StaffMap, INCIDENT_COLORS } from './StaffMap.js';
import { volunteerName } from './model';
import './staff.css';

export interface StaffDashboardProps {
  verification: VerificationResult;
  reports: readonly Report[];
  resources: readonly Resource[];
  tasks: readonly Task[];
  volunteers: readonly { deviceId: string; name: string }[];
  language?: StaffLanguage;
  mapStyle?: StyleSpecification;
  /** Incidents were computed on this computer (no server result yet). */
  local?: boolean;
  /** Remembered staff token for the broadcast form. */
  staffToken?: string;
  /** The server needs a staff key and this laptop does not have a working one. */
  keyMissing?: boolean;
  onSaveToken?(token: string): Promise<void> | void;
  onReview(incident: Incident, status: IncidentReview): void | Promise<void>;
  /** `deviceId` undefined: any volunteer may take the task. */
  onAssign(incident: Incident, deviceId: string | undefined, title: string): void | Promise<void>;
  onBroadcast?(kind: Broadcast['kind'], message: string, token: string): void | Promise<void>;
  /** "Eter": play the newest announcement as sound. */
  onPlaySound?(): void | Promise<void>;
  /** Shown only when given (dev builds or `/sztab?demo`). */
  onReplay?(): void | Promise<void>;
}

type Pane = 'queue' | 'map' | 'detail' | 'broadcast';
type MapStatus = IncidentStatus | 'in_progress';
const MAP_STATUSES: readonly MapStatus[] = [...INCIDENT_STATUSES, 'in_progress'];

const PANES = ['queue', 'map', 'broadcast'] as const;

export function StaffDashboard({
  verification,
  reports,
  resources,
  tasks,
  volunteers,
  language = 'pl',
  mapStyle,
  local = false,
  staffToken = '',
  keyMissing = false,
  onSaveToken,
  onReview,
  onAssign,
  onBroadcast,
  onPlaySound,
  onReplay,
}: StaffDashboardProps) {
  const t = staffMessages[language];
  const { t: translate } = useTranslation();
  const [showIncidents, setShowIncidents] = useState(true);
  const [resourceTypes, setResourceTypes] = useState<readonly ResourceType[]>(RESOURCE_TYPES);
  const [mapStatus, setMapStatus] = useState<MapStatus | 'all'>('all');
  const [focus, setFocus] = useState<{ lat: number; lon: number }>();
  const [reviewed, setReviewed] = useState<string>();
  const [photo, setPhoto] = useState<string>();
  const photoDialog = useRef<HTMLDialogElement>(null);

  const [selectedId, setSelectedId] = useState<string>();
  const [heatmap, setHeatmap] = useState(false);
  /** Phones show one pane at a time; laptops and projectors show all of them. */
  const [pane, setPane] = useState<Pane>('queue');
  const [feedback, setFeedback] = useState<'saved' | 'error' | 'unauthorized'>();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const locale = language === 'pl' ? 'pl-PL' : 'en-GB';
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
  const absolute = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const incidents = verification.incidents;
  const active = incidents.filter(
    (incident) => incident.status !== 'false_alarm' && incident.status !== 'resolved',
  );
  // Share of water points with a known status that work; OSM points nobody
  // has checked yet say nothing either way.
  const water = resources.filter(
    (resource) => resource.type === 'water' && resource.status !== 'unknown',
  );
  const waterWorking = water.filter((resource) => resource.status === 'ok').length;
  const shelters = resources
    .filter((resource) => resource.type === 'shelter')
    .reduce((sum, resource) => sum + (resource.occupancy ?? 0), 0);
  const activeSos = active.filter(
    (incident) => incident.category === 'sos_medical' || incident.category === 'sos_trapped',
  ).length;
  const selected = incidents.find((incident) => incident.id === selectedId) ?? incidents[0];
  const incidentReports = new Map(reports.map((report) => [report.id, report]));
  const tasksByIncident = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!task.incidentId) continue;
    const linked = tasksByIncident.get(task.incidentId) ?? [];
    linked.push(task);
    tasksByIncident.set(task.incidentId, linked);
  }
  function statusOf(incident: Incident): MapStatus {
    if (incident.status === 'false_alarm') return incident.status;
    const progress = reportProgress({
      queued: false,
      incident,
      tasks: tasksByIncident.get(incident.id),
    });
    return progress === 'in_progress' || progress === 'resolved' ? progress : incident.status;
  }
  function statusLabel(status: MapStatus) {
    return status === 'in_progress' ? t.map.inProgress : t.status[status];
  }
  const visibleIncidents = showIncidents
    ? incidents.filter((incident) => mapStatus === 'all' || statusOf(incident) === mapStatus)
    : [];
  const visibleReportIds = new Set(visibleIncidents.flatMap((incident) => incident.reportIds));
  const mapReports = !showIncidents
    ? []
    : mapStatus === 'all'
      ? reports
      : reports.filter((report) => visibleReportIds.has(report.id));
  const selectedHidden = selected && !visibleIncidents.includes(selected);

  function pickIncident(incident: Incident, nextPane: Pane) {
    setSelectedId(incident.id);
    setFocus({ lat: incident.lat, lon: incident.lon });
    setPane(nextPane);
  }

  function review(incident: Incident, status: IncidentReview) {
    setReviewed(undefined);
    void act(async () => {
      await onReview(incident, status);
      setReviewed(incident.id);
    });
  }

  async function act(action: () => void | Promise<void>) {
    setBusy(true);
    setFeedback(undefined);
    try {
      await action();
      setFeedback('saved');
    } catch (error) {
      setFeedback(error instanceof StaffAuthError ? 'unauthorized' : 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="staff-dashboard" lang={language} data-pane={pane}>
      <header className="staff-header">
        <h1>{t.title}</h1>
        {onReplay && (
          <button type="button" disabled={busy} onClick={() => void act(onReplay)}>
            {t.replay}
          </button>
        )}
      </header>
      {keyMissing && onSaveToken && (
        <form
          className="staff-note staff-key"
          onSubmit={(event) => {
            event.preventDefault();
            const token = String(new FormData(event.currentTarget).get('token') ?? '');
            if (token.trim()) void act(() => onSaveToken(token.trim()));
          }}
        >
          <p role="alert">{t.key.missing}</p>
          <label className="staff-key__field">
            {t.key.label}
            <input name="token" type="password" autoComplete="off" required />
          </label>
          <button className="staff-primary" disabled={busy} type="submit">
            {t.key.save}
          </button>
          <p className="staff-key__feedback" role="status">
            {feedback && t[feedback]}
          </p>
        </form>
      )}
      {local && (
        <p className="staff-note" role="status">
          {t.localMode}
        </p>
      )}

      <dl className="staff-metrics">
        <div>
          <dt>{t.activeIncidents}</dt>
          <dd>{number.format(active.length)}</dd>
        </div>
        <div>
          <dt>{t.activeSos}</dt>
          <dd>{number.format(activeSos)}</dd>
        </div>
        <div>
          <dt>{t.workingWater}</dt>
          <dd>{water.length ? percent.format(waterWorking / water.length) : '—'}</dd>
        </div>
        <div>
          <dt>{t.shelterOccupancy}</dt>
          <dd>{number.format(shelters)}</dd>
        </div>
      </dl>

      <div className="staff-layout">
        <section className="staff-panel" data-pane-section="queue">
          <h2>{t.queue}</h2>
          {incidents.length === 0 && <p>{t.emptyQueue}</p>}
          <ul className="staff-queue">
            {incidents.map((incident) => (
              <li key={incident.id}>
                <button
                  type="button"
                  aria-pressed={selected?.id === incident.id}
                  onClick={() => pickIncident(incident, 'map')}
                >
                  <span className="staff-queue__top">
                    <strong>{t.category[incident.category]}</strong>
                    <span>{percent.format(incident.credibility)}</span>
                  </span>
                  <span className="staff-queue__meta">
                    <span className="staff-status" data-status={statusOf(incident)}>
                      {statusLabel(statusOf(incident))}
                    </span>
                    <span>
                      {t.reports} {number.format(incident.reportIds.length)}
                    </span>
                    <time dateTime={new Date(incident.lastSeen).toISOString()}>
                      {relative.format(
                        -Math.floor(Math.max(0, now - incident.lastSeen) / 60_000),
                        'minute',
                      )}
                    </time>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <div className="staff-workspace">
          <section className="staff-panel" data-pane-section="map">
            <div className="staff-section-header">
              <h2>{t.incidentMap}</h2>
              <button type="button" aria-pressed={heatmap} onClick={() => setHeatmap(!heatmap)}>
                {t.heatmap}
              </button>
            </div>
            <div className="staff-map-filters">
              <fieldset>
                <legend>{t.map.layers}</legend>
                <label>
                  <input
                    type="checkbox"
                    checked={showIncidents}
                    onChange={(event) => setShowIncidents(event.target.checked)}
                  />{' '}
                  {t.queue}
                </label>
                {RESOURCE_TYPES.map((type) => (
                  <label key={type}>
                    <input
                      type="checkbox"
                      checked={resourceTypes.includes(type)}
                      onChange={(event) => {
                        setResourceTypes(
                          event.target.checked
                            ? [...resourceTypes, type]
                            : resourceTypes.filter((value) => value !== type),
                        );
                      }}
                    />{' '}
                    {translate('resourceType.' + type)}
                  </label>
                ))}
              </fieldset>
              <label className="staff-map-status">
                {t.map.status}
                <select
                  value={mapStatus}
                  onChange={(event) => {
                    setMapStatus(event.target.value as MapStatus | 'all');
                    setShowIncidents(true);
                  }}
                >
                  <option value="all">{t.map.all}</option>
                  {MAP_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {statusLabel(status)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {selected && (
              <div className="staff-map-selection">
                <span>
                  {t.category[selected.category]} · {statusLabel(statusOf(selected))}
                </span>
                {selectedHidden && <span>{t.map.hidden}</span>}
                <button
                  type="button"
                  onClick={() => {
                    if (selectedHidden) {
                      setShowIncidents(true);
                      setMapStatus(statusOf(selected));
                    }
                    pickIncident(selected, 'map');
                  }}
                >
                  {t.map.show}
                </button>
                <button type="button" className="staff-back" onClick={() => setPane('detail')}>
                  {t.details}
                </button>
              </div>
            )}
            <StaffMap
              incidents={visibleIncidents.map((incident) => ({
                ...incident,
                mapStatus: statusOf(incident),
              }))}
              reports={mapReports}
              resources={resources.filter((resource) => resourceTypes.includes(resource.type))}
              selectedId={selected?.id}
              focus={focus}
              visible={pane === 'map'}
              heatmap={heatmap}
              onSelect={(id) => {
                setSelectedId(id);
                setPane('detail');
              }}
              label={t.incidentMap}
              unavailableLabel={t.mapUnavailable}
              style={mapStyle}
            />
            {showIncidents && (
              <ul className="staff-map-legend" aria-label={t.map.status}>
                {MAP_STATUSES.filter((status) => mapStatus === 'all' || status === mapStatus).map(
                  (status) => (
                    <li key={status}>
                      <span aria-hidden style={{ background: INCIDENT_COLORS[status] }} />
                      {statusLabel(status)}
                    </li>
                  ),
                )}
              </ul>
            )}
          </section>

          <section className="staff-panel" data-pane-section="detail">
            <button type="button" className="staff-back" onClick={() => setPane('queue')}>
              ‹ {t.tabs.queue}
            </button>
            <h2>{t.details}</h2>
            {selected ? (
              <>
                <div className="staff-section-header">
                  <h3>{t.category[selected.category]}</h3>
                  <span className="staff-status" data-status={statusOf(selected)}>
                    {statusLabel(statusOf(selected))}
                  </span>
                </div>
                <dl className="staff-facts staff-facts--summary">
                  <div>
                    <dt>{t.credibility}</dt>
                    <dd>{percent.format(selected.credibility)}</dd>
                  </div>
                  <div>
                    <dt>{t.firstSeen}</dt>
                    <dd>{absolute.format(selected.firstSeen)}</dd>
                  </div>
                  <div>
                    <dt>{t.lastSeen}</dt>
                    <dd>{absolute.format(selected.lastSeen)}</dd>
                  </div>
                </dl>
                <div className="staff-actions">
                  <button
                    type="button"
                    disabled={busy || selected.status === 'resolved'}
                    className="staff-action-confirm"
                    onClick={() => review(selected, 'confirmed')}
                  >
                    {t.confirm}
                  </button>
                  <button
                    type="button"
                    disabled={busy || selected.status === 'resolved'}
                    className="staff-action-false"
                    onClick={() => review(selected, 'false_alarm')}
                  >
                    {t.falseAlarm}
                  </button>
                  <button
                    type="button"
                    disabled={busy || selected.status === 'resolved'}
                    className="staff-action-resolve"
                    onClick={() => review(selected, 'resolved')}
                  >
                    {t.resolve}
                  </button>
                </div>

                <p className="staff-review-feedback" role="status">
                  {reviewed === selected.id &&
                    t.map.reviewSaved + ' · ' + statusLabel(statusOf(selected))}
                </p>

                {selected.status !== 'false_alarm' && selected.status !== 'resolved' && (
                  <form
                    key={selected.id}
                    className="staff-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const fields = new FormData(event.currentTarget);
                      const deviceId = String(fields.get('volunteer') ?? '') || undefined;
                      const title = String(fields.get('title') ?? '').trim();
                      if (title) void act(() => onAssign(selected, deviceId, title));
                    }}
                  >
                    <label>
                      {t.assignee}
                      <select name="volunteer" defaultValue="">
                        <option value="">{t.anyVolunteer}</option>
                        {volunteers.map((volunteer) => (
                          <option key={volunteer.deviceId} value={volunteer.deviceId}>
                            {volunteer.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t.taskTitle}
                      <input name="title" required defaultValue={t.category[selected.category]} />
                    </label>
                    <button className="staff-primary" type="submit" disabled={busy}>
                      {t.assign}
                    </button>
                  </form>
                )}

                <ScoreDetails
                  breakdown={verification.breakdowns.get(selected.id)}
                  t={t}
                  percent={percent}
                />

                <h3>
                  {t.reports} ({number.format(selected.reportIds.length)})
                </h3>
                <ul className="staff-reports">
                  {selected.reportIds.map((id) => {
                    const report = incidentReports.get(id);
                    if (!report) return <li key={id}>{id}</li>;
                    return (
                      <li key={id}>
                        <span className="staff-report-meta">
                          {absolute.format(reportTime(report))} · {report.channel.toUpperCase()} ·{' '}
                          {report.deviceId}
                        </span>
                        {report.text && <p>{report.text}</p>}
                        {report.photoThumb &&
                          /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(
                            report.photoThumb,
                          ) && (
                            <button
                              type="button"
                              className="staff-photo-thumb"
                              aria-label={t.map.openPhoto}
                              onClick={() => {
                                setPhoto(report.photoThumb);
                                photoDialog.current?.showModal();
                              }}
                            >
                              <img src={report.photoThumb} alt={t.photo} loading="lazy" />
                            </button>
                          )}
                      </li>
                    );
                  })}
                </ul>

                {tasks.some((task) => task.incidentId === selected.id) && (
                  <div>
                    <h3>{t.tasks}</h3>
                    <ul className="staff-reports">
                      {tasks
                        .filter((task) => task.incidentId === selected.id)
                        .map((task) => (
                          <li key={task.id}>
                            <strong>{task.title}</strong>
                            <span>
                              {t.taskState[task.state]} ·{' '}
                              {volunteers.find(
                                (volunteer) => volunteer.deviceId === task.assigneeDeviceId,
                              )?.name ??
                                (task.assigneeDeviceId
                                  ? volunteerName(task.assigneeDeviceId, t.volunteer)
                                  : t.anyVolunteer)}
                            </span>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
              </>
            ) : (
              <p>{t.unselected}</p>
            )}
          </section>

          {onBroadcast && (
            <section className="staff-panel" data-pane-section="broadcast">
              <h2>{t.broadcast.title}</h2>
              <form
                className="staff-form staff-broadcast-form"
                onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  const fields = new FormData(event.currentTarget);
                  const kind = fields.get('kind') as Broadcast['kind'];
                  const message = String(fields.get('message') ?? '').trim();
                  const token = String(fields.get('token') ?? '');
                  if (message) void act(() => onBroadcast(kind, message, token));
                }}
              >
                <label>
                  {t.broadcast.kind}
                  <select name="kind">
                    <option value="alert">{t.broadcast.alert}</option>
                    <option value="resource_update">{t.broadcast.resource_update}</option>
                    <option value="info">{t.broadcast.info}</option>
                  </select>
                </label>
                <label>
                  {t.broadcast.token}
                  <input
                    name="token"
                    type="password"
                    autoComplete="off"
                    defaultValue={staffToken}
                  />
                </label>
                <label className="staff-broadcast-message">
                  {t.broadcast.text}
                  <textarea name="message" rows={3} required />
                </label>
                <button className="staff-primary" type="submit" disabled={busy}>
                  {t.broadcast.send}
                </button>
              </form>
              {onPlaySound && (
                <button type="button" disabled={busy} onClick={() => void act(onPlaySound)}>
                  {busy ? t.broadcast.playing : t.broadcast.playSound}
                </button>
              )}
            </section>
          )}
          <p className="staff-feedback" aria-live="polite">
            {feedback && t[feedback]}
          </p>
        </div>
      </div>

      <dialog
        ref={photoDialog}
        className="staff-photo-dialog"
        aria-label={t.photo}
        onClose={() => setPhoto(undefined)}
      >
        {photo && <img src={photo} alt={t.photo} />}
        <form method="dialog">
          <button type="submit">{translate('common.close')}</button>
        </form>
      </dialog>
      <nav className="staff-tabs" aria-label={t.tabs.label}>
        {(onBroadcast ? PANES : PANES.filter((p) => p !== 'broadcast')).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={pane === p || (p === 'queue' && pane === 'detail')}
            onClick={() => setPane(p)}
          >
            {t.tabs[p]}
          </button>
        ))}
      </nav>
    </main>
  );
}

function ScoreDetails({
  breakdown,
  t,
  percent,
}: {
  breakdown?: ScoreBreakdown;
  t: typeof staffMessages.pl;
  percent: Intl.NumberFormat;
}) {
  if (!breakdown) return null;
  const components = [
    'devices',
    'reputation',
    'proximity',
    'photo',
    'votes',
    'spam',
    'timeMultiplier',
  ] as const;

  return (
    <details className="staff-score">
      <summary>{t.score.title}</summary>
      <dl className="staff-facts">
        {components.map((key) => (
          <div key={key}>
            <dt>
              {t.score[key]}
              {key === 'devices' && ' (' + breakdown.independentDevices + ')'}
            </dt>
            <dd>{percent.format(breakdown[key])}</dd>
          </div>
        ))}
        {breakdown.review && (
          <div>
            <dt>{t.score.review}</dt>
            <dd>
              {breakdown.review === 'volunteer' ? t.score.volunteer : t.status[breakdown.review]}
            </dd>
          </div>
        )}
      </dl>
    </details>
  );
}
