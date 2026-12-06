/**
 * `/sztab`: the HQ dashboard (M3) on live data from the local DB (M2).
 *
 * Reads reports, resources, incidents and tasks through the data hooks,
 * writes staff decisions and tasks as ops (they sync to every phone), asks
 * the server to sign announcements, and fetches score breakdowns.
 */
import type {
  Incident,
  IncidentReview,
  ScoreBreakdown,
  VolunteerEntry,
  VolunteersResponse,
} from '@sosok/shared';
import type { FeatureCollection } from 'geojson';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  apiUrl,
  cancelTask,
  createTask,
  decideIncident,
  putIncident,
  syncEngine,
  useBroadcasts,
  useIncidents,
  useReports,
  useResources,
  useSyncStatus,
  useTasks,
} from '@/data';
import { useEffectiveTheme } from '@/ui/settings';
import { buildStyle } from '@/features/map/mapStyle';
import {
  loadStaffToken,
  StaffAuthError,
  playBroadcast,
  publishStaffBroadcast,
  saveStaffToken,
} from './actions';
import { knownVolunteers, staffView, type DemoSignals } from './model';
import { StaffDashboard } from './StaffDashboard';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

const DEMO_SIGNALS_KEY = 'sosok.demoSignals';

function loadDemoSignals(): DemoSignals | undefined {
  try {
    const raw = localStorage.getItem(DEMO_SIGNALS_KEY);
    return raw ? (JSON.parse(raw) as DemoSignals) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Score breakdowns of the server's last run, refreshed when incidents change.
 * The demo signals that come with them are kept on this computer, so the
 * offline fallback scores the replayed scenario like the server does.
 */
function useServerVerification(version: string): {
  breakdowns?: Map<string, ScoreBreakdown>;
  demoSignals?: DemoSignals;
} {
  const [breakdowns, setBreakdowns] = useState<Map<string, ScoreBreakdown>>();
  const [demoSignals, setDemoSignals] = useState(loadDemoSignals);
  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl('/api/verification'))
      .then((res) => (res.ok ? res.json() : undefined))
      .then((body?: { breakdowns: Record<string, ScoreBreakdown>; demoSignals?: DemoSignals }) => {
        if (cancelled || !body) return;
        setBreakdowns(new Map(Object.entries(body.breakdowns)));
        if (body.demoSignals) {
          setDemoSignals(body.demoSignals);
          localStorage.setItem(DEMO_SIGNALS_KEY, JSON.stringify(body.demoSignals));
        }
      })
      .catch(() => undefined); // Offline: local verification is used.
    return () => {
      cancelled = true;
    };
  }, [version]);
  return { breakdowns, demoSignals };
}

function useMinuteClock(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * Whether this laptop's staff key is accepted (GET /api/staff). Without a
 * working key, decisions stay on this computer: the server rejects them.
 */
function useStaffKey(token: string): { required: boolean; staff: boolean } | undefined {
  const [state, setState] = useState<{ required: boolean; staff: boolean }>();
  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl('/api/staff'), { headers: token ? { 'x-staff-token': token } : {} })
      .then((res) => (res.ok ? res.json() : undefined))
      .then((body?: { required: boolean; staff: boolean }) => !cancelled && setState(body))
      .catch(() => undefined); // Offline: unknown.
    return () => {
      cancelled = true;
    };
  }, [token]);
  return state;
}

const NO_VOLUNTEERS: VolunteerEntry[] = [];

function useVolunteerRoster(token: string): VolunteerEntry[] {
  const [roster, setRoster] = useState<{ token: string; volunteers: VolunteerEntry[] }>();
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden || !navigator.onLine) return;
      try {
        const response = await fetch(apiUrl('/api/volunteers'), {
          signal: controller.signal,
          headers: token ? { 'x-staff-token': token } : {},
        });
        if (!response.ok) return;
        const { volunteers } = (await response.json()) as VolunteersResponse;
        if (!controller.signal.aborted) setRoster({ token, volunteers });
      } catch {
        // Keep the last roster when the connection drops.
      }
    }
    void refresh();
    const poll = setInterval(() => void refresh(), 5_000);
    return () => {
      clearInterval(poll);
      controller.abort();
    };
  }, [token]);
  return roster?.token === token ? roster.volunteers : NO_VOLUNTEERS;
}

/** HQ always runs in the dark theme (night shift, projectors). */
function useDarkTheme(): void {
  const theme = useEffectiveTheme();
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = 'dark';
    return () => {
      root.dataset.theme = theme;
    };
  }, [theme]);
}

export function StaffScreen() {
  const { i18n, t } = useTranslation();
  useDarkTheme();
  const theme = 'dark';
  const broadcasts = useBroadcasts(10);
  const sync = useSyncStatus();
  const language = i18n.language.startsWith('en') ? 'en' : 'pl';
  const reports = useReports();
  const resources = useResources();
  const incidents = useIncidents();
  const tasks = useTasks();
  const now = useMinuteClock();
  const [token, setToken] = useState(loadStaffToken);
  const key = useStaffKey(token);

  // Every sync from this dashboard carries the staff key (PLAN.md §5.2).
  useEffect(() => {
    syncEngine.setStaffToken(token);
    void syncEngine.syncNow();
  }, [token]);

  const version = useMemo(
    () => (incidents ?? []).map((i) => `${i.id}:${i.credibility}:${i.status}`).join(','),
    [incidents],
  );
  const { breakdowns: serverBreakdowns, demoSignals } = useServerVerification(version);

  const view = useMemo(
    () =>
      staffView({
        reports: reports ?? [],
        resources: resources ?? [],
        incidents: incidents ?? [],
        tasks: tasks ?? [],
        now,
        serverBreakdowns,
        demoSignals,
      }),
    [reports, resources, incidents, tasks, now, serverBreakdowns, demoSignals],
  );
  const roster = useVolunteerRoster(token);
  const volunteerLabel = t('staff.volunteer');
  const volunteers = useMemo(
    () => knownVolunteers(roster, volunteerLabel),
    [roster, volunteerLabel],
  );
  const mapStyle = useMemo(() => buildStyle(theme, language, EMPTY, EMPTY), [language]);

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
      broadcasts={broadcasts ?? []}
      online={sync.connection !== 'offline'}
      lastSyncAt={sync.lastSyncAt}
      now={now}
      mapStyle={mapStyle}
      local={view.local}
      keyMissing={!!key?.required && !key.staff}
      onSaveToken={async (next) => {
        const response = await fetch(apiUrl('/api/staff'), { headers: { 'x-staff-token': next } });
        if (!response.ok || !(await response.json()).staff) throw new StaffAuthError();
        saveStaffToken(next);
        setToken(next);
      }}
      onReview={async (incident, status: IncidentReview) => {
        await ensureSynced(incident);
        await decideIncident(incident.id, status);
        void syncEngine.syncNow();
      }}
      onAssign={async (incident, assigneeDeviceId, title) => {
        await ensureSynced(incident);
        await createTask({
          title,
          priority: Math.max(1, Math.round(incident.priority)),
          incidentId: incident.id,
          ...(assigneeDeviceId ? { assigneeDeviceId } : {}),
        });
        void syncEngine.syncNow();
      }}
      onAssignResource={async (resource, assigneeDeviceId, title) => {
        await createTask({
          title,
          priority: 1,
          resourceId: resource.id,
          ...(assigneeDeviceId ? { assigneeDeviceId } : {}),
        });
        void syncEngine.syncNow();
      }}
      onCancelTask={async (task) => {
        await cancelTask(task.id);
        void syncEngine.syncNow();
      }}
      onBroadcast={async (kind, message) => {
        const seq = await publishStaffBroadcast(kind, message, token);
        void syncEngine.syncNow();
        return seq;
      }}
      onPlaySound={async (seq) => {
        await playBroadcast(seq);
      }}
    />
  );
}
