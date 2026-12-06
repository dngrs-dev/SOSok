import { ChevronLeft, ClipboardList, Inbox, Map, Mic, Plus, Settings } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Outlet, useMatches, useNavigate } from 'react-router';
import { useMyReports } from '@/api';
import { setVolunteerAvailable, updateVolunteerLocation } from '@/data';
import { useEter, useEterListener } from '@/channels/useEterListener';
import { BroadcastBanner } from '@/features/broadcast/BroadcastBanner';
import { EterAlert } from '@/features/broadcast/EterAlert';
import { useAutoSaver } from './battery';
import { BatteryIndicator } from './BatteryIndicator';
import { BottomNav } from './BottomNav';
import { ConnectionIcon, ConnectionStrip } from './ConnectionIndicator';
import { locate, useGeo } from './geolocation';
import { InstallPrompt } from './InstallPrompt';
import { useSettings } from './settings';

/** How often a volunteer's phone refreshes its position for HQ. */
const VOLUNTEER_LOCATE_MS = 5 * 60_000;

/**
 * While in volunteer mode, share the approximate position (~100 m) with HQ so
 * it can send the nearest volunteer. Battery saver: no extra GPS fixes, the
 * last known position is used.
 */
function useShareVolunteerLocation() {
  const position = useGeo((s) => s.position);
  const saver = useSettings((s) => s.batterySaver);
  useEffect(() => {
    if (position) updateVolunteerLocation(position).catch((err: unknown) => console.error(err));
  }, [position]);
  useEffect(() => {
    if (saver) return;
    void locate();
    const timer = setInterval(() => void locate(), VOLUNTEER_LOCATE_MS);
    return () => clearInterval(timer);
  }, [saver]);
}

/**
 * Shown while the microphone listens for HQ announcements (PLAN.md F5), so
 * it is always clear that it is on. Tapping it opens the explanation.
 */
function EterIndicator({ to }: { to: string }) {
  const { t } = useTranslation();
  const listening = useEter((s) => s.state === 'listening');
  if (!listening) return null;
  return (
    <Link
      to={to}
      aria-label={t('eter.indicator')}
      title={t('eter.indicator')}
      className="flex size-10 shrink-0 items-center justify-center rounded-full text-accent-fg active:bg-surface-2"
    >
      <Mic aria-hidden size={18} />
    </Link>
  );
}

/** Route `handle`: i18n key of the screen title, and whether it has a back button. */
export interface ScreenHandle {
  title?: string;
  back?: boolean;
}

function useScreen(): ScreenHandle {
  const matches = useMatches();
  for (let i = matches.length - 1; i >= 0; i--) {
    const handle = matches[i]!.handle as ScreenHandle | undefined;
    if (handle?.title) return handle;
  }
  return {};
}

/**
 * Compact native app bar: back button, screen title, connection icon. The
 * logo and title are one big tap target that leads to the layout's home.
 */
function AppBar({ badge, home }: { badge?: string; home: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const screen = useScreen();
  return (
    <header className="safe-top border-b border-line bg-surface/95 backdrop-blur">
      <div className="flex h-12 items-center gap-1 px-2">
        {screen.back ? (
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label={t('common.back')}
            className="flex size-10 items-center justify-center rounded-full text-accent-fg"
          >
            <ChevronLeft aria-hidden size={26} />
          </button>
        ) : null}
        <Link
          to={home}
          aria-label={t('common.toHome', { title: screen.title ? t(screen.title) : 'SOSok' })}
          className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-xl px-2 active:bg-surface-2"
        >
          {!screen.back && <img src="/favicon.svg" alt="" width={26} height={26} />}
          <h1 className="min-w-0 truncate text-[17px] font-semibold">
            {screen.title ? t(screen.title) : 'SOSok'}
          </h1>
        </Link>
        {badge && (
          <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-on-accent">
            {badge}
          </span>
        )}
        <EterIndicator to={home === '/' ? '/eter' : `${home}/eter`} />
        <BatteryIndicator settings={home === '/' ? '/ustawienia' : `${home}/ustawienia`} />
        <ConnectionIcon />
      </div>
    </header>
  );
}

function Frame({ badge, home, nav }: { badge?: string; home: string; nav: ReactNode }) {
  useAutoSaver();
  useEterListener();
  return (
    <div className="app-frame flex h-full flex-col bg-bg">
      <AppBar badge={badge} home={home} />
      <ConnectionStrip />
      <BroadcastBanner />
      {/* Focusable, so keyboard users can scroll screens with no controls (WCAG 2.1.1). */}
      <main
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-y-auto outline-none focus-visible:outline-3"
      >
        <Outlet />
      </main>
      <InstallPrompt />
      <EterAlert />
      {nav}
    </div>
  );
}

export function ResidentLayout() {
  const { t } = useTranslation();
  const waiting = useMyReports().filter((r) => r.progress === 'queued').length;
  return (
    <Frame
      home="/"
      nav={
        <BottomNav
          label={t('nav.label')}
          items={[
            { to: '/', label: t('nav.map'), icon: Map, end: true },
            { to: '/zglos', label: t('nav.report'), icon: Plus },
            { to: '/moje', label: t('nav.myReports'), icon: Inbox, badge: waiting },
            { to: '/ustawienia', label: t('nav.settings'), icon: Settings },
          ]}
        />
      }
    />
  );
}

export function VolunteerLayout() {
  const { t } = useTranslation();
  // Being in volunteer mode is the opt-in to HQ's assignment roster, also when
  // the phone opened /wolontariusz directly instead of switching in Settings.
  useEffect(() => {
    setVolunteerAvailable(true).catch((err: unknown) => console.error(err));
  }, []);
  useShareVolunteerLocation();
  return (
    <Frame
      badge={t('volunteer.badge')}
      home="/wolontariusz"
      nav={
        <BottomNav
          label={t('nav.label')}
          items={[
            { to: '/wolontariusz', label: t('nav.tasks'), icon: ClipboardList, end: true },
            { to: '/wolontariusz/mapa', label: t('nav.map'), icon: Map },
            { to: '/wolontariusz/zglos', label: t('nav.report'), icon: Plus },
            { to: '/wolontariusz/ustawienia', label: t('nav.settings'), icon: Settings },
          ]}
        />
      }
    />
  );
}
