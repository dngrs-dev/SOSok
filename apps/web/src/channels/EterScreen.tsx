import { Lock, Mic, MicOff, Radio, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useEter } from '@/channels/useEterListener';
import { cn } from '@/ui/cn';
import { ListGroup, SwitchRow } from '@/ui/List';
import { setSettings, useSettings } from '@/ui/settings';

/**
 * "Eter" (PLAN.md F5): how HQ announcements reach the phone as sound, with
 * the switch for listening. The listening itself runs in the app layout, so
 * an announcement is caught on any screen, without pressing anything.
 */
export function EterScreen() {
  const { t } = useTranslation();
  const enabled = useSettings((s) => s.eterListen);
  const state = useEter((s) => s.state);
  const listening = state === 'listening';
  const status = listening
    ? t('eter.listening')
    : state === 'paused'
      ? t('eter.paused')
      : state === 'starting'
        ? t('eter.starting')
        : t('eter.off');

  return (
    <div className="flex flex-col gap-6 p-4 pb-10">
      <p className="text-[15px] text-muted">{t('eter.intro')}</p>

      <div className="flex flex-col items-center gap-3 rounded-2xl bg-surface p-6 text-center">
        <span
          className={cn(
            'flex size-20 items-center justify-center rounded-full',
            listening ? 'eter-alert__ring bg-accent text-on-accent' : 'bg-surface-2 text-muted',
          )}
        >
          {listening ? <Mic aria-hidden size={36} /> : <MicOff aria-hidden size={36} />}
        </span>
        <p className="text-[15px] font-medium" role="status" aria-live="polite">
          {status}
        </p>
      </div>

      <ListGroup footer={t('eter.switchFooter')}>
        <SwitchRow
          icon={<Radio aria-hidden size={18} />}
          title={t('settings.eter')}
          subtitle={t('settings.eterHint')}
          checked={enabled}
          onChange={(eterListen) => setSettings({ eterListen })}
        />
      </ListGroup>

      <ListGroup title={t('eter.safeTitle')}>
        <div className="flex flex-col gap-4 p-4 text-[15px]">
          <p className="flex items-start gap-3">
            <Lock aria-hidden size={20} className="mt-0.5 shrink-0 text-accent-fg" />
            {t('eter.safeLocal')}
          </p>
          <p className="flex items-start gap-3">
            <ShieldCheck aria-hidden size={20} className="mt-0.5 shrink-0 text-ok-fg" />
            {t('eter.safeSigned')}
          </p>
          <p className="flex items-start gap-3">
            <Mic aria-hidden size={20} className="mt-0.5 shrink-0 text-muted" />
            {t('eter.safeVisible')}
          </p>
        </div>
      </ListGroup>
    </div>
  );
}
