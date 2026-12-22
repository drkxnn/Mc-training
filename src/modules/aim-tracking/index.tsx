import type { ModuleContract } from '../../core/types';
import { AimTrackingView } from './View';

export const aimTrackingModule: ModuleContract = {
  dimension: '3d',
  id: 'aim-tracking',
  name: 'Aim & Tracking',
  shortDescription: 'Halte das Fadenkreuz auf dem Ziel und kontrolliere den Abstand.',
  category: 'aim',
  phase: 2,
  status: 'ready',
  version: '1.0.0',
  plannedFeatures: [
    'Pointer-Lock-Kamera mit exakter Minecraft-Yaw/Pitch-Formel (Sensitivity 0–200 %, FOV 70–110)',
    'Player-Hitbox-Dummy (0.6 × 1.8 × 0.6) mit Long-/Fast-Strafe- und Combo-Circle-Profilen',
    'Time-on-Target, Spacing-Quote und Combined-Score per Ray-vs-AABB-Prüfung in jedem Frame',
  ],
  Component: AimTrackingView,
};
