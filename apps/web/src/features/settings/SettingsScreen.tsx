import {
  BatteryCharging,
  BatteryLow,
  BatteryMedium,
  Download,
  Gauge,
  GitMerge,
  Languages,
  Leaf,
  Moon,
  Sun,
  UserRound,
  Users,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useDeviceId } from '@/api';
import { LOW_BATTERY, useBattery } from '@/ui/battery';
import { Button } from '@/ui/Button';
import { cn } from '@/ui/cn';
import { promptInstall, useInstall } from '@/ui/install';
import { setSettings, useSettings, type Language, type Theme } from '@/ui/settings';

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; icon?: ReactNode }>;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex min-h-touch items-center justify-center gap-2 rounded-2xl border-2 px-3 text-lg font-bold',
            o.value === value
              ? 'border-accent bg-accent text-on-accent'
              : 'border-line bg-surface-2',
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  title,
  description,
  icon,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  description: string;
  icon: ReactNode;
}) {
  return (
    <label className="flex min-h-touch cursor-pointer items-start gap-3 rounded-2xl border-2 border-line bg-surface p-3">
      <span className="mt-1 shrink-0">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-bold">{title}</span>
        <span className="block text-base text-muted">{description}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 size-8 shrink-0 accent-[var(--sos-accent)]"
      />
    </label>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xl font-black">{title}</h2>
      {children}
    </section>
  );
}

/** Settings (PLAN.md F1, F9): language, theme, battery saver, low data. */
export function SettingsScreen({ volunteer = false }: { volunteer?: boolean }) {
  const { t } = useTranslation();
  const settings = useSettings();
  const battery = useBattery();
  const deviceId = useDeviceId();
  const canInstall = useInstall((s) => !!s.deferred && !s.installed);
  const low = battery && !battery.charging && battery.level < LOW_BATTERY;
  const BatteryIcon = battery?.charging ? BatteryCharging : low ? BatteryLow : BatteryMedium;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 p-4 pb-10">
      <h1 className="text-2xl font-black">{t('settings.title')}</h1>

      <Section title={t('settings.language')}>
        <Segmented<Language>
          label={t('settings.language')}
          value={settings.language}
          onChange={(language) => setSettings({ language })}
          options={[
            { value: 'pl', label: 'Polski', icon: <Languages aria-hidden size={22} /> },
            { value: 'en', label: 'English', icon: <Languages aria-hidden size={22} /> },
          ]}
        />
      </Section>

      <Section title={t('settings.theme')}>
        <Segmented<Theme>
          label={t('settings.theme')}
          value={settings.batterySaver ? 'dark' : settings.theme}
          disabled={settings.batterySaver}
          onChange={(theme) => setSettings({ theme })}
          options={[
            { value: 'dark', label: t('settings.dark'), icon: <Moon aria-hidden size={22} /> },
            { value: 'light', label: t('settings.light'), icon: <Sun aria-hidden size={22} /> },
          ]}
        />
        {settings.batterySaver && (
          <p className="text-base text-muted">{t('settings.themeLocked')}</p>
        )}
      </Section>

      <Section title={t('settings.energy')}>
        {battery && (
          <div
            className={cn(
              'flex items-center gap-3 rounded-2xl border-2 p-3',
              low ? 'border-queue' : 'border-line',
            )}
          >
            <BatteryIcon aria-hidden size={30} className="shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-lg font-bold">
                {t('settings.battery', { level: Math.round(battery.level * 100) })}
              </p>
              {low && !settings.batterySaver && (
                <p className="text-base">{t('settings.batteryTip')}</p>
              )}
            </div>
          </div>
        )}
        <Toggle
          checked={settings.batterySaver}
          onChange={(batterySaver) => setSettings({ batterySaver })}
          title={t('settings.batterySaver')}
          description={t('settings.batterySaverDesc')}
          icon={<Leaf aria-hidden size={26} />}
        />
        <Toggle
          checked={settings.lowData}
          onChange={(lowData) => setSettings({ lowData })}
          title={t('settings.lowData')}
          description={t('settings.lowDataDesc')}
          icon={<Gauge aria-hidden size={26} />}
        />
      </Section>

      {canInstall && (
        <Button
          variant="primary"
          block
          icon={<Download aria-hidden size={24} />}
          onClick={() => void promptInstall()}
        >
          {t('install.title')}
        </Button>
      )}

      <Section title={t('settings.mode')}>
        <Link
          to={volunteer ? '/' : '/wolontariusz'}
          className="flex min-h-touch items-center gap-3 rounded-2xl border-2 border-line bg-surface-2 p-3 text-lg font-bold"
        >
          {volunteer ? <UserRound aria-hidden size={26} /> : <Users aria-hidden size={26} />}
          {volunteer ? t('settings.toResident') : t('settings.toVolunteer')}
        </Link>
        <button
          type="button"
          onClick={() => setSettings({ onboardingDone: false })}
          className="min-h-touch rounded-2xl border-2 border-line bg-surface-2 p-3 text-left text-lg font-bold"
        >
          {t('settings.showIntro')}
        </button>
      </Section>

      <Section title={t('settings.about')}>
        <p className="text-base text-muted">{t('settings.aboutText')}</p>
        <p className="text-base text-muted">
          {t('settings.deviceId')}: <code className="text-fg">{deviceId}</code>
        </p>
        <p className="text-base text-muted">{t('settings.dataCredit')}</p>
        <Link
          to={volunteer ? '/wolontariusz/konflikty' : '/konflikty'}
          className="flex min-h-touch items-center gap-3 rounded-2xl border-2 border-line bg-surface-2 p-3 text-lg font-bold"
        >
          <GitMerge aria-hidden size={26} />
          {t('settings.conflicts')}
        </Link>
      </Section>
    </div>
  );
}
