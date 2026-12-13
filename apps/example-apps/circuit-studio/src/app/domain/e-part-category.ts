/** Groups of the parts rail; the declaration order is the rail order. */
export enum EPartCategory {
  SOURCES = 'sources',
  PASSIVE = 'passive',
  SWITCHING = 'switching',
  SEMICONDUCTORS = 'semiconductors',
  LOADS = 'loads',
}

export interface IPartCategoryInfo {
  label: string;
}

export const PART_CATEGORIES: Record<EPartCategory, IPartCategoryInfo> = {
  [EPartCategory.SOURCES]: { label: 'Sources' },
  [EPartCategory.PASSIVE]: { label: 'Passive' },
  [EPartCategory.SWITCHING]: { label: 'Switching' },
  [EPartCategory.SEMICONDUCTORS]: { label: 'Semiconductors' },
  [EPartCategory.LOADS]: { label: 'Loads and meters' },
};

export const PART_CATEGORY_ORDER: readonly EPartCategory[] = [
  EPartCategory.SOURCES,
  EPartCategory.PASSIVE,
  EPartCategory.SWITCHING,
  EPartCategory.SEMICONDUCTORS,
  EPartCategory.LOADS,
];
