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
    <div className="fixed inset-x-3 bottom-3 z-50 flex items-center gap-3 rounded-sharp border border-room-line bg-room-raised p-3 shadow-panel">
      <p className="flex-1 font-title text-sm text-ink">A new version is ready.</p>
      <Button size="sm" onClick={() => void applyUpdate()}>
        Update
      </Button>
    </div>
  );
}
