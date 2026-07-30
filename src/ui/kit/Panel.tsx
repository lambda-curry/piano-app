import type { ReactNode } from 'react';
import { cx } from './cx';

/**
 * Controls beside the music, or under it.
 *
 * One component for both because it is one idea in two postures: a bottom sheet
 * upright, a right-hand rail once the viewport is wider than it is tall, where
 * vertical space is the scarce resource and the staff wants all of it.
 *
 * `justify-content: safe center` rather than plain `center` — with plain
 * centring, content taller than the rail is clipped at both ends and the
 * overflow cannot be scrolled to, which once hid the Start button entirely on a
 * landscape phone.
 *
 * Insets on every side, because this is the surface that touches whichever edge
 * the hardware intrudes on: the home indicator upright, and the notch or the
 * rounded corner once it becomes the right-hand rail.
 *
 * As a rail it also *grows* by the side inset rather than absorbing it. Padding
 * alone kept the rail 236px wide and took the inset out of the content box —
 * 44px a side leaves 120px, and the head row does not shrink, so the way out
 * overflowed the padding and sat back under the notch it was meant to clear.
 * Its left edge is interior in this posture and needs no inset at all.
 */
export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      // A stable hook for the layout tests. They used to select the rail by its
      // width utility, which coupled them to a class name that had to change the
      // moment the rail's width did.
      data-panel=""
      className={cx(
        'flex flex-col gap-2.5 border-t border-room-line bg-room-raised',
        'pt-3 pb-[calc(0.875rem+var(--safe-bottom))]',
        'pl-[calc(0.875rem+var(--safe-left))] pr-[calc(0.875rem+var(--safe-right))]',
        'landscape:pt-[calc(0.75rem+var(--safe-top))] landscape:pl-3.5',
        'landscape:w-[calc(14.75rem+var(--safe-right))] landscape:shrink-0 landscape:overflow-y-auto',
        'landscape:border-t-0 landscape:border-l landscape:[justify-content:safe_center]',
        className,
      )}
    >
      {children}
    </div>
  );
}
