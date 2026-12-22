import type { ModuleContract } from '../../core/types';
import { CpsView } from './View';

export const cpsDriftModule: ModuleContract = {
  id: 'cps-drift',
  dimension: '2d',
  name: 'CPS & Cursor-Drift',
  shortDescription: 'Miss Klicktempo, gleichmäßige Abstände und Mausbewegung auf einem festen oder bewegten Ziel.',
  category: 'aim',
  phase: 2,
  status: 'ready',
  version: '1.0.0',
  plannedFeatures: ['Klickintervalle', 'Cursor-Drift und Zielgenauigkeit'],
  Component: CpsView,
};
