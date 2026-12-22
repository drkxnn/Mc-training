import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const parkourTrainerModule: ModuleContract = {
  dimension: '3d',
  id: 'parkour-trainer', name: '[13] Parkour-Trainer',
  shortDescription: 'Zehn Kurse vom Sprint bis zum BedWars-Marathon mit Checkpoints, Abschnittstraining und PB-Ghost.',
  category: 'movement', phase: 3, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
