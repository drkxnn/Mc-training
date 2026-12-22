import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const bedBreakModule: ModuleContract = {
  dimension: '3d',
  id: 'bed-break', name: 'Bed-Break',
  shortDescription: 'Wähle das passende Werkzeug und zerstöre das Bett unter Druck.',
  category: 'combat', phase: 3, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
