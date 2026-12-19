import type { ModuleContract } from '../../core/types';
import { WtapCpsView } from './View';

export const wtapCpsModule: ModuleContract = {
  id: 'wtap-cps',
  name: 'W-Tap & CPS',
  shortDescription:
    'Sprint-Reset-Timing (W-Tap) kombiniert mit Klickfrequenz- und Stabilitätsmessung.',
  category: 'combat',
  phase: 1,
  status: 'planned',
  version: '0.1.0-stub',
  plannedFeatures: [
    'Live-CPS-Messung (1s-Gleitfenster, Peak-CPS, Ø-CPS, Klick-Intervall-Stabilität)',
    'W-Tap-Timing synchron zum 1.8.9-Hit-Cooldown (500 ms)',
    'Getrennte Modi für reines CPS-Ausdauertraining und kombiniertes W-Tap-Training',
  ],
  Component: WtapCpsView,
};
