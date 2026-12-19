import type { ModuleContract } from '../../core/types';
import { WtapCpsView } from './View';

export const wtapCpsModule: ModuleContract = {
  id: 'wtap-cps',
  name: '3D-Combat & CPS',
  shortDescription: 'Sprint-Resets und Spacing im Duell trainieren oder CPS-Konstanz und Cursor-Drift messen.',
  category: 'combat',
  phase: 2,
  status: 'ready',
  version: '2.0.0',
  plannedFeatures: ['W-Tap, S-Tap und Block-Hit', 'Drei Bot-Profile', '2D-CPS mit statischem oder bewegtem Ziel'],
  Component: WtapCpsView,
};
