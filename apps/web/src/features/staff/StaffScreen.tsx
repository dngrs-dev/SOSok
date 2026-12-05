/**
 * `/sztab`: the HQ dashboard (M3) on live data from the local DB (M2).
 *
 * Reads reports, resources, incidents and tasks through the data hooks,
 * writes staff decisions and tasks as ops (they sync to every phone), asks
 * the server to sign announcements, and fetches score breakdowns.
 */
import type { Incident, IncidentReview, ScoreBreakdown } from '@sosok/shared';
import type { FeatureCollection } from 'geojson';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  apiUrl,
  createTask,
  decideIncident,
  putIncident,
  syncEngine,
  useIncidents,
  useReports,
  useResources,
  useTasks,
} from '@/data';
import { buildStyle } from '@/features/map/mapStyle';
import { loadStaffToken, publishStaffBroadcast, replayScenario, saveStaffToken } from './actions';
import { staffLanguage, staffMessages } from './i18n';
import { knownVolunteers, staffView } from './model';
import { StaffDashboard } from './StaffDashboard';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Score breakdowns of the server's last run; refreshed when incidents change. */
function useServerBreakdowns(version: string): Map<string, ScoreBreakdown> | undefined {
  const [breakdowns, setBreakdowns] = useState<Map<string, ScoreBreakdown>>();
  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl('/api/verification'))
      .then((res) => (res.ok ? res.json() : undefined))
      .then((body?: { breakdowns: Record<string, ScoreBreakdown> }) => {
        if (!cancelled && body) setBreakdowns(new Map(Object.entries(body.breakdowns)));
      })
      .catch(() => undefined); // Offline: local breakdowns are used.
    return () => {
      cancelled = true;
    };
  }, [version]);
  return breakdowns;
}

function useMinuteClock(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function StaffScreen() {
  const { i18n } = useTranslation();
  const language = staffLanguage(i18n.language);
  const t = staffMessages[language];
  const reports = useReports();
  const resources = useResources();
  const incidents = useIncidents();
  const tasks = useTasks();
  const now = useMinuteClock();
  const [token, setToken] = useState(loadStaffToken);

  const version = useMemo(
    () => (incidents ?? []).map((i) => `${i.id}:${i.credibility}:${i.status}`).join(','),
    [incidents],
  );
  const serverBreakdowns = useServerBreakdowns(version);

  const view = useMemo(
    () =>
      staffView({
        reports: reports ?? [],
        resources: resources ?? [],
        incidents: incidents ?? [],
        tasks: tasks ?? [],
        now,
        serverBreakdowns,
      }),
    [reports, resources, incidents, tasks, now, serverBreakdowns],
  );
  const volunteers = useMemo(() => knownVolunteers(tasks ?? [], t.volunteer), [tasks, t]);
  const mapStyle = useMemo(() => buildStyle('dark', language, EMPTY, EMPTY), [language]);
  const demo = import.meta.env.DEV || new URLSearchParams(window.location.search).has('demo');

  /** A locally computed incident must exist on the server before staff act on it. */
  async function ensureSynced(incident: Incident): Promise<void> {
    if (!incidents?.some((i) => i.id === incident.id)) await putIncident(incident);
  }

  return (
    <StaffDashboard
      verification={view.verification}
      reports={reports ?? []}
      resources={resources ?? []}
      tasks={tasks ?? []}
      volunteers={volunteers}
      language={language}
      mapStyle={mapStyle}
      local={view.local && (reports?.length ?? 0) > 0}
      staffToken={token}
      onReview={async (incident, status: IncidentReview) => {
        await ensureSynced(incident);
        await decideIncident(incident.id, status);
      }}
      onAssign={async (incident, assigneeDeviceId, title) => {
        await ensureSynced(incident);
        await createTask({
          title,
          priority: Math.max(1, Math.round(incident.priority)),
          incidentId: incident.id,
          ...(assigneeDeviceId ? { assigneeDeviceId } : {}),
        });
      }}
      onBroadcast={async (kind, message, nextToken) => {
        await publishStaffBroadcast(kind, message, nextToken);
        saveStaffToken(nextToken);
        setToken(nextToken);
      }}
      onReplay={
        demo
          ? async () => {
              await replayScenario(token);
              await syncEngine.syncNow();
            }
          : undefined
      }
    />
  );
}
