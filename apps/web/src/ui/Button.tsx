import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export type ButtonVariant =
  'primary' | 'secondary' | 'danger' | 'ok' | 'queue' | 'empty' | 'ghost' | 'tinted';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent',
  secondary: 'bg-surface-2 text-fg',
  danger: 'bg-danger-strong text-on-danger',
  ok: 'bg-ok text-black',
  queue: 'bg-queue text-black',
  empty: 'bg-empty text-black',
  ghost: 'bg-transparent text-accent-fg',
  tinted: 'bg-surface text-accent-fg',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  icon?: ReactNode;
  block?: boolean;
  /** `md` 48 px, `lg` 56 px (primary and SOS actions). */
  size?: 'md' | 'lg';
}

/** Native-style button: rounded, no borders, icon + label, 48 px minimum. */
export function Button({
  variant = 'secondary',
  icon,
  block,
  size = 'md',
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl px-4 font-semibold',
        'transition active:scale-[0.98] active:opacity-80 disabled:opacity-40',
        size === 'lg' ? 'min-h-touch-lg text-[17px]' : 'min-h-touch text-base',
        block && 'w-full',
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}
