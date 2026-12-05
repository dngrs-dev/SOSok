import type { LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router';
import { cn } from './cn';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Small red dot (e.g. reports waiting to be sent). */
  badge?: number;
}

/** Native tab bar: icon + short label, the current tab in the accent colour. */
export function BottomNav({ items, label }: { items: NavItem[]; label: string }) {
  return (
    <nav
      aria-label={label}
      className="safe-bottom border-t border-line bg-surface/95 backdrop-blur"
    >
      <ul className="flex">
        {items.map(({ to, label: text, icon: Icon, end, badge }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
                  isActive ? 'text-accent-fg' : 'text-muted',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon aria-hidden size={24} strokeWidth={isActive ? 2.4 : 1.9} />
                  <span>{text}</span>
                  {badge ? (
                    <span className="absolute top-1.5 left-1/2 ml-2 min-w-[18px] rounded-full bg-danger-strong px-1 text-center text-[11px] leading-[18px] font-semibold text-on-danger">
                      {badge}
                    </span>
                  ) : null}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
