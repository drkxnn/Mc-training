import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const clutchTrainerModule: ModuleContract = {
  dimension: '3d',
  id: 'clutch-trainer', name: '[08] Clutch-Trainer',
  shortDescription: 'Mit Blöcken, Leiter oder Wassereimer einen Sturz abfangen.',
  category: 'movement', phase: 2, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
