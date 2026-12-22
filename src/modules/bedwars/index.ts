import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const bedwarsModule: ModuleContract = {
  id: 'bedwars', name: 'BedWars 1v1 (vs. Bot)', dimension: '3d',
  shortDescription: 'Sammle Ressourcen, verteidige dein Bett und besiege Rot nach dem Bett-Break.',
  category: 'combat', phase: 3, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
