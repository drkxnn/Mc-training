import type { ModuleContract } from '../../core/types';
import { BridgeRhythmView } from './View';

export const bridgeRhythmModule: ModuleContract = {
  dimension: '3d',
  id: 'bridge-rhythm',
  name: 'Fast-Bridging',
  shortDescription: 'Baue im Takt und finde den richtigen Moment, Sneak loszulassen.',
  category: 'movement',
  phase: 2,
  status: 'ready',
  version: '2.0.0',
  plannedFeatures: ['Freies Bridging', 'Zeitlauf über 16 bis 64 Blöcke', 'Metronom und Blockintervalle'],
  Component: BridgeRhythmView,
};
