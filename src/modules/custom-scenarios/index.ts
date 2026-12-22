import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const customScenariosModule: ModuleContract = {
  dimension: '3d',
  id: 'custom-scenarios', name: '[11] Custom-Szenarien',
  shortDescription: 'Drills im 3D-Builder gestalten, per JSON austauschen und trainieren.',
  category: 'aim', phase: 3, status: 'ready', version: '1.0.0', plannedFeatures: [], Component: View,
};
