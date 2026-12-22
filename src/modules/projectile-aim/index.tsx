import type { ModuleContract } from '../../core/types';
import { ProjectileAimView } from './View';

export const projectileAimModule: ModuleContract = {
  dimension: '3d',
  id: 'projectile-aim',
  name: 'Projectile Aim',
  shortDescription: 'Triff bewegte Ziele mit dem Bogen und wehre Feuerbälle ab.',
  category: 'aim',
  phase: 2,
  status: 'ready',
  version: '1.0.0',
  plannedFeatures: [
    'Grid-Targets (Single-Flick & Gridshot) mit 1.8.9-Swept-Segment-Trefferprüfung',
    'Bridge-Runner auf 1-Block-Brücken (lateral, gerade, diagonal, ansteigend) inkl. Fireball-Splash-Void-Kills',
    'Fireball-Deflect mit Reaktionszeit, Deflect-Quote und Rückwurf-Genauigkeit',
  ],
  Component: ProjectileAimView,
};
