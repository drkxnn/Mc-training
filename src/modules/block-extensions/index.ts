import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const blockExtensionsModule: ModuleContract = {
  dimension: '3d',
  id: 'block-extensions', name: 'Block-Extensions',
  shortDescription: 'Verlängere die Zielinsel im Sprung mit eigenen Blöcken.',
  category: 'movement', phase: 2, status: 'ready', version: '1.0.0', plannedFeatures: [], Component: View,
};
