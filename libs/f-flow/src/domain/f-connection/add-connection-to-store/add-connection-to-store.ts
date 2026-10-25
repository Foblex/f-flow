import { inject, Injectable } from '@angular/core';
import { IExecution } from '../../../_libs/f-mediator';
import { AddConnectionToStoreRequest } from './add-connection-to-store-request';
import { FComponentsStore } from '../../../f-storage';

/**
 * Execution that adds a connection to the FComponentsStore.
 */
@Injectable()
export class AddConnectionToStore implements IExecution<AddConnectionToStoreRequest, void> {
  private readonly _store = inject(FComponentsStore);

  public handle({ connection }: AddConnectionToStoreRequest): void {
    this._store.connections.add(connection);
    // Only the new connection needs rendering; during a progressive mount this
    // keeps each chunk from re-running a pass over everything added so far.
    this._store.emitConnectionChanges(undefined, connection.fId());
  }
}
