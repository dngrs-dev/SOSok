import { Map, Megaphone, Radio, WifiOff, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from './cn';
import { setSettings, useSettings } from './settings';

const SLIDES: Array<{ key: string; icon: LucideIcon }> = [
  { key: 'map', icon: Map },
  { key: 'report', icon: Megaphone },
  { key: 'offline', icon: WifiOff },
  { key: 'sound', icon: Radio },
];

/**
 * Short intro (PLAN.md M1 P2). Always skippable with one tap. The last screen
 * offers to turn on listening for HQ announcements ("Eter", F5).
 */
export function Onboarding() {
  const { t } = useTranslation();
  const done = useSettings((s) => s.onboardingDone);
  const [i, setI] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!done) heading.current?.focus();
  }, [done, i]);

  // Resident onboarding; HQ laptops open /sztab directly and skip it.
  const path = window.location.pathname;
  if (done || path.startsWith('/sztab') || path === '/demo') return null;
  const slide = SLIDES[i]!;
  const last = i === SLIDES.length - 1;
  const finish = () => {
    setI(0);
    setSettings({ onboardingDone: true });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onb-title"
      className="safe-top safe-bottom app-frame fixed inset-0 z-50 flex flex-col bg-bg px-6 pt-4 pb-6 text-fg"
    >
      <div className="flex justify-end">
        <button
          type="button"
          onClick={finish}
          className="min-h-touch rounded-full px-4 text-base font-medium text-accent-fg"
        >
          {t('onboarding.skip')}
        </button>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <span className="flex size-28 items-center justify-center rounded-full bg-surface">
          <slide.icon aria-hidden size={56} strokeWidth={1.75} className="text-accent-fg" />
        </span>
        <h1
          id="onb-title"
          ref={heading}
          tabIndex={-1}
          className="text-[26px] leading-tight font-bold outline-none"
        >
          {t(`onboarding.${slide.key}.title`)}
        </h1>
        <p className="max-w-xs text-[17px] text-muted">{t(`onboarding.${slide.key}.body`)}</p>
      </div>
      <div className="mb-4 flex justify-center gap-2" aria-hidden>
        {SLIDES.map((s, n) => (
          <span
            key={s.key}
            className={cn(
              'h-2 rounded-full transition-all',
              n === i ? 'w-6 bg-accent' : 'w-2 bg-line',
            )}
          />
        ))}
      </div>
      <button
        type="button"
        onClick={() => {
          if (!last) return setI(i + 1);
          // Asks for the microphone right away, while the user is choosing it.
          setSettings({ eterListen: true });
          finish();
        }}
        className="min-h-touch-lg w-full rounded-xl bg-accent text-[17px] font-semibold text-on-accent"
      >
        {last ? t('onboarding.listenStart') : t('onboarding.next')}
      </button>
      {last && (
        <button
          type="button"
          onClick={finish}
          className="mt-2 min-h-touch w-full rounded-xl text-base font-medium text-accent-fg"
        >
          {t('onboarding.start')}
        </button>
      )}
    </div>
  );
}
