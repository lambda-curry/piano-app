import { cx } from './cx';

interface Option<T> {
  value: T;
  label: string;
  /** Shown on hover and to screen readers when the label is an abbreviation. */
  title?: string;
}

interface Props<T extends string | number> {
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  /**
   * Stack vertically. The landscape practice rail is a narrow column, so its
   * pickers read as a list; the tempo ladder stays horizontal because four
   * stacked rungs push the start button off a phone screen.
   */
  stacked?: boolean;
  className?: string;
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  stacked,
  className,
}: Props<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cx(
        'flex gap-0.5 rounded-sharp border border-room-line bg-room-sunken p-0.5',
        stacked && 'flex-col',
        className,
      )}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'flex-1 cursor-pointer rounded-sharp px-3 font-label text-2xs font-medium uppercase',
            'tracking-label transition-colors min-h-(--hit-target)',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
            value === o.value
              ? 'bg-accent text-accent-ink'
              : 'text-ink-muted hover:bg-accent-soft hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
