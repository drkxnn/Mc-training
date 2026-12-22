import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const bedBreakModule: ModuleContract = {
  dimension: '3d',
  id: 'bed-break', name: '[14] Bed-Break',
  shortDescription: 'Verteidigung abbauen und unter Gegnerdruck das Bett zerstören.',
  category: 'combat', phase: 3, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
