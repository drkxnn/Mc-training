import { lazy, Suspense } from 'react';
import type { ModuleContract, ModuleViewProps } from '../../core/types';

// Code-split: three.js is only loaded when a 3D module is opened.
const LazyPearlTrainerView = lazy(() =>
  import('./View').then((m) => ({ default: m.PearlTrainerView })),
);

function PearlTrainerViewLoader(props: ModuleViewProps) {
  return (
    <Suspense
      fallback={<div className="p-3 text-sm text-neutral-500">Lade 3D-Szene (three.js)…</div>}
    >
      <LazyPearlTrainerView {...props} />
    </Suspense>
  );
}

export const pearlTrainerModule: ModuleContract = {
  dimension: '3d',
  id: 'pearl-trainer',
  name: '[07] Pearl Trainer',
  shortDescription:
    '3D-Enderperlen-Training mit echter 1.8.9-Physik: eskalierende Plattformen, Void-Clutch inkl. Block-Clutch, High-Arc über Hindernisse & Flugbahn-Diagnose.',
  category: 'aim',
  phase: 2,
  status: 'ready',
  version: '1.0.0',
  plannedFeatures: [
    'Eskalierende Zielplattformen (5×5 → 1×1, 12–55 B, bergauf/bergab) mit Clean-Landing- & Side-Wall-Wertung',
    'Void-Clutch (Brücken-Knockback oder Freifall) mit optionalem Pearl + Block-Clutch über placement.ts',
    'Über-Wand / High-Arc mit Flick-Timer, Hotbar-Switch-Zwang, Post-Throw-Analyse & 1.8.9-Arc-Vorschau',
  ],
  Component: PearlTrainerViewLoader,
};
