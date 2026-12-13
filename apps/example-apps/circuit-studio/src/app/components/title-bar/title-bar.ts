import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  viewChildren,
} from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { CircuitStore } from '../../state';

/**
 * One-line captions for the gallery cards, kept next to the thumbnails drawn for the
 * same template ids. A template without one shows its description.
 */
const TEMPLATE_CAPTIONS: Readonly<Partial<Record<string, string>>> = {
  'led-driver': '9 V · 390 Ω · red LED',
  'voltage-divider': '12 V → 3.84 V',
  wheatstone: 'Off balance by 0.10 V',
  'lamps-fuse': 'Close S3, F1 blows',
};

/** The gallery's columns, as laid out in `title-bar.scss`. */
const GALLERY_COLUMNS = 2;

/** How far each arrow key moves through the gallery, in cards. */
const GALLERY_STEPS: ReadonlyMap<string, number> = new Map([
  ['ArrowLeft', -1],
  ['ArrowRight', 1],
  ['ArrowUp', -GALLERY_COLUMNS],
  ['ArrowDown', GALLERY_COLUMNS],
]);

/**
 * The card an arrow key lands on. Left and right run through the cards in reading
 * order; up and down stay in the column. Both wrap around.
 */
function galleryTarget(index: number, step: number, count: number): number {
  if (Math.abs(step) < GALLERY_COLUMNS) {
    return (index + step + count) % count;
  }

  const next = index + step;
  if (next >= count) {
    return index % GALLERY_COLUMNS;
  }
  if (next < 0) {
    const column = index % GALLERY_COLUMNS;
    const lastRowStart = Math.floor((count - 1) / GALLERY_COLUMNS) * GALLERY_COLUMNS;
    const bottom = lastRowStart + column;

    return bottom < count ? bottom : bottom - GALLERY_COLUMNS;
  }

  return next;
}

/**
 * The top-left floating pill: the app mark, the circuit name (it opens the templates
 * gallery), undo, redo and rotate.
 */
@Component({
  selector: 'circuit-title-bar',
  standalone: true,
  imports: [MatButton, MatIconButton, MatIcon, MatMenu, MatMenuItem, MatMenuTrigger, MatTooltip],
  templateUrl: './title-bar.html',
  styleUrls: ['./title-bar.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'banner',
  },
})
export class CircuitTitleBar {
  protected readonly store = inject(CircuitStore);

  public readonly templateRequested = output<string>();
  public readonly rotateRequested = output<void>();

  protected readonly captions = TEMPLATE_CAPTIONS;

  private readonly _cards = viewChildren(MatMenuItem);

  /** Rotate turns parts; a selection of wires alone has nothing to turn. */
  protected readonly hasSelectedParts = computed(
    () => this.store.graph.selection().nodeIds.length > 0,
  );

  // The buttons stay focusable while disabled (`disabledInteractive`), so a click can
  // still arrive at the end of the history or with nothing selected.

  protected undo(): void {
    if (this.store.graph.canUndo()) {
      this.store.graph.undo();
    }
  }

  protected redo(): void {
    if (this.store.graph.canRedo()) {
      this.store.graph.redo();
    }
  }

  protected rotate(): void {
    if (this.hasSelectedParts()) {
      this.rotateRequested.emit();
    }
  }

  /**
   * The menu's own keys treat the cards as a vertical list, but they are laid out as a
   * grid. The arrows are handled on the card instead, before the menu sees them; focusing
   * a card through `MatMenuItem.focus` keeps the menu's key manager in step, so Home, End,
   * typing and Escape still work as the menu defines them.
   */
  protected moveInGallery(event: KeyboardEvent, index: number): void {
    const step = GALLERY_STEPS.get(event.key);
    const hasModifier = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
    const cards = this._cards();
    if (step === undefined || hasModifier || cards.length < 2) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    cards[galleryTarget(index, step, cards.length)].focus('keyboard');
  }
}
