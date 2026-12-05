import type { LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router';
import { cn } from './cn';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  emphasis?: boolean;
}

/** Bottom tab bar: icon + label, 64 px high, current tab clearly marked. */
export function BottomNav({ items, label }: { items: NavItem[]; label: string }) {
  return (
    <nav aria-label={label} className="safe-bottom border-t-2 border-line bg-surface">
      <ul className="flex">
        {items.map(({ to, label: text, icon: Icon, end, emphasis }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex min-h-16 flex-col items-center justify-center gap-0.5 px-1 text-sm font-bold',
                  emphasis ? 'm-1 rounded-2xl bg-danger-strong text-on-danger' : 'text-fg',
                  emphasis && isActive && 'ring-4 ring-accent',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'flex h-8 w-14 items-center justify-center rounded-full',
                      isActive && !emphasis && 'bg-accent text-on-accent',
                    )}
                  >
                    <Icon aria-hidden size={26} strokeWidth={isActive ? 2.75 : 2} />
                  </span>
                  <span className={cn(isActive && !emphasis && 'underline underline-offset-4')}>
                    {text}
                  </span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
