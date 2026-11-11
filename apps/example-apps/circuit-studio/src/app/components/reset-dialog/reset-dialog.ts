import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';
import { MatButton } from '@angular/material/button';
import {
  MatDialog,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogRef,
  MatDialogTitle,
} from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';

const DESCRIPTION_ID = 'circuit-reset-dialog-description';
const PANEL_CLASS = 'circuit-reset-dialog-panel';

/** Asks before the circuit is reset; closes with `true` only when the user confirms. */
@Component({
  selector: 'circuit-reset-dialog',
  standalone: true,
  imports: [MatButton, MatDialogActions, MatDialogClose, MatDialogContent, MatDialogTitle, MatIcon],
  templateUrl: './reset-dialog.html',
  styleUrls: ['./reset-dialog.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // the surface tokens belong on the overlay pane, outside this component's view
  encapsulation: ViewEncapsulation.None,
})
export class ResetDialog {
  protected readonly descriptionId = DESCRIPTION_ID;
}

export function openResetDialog(dialog: MatDialog): MatDialogRef<ResetDialog, boolean> {
  return dialog.open<ResetDialog, void, boolean>(ResetDialog, {
    role: 'alertdialog',
    ariaDescribedBy: DESCRIPTION_ID,
    panelClass: PANEL_CLASS,
    width: '320px',
  });
}
