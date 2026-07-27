import type { ReactNode } from 'react';

interface Props {
  title: string;
  /** Top-right control — usually navigation to a sibling screen. */
  action?: ReactNode;
  children: ReactNode;
}

/**
 * The page shell every non-practice screen shares.
 *
 * Constrained width because these are read lists, and a title line that runs the
 * full width of a tablet is a title nobody's eye tracks back from. Bottom
 * padding clears the home indicator.
 */
export function Screen({ title, action, children }: Props) {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <header className="mb-5 flex items-center justify-between gap-4">
        <h1 className="font-title text-2xl tracking-tight text-ink">{title}</h1>
        {action}
      </header>
      {children}
    </div>
  );
}
