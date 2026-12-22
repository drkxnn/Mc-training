import type { ModuleContract } from '../../core/types';
import { AimTrackingView } from './View';

export const aimTrackingModule: ModuleContract = {
  dimension: '3d',
  id: 'aim-tracking',
  name: '3D Aim & Tracking',
  shortDescription:
    '3D-Close-Range-Tracking mit Pointer Lock, echter Minecraft-Sensitivity/FOV, WASD-Strafe-Movement und 1.8.9-Spacing (2.5–3.1 Blöcke).',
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
