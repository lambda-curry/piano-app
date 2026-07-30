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
 * full width of a tablet is a title nobody's eye tracks back from.
 *
 * All four insets are cleared, not just the bottom. In landscape on a notched
 * phone the *side* inset is the large one — around 44px — and the top-right
 * action is what lands under it, which is the control for getting back out.
 */
export function Screen({ title, action, children }: Props) {
  return (
    <div
      className={
        'mx-auto max-w-3xl ' +
        'pt-[calc(1.25rem+var(--safe-top))] pb-[calc(1.5rem+var(--safe-bottom))] ' +
        'pl-[calc(1rem+var(--safe-left))] pr-[calc(1rem+var(--safe-right))]'
      }
    >
      <header className="mb-5 flex items-center justify-between gap-4">
        <h1 className="font-title text-2xl tracking-tight text-ink">{title}</h1>
        {action}
      </header>
      {children}
    </div>
  );
}
