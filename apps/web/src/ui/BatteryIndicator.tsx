import { Zap } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { batteryTone, useBattery, type BatteryTone } from './battery';

/** Fill colours: light to dark of one hue. */
const FILLS: Record<BatteryTone, [string, string]> = {
  ok: ['#5ee27e', '#30d158'],
  low: ['#ffbb4d', '#ff9f0a'],
  critical: ['#ff7a72', '#ff453a'],
};

/** Inner area of the battery body, in viewBox units. */
const INNER = { x: 3, y: 3, width: 25, height: 12 };

/**
 * Battery level in the top bar (PLAN.md F9): a small battery with the
 * percentage inside and a bolt while charging. Tapping it opens Settings.
 * Shown only where the Battery Status API exists (Chrome on Android).
 */
export function BatteryIndicator({ settings }: { settings: string }) {
  const { t } = useTranslation();
  const battery = useBattery();
  // Plain characters only: the id goes into url(#…) references.
  const id = `battery${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  if (!battery) return null;
  const level = Math.round(battery.level * 100);
  const [light, dark] = FILLS[batteryTone(battery.level)];
  const fillWidth = (INNER.width * level) / 100;
  const label = t(battery.charging ? 'battery.charging' : 'battery.level', { level });
  return (
    <Link
      to={settings}
      aria-label={label}
      title={label}
      className="flex h-10 shrink-0 items-center gap-0.5 rounded-full px-1.5 active:bg-surface-2"
    >
      {battery.charging && <Zap aria-hidden size={14} className="fill-current text-fg" />}
      <svg aria-hidden viewBox="0 0 34 18" width={36} height={19}>
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={light} />
            <stop offset="1" stopColor={dark} />
          </linearGradient>
        </defs>
        <rect
          x={1}
          y={1}
          width={29}
          height={16}
          rx={4}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          className="text-muted"
        />
        <rect x={31} y={6} width={2.5} height={6} rx={1} className="fill-muted" />
        {level > 0 && (
          <rect {...INNER} width={Math.max(2, fillWidth)} rx={2} fill={`url(#${id}-fill)`} />
        )}
        {/* An outline in the bar colour keeps the number readable on the fill and off it. */}
        <text
          x={INNER.x + INNER.width / 2}
          y={12.6}
          textAnchor="middle"
          fontSize={10}
          fontWeight={700}
          strokeWidth={2}
          strokeLinejoin="round"
          className="fill-fg stroke-surface"
          style={{ fontVariantNumeric: 'tabular-nums', paintOrder: 'stroke' }}
        >
          {level}
        </text>
      </svg>
    </Link>
  );
}
