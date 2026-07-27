import type { ReactNode } from 'react';
import { cx } from './cx';

interface Props {
  title: string;
  /** Secondary line: progress, composer, when it was last played. */
  sub?: ReactNode;
  /** Right-hand figure — a score, a count. */
  meta?: ReactNode;
  /** Fraction 0–1. Omitted entirely rather than shown at zero. */
  progress?: number;
  onClick?: () => void;
  /** An ActionMenu, rendered outside the button so it isn't nested in one. */
  action?: ReactNode;
  className?: string;
}

/**
 * A piece in a list — the most repeated element in the app.
 *
 * One component across shelf, library and catalogue. They previously drifted
 * apart because each screen wrote its own markup against shared class names,
 * which is exactly the drift a component prevents.
 */
export function PieceRow({ title, sub, meta, progress, onClick, action, className }: Props) {
  return (
    <div className={cx('flex items-center border-b border-room-line last:border-b-0', className)}>
      <button
        type="button"
        onClick={onClick}
        className={cx(
          'flex flex-1 min-w-0 items-center gap-4 px-4 py-3 text-left cursor-pointer',
          'min-h-(--hit-target) transition-colors hover:bg-accent-soft',
          'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          {/* Real catalogue titles are long; truncation is the norm here. */}
          <span className="truncate font-title text-md font-medium text-ink">{title}</span>
          {sub && <span className="font-label text-xs tracking-wide text-ink-muted">{sub}</span>}
          {progress !== undefined && (
            <span className="mt-1 h-0.5 w-full overflow-hidden rounded-full bg-room-sunken">
              <span
                className="block h-full bg-accent"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </span>
          )}
        </span>

        {meta && (
          <span className="shrink-0 font-mono text-sm tabular-nums text-ink-muted">{meta}</span>
        )}
        <span aria-hidden className="shrink-0 text-lg text-room-line">
          ›
        </span>
      </button>
      {action}
    </div>
  );
}
