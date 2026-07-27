// The design system, rendered.
//
// Dev-only, behind ?design=1. A swatch page proves nothing on its own, so every
// primitive here is shown with the content it will actually carry: real piece
// titles at their real length, a score for a piece that is genuinely half
// learned, and the theme switcher live so both themes are checked in one pass
// rather than one being quietly left to rot.

import { useState } from 'react';
import { applyTheme, loadTheme, THEMES, type ThemeId } from './theme';

/** How a note is marked on the score itself. */
const MARKS = [
  { mark: 'known', label: 'Read on sight' },
  { mark: 'worked', label: 'Worked out' },
  { mark: 'fumbled', label: 'Fumbled' },
  { mark: 'unplayed', label: 'Not yet played' },
] as const;

const WEAK = [
  { note: 'F♯4', accuracy: 0.42, aside: 'misses 6 in 10' },
  { note: 'A5', accuracy: 0.55, aside: 'hesitates 1.4s' },
  { note: 'E3', accuracy: 0.68, aside: 'hesitates 1.1s' },
];

/* Real iPhone viewports in CSS pixels. Reviewing a music-desk interface in a
   1700px desktop window is how you ship type nobody can read from the bench. */
const DEVICES = [
  { id: 'landscape', name: 'iPhone landscape', w: 874, h: 402, distance: 'propped' },
  { id: 'portrait', name: 'iPhone portrait', w: 402, h: 874, distance: 'hand' },
  { id: 'desktop', name: 'Desktop', w: 0, h: 0, distance: 'hand' },
] as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <div className="ds-eyebrow">{title}</div>
      {children}
    </section>
  );
}

function Meter({ value }: { value: number }) {
  return (
    <div className="ds-meter">
      <div className="ds-meter__fill" style={{ width: `${Math.round(value * 100)}%` }} />
    </div>
  );
}

export function DesignPreview() {
  const [theme, setTheme] = useState<ThemeId>(loadTheme);
  const [device, setDevice] = useState<(typeof DEVICES)[number]['id']>('landscape');

  const pick = (id: ThemeId) => {
    setTheme(id);
    applyTheme(id);
  };

  const current = DEVICES.find((d) => d.id === device)!;
  const framed = current.w > 0;

  const content = (
    <div
      data-distance={current.distance}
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
      <Section title="Score for a piece">
        <div
          className="ds-surface"
          style={{
            padding: 'var(--space-6)',
            display: 'grid',
            gap: 'var(--space-6)',
            maxWidth: 560,
          }}
        >
          <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
            <div className="ds-score">
              <span className="ds-score__value">51%</span>
              <span className="ds-eyebrow">of this piece you can read on sight</span>
            </div>
            <Meter value={0.51} />
            <div
              style={{
                fontFamily: 'var(--font-title)',
                fontSize: 'var(--text-sm)',
                color: 'var(--room-ink-muted)',
              }}
            >
              18 of 35 notes, played right first time and without hunting for them.
            </div>
          </div>

          <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
            <div className="ds-eyebrow">What's costing you</div>
            {WEAK.map((w) => (
              <div key={w.note} className="ds-note">
                <span className="ds-note__name">{w.note}</span>
                <Meter value={w.accuracy} />
                <span className="ds-note__aside">{w.aside}</span>
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Rows">
        <div className="ds-surface">
          {[
            { title: 'Prelude in C major, BWV 846', sub: '51% read on sight', meta: '51%' },
            { title: 'Gymnopédie No. 1', sub: 'Not started', meta: '—' },
            {
              title: 'The Entertainer (arr. for beginners, simplified)',
              sub: '3 fumbled · yesterday',
              meta: '44%',
            },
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

      <Section title="Paper, and how notes are marked on it">
        <div
          className="ds-paper"
          style={{ padding: 'var(--space-6)', display: 'grid', gap: 'var(--space-4)' }}
        >
          <div className="ds-eyebrow">Now playing</div>
          <div
            style={{
              fontFamily: 'var(--font-title)',
              fontSize: 'var(--text-xl)',
              color: 'var(--paper-ink)',
            }}
          >
            Minuet in G major
          </div>
          <div
            style={{
              fontFamily: 'var(--font-title)',
              fontSize: 'var(--text-sm)',
              color: 'var(--paper-ink-muted)',
            }}
          >
            Christian Petzold, once attributed to J. S. Bach
          </div>
          <hr style={{ border: 0, borderTop: '1px solid var(--paper-line)', margin: 0 }} />
          {/* The marks belong on paper, which is the only place they ever appear. */}
          <div style={{ display: 'flex', gap: 'var(--space-6)', flexWrap: 'wrap' }}>
            {MARKS.map((m) => (
              <span
                key={m.mark}
                style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}
              >
                <span
                  style={{
                    width: 13,
                    height: 10,
                    borderRadius: '50%',
                    transform: 'rotate(-20deg)',
                    background: m.mark === 'unplayed' ? 'transparent' : `var(--mark-${m.mark})`,
                    boxShadow:
                      m.mark === 'unplayed' ? `inset 0 0 0 1.5px var(--mark-unplayed)` : 'none',
                  }}
                />
                <span
                  style={{
                    fontFamily: 'var(--font-label)',
                    fontSize: 'var(--text-xs)',
                    letterSpacing: 'var(--tracking-wide)',
                    color: 'var(--paper-ink-muted)',
                  }}
                >
                  {m.label}
                </span>
              </span>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Stats and fields">
        <div
          className="ds-surface"
          style={{
            padding: 'var(--space-5)',
            display: 'flex',
            gap: 'var(--space-10)',
            flexWrap: 'wrap',
          }}
        >
          <div className="ds-stat">
            <span className="ds-stat__value">12</span>
            <span className="ds-eyebrow">Pieces on the shelf</span>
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
              Pieces land here when you play them, or when you add one from the catalogue because
              you want to learn it.
            </div>
            <button className="ds-btn is-primary">Browse the catalogue</button>
          </div>
        </div>
      </Section>
    </div>
  );

  return (
    <div
      style={{
        minHeight: '100%',
        background: '#0a0a0a',
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
        alignItems: 'flex-start',
      }}
    >
      <div
        style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}
        data-distance="hand"
      >
        <div className="ds-seg" role="group" aria-label="Theme">
          {THEMES.map((t) => (
            <button key={t.id} aria-pressed={theme === t.id} onClick={() => pick(t.id)}>
              {t.name}
            </button>
          ))}
        </div>
        <div className="ds-seg" role="group" aria-label="Device">
          {DEVICES.map((d) => (
            <button key={d.id} aria-pressed={device === d.id} onClick={() => setDevice(d.id)}>
              {d.name}
            </button>
          ))}
        </div>
        <span style={{ color: '#8c7f68', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
          {framed ? `${current.w}×${current.h} · ${current.distance}` : 'unconstrained'}
        </span>
      </div>

      {framed ? (
        // Exact CSS-pixel dimensions, not a scaled mock — what the phone gets.
        <div
          style={{
            width: current.w,
            height: current.h,
            overflow: 'auto',
            outline: '1px solid #3a3229',
            flexShrink: 0,
          }}
        >
          {content}
        </div>
      ) : (
        <div style={{ alignSelf: 'stretch' }}>{content}</div>
      )}
    </div>
  );
}
