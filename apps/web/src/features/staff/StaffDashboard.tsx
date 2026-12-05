import { useEffect, useState, type FormEvent } from "react";
import type { StyleSpecification } from "maplibre-gl";
import type { Broadcast, Incident, Report, Resource, Task } from "../../../../../packages/shared/src/types.js";
import type { VerificationResult } from "../../../../../packages/shared/src/verification/index.js";
import { reportTime } from "../../../../../packages/shared/src/verification/cluster.js";
import type { IncidentReview, ScoreBreakdown } from "../../../../../packages/shared/src/verification/score.js";
import { staffMessages, type StaffLanguage } from "./i18n.js";
import { StaffMap } from "./StaffMap.js";
import "./staff.css";

export interface StaffDashboardProps {
  verification: VerificationResult;
  reports: readonly Report[];
  resources: readonly Resource[];
  tasks: readonly Task[];
  volunteers: readonly { deviceId: string; name: string }[];
  language?: StaffLanguage;
  mapStyle?: StyleSpecification;
  onReview(incident: Incident, status: IncidentReview): void | Promise<void>;
  onAssign(incident: Incident, deviceId: string, title: string): void | Promise<void>;
  onBroadcast?(kind: Broadcast["kind"], message: string): void | Promise<void>;
  onReplay?(): void;
}

export function StaffDashboard({
  verification, reports, resources, tasks, volunteers, language = "pl", mapStyle,
  onReview, onAssign, onBroadcast, onReplay,
}: StaffDashboardProps) {
  const t = staffMessages[language];
  const [selectedId, setSelectedId] = useState<string>();
  const [heatmap, setHeatmap] = useState(false);
  const [feedback, setFeedback] = useState<"saved" | "error">();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const locale = language === "pl" ? "pl-PL" : "en-GB";
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const absolute = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const incidents = verification.incidents;
  const active = incidents.filter((incident) => incident.status !== "false_alarm" && incident.status !== "resolved");
  const water = resources.filter((resource) => resource.type === "water");
  const waterWorking = water.filter((resource) => resource.status === "ok").length;
  const shelters = resources
    .filter((resource) => resource.type === "shelter")
    .reduce((sum, resource) => sum + (resource.occupancy ?? 0), 0);
  const activeSos = active.filter((incident) => incident.category === "sos_medical" || incident.category === "sos_trapped").length;
  const selected = incidents.find((incident) => incident.id === selectedId) ?? incidents[0];
  const incidentReports = new Map(reports.map((report) => [report.id, report]));

  async function act(action: () => void | Promise<void>) {
    setBusy(true);
    setFeedback(undefined);
    try {
      await action();
      setFeedback("saved");
    } catch {
      setFeedback("error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="staff-dashboard" lang={language}>
      <header className="staff-header">
        <h1>{t.title}</h1>
        {import.meta.env.DEV && onReplay && <button type="button" onClick={onReplay}>{t.replay}</button>}
      </header>

      <dl className="staff-metrics">
        <div><dt>{t.activeIncidents}</dt><dd>{number.format(active.length)}</dd></div>
        <div><dt>{t.activeSos}</dt><dd>{number.format(activeSos)}</dd></div>
        <div><dt>{t.workingWater}</dt><dd>{water.length ? percent.format(waterWorking / water.length) : "—"}</dd></div>
        <div><dt>{t.shelterOccupancy}</dt><dd>{number.format(shelters)}</dd></div>
      </dl>

      <div className="staff-layout">
        <section className="staff-panel">
          <h2>{t.queue}</h2>
          {incidents.length === 0 && <p>{t.emptyQueue}</p>}
          <ul className="staff-queue">
            {incidents.map((incident) => (
              <li key={incident.id}>
                <button type="button" aria-pressed={selected?.id === incident.id} onClick={() => setSelectedId(incident.id)}>
                  <span className="staff-queue__top">
                    <strong>{t.category[incident.category]}</strong>
                    <span>{percent.format(incident.credibility)}</span>
                  </span>
                  <span className="staff-queue__meta">
                    <span className="staff-status" data-status={incident.status}>{t.status[incident.status]}</span>
                    <span>{t.reports} {number.format(incident.reportIds.length)}</span>
                    <time dateTime={new Date(incident.lastSeen).toISOString()}>
                      {relative.format(-Math.floor(Math.max(0, now - incident.lastSeen) / 60_000), "minute")}
                    </time>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <div className="staff-workspace">
          <section className="staff-panel">
            <div className="staff-section-header">
              <h2>{t.incidentMap}</h2>
              <button type="button" aria-pressed={heatmap} onClick={() => setHeatmap(!heatmap)}>{t.heatmap}</button>
            </div>
            <StaffMap incidents={incidents} reports={reports} resources={resources} heatmap={heatmap}
              onSelect={setSelectedId} label={t.incidentMap} unavailableLabel={t.mapUnavailable} style={mapStyle} />
          </section>

          <section className="staff-panel">
            <h2>{t.details}</h2>
            {selected ? (
              <>
                <div className="staff-section-header">
                  <h3>{t.category[selected.category]}</h3>
                  <span className="staff-status" data-status={selected.status}>{t.status[selected.status]}</span>
                </div>
                <dl className="staff-facts">
                  <div><dt>{t.credibility}</dt><dd>{percent.format(selected.credibility)}</dd></div>
                  <div><dt>{t.firstSeen}</dt><dd>{absolute.format(selected.firstSeen)}</dd></div>
                  <div><dt>{t.lastSeen}</dt><dd>{absolute.format(selected.lastSeen)}</dd></div>
                </dl>
                <div className="staff-actions">
                  <button type="button" disabled={busy || selected.status === "resolved"}
                    onClick={() => void act(() => onReview(selected, "confirmed"))}>{t.confirm}</button>
                  <button type="button" disabled={busy || selected.status === "resolved"}
                    onClick={() => void act(() => onReview(selected, "false_alarm"))}>{t.falseAlarm}</button>
                  <button type="button" disabled={busy || selected.status === "resolved"}
                    onClick={() => void act(() => onReview(selected, "resolved"))}>{t.resolve}</button>
                </div>

                {selected.status !== "false_alarm" && selected.status !== "resolved" && volunteers.length > 0 && (
                  <form key={selected.id} className="staff-form" onSubmit={(event) => {
                    event.preventDefault();
                    const fields = new FormData(event.currentTarget);
                    const deviceId = String(fields.get("volunteer") ?? "");
                    const title = String(fields.get("title") ?? "").trim();
                    if (deviceId && title) void act(() => onAssign(selected, deviceId, title));
                  }}>
                    <label>{t.assignee}
                      <select name="volunteer" required defaultValue={volunteers.length === 1 ? volunteers[0].deviceId : ""}>
                        <option value="" disabled>{t.assignPlaceholder}</option>
                        {volunteers.map((volunteer) => <option key={volunteer.deviceId} value={volunteer.deviceId}>{volunteer.name}</option>)}
                      </select>
                    </label>
                    <label>{t.taskTitle}
                      <input name="title" required defaultValue={t.category[selected.category]} />
                    </label>
                    <button className="staff-primary" type="submit" disabled={busy}>{t.assign}</button>
                  </form>
                )}

                <ScoreDetails breakdown={verification.breakdowns.get(selected.id)} t={t} percent={percent} />

                <h3>{t.reports} ({number.format(selected.reportIds.length)})</h3>
                <ul className="staff-reports">
                  {selected.reportIds.map((id) => {
                    const report = incidentReports.get(id);
                    if (!report) return <li key={id}>{id}</li>;
                    return (
                      <li key={id}>
                        <span className="staff-report-meta">{absolute.format(reportTime(report))} · {report.channel.toUpperCase()} · {report.deviceId}</span>
                        {report.text && <p>{report.text}</p>}
                        {report.photoThumb && <span>{t.photo}</span>}
                      </li>
                    );
                  })}
                </ul>

                {tasks.some((task) => task.incidentId === selected.id) && (
                  <div>
                    <h3>{t.tasks}</h3>
                    <ul className="staff-reports">
                      {tasks.filter((task) => task.incidentId === selected.id).map((task) => (
                        <li key={task.id}>
                          <strong>{task.title}</strong>
                          <span>{t.taskState[task.state]} · {volunteers.find((volunteer) => volunteer.deviceId === task.assigneeDeviceId)?.name ?? task.assigneeDeviceId}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            ) : <p>{t.unselected}</p>}
          </section>

          {onBroadcast && (
            <section className="staff-panel">
              <h2>{t.broadcast.title}</h2>
              <form className="staff-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                const kind = fields.get("kind") as Broadcast["kind"];
                const message = String(fields.get("message") ?? "").trim();
                if (message) void act(() => onBroadcast(kind, message));
              }}>
                <label>{t.broadcast.kind}
                  <select name="kind">
                    <option value="alert">{t.broadcast.alert}</option>
                    <option value="resource_update">{t.broadcast.resource_update}</option>
                    <option value="info">{t.broadcast.info}</option>
                  </select>
                </label>
                <label>{t.broadcast.text}<textarea name="message" rows={2} required /></label>
                <button className="staff-primary" type="submit" disabled={busy}>{t.broadcast.send}</button>
              </form>
            </section>
          )}
          <p className="staff-feedback" aria-live="polite">{feedback && t[feedback]}</p>
        </div>
      </div>
    </main>
  );
}

function ScoreDetails({ breakdown, t, percent }: {
  breakdown?: ScoreBreakdown;
  t: typeof staffMessages.pl;
  percent: Intl.NumberFormat;
}) {
  if (!breakdown) return null;
  const components = ["devices", "reputation", "proximity", "photo", "votes", "spam", "timeMultiplier"] as const;

  return (
    <details className="staff-score">
      <summary>{t.score.title}</summary>
      <dl className="staff-facts">
        {components.map((key) => (
          <div key={key}>
            <dt>{t.score[key]}{key === "devices" && (" (" + breakdown.independentDevices + ")")}</dt>
            <dd>{percent.format(breakdown[key])}</dd>
          </div>
        ))}
        {breakdown.review && (
          <div>
            <dt>{t.score.review}</dt>
            <dd>{breakdown.review === "volunteer" ? t.score.volunteer : t.status[breakdown.review]}</dd>
          </div>
        )}
      </dl>
    </details>
  );
}
