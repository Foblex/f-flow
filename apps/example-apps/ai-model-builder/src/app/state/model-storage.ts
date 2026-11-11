import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { ModelGraphSnapshot } from '../domain';

const STORAGE_KEY = 'foblex-ai-model-builder-v1';

export interface IModelDocument {
  name: string;
  graph: ModelGraphSnapshot;
}

@Injectable()
export class ModelStorage {
  private readonly _document = inject(DOCUMENT);

  public load(): IModelDocument | null {
    const value = this._storage()?.getItem(STORAGE_KEY);
    if (!value) {
      return null;
    }

    try {
      const document = JSON.parse(value) as Partial<IModelDocument>;
      if (
        !document.graph ||
        !Array.isArray(document.graph.nodes) ||
        !Array.isArray(document.graph.connections)
      ) {
        return null;
      }

      return {
        name: typeof document.name === 'string' ? document.name : '',
        graph: {
          ...document.graph,
          groups: Array.isArray(document.graph.groups) ? document.graph.groups : [],
        },
      };
    } catch {
      return null;
    }
  }

  public save(document: IModelDocument): void {
    this._storage()?.setItem(STORAGE_KEY, JSON.stringify(document));
  }

  private _storage(): Storage | undefined {
    return this._document.defaultView?.localStorage;
  }
}
