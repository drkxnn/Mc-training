import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const parkourTrainerModule: ModuleContract = {
  dimension: '3d',
  id: 'parkour-trainer', name: 'Parkour-Trainer',
  shortDescription: 'Trainiere einzelne Sprünge oder laufe zehn Kurse auf Bestzeit.',
  category: 'movement', phase: 3, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
