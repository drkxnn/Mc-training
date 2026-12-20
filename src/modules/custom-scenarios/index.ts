import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const customScenariosModule: ModuleContract = {
  id: 'custom-scenarios', name: '[11] Custom-Szenarien',
  shortDescription: 'Eigene 3D-Drills als JSON importieren, prüfen und trainieren.',
  category: 'aim', phase: 3, status: 'ready', version: '1.0.0', plannedFeatures: [], Component: View,
};
