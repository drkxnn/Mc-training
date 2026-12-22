import type { ModuleContract } from '../../core/types';
import { HotkeyDrillView } from './View';

export const hotkeyDrillModule: ModuleContract = {
  dimension: '2d',
  id: 'hotkey-drill',
  name: 'Hotkey Drill',
  shortDescription: 'Wechsle direkt zum richtigen Slot und lerne kurze Kombinationen.',
  category: 'hotkeys',
  phase: 1,
  status: 'ready',
  version: '1.0.0',
  plannedFeatures: [
    'Zufällige und sequenzielle Hotbar-Slot-Aufgaben (Schwert, Blöcke, Werkzeuge, Gapples)',
    'Reaktionszeit-Messung in Millisekunden (performance.now) und Fehlklick-Erkennung',
    'Auswahl aktiver Slots, konfigurierbare Rundendauer und Streak-Auswertung',
  ],
  Component: HotkeyDrillView,
};
