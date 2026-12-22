import { lazy, Suspense } from 'react';
import type { ModuleContract, ModuleViewProps } from '../../core/types';

// Code-split: three.js is only loaded when a 3D module is opened.
const LazyProjectileAimView = lazy(() =>
  import('./View').then((m) => ({ default: m.ProjectileAimView })),
);

function ProjectileAimViewLoader(props: ModuleViewProps) {
  return (
    <Suspense
      fallback={<div className="p-3 text-sm text-neutral-500">Lade 3D-Szene (three.js)…</div>}
    >
      <LazyProjectileAimView {...props} />
    </Suspense>
  );
}

export const projectileAimModule: ModuleContract = {
  dimension: '3d',
  id: 'projectile-aim',
  name: '[06] Projectile Aim',
  shortDescription:
    'BedWars-Projektil-Aim für Bogen, Schneeball & Feuerball mit 1.8.9-Flugphysik: Grid-Targets, Bridge-Runner (Void-Knock-off) und Fireball-Deflect.',
  category: 'aim',
  phase: 2,
  status: 'ready',
  version: '1.0.0',
  plannedFeatures: [
    'Grid-Targets (Single-Flick & Gridshot) mit 1.8.9-Swept-Segment-Trefferprüfung',
    'Bridge-Runner auf 1-Block-Brücken (lateral, gerade, diagonal, ansteigend) inkl. Fireball-Splash-Void-Kills',
    'Fireball-Deflect mit Reaktionszeit, Deflect-Quote und Rückwurf-Genauigkeit',
  ],
  Component: ProjectileAimViewLoader,
};
