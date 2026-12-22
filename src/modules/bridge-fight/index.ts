import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const bridgeFightModule: ModuleContract = {
  dimension: '3d',
  id: 'bridge-fight', name: '[10] Bridge-Fight',
  shortDescription: 'Auf der Brücke traden, den Gegner umgehen oder ins Void werfen.',
  category: 'combat', phase: 2, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
