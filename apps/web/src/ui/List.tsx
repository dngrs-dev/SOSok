import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from './cn';

/** Native grouped list (iOS settings / Android preference style). */
export function ListGroup({
  title,
  footer,
  children,
  className,
}: {
  title?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('flex flex-col gap-1.5', className)}>
      {title && (
        <h2 className="px-4 text-[13px] font-medium tracking-wide text-muted uppercase">{title}</h2>
      )}
      <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">{children}</div>
      {footer && <p className="px-4 text-[13px] text-muted">{footer}</p>}
    </section>
  );
}

interface RowProps {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Right side: a value, switch or badge. */
  trailing?: ReactNode;
  tone?: 'default' | 'accent' | 'danger';
  className?: string;
}

function RowBody({
  icon,
  title,
  subtitle,
  trailing,
  tone = 'default',
  chevron,
}: RowProps & { chevron?: boolean }) {
  return (
    <>
      {icon && (
        <span
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-lg',
            tone === 'danger' ? 'bg-danger-strong text-on-danger' : 'bg-accent text-on-accent',
          )}
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'block text-base',
            tone === 'accent' && 'text-accent-fg',
            tone === 'danger' && 'text-danger',
          )}
        >
          {title}
        </span>
        {subtitle && <span className="block text-sm text-muted">{subtitle}</span>}
      </span>
      {trailing}
      {chevron && <ChevronRight aria-hidden size={18} className="shrink-0 text-muted" />}
    </>
  );
}

const ROW = 'flex min-h-touch w-full items-center gap-3 px-4 py-2.5 text-left';

/** A tappable row that navigates. */
export function LinkRow({ to, ...props }: RowProps & { to: string }) {
  return (
    <Link to={to} className={cn(ROW, 'active:bg-surface-2', props.className)}>
      <RowBody {...props} chevron />
    </Link>
  );
}

/** A tappable row that runs an action. */
export function ButtonRow({
  onClick,
  disabled,
  ...props
}: RowProps & { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(ROW, 'active:bg-surface-2 disabled:opacity-40', props.className)}
    >
      <RowBody {...props} chevron={props.tone !== 'danger' && !props.trailing} />
    </button>
  );
}

/** A static row (value on the right). */
export function Row(props: RowProps) {
  return (
    <div className={cn(ROW, props.className)}>
      <RowBody {...props} />
    </div>
  );
}

/** A row with a switch; the whole row toggles it. */
export function SwitchRow({
  checked,
  onChange,
  ...props
}: RowProps & { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={cn(ROW, 'cursor-pointer', props.className)}>
      <RowBody {...props} />
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={cn(
          'relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors',
          'peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--sos-focus)]',
          checked ? 'bg-ok' : 'bg-surface-2',
        )}
      >
        <span
          className={cn(
            'absolute top-[2px] left-[2px] size-[27px] rounded-full bg-white shadow transition-transform',
            checked && 'translate-x-5',
          )}
        />
      </span>
    </label>
  );
}

/** Two or three options as a native segmented control. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('flex rounded-xl bg-surface-2 p-1', disabled && 'opacity-50')}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            'min-h-10 flex-1 rounded-lg px-3 text-sm font-medium',
            o.value === value ? 'bg-surface text-fg shadow' : 'text-muted',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
