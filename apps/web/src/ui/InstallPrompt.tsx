import { Download, Share, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { isIosSafari, promptInstall, useInstall } from './install';
import { setSettings, useSettings } from './settings';

/** "Zainstaluj SOSok" banner (PLAN.md F1). */
export function InstallPrompt() {
  const { t } = useTranslation();
  const deferred = useInstall((s) => s.deferred);
  const installed = useInstall((s) => s.installed);
  const dismissed = useSettings((s) => s.installDismissed);
  const ios = isIosSafari();

  if (installed || dismissed || (!deferred && !ios)) return null;

  return (
    <div className="mx-3 mb-2 flex items-center gap-3 rounded-2xl bg-surface p-3 shadow-sm">
      {ios ? (
        <Share aria-hidden size={22} className="shrink-0 text-accent-fg" />
      ) : (
        <Download aria-hidden size={22} className="shrink-0 text-accent-fg" />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold">{t('install.title')}</p>
        <p className="text-sm text-muted">{ios ? t('install.ios') : t('install.body')}</p>
      </div>
      {!ios && (
        <button
          type="button"
          onClick={() => void promptInstall()}
          className="min-h-touch rounded-full bg-accent px-4 text-sm font-semibold text-on-accent"
        >
          {t('install.action')}
        </button>
      )}
      <button
        type="button"
        onClick={() => setSettings({ installDismissed: true })}
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted"
        aria-label={t('common.close')}
      >
        <X aria-hidden size={18} />
      </button>
    </div>
  );
}
