import { InjectionToken } from '@angular/core';

/**
 * How long the render lifecycle keeps waiting for a RUNNING layout pass before
 * it gives up on it. The wait is normally ended by the pass itself — applied,
 * nothing to move, failed or cancelled. This window only covers an engine whose
 * `calculate()` neither resolves nor rejects: without it such a flow would
 * never emit `fNodesRendered` / `fFullRendered` / `fLoaded` at all. Time a pass
 * spends merely scheduled (waiting for frames or a progressive mount) does not
 * count against it.
 *
 * Deliberately generous: firing it during a legitimately slow layout would
 * latch the lifecycle on the pre-layout graph again (issue #344).
 *
 * Internal — not part of the public API; a token only so specs can shorten it.
 */
export const F_LAYOUT_HOLD_FAILSAFE_MS = new InjectionToken<number>('F_LAYOUT_HOLD_FAILSAFE_MS', {
  factory: () => 5000,
});
