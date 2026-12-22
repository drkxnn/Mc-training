import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const blockExtensionsModule: ModuleContract = {
  dimension: '3d',
  id: 'block-extensions', name: '[15] Block-Extensions',
  shortDescription: 'Sprinten, im Flug Blöcke setzen und die Zielinsel erreichen.',
  category: 'movement', phase: 2, status: 'ready', version: '1.0.0', plannedFeatures: [], Component: View,
};
