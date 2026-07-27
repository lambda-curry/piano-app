import { useState, type ReactNode } from 'react';

/**
 * A section that stays folded away until it's wanted.
 *
 * The practice rail is about 390px tall on a landscape phone, and every control
 * left permanently visible pushes the Start button further off the bottom. Set
 * -once preferences and developer tools both belong behind one of these.
 */
export function Disclosure({
  label,
  children,
  defaultOpen = false,
}: {
  label: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <>
      <button
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="cursor-pointer text-left font-label text-2xs uppercase tracking-caps text-ink-muted hover:text-ink"
      >
        {label} {open ? '▾' : '▸'}
      </button>
      {open && children}
    </>
  );
}
