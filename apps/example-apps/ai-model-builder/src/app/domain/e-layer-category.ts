export enum ELayerCategory {
  IO = 'io',
  CORE = 'core',
  CONVOLUTION = 'convolution',
  NORMALIZATION = 'normalization',
  ATTENTION = 'attention',
  MERGE = 'merge',
}

export interface ILayerCategoryInfo {
  label: string;
  /** Matches the `[data-category]` color tokens in `styles.scss`. */
  token: string;
}

export const LAYER_CATEGORIES: Record<ELayerCategory, ILayerCategoryInfo> = {
  [ELayerCategory.IO]: { label: 'Input & output', token: 'io' },
  [ELayerCategory.CORE]: { label: 'Core', token: 'core' },
  [ELayerCategory.CONVOLUTION]: { label: 'Convolution', token: 'convolution' },
  [ELayerCategory.NORMALIZATION]: {
    label: 'Normalization & regularization',
    token: 'normalization',
  },
  [ELayerCategory.ATTENTION]: { label: 'Sequence & attention', token: 'attention' },
  [ELayerCategory.MERGE]: { label: 'Merge', token: 'merge' },
};
