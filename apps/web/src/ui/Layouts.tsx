import { ClipboardList, Inbox, Map, Megaphone, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, Outlet } from 'react-router';
import { BroadcastBanner } from '@/features/broadcast/BroadcastBanner';
import { BottomNav } from './BottomNav';
import { cn } from './cn';
import { ConnectionIndicator } from './ConnectionIndicator';
import { InstallPrompt } from './InstallPrompt';

function TopBar({ subtitle }: { subtitle?: string }) {
  const { t } = useTranslation();
  return (
    <header className="safe-top flex items-center gap-3 border-b-2 border-line bg-surface px-3 py-2">
      <Link to="/" className="flex items-center gap-2" aria-label={t('app.home')}>
        <img src="/favicon.svg" alt="" width={36} height={36} />
        <span
          className={cn(
            'text-2xl font-black tracking-tight',
            subtitle ? 'max-[419px]:sr-only' : 'max-[359px]:sr-only',
          )}
        >
          SOSok
        </span>
      </Link>
      {subtitle && (
        <span className="rounded-full bg-info px-2 py-0.5 text-sm font-bold text-black">
          {subtitle}
        </span>
      )}
      <div className="ml-auto">
        <ConnectionIndicator />
      </div>
    </header>
  );
}

export function ResidentLayout() {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <BroadcastBanner />
      <main className="relative min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
      <InstallPrompt />
      <BottomNav
        label={t('nav.label')}
        items={[
          { to: '/', label: t('nav.map'), icon: Map, end: true },
          { to: '/zglos', label: t('nav.report'), icon: Megaphone, emphasis: true },
          { to: '/moje', label: t('nav.myReports'), icon: Inbox },
          { to: '/ustawienia', label: t('nav.settings'), icon: Settings },
        ]}
      />
    </div>
  );
}

export function VolunteerLayout() {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col">
      <TopBar subtitle={t('volunteer.badge')} />
      <BroadcastBanner />
      <main className="relative min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
      <BottomNav
        label={t('nav.label')}
        items={[
          { to: '/wolontariusz', label: t('nav.tasks'), icon: ClipboardList, end: true },
          { to: '/wolontariusz/mapa', label: t('nav.map'), icon: Map },
          { to: '/wolontariusz/ustawienia', label: t('nav.settings'), icon: Settings },
        ]}
      />
    </div>
  );
}
