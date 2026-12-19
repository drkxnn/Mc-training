import type { ModuleContract } from '../../core/types';
import { AimTrackingView } from './View';

export const aimTrackingModule: ModuleContract = {
  id: 'aim-tracking',
  name: '3D Aim & Tracking',
  shortDescription:
    'Phase-2-Modul für First-Person-Aiming, Strafe-Tracking und schnelle Zielwechsel.',
  category: 'aim',
  phase: 2,
  status: 'planned',
  version: '0.1.0-stub',
  plannedFeatures: [
    'Pointer-Lock-Kamera mit konfigurierbarer Minecraft-Sensitivität & FOV',
    'Strafe-Tracking-Ziele mit 1.8.9-PvP-Bewegungsmustern',
    'Auswertung von Trefferquote, Tracking-Zeit auf Ziel und Zielwechsel-Reaktionszeit',
  ],
  Component: AimTrackingView,
};
