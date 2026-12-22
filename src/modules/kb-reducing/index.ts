import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const kbReducingModule: ModuleContract = {
  dimension: '3d',
  id: 'kb-reducing', name: 'KB-Reducing',
  shortDescription: 'Verringere den Rückstoß mit Jump Reset und präzisen Kontern.',
  category: 'combat', phase: 3, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
