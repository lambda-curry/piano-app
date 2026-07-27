import type { ButtonHTMLAttributes } from 'react';
import { cx } from './cx';

type Variant = 'default' | 'primary' | 'quiet' | 'danger';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'md' | 'sm';
  block?: boolean;
}

/**
 * The one button in the app.
 *
 * Sizing comes from --hit-target rather than a literal, so it grows with the
 * viewing distance: the same control is 44px in the hand and 56px propped on a
 * music desk, where hands leave the keys to reach it.
 */
const BASE =
  'inline-flex items-center justify-center gap-2 cursor-pointer rounded-sharp border ' +
  'font-label font-medium uppercase tracking-label transition-colors ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ' +
  'disabled:opacity-45 disabled:cursor-default active:translate-y-px';

const VARIANTS: Record<Variant, string> = {
  default: 'bg-room-raised border-room-line text-ink hover:border-ink-faint',
  primary: 'bg-accent border-accent text-accent-ink hover:brightness-110',
  quiet: 'bg-transparent border-transparent text-ink-muted hover:bg-accent-soft hover:text-ink',
  danger: 'bg-transparent border-fumbled/40 text-fumbled hover:bg-fumbled/10',
};

export function Button({ variant = 'default', size = 'md', block, className, ...rest }: Props) {
  return (
    <button
      className={cx(
        BASE,
        VARIANTS[variant],
        size === 'md' ? 'min-h-(--hit-target) px-5 text-sm' : 'min-h-8 px-3 text-2xs',
        block && 'w-full',
        className,
      )}
      {...rest}
    />
  );
}
