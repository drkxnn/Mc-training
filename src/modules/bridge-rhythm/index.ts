import type { ModuleContract } from '../../core/types';
import { BridgeRhythmView } from './View';

export const bridgeRhythmModule: ModuleContract = {
  dimension: '3d',
  id: 'bridge-rhythm',
  name: '3D Fast-Bridging',
  shortDescription: 'Über dem Abgrund bauen, Sneak-Timing messen und Bestzeiten trainieren.',
  category: 'movement',
  phase: 2,
  status: 'ready',
  version: '2.0.0',
  plannedFeatures: ['Freies Bridging', 'Zeitlauf über 16 bis 64 Blöcke', 'Metronom und Blockintervalle'],
  Component: BridgeRhythmView,
};
