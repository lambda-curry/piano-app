/**
 * Join class names, dropping anything falsy.
 *
 * Deliberately not clsx: this is the whole of what the app needs from it, and a
 * dependency for eight lines is a dependency to keep updated forever.
 */
export const cx = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(' ');
