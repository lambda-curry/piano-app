import type { ReactNode } from 'react';

/**
 * A titled group of rows.
 *
 * The heading is the tracked-out caps label the design leans on; the rows sit in
 * a bordered card so a list reads as one object rather than a stack of buttons.
 */
export function Section({
  title,
  aside,
  children,
}: {
  title: string;
  /** Right-aligned counterpart to the title — a count, a state. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 flex items-baseline justify-between gap-3 font-label text-2xs font-medium uppercase tracking-caps text-ink-muted">
        <span>{title}</span>
        {aside && <span className="font-mono normal-case tracking-normal">{aside}</span>}
      </h2>
      {/* Deliberately not clipping its contents: an action menu opens downward
          out of its row, and overflow-hidden here cut it off inside the card. */}
      <div className="rounded-sharp border border-room-line bg-room-raised">
        {children}
      </div>
    </section>
  );
}
