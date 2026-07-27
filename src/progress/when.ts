// How long ago, in the terms a person would use.
//
// A practice app's most useful fact is often which piece has been neglected, and
// "3 days ago" answers that instantly where a date does not. Deliberately coarse:
// the difference between 61 and 78 minutes never changes what to practise.

export function timeAgo(at: number | undefined, now = Date.now()): string | null {
  if (!at) return null;

  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 90) return 'just now';

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`;

  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;

  const weeks = Math.floor(days / 7);
  if (weeks === 1) return 'last week';
  if (weeks < 5) return `${weeks} weeks ago`;

  const months = Math.floor(days / 30);
  return months <= 1 ? 'a month ago' : `${months} months ago`;
}
