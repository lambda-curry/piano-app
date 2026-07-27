// The design system, rendered.
//
// Dev-only, behind ?design=1. A swatch page proves nothing on its own, so every
// primitive here is shown with the content it will actually carry: real piece
// titles at their real length, a strip from a piece that is genuinely half
// learned, and the theme switcher live so both themes are checked in one pass
// rather than one being quietly left to rot.

import { useState } from 'react';
import { applyTheme, loadTheme, THEMES, type ThemeId } from './theme';

type Mark = 'known' | 'worked' | 'fumbled' | 'unplayed';

const MARKS: { mark: Mark; label: string; note: string }[] = [
  { mark: 'known', label: 'Known', note: 'Right, first time, promptly' },
  { mark: 'worked', label: 'Worked out', note: 'Right but slow, or fixed after a fumble' },
  { mark: 'fumbled', label: 'Fumbled', note: 'Wrong and left standing' },
  { mark: 'unplayed', label: 'Unplayed', note: 'Never met' },
];

/** Deterministic stand-in for a piece that is roughly half learned. */
function sampleBars(count: number): Mark[] {
  const cycle: Mark[] = ['known', 'known', 'worked', 'known', 'fumbled', 'known', 'worked', 'unplayed'];
  return Array.from({ length: count }, (_, i) =>
    // The back third of a piece is always the least practised part.
    i > count * 0.68 ? (i % 5 === 0 ? 'worked' : 'unplayed') : cycle[i % cycle.length],
  );
}

function Strip({ bars }: { bars: Mark[] }) {
  // Below ~5px a bar plus its gap stops being countable, and merging adjacent
  // bars of the same state into regions reads better than a picket fence.
  const dense = bars.length > 70;
  return (
    <div className={`ds-strip${dense ? ' is-dense' : ''}`}>
      {bars.map((mark, i) => (
        <div key={i} className="ds-strip__bar" data-mark={mark} />
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <div className="ds-eyebrow">{title}</div>
      {children}
    </section>
  );
}

export function DesignPreview() {
  const [theme, setTheme] = useState<ThemeId>(loadTheme);

  const pick = (id: ThemeId) => {
    setTheme(id);
    applyTheme(id);
  };

  return (
    <div
      style={{
        minHeight: '100%',
        background: 'var(--room)',
        color: 'var(--room-ink)',
        padding: 'var(--space-6)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-10)',
      }}
    >
      <header style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <div className="ds-title" style={{ fontSize: 'var(--text-2xl)' }}>
          Piano — design system
        </div>
        <div className="ds-seg" role="group" aria-label="Theme">
          {THEMES.map((t) => (
            <button key={t.id} aria-pressed={theme === t.id} onClick={() => pick(t.id)}>
              {t.name}
            </button>
          ))}
        </div>
      </header>

      <Section title="The four marks">
        <div className="ds-surface" style={{ padding: 'var(--space-5)', display: 'grid', gap: 'var(--space-4)' }}>
          {MARKS.map((m) => (
            <div key={m.mark} className="ds-key">
              <span className="ds-key__swatch">
                <span className="ds-key__mark" style={{ background: `var(--mark-${m.mark})` }} />
              </span>
              <span style={{ fontFamily: 'var(--font-title)', fontSize: 'var(--text-sm)' }}>
                {m.label}
              </span>
              <span style={{ fontFamily: 'var(--font-label)', fontSize: 'var(--text-xs)', letterSpacing: 'var(--tracking-wide)', color: 'var(--room-ink-muted)' }}>
                {m.note}
              </span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="The piece strip">
        <div className="ds-surface" style={{ padding: 'var(--space-5)', display: 'grid', gap: 'var(--space-6)' }}>
          <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
            <div className="ds-row__sub">Minuet in G — 32 bars, gapped</div>
            <Strip bars={sampleBars(32)} />
          </div>
          <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
            <div className="ds-row__sub">Für Elise — 124 bars, gapless</div>
            <Strip bars={sampleBars(124)} />
          </div>
        </div>
      </Section>

      <Section title="Rows">
        <div className="ds-surface">
          {[
            { title: 'Prelude in C major, BWV 846', sub: '18 of 35 bars known', meta: '51%' },
            { title: 'Gymnopédie No. 1', sub: 'Not started', meta: '—' },
            { title: 'The Entertainer (arr. for beginners, simplified)', sub: '3 fumbled · yesterday', meta: '44%' },
          ].map((r) => (
            <div key={r.title} className="ds-row" tabIndex={0}>
              <span className="ds-row__main">
                <span className="ds-row__title">{r.title}</span>
                <span className="ds-row__sub">{r.sub}</span>
              </span>
              <span className="ds-row__meta">
                <span className="ds-num">{r.meta}</span>
                <span>›</span>
              </span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Buttons">
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          <button className="ds-btn is-primary">Start playing</button>
          <button className="ds-btn">Add to shelf</button>
          <button className="ds-btn is-quiet">Cancel</button>
          <button className="ds-btn is-danger">Remove</button>
          <button className="ds-btn" disabled>
            Unavailable
          </button>
          <button className="ds-btn ds-btn--sm">Small</button>
        </div>
      </Section>

      <Section title="Paper">
        <div className="ds-paper" style={{ padding: 'var(--space-6)', display: 'grid', gap: 'var(--space-3)' }}>
          <div className="ds-eyebrow">Now playing</div>
          <div style={{ fontFamily: 'var(--font-title)', fontSize: 'var(--text-xl)', color: 'var(--paper-ink)' }}>
            Minuet in G major
          </div>
          <div style={{ fontFamily: 'var(--font-title)', fontSize: 'var(--text-sm)', color: 'var(--paper-ink-muted)' }}>
            Christian Petzold, once attributed to J. S. Bach
          </div>
          <hr style={{ border: 0, borderTop: '1px solid var(--paper-line)', margin: 0 }} />
          <Strip bars={sampleBars(32)} />
        </div>
      </Section>

      <Section title="Stats and fields">
        <div className="ds-surface" style={{ padding: 'var(--space-5)', display: 'flex', gap: 'var(--space-10)', flexWrap: 'wrap' }}>
          <div className="ds-stat">
            <span className="ds-stat__value">51%</span>
            <span className="ds-eyebrow">Played without hunting</span>
          </div>
          <div className="ds-stat">
            <span className="ds-stat__value">1.2s</span>
            <span className="ds-eyebrow">Slowest note</span>
          </div>
          <div style={{ flex: 1, minWidth: 220, alignSelf: 'center' }}>
            <input className="ds-field" placeholder="Paste a MusicXML link" />
          </div>
        </div>
      </Section>

      <Section title="Empty state">
        <div className="ds-surface">
          <div className="ds-empty">
            <div className="ds-empty__glyph">𝄞</div>
            <div className="ds-empty__title">Nothing on the shelf yet</div>
            <div className="ds-empty__body">
              Pieces land here when you play them, or when you add one from the catalogue because you
              want to learn it.
            </div>
            <button className="ds-btn is-primary">Browse the catalogue</button>
          </div>
        </div>
      </Section>
    </div>
  );
}
