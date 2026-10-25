import { EFFlowFeatureKind, IFFlowFeature } from '../../provide-f-flow';
import { F_VIEWPORT_CULLING } from './f-viewport-culling';

/**
 * Activates viewport culling inside `provideFFlow(...)`: a connection redraw
 * pass measures and renders only the connections whose endpoint nodes
 * intersect the viewport (inflated by one viewport size in each axis); the
 * rest are deferred and flushed incrementally as panning or zooming reveals
 * them. On a zoomed-in editor over a large graph this shrinks the settle-point
 * full passes from O(all connections) to O(visible connections).
 *
 * Trade-off: a fast pan can reveal a connection whose path has not been drawn
 * yet — it appears on the next animation frame. Interactions that measure
 * every connection (rubber-band selection, state export with measured sizes)
 * force-flush the deferred set first, so their results are unaffected.
 *
 * ```typescript
 * @Component({
 *   providers: [provideFFlow(withViewportCulling())],
 * })
 * export class MyFlow {}
 * ```
 *
 * Template-only alternative: set the `fCulling` input on `<f-flow>` — same
 * behavior without touching the providers array.
 */
export function withViewportCulling(): IFFlowFeature<EFFlowFeatureKind.VIEWPORT_CULLING> {
  return {
    kind: EFFlowFeatureKind.VIEWPORT_CULLING,
    providers: [{ provide: F_VIEWPORT_CULLING, useValue: true }],
  };
}
