import type { ModuleContract } from '../../core/types';
import { View } from './View';

export const kbReducingModule: ModuleContract = {
  id: 'kb-reducing', name: '[12] KB-Reducing',
  shortDescription: 'Klicks im Trefferfenster, Jump Reset und Hitselect auf der Brücke trainieren.',
  category: 'combat', phase: 3, status: 'ready', version: '1.0.0',
  plannedFeatures: [], Component: View,
};
