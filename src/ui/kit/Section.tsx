import type { ReactNode } from 'react';

/**
 * A titled group of rows.
 *
 * The heading is the tracked-out caps label the design leans on; the rows sit in
 * a bordered card so a list reads as one object rather than a stack of buttons.
 */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 font-label text-2xs font-medium uppercase tracking-caps text-ink-muted">
        {title}
      </h2>
      <div className="overflow-hidden rounded-sharp border border-room-line bg-room-raised">
        {children}
      </div>
    </section>
  );
}
