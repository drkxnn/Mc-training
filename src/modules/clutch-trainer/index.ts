import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const clutchTrainerModule: ModuleContract = {
  dimension: '3d',
  id: 'clutch-trainer', name: 'Clutch-Trainer',
  shortDescription: 'Fange deinen Sturz mit Blöcken, einer Leiter oder Wasser ab.',
  category: 'movement', phase: 2, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
