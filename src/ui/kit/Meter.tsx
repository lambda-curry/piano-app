import { cx } from './cx';

/** A proportion, 0–1. Thin by design: it labels a row, it isn't the content. */
export function Meter({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cx('block h-1 overflow-hidden rounded-full bg-room-sunken', className)}>
      <span
        className="block h-full bg-accent"
        style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }}
      />
    </span>
  );
}
