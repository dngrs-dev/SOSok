import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ok' | 'queue' | 'empty' | 'ghost';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent border-accent',
  secondary: 'bg-surface-2 text-fg border-line',
  danger: 'bg-danger-strong text-on-danger border-danger-strong',
  ok: 'bg-ok text-black border-ok',
  queue: 'bg-queue text-black border-queue',
  empty: 'bg-empty text-black border-empty',
  ghost: 'bg-transparent text-fg border-transparent',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  icon?: ReactNode;
  block?: boolean;
  size?: 'md' | 'lg';
}

/** Large touch target (>= 56 px), always icon + label. */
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
        'inline-flex min-h-touch items-center justify-center gap-2 rounded-2xl border-2 px-4 font-bold',
        'transition-transform active:scale-[0.97] disabled:opacity-50',
        size === 'lg' ? 'py-4 text-xl' : 'py-2 text-lg',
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
