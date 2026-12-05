import { Map, Megaphone, WifiOff, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from './cn';
import { setSettings, useSettings } from './settings';

const SLIDES: Array<{ key: string; icon: LucideIcon }> = [
  { key: 'map', icon: Map },
  { key: 'report', icon: Megaphone },
  { key: 'offline', icon: WifiOff },
];

/** 3-screen intro (PLAN.md M1 P2). Always skippable with one tap. */
export function Onboarding() {
  const { t } = useTranslation();
  const done = useSettings((s) => s.onboardingDone);
  const [i, setI] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!done) heading.current?.focus();
  }, [done, i]);

  // Resident onboarding; HQ laptops open /sztab directly and skip it.
  if (done || window.location.pathname.startsWith('/sztab')) return null;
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
      className="safe-top safe-bottom fixed inset-0 z-50 flex flex-col bg-bg p-6 text-fg"
    >
      <div className="flex justify-end">
        <button
          type="button"
          onClick={finish}
          className="min-h-touch rounded-2xl px-4 text-lg font-bold underline underline-offset-4"
        >
          {t('onboarding.skip')}
        </button>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <slide.icon aria-hidden size={96} strokeWidth={1.75} className="text-accent" />
        <h1 id="onb-title" ref={heading} tabIndex={-1} className="text-3xl font-black outline-none">
          {t(`onboarding.${slide.key}.title`)}
        </h1>
        <p className="max-w-sm text-xl">{t(`onboarding.${slide.key}.body`)}</p>
      </div>
      <div className="mb-4 flex justify-center gap-2" aria-hidden>
        {SLIDES.map((s, n) => (
          <span
            key={s.key}
            className={cn('size-3 rounded-full', n === i ? 'bg-accent' : 'bg-surface-2')}
          />
        ))}
      </div>
      <button
        type="button"
        onClick={() => (last ? finish() : setI(i + 1))}
        className="min-h-touch w-full rounded-2xl bg-accent py-4 text-xl font-bold text-on-accent"
      >
        {last ? t('onboarding.start') : t('onboarding.next')}
      </button>
    </div>
  );
}
