import type { ModuleContract } from '../../core/types';
import { PearlTrainerView } from './View';

export const pearlTrainerModule: ModuleContract = {
  dimension: '3d',
  id: 'pearl-trainer',
  name: 'Pearl Trainer',
  shortDescription: 'Wirf über Hindernisse oder rette dich im freien Fall auf die Insel.',
  category: 'aim',
  phase: 2,
  status: 'ready',
  version: '1.0.0',
  plannedFeatures: [
    'Eskalierende Zielplattformen (5×5 → 1×1, 12–55 B, bergauf/bergab) mit Clean-Landing- & Side-Wall-Wertung',
    'Void-Clutch (Brücken-Knockback oder Freifall) mit optionalem Pearl + Block-Clutch über placement.ts',
    'Über-Wand / High-Arc mit Flick-Timer, Hotbar-Switch-Zwang, Post-Throw-Analyse & 1.8.9-Arc-Vorschau',
  ],
  Component: PearlTrainerView,
};
