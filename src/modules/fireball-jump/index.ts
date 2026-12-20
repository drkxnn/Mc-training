import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const fireballJumpModule: ModuleContract = {
  id: 'fireball-jump', name: '[09] Fireball-Jump',
  shortDescription: 'Absprung und Feuerball für weite und hohe Sprünge abstimmen.',
  category: 'movement', phase: 2, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
