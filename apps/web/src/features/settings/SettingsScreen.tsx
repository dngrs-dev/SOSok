import {
  BatteryCharging,
  BatteryLow,
  BatteryMedium,
  Download,
  Gauge,
  GitMerge,
  Info,
  Leaf,
  QrCode,
  Radio,
  UserRound,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useDeviceId } from '@/api';
import { setVolunteerAvailable } from '@/data';
import { VolunteerName } from '@/features/volunteer/VolunteerName';
import { LOW_BATTERY, useBattery } from '@/ui/battery';
import { promptInstall, useInstall } from '@/ui/install';
import { ButtonRow, LinkRow, ListGroup, Row, Segmented, SwitchRow } from '@/ui/List';
import { toast } from '@/ui/toast';
import { setSettings, useSettings, type Language, type Theme } from '@/ui/settings';

/** Settings (PLAN.md F1, F9): language, theme, battery saver, low data. */
export function SettingsScreen({ volunteer = false }: { volunteer?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [switching, setSwitching] = useState(false);
  const settings = useSettings();
  const battery = useBattery();
  const deviceId = useDeviceId();
  const canInstall = useInstall((s) => !!s.deferred && !s.installed);
  const low = battery && !battery.charging && battery.level < LOW_BATTERY;
  const BatteryIcon = battery?.charging ? BatteryCharging : low ? BatteryLow : BatteryMedium;
  const base = volunteer ? '/wolontariusz' : '';

  async function changeMode() {
    setSwitching(true);
    try {
      await setVolunteerAvailable(!volunteer);
      navigate(volunteer ? '/' : '/wolontariusz');
    } catch {
      toast('common.saveFailed', 'warning');
    } finally {
      setSwitching(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 p-4 pb-10">
      {volunteer && <VolunteerName />}
      <ListGroup title={t('settings.language')}>
        <div className="p-3">
          <Segmented<Language>
            label={t('settings.language')}
            value={settings.language}
            onChange={(language) => setSettings({ language })}
            options={[
              { value: 'pl', label: 'Polski' },
              { value: 'en', label: 'English' },
            ]}
          />
        </div>
      </ListGroup>

      <ListGroup
        title={t('settings.theme')}
        footer={settings.batterySaver ? t('settings.themeLocked') : undefined}
      >
        <div className="p-3">
          <Segmented<Theme>
            label={t('settings.theme')}
            value={settings.batterySaver ? 'dark' : settings.theme}
            disabled={settings.batterySaver}
            onChange={(theme) => setSettings({ theme })}
            options={[
              { value: 'dark', label: t('settings.dark') },
              { value: 'light', label: t('settings.light') },
            ]}
          />
        </div>
      </ListGroup>

      <ListGroup
        title={t('settings.energy')}
        footer={low && !settings.batterySaver ? t('settings.batteryTip') : undefined}
      >
        {battery && (
          <Row
            icon={<BatteryIcon aria-hidden size={18} />}
            title={t('settings.battery', { level: Math.round(battery.level * 100) })}
          />
        )}
        <SwitchRow
          icon={<Leaf aria-hidden size={18} />}
          title={t('settings.batterySaver')}
          subtitle={t('settings.batterySaverDesc')}
          checked={settings.batterySaver}
          onChange={(batterySaver) => setSettings({ batterySaver })}
        />
        <SwitchRow
          icon={<Gauge aria-hidden size={18} />}
          title={t('settings.lowData')}
          subtitle={t('settings.lowDataDesc')}
          checked={settings.lowData}
          onChange={(lowData) => setSettings({ lowData })}
        />
      </ListGroup>

      <ListGroup title={t('settings.helpOthers')} footer={t('settings.relayHint')}>
        <LinkRow
          to={`${base}/kanaly/qr`}
          icon={<QrCode aria-hidden size={18} />}
          title={t('settings.relay')}
        />
        <LinkRow
          to={`${base}/eter`}
          icon={<Radio aria-hidden size={18} />}
          title={t('settings.eter')}
          subtitle={t('settings.eterHint')}
        />
      </ListGroup>

      <ListGroup title={t('settings.mode')}>
        <ButtonRow
          disabled={switching}
          onClick={() => void changeMode()}
          icon={volunteer ? <UserRound aria-hidden size={18} /> : <Users aria-hidden size={18} />}
          title={volunteer ? t('settings.toResident') : t('settings.toVolunteer')}
        />
        {canInstall && (
          <ButtonRow
            icon={<Download aria-hidden size={18} />}
            title={t('install.title')}
            onClick={() => void promptInstall()}
          />
        )}
        <ButtonRow
          icon={<Info aria-hidden size={18} />}
          title={t('settings.showIntro')}
          onClick={() => setSettings({ onboardingDone: false })}
        />
        <LinkRow
          to={`${base}/konflikty`}
          icon={<GitMerge aria-hidden size={18} />}
          title={t('settings.conflicts')}
        />
      </ListGroup>

      <ListGroup title={t('settings.about')}>
        <p className="px-4 py-3 text-sm text-muted">{t('settings.aboutText')}</p>
        <Row
          title={t('settings.deviceId')}
          trailing={<code className="text-sm text-muted">{deviceId.slice(-8)}</code>}
        />
        <p className="px-4 py-3 text-xs text-muted">{t('settings.dataCredit')}</p>
      </ListGroup>
    </div>
  );
}
