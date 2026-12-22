import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const fireballJumpModule: ModuleContract = {
  dimension: '3d',
  id: 'fireball-jump', name: 'Fireball-Jump',
  shortDescription: 'Nutze Feuerball oder TNT für weite und hohe Sprünge.',
  category: 'movement', phase: 2, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
