import type { ModuleContract } from '../../core/types';
import { BridgeRhythmView } from './View';

export const bridgeRhythmModule: ModuleContract = {
  id: 'bridge-rhythm',
  name: 'Fast-Bridge Rhythmus',
  shortDescription:
    'Sneak-Release- und Blockplatzier-Timing für Ninja-/Fast-Bridge-Rhythmen mit Metronom.',
  category: 'movement',
  phase: 1,
  status: 'ready',
  version: '1.0.0',
  plannedFeatures: [
    'Metronom-geführtes Sneak- & RMB-Timing mit frei einstellbaren BPM',
    'Millisekunden-Abweichung pro Block-Zyklus (früh / perfekt / spät)',
    'Streak-Tracking und Konsistenz-Analyse (Durchschnittsabweichung & Jitter)',
  ],
  Component: BridgeRhythmView,
};
