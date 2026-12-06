/**
 * `/demo`: hidden page that gets a phone ready for the presentation. Not
 * linked anywhere. Shows whether the phone can take part (server, HQ key,
 * nothing waiting) and puts it back to a clean, recording-ready state.
 */
import { CircleCheck, CircleX, RotateCcw, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { core, currentDataset, resetLocalData, setVolunteerAvailable, useSyncStatus } from '@/data';
import { Button } from '@/ui/Button';
import { ListGroup, Row } from '@/ui/List';
import { setSettings, useSettings } from '@/ui/settings';
import { formatAgo, useNow } from '@/ui/time';
import { toast } from '@/ui/toast';

function Check({ ok }: { ok: boolean }) {
  const { t } = useTranslation();
  return ok ? (
    <CircleCheck aria-label={t('demo.yes')} className="shrink-0 text-ok-fg" size={22} />
  ) : (
    <CircleX aria-label={t('demo.no')} className="shrink-0 text-danger" size={22} />
  );
}

export function DemoRoom() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const status = useSyncStatus();
  const now = useNow(5_000);
  const [hqKey, setHqKey] = useState<boolean>();
  const [dataset, setDataset] = useState<string>();
  const [busy, setBusy] = useState(false);
  const eterListen = useSettings((x) => x.eterListen);

  useEffect(() => {
    // The page is the preparation step: never show the intro on top of it.
    setSettings({ onboardingDone: true });
  }, []);
  useEffect(() => {
    void core.getHq().then((hq) => setHqKey(Boolean(hq)));
    void currentDataset().then(setDataset);
  }, [status.lastSyncAt]);

  async function reset() {
    setBusy(true);
    try {
      await resetLocalData();
      toast('demo.resetDone');
    } catch {
      toast('demo.resetFailed', 'warning');
    } finally {
      setBusy(false);
    }
  }

  async function prepare() {
    setSettings({
      language: 'pl',
      theme: 'system',
      batterySaver: false,
      saverAuto: false,
      saverOptOut: false,
      onboardingDone: true,
      installDismissed: true,
      // Ola has to catch the HQ alarm by sound without touching the phone.
      eterListen: true,
    });
    await i18n.changeLanguage('pl');
    await setVolunteerAvailable(false);
    navigate('/');
  }

  return (
    <main className="app-frame flex min-h-full flex-col gap-6 bg-bg px-4 py-6">
      <header className="flex items-center gap-3">
        <Smartphone aria-hidden size={28} className="text-accent-fg" />
        <div>
          <h1 className="text-xl font-semibold">{t('demo.title')}</h1>
          <p className="text-sm text-muted">{t('demo.lead')}</p>
        </div>
      </header>

      <ListGroup title={t('demo.checks')}>
        <Row
          title={t('demo.server')}
          subtitle={
            status.lastSyncAt
              ? t('demo.lastSync', { ago: formatAgo(status.lastSyncAt, now, i18n.language) })
              : t('demo.neverSynced')
          }
          trailing={<Check ok={status.connection === 'online'} />}
        />
        <Row
          title={t('demo.hqKey')}
          subtitle={t('demo.hqKeyHint')}
          trailing={<Check ok={hqKey === true} />}
        />
        <Row
          title={t('demo.queue')}
          subtitle={t('sync.waiting', { count: status.queued })}
          trailing={<Check ok={status.queued === 0} />}
        />
        <Row
          title={t('demo.dataset')}
          subtitle={dataset ? dataset.slice(-6) : t('demo.noDataset')}
          trailing={<Check ok={Boolean(dataset)} />}
        />
        <Row title={t('demo.eter')} trailing={<Check ok={eterListen} />} />
      </ListGroup>

      <div className="flex flex-col gap-3">
        <Button
          variant="primary"
          size="lg"
          block
          icon={<RotateCcw aria-hidden size={20} />}
          disabled={busy}
          onClick={() => void reset()}
        >
          {t('demo.reset')}
        </Button>
        <p className="px-1 text-sm text-muted">{t('demo.resetHint')}</p>
        <Button variant="tinted" size="lg" block onClick={() => void prepare()}>
          {t('demo.prepare')}
        </Button>
        <p className="px-1 text-sm text-muted">{t('demo.prepareHint')}</p>
      </div>
    </main>
  );
}
