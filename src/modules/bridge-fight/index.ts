import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const bridgeFightModule: ModuleContract = {
  dimension: '3d',
  id: 'bridge-fight', name: 'Bridge-Fight',
  shortDescription: 'Halte die Brücke oder stoße den Gegner über die Kante.',
  category: 'combat', phase: 2, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
