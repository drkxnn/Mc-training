import { lazy, Suspense } from 'react';
import type { ModuleContract, ModuleViewProps } from '../../core/types';

// Code-split: three.js (~600 kB) is only downloaded when this module is opened.
const LazyAimTrackingView = lazy(() =>
  import('./View').then((m) => ({ default: m.AimTrackingView })),
);

function AimTrackingViewLoader(props: ModuleViewProps) {
  return (
    <Suspense
      fallback={<div className="p-3 text-sm text-neutral-500">Lade 3D-Szene (three.js)…</div>}
    >
      <LazyAimTrackingView {...props} />
    </Suspense>
  );
}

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
  Component: AimTrackingViewLoader,
};
