// Where the note is on the actual piano.
//
// The score says which note; it does not say which key, and for someone who
// doesn't yet know the keyboard those are different questions. The gap shows up
// the moment a piece leaves the five-finger position — Twinkle Twinkle reaches
// one note past it, and a player who doesn't already know to move their hand
// gets told "wrong" with no hint of what to do about it.
//
// Drawn for the range the piece actually uses rather than a full 88 keys, so on
// a phone the keys stay wide enough to read at arm's length.

import { cx } from './kit';

/** Semitones within an octave that are black keys. */
const BLACK = new Set([1, 3, 6, 8, 10]);

const isBlack = (midi: number) => BLACK.has(((midi % 12) + 12) % 12);

/** C, D, E… without the octave number — enough to find the key by. */
const LETTERS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const letterOf = (midi: number) => LETTERS[((midi % 12) + 12) % 12];

interface Props {
  /** Lowest and highest note the piece uses. */
  range: [number, number];
  /** Notes wanted right now. */
  expected: number[];
  /**
   * Notes the player has not been asked for before in this piece.
   *
   * Labelled, where familiar ones are not — a letter on every key is a keyboard
   * you read instead of learn, which is the opposite of the point.
   */
  fresh?: number[];
  /** Grown, for reading the letters from a music desk rather than a hand. */
  large?: boolean;
  onClick?: () => void;
  className?: string;
}

/** Widen to whole octaves so the drawing starts and ends on a C. */
function octaveBounds([low, high]: [number, number]): [number, number] {
  const from = Math.floor(low / 12) * 12;
  const to = Math.ceil((high + 1) / 12) * 12 - 1;
  return [from, to];
}

export function Keyboard({ range, expected, fresh = [], large, onClick, className }: Props) {
  const [from, to] = octaveBounds(range);
  const keys = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const whites = keys.filter((m) => !isBlack(m));

  const wanted = new Set(expected);
  const isNew = new Set(fresh);

  // Real keys are far longer than they are wide. Stretching a handful of them
  // across a phone gives slabs that read as anything but a piano, so the width
  // comes from the height instead and the whole thing is centred at whatever
  // size that lands on.
  const height = large ? 168 : 92;
  const keyWidth = height / 3.2;

  return (
    <button
      type="button"
      onClick={onClick}
      // Stops a tap here also counting as a tap on the score, which reveals the
      // controls over the top of the thing just tapped.
      onPointerDown={(e) => e.stopPropagation()}
      title={large ? 'Tap to shrink' : 'Tap to enlarge'}
      className={cx('relative block cursor-pointer select-none', className)}
      style={{ height, width: whites.length * keyWidth }}
    >
      {whites.map((midi, i) => (
        <div
          key={midi}
          className={cx(
            'absolute top-0 bottom-0 rounded-b-sharp border',
            // Translucent so the music keeps reading through it — this is a
            // reference laid over the score, not a panel covering it.
            wanted.has(midi) ? 'border-accent bg-accent/90' : 'border-paper-ink/15 bg-paper/55',
          )}
          style={{ left: i * keyWidth, width: keyWidth }}
        >
          {(wanted.has(midi) || isNew.has(midi)) && (
            <span
              className={cx(
                'absolute inset-x-0 bottom-1 text-center font-label',
                large ? 'text-sm' : 'text-2xs',
                wanted.has(midi) ? 'text-accent-ink' : 'text-paper-ink-muted',
              )}
            >
              {letterOf(midi)}
            </span>
          )}
        </div>
      ))}

      {keys.filter(isBlack).map((midi) => {
        // Sits between its neighbours: count the white keys below it.
        const before = whites.filter((w) => w < midi).length;
        return (
          <div
            key={midi}
            className={cx(
              'absolute top-0 h-[60%] rounded-b-sharp',
              wanted.has(midi) ? 'bg-accent' : 'bg-paper-ink/70',
            )}
            style={{
              left: before * keyWidth - keyWidth * 0.32,
              width: keyWidth * 0.64,
            }}
          />
        );
      })}
    </button>
  );
}
