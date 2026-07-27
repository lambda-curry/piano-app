/**
 * A single figure with its name under it.
 *
 * Mono and tabular so a row of these keeps its columns as the numbers change,
 * and light-weight because the number should read as a quantity rather than a
 * headline.
 */
export function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="flex flex-1 flex-col items-center gap-1 rounded-sharp border border-room-line bg-room-raised p-4">
      <span className="font-mono text-2xl font-light tabular-nums text-ink">{value}</span>
      <span className="font-label text-2xs uppercase tracking-caps text-ink-muted">{label}</span>
    </div>
  );
}
