import { Info, Megaphone, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { dismissHeard, useEter } from '@/channels/useEterListener';
import { cn } from '@/ui/cn';

const ICONS = { alert: TriangleAlert, resource_update: Megaphone, info: Info } as const;

/**
 * An HQ announcement the phone just heard as sound, over the whole screen.
 * It flashes and the phone vibrates: someone who cannot hear the siren still
 * notices it. "Rozumiem" closes it; the announcement stays in the banner.
 */
export function EterAlert() {
  const { t } = useTranslation();
  const heard = useEter((s) => s.heard);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!heard) return;
    button.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismissHeard();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [heard]);

  if (!heard) return null;
  const alert = heard.kind === 'alert';
  const Icon = ICONS[heard.kind];

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="eter-alert-title"
      aria-describedby="eter-alert-text"
      className={cn(
        'eter-alert safe-top fixed inset-0 z-[60] flex flex-col px-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]',
        alert ? 'bg-danger-strong text-on-danger' : 'bg-surface text-fg',
      )}
    >
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <span
          className={cn(
            'eter-alert__ring flex size-24 items-center justify-center rounded-full',
            alert ? 'bg-on-danger/15' : 'bg-accent/15 text-accent-fg',
          )}
        >
          <Icon aria-hidden size={52} />
        </span>
        <p id="eter-alert-title" className="text-[15px] font-semibold tracking-wide uppercase">
          {t(`broadcast.${heard.kind}`)} · {t('eter.heardBySound')}
        </p>
        <p id="eter-alert-text" className="text-[28px] leading-tight font-bold break-words">
          {heard.text}
        </p>
        <p className="flex items-center gap-2 text-[15px] font-medium">
          <ShieldCheck aria-hidden size={18} />
          {t('broadcast.verified')}
        </p>
      </div>
      <button
        ref={button}
        type="button"
        onClick={dismissHeard}
        className={cn(
          'min-h-touch-lg w-full rounded-2xl text-[17px] font-semibold',
          alert ? 'bg-on-danger text-danger-strong' : 'bg-accent text-on-accent',
        )}
      >
        {t('eter.understood')}
      </button>
    </div>
  );
}
