import { applyUpdate, mayOfferUpdate, useUpdateReady } from '../pwa/update';
import { Button } from './kit';

interface Props {
  /** The screen currently showing, so practice can refuse the offer. */
  screen: string;
}

/**
 * A new version is ready — take it when you like.
 *
 * Deliberately an offer and deliberately quiet. Taking it reloads the page, so
 * it is never shown during practice (see mayOfferUpdate), and it never acts on
 * its own: an update that installs itself mid-take loses the take.
 */
export function UpdateBanner({ screen }: Props) {
  const ready = useUpdateReady();
  if (!mayOfferUpdate(screen, ready)) return null;

  return (
    // Fixed rather than in flow: every screen owns its own full-height layout,
    // and this must not reflow any of them to appear.
    <div
      className={
        'fixed z-50 flex items-center gap-3 rounded-sharp border border-room-line ' +
        'bg-room-raised p-3 shadow-panel ' +
        // Clear of the home indicator and the rounded corners, or the button
        // sits under the swipe-up gesture area and cannot reliably be tapped.
        'bottom-[calc(0.75rem+var(--safe-bottom))] ' +
        'left-[calc(0.75rem+var(--safe-left))] right-[calc(0.75rem+var(--safe-right))]'
      }
      role="status"
    >
      <p className="flex-1 font-title text-sm text-ink">
        Update available
        <span className="block font-label text-2xs tracking-wide text-ink-muted">
          Refresh to update — you won't lose your progress
        </span>
      </p>
      <Button onClick={() => void applyUpdate()} data-testid="update-action">
        Refresh
      </Button>
    </div>
  );
}
