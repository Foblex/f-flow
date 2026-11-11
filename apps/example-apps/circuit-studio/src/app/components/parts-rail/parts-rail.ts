import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatDivider } from '@angular/material/divider';
import { MatTooltip } from '@angular/material/tooltip';
import { FFlowModule } from '@foblex/flow';
import { EPartType, IPartDefinition } from '../../domain';
import { CircuitStore, IPartPaletteData } from '../../state';
import { CircuitPartSymbol } from '../part-symbol/part-symbol';

/** The second half of every rail tooltip: the rail has no text labels, so it says how to use it. */
const RAIL_HINT = 'Drag onto the board, or click';

/**
 * The parts rail: a floating column of 48-px icon buttons, one per part type, grouped by
 * category with a divider between the groups. Each button is an `fExternalItem`: dropping
 * it on the board creates the part there (`CircuitGraphState.createNodeRecord` reads its
 * `fData`), a click (or Enter / Space) asks the studio to add it in the visible board.
 * The studio positions the host.
 */
@Component({
  selector: 'circuit-parts-rail',
  standalone: true,
  imports: [FFlowModule, MatIconButton, MatDivider, MatTooltip, CircuitPartSymbol],
  templateUrl: './parts-rail.html',
  styleUrls: ['./parts-rail.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'complementary',
    'aria-label': 'Parts',
  },
})
export class CircuitPartsRail {
  protected readonly store = inject(CircuitStore);

  /** Click (or Enter / Space) adds the part in the middle of the visible board. */
  public readonly partRequested = output<EPartType>();

  protected dropData(type: EPartType): IPartPaletteData {
    return { type };
  }

  protected tooltipFor(part: IPartDefinition): string {
    return `${part.name} — ${RAIL_HINT}`;
  }
}
