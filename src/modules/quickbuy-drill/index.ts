import type { ModuleContract } from '../../core/types';
import { QuickbuyDrillView } from './View';

export const quickbuyDrillModule: ModuleContract = {
  id: 'quickbuy-drill',
  name: 'Quickbuy Drill',
  shortDescription:
    'BedWars-Itemshop-Sequenzen für schnelle Einkaufs-Kombos per Maus & Hotbar-Hotkeys.',
  category: 'shop',
  phase: 1,
  status: 'planned',
  version: '0.1.0-stub',
  plannedFeatures: [
    'Konfigurierbares BedWars-Quickbuy-Raster (7×3 Slots) mit typischen Items',
    'Zeitmessung kompletter Einkaufssequenzen (z. B. Blöcke + Werkzeuge + TNT)',
    'Direkte Slot-Zuweisung über die konfigurierten Hotbar-Keybinds (1–9)',
  ],
  Component: QuickbuyDrillView,
};
