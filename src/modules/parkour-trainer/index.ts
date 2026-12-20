import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const parkourTrainerModule: ModuleContract = {
  id: 'parkour-trainer', name: '[13] Parkour-Trainer',
  shortDescription: 'Fünf Zeitläufe mit Checkpoints, Wall-Blocks und persönlichem Ghost.',
  category: 'movement', phase: 3, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
