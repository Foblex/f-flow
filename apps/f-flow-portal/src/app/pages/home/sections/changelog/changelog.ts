import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SectionHead } from '../../../../shared';

interface IChangelogItem {
  version: string;
  date: string;
  description: string;
  href: string;
}

/**
 * Latest three published releases, mirrored from the root changelog. Keep this
 * list in sync when a release lands — it is the shortest "is the project alive?"
 * signal on the home page.
 */
const CHANGELOG: IChangelogItem[] = [
  {
    version: 'v19.5.0',
    date: 'December 2026',
    description:
      'One transform model per node and one event per geometry operation, less work per frame on large graphs, load events that wait for auto layout, and two new reference apps: AI Model Builder and Circuit Studio.',
    href: 'https://flow.foblex.com/blog/foblex-flow-v19-5-0-node-transforms-less-work-per-frame-and-two-new-reference-apps',
  },
  {
    version: 'v19.4.0',
    date: 'October 2026',
    description:
      'Zero runtime dependencies besides Angular, the Initial View feature for a jump-free first frame, load events that fire when the render settles, a reflow-on-resize fix, and SSR hardening.',
    href: 'https://flow.foblex.com/blog/foblex-flow-v19-4-0-zero-dependencies-initial-view-and-faster-load-events',
  },
  {
    version: 'v19.3.0',
    date: 'September 2026',
    description:
      'Strict CSP support without unsafe-inline, smoother connection routing through waypoints, drops that attach to the intended connector, snap target events, and new dev diagnostics.',
    href: 'https://flow.foblex.com/blog/foblex-flow-v19-3-0-strict-csp-support-waypoint-routing-and-new-diagnostics',
  },
];

@Component({
  selector: 'home-changelog',
  templateUrl: './changelog.html',
  styleUrl: './changelog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, SectionHead],
})
export class Changelog {
  protected readonly items = CHANGELOG;
}
