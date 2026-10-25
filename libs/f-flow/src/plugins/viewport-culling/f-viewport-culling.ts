import { InjectionToken } from '@angular/core';

/**
 * Present (and `true`) when `withViewportCulling()` is registered through
 * `provideFFlow(...)` — connection passes render only the connections whose
 * endpoint nodes intersect the (inflated) viewport; the rest are deferred and
 * flushed incrementally as panning or zooming reveals them.
 */
export const F_VIEWPORT_CULLING = new InjectionToken<boolean>('F_VIEWPORT_CULLING');
