import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const customScenariosModule: ModuleContract = {
  dimension: '3d',
  id: 'custom-scenarios', name: 'Eigene Module',
  shortDescription: 'Erstelle eigene 3D-Drills und teile sie per Link oder JSON.',
  category: 'aim', phase: 3, status: 'ready', version: '1.0.0', plannedFeatures: [], Component: View,
};
