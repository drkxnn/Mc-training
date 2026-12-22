import type { ModuleContract } from '../../core/types';
import { CombatView } from './View';

export const combatDuelModule: ModuleContract = {
  id: 'combat-duel',
  dimension: '3d',
  name: '3D-Combat & Spacing',
  shortDescription: 'Trainiere Sprint-Resets, Strafing und Reichweite im Duell mit einem Smart-Bot.',
  category: 'combat',
  phase: 2,
  status: 'ready',
  version: '3.0.0',
  plannedFeatures: ['W-Tap, S-Tap und Block-Hit', 'Smart-Bot mit fünf Stufen'],
  Component: CombatView,
};
