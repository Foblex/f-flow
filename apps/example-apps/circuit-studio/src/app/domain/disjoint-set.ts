/** Union-find with path compression, keyed by string ids. */
export class DisjointSet {
  // roots have no entry
  private readonly _parent = new Map<string, string>();

  public find(id: string): string {
    let root = id;
    let parent = this._parent.get(root);
    while (parent !== undefined) {
      root = parent;
      parent = this._parent.get(root);
    }

    let current = id;
    while (current !== root) {
      const next = this._parent.get(current) ?? root;
      this._parent.set(current, root);
      current = next;
    }

    return root;
  }

  /** Returns `false` when both ids were already in the same set. */
  public union(first: string, second: string): boolean {
    const firstRoot = this.find(first);
    const secondRoot = this.find(second);
    if (firstRoot === secondRoot) {
      return false;
    }
    this._parent.set(secondRoot, firstRoot);

    return true;
  }

  public connected(first: string, second: string): boolean {
    return this.find(first) === this.find(second);
  }
}
