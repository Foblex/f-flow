import { inject, Injectable } from '@angular/core';
import { GetDeepChildrenNodesAndGroupsRequest } from './get-deep-children-nodes-and-groups-request';
import { FComponentsStore } from '../../f-storage';
import { FNodeBase } from '../../f-node';
import { IExecution } from '../../_libs/f-mediator';

/**
 * Execution that retrieves all deep children nodes and groups from the FComponentsStore.
 * It traverses the node hierarchy to find all descendants of a given node.
 */
@Injectable()
export class GetDeepChildrenNodesAndGroups implements IExecution<
  GetDeepChildrenNodesAndGroupsRequest,
  FNodeBase[]
> {
  private readonly _store = inject(FComponentsStore);

  public handle({ nodeOrGroupId }: GetDeepChildrenNodesAndGroupsRequest): FNodeBase[] {
    return this._getChildrenNodes(nodeOrGroupId, this._buildChildrenByParentId(), new Set());
  }

  private _buildChildrenByParentId(): Map<string, FNodeBase[]> {
    const result = new Map<string, FNodeBase[]>();

    for (const node of this._store.nodes.getAll()) {
      const parentId = node.fParentId();
      if (!parentId) {
        continue;
      }

      const children = result.get(parentId);
      if (children) {
        children.push(node);
      } else {
        result.set(parentId, [node]);
      }
    }

    return result;
  }

  private _getChildrenNodes(
    nodeOrGroupId: string,
    childrenByParentId: Map<string, FNodeBase[]>,
    visited: Set<string>,
  ): FNodeBase[] {
    if (visited.has(nodeOrGroupId)) {
      throw new Error(
        'Circular reference detected in the node hierarchy. Node id: ' + nodeOrGroupId,
      );
    }
    visited.add(nodeOrGroupId);

    const directChildren = childrenByParentId.get(nodeOrGroupId) ?? [];

    return directChildren.reduce((result, x) => {
      return result.concat(this._getChildrenNodes(x.fId(), childrenByParentId, visited));
    }, directChildren);
  }
}
