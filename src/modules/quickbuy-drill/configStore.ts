import { migrateLimits } from '../../core/storage/endlessMigration';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { localPersistence } from '../../core/storage/localPersistence';
import type {
  QuickbuyDrillConfig,
  QuickbuyItemDefinition,
  QuickbuyItemId,
  QuickbuyOrderMix,
  QuickbuyRunOrdersCount,
} from './types';

export const QUICKBUY_STORAGE_KEY = 'mc-trainer:quickbuy-drill:v1';
export const QUICKBUY_COLS = 7;
export const QUICKBUY_ROWS = 3;
export const QUICKBUY_SLOT_COUNT = QUICKBUY_COLS * QUICKBUY_ROWS;

export const QUICKBUY_ITEM_POOL: readonly QuickbuyItemDefinition[] = [
  { id: 'wool', name: 'Wool (16)', shortLabel: 'WOOL', category: 'blocks', costLabel: '4 Iron', preferredHotbarSlot: 2 },
  { id: 'wood', name: 'Wood (16)', shortLabel: 'WOOD', category: 'blocks', costLabel: '4 Gold', preferredHotbarSlot: 2 },
  { id: 'endstone', name: 'Endstone (12)', shortLabel: 'END', category: 'blocks', costLabel: '24 Iron', preferredHotbarSlot: 2 },
  { id: 'glass', name: 'Blast-Proof Glass', shortLabel: 'GLASS', category: 'blocks', costLabel: '12 Iron', preferredHotbarSlot: 2 },
  { id: 'obsidian', name: 'Obsidian (4)', shortLabel: 'OBBY', category: 'blocks', costLabel: '4 Em', preferredHotbarSlot: 2 },
  { id: 'stone-sword', name: 'Stone Sword', shortLabel: 'STN SWD', category: 'weapons', costLabel: '10 Iron', preferredHotbarSlot: 1 },
  { id: 'iron-sword', name: 'Iron Sword', shortLabel: 'IRN SWD', category: 'weapons', costLabel: '7 Gold', preferredHotbarSlot: 1 },
  { id: 'kb-stick', name: 'Knockback Stick', shortLabel: 'KB STK', category: 'weapons', costLabel: '5 Gold', preferredHotbarSlot: 1 },
  { id: 'chain-armor', name: 'Chain Armor', shortLabel: 'CHAIN', category: 'armor', costLabel: '40 Iron', preferredHotbarSlot: 9 },
  { id: 'iron-armor', name: 'Iron Armor', shortLabel: 'IRON ARM', category: 'armor', costLabel: '12 Gold', preferredHotbarSlot: 9 },
  { id: 'shears', name: 'Shears', shortLabel: 'SHEARS', category: 'tools', costLabel: '20 Iron', preferredHotbarSlot: 5 },
  { id: 'pickaxe', name: 'Pickaxe', shortLabel: 'PICK', category: 'tools', costLabel: '10 Iron', preferredHotbarSlot: 3 },
  { id: 'axe', name: 'Axe', shortLabel: 'AXE', category: 'tools', costLabel: '10 Iron', preferredHotbarSlot: 4 },
  { id: 'gapple', name: 'Golden Apple', shortLabel: 'GAPPLE', category: 'utility', costLabel: '3 Gold', preferredHotbarSlot: 7 },
  { id: 'fireball', name: 'Fireball', shortLabel: 'FB', category: 'utility', costLabel: '40 Iron', preferredHotbarSlot: 6 },
  { id: 'tnt', name: 'TNT', shortLabel: 'TNT', category: 'utility', costLabel: '4 Gold', preferredHotbarSlot: 6 },
  { id: 'ladder', name: 'Ladder (16)', shortLabel: 'LADDER', category: 'blocks', costLabel: '4 Iron', preferredHotbarSlot: 8 },
  { id: 'water-bucket', name: 'Water Bucket', shortLabel: 'WATER', category: 'utility', costLabel: '3 Gold', preferredHotbarSlot: 8 },
  { id: 'ender-pearl', name: 'Ender Pearl', shortLabel: 'PEARL', category: 'utility', costLabel: '4 Em', preferredHotbarSlot: 8 },
  { id: 'jump-potion', name: 'Jump Potion', shortLabel: 'JUMP', category: 'potions', costLabel: '1 Em', preferredHotbarSlot: 8 },
  { id: 'speed-potion', name: 'Speed Potion', shortLabel: 'SPEED', category: 'potions', costLabel: '1 Em', preferredHotbarSlot: 8 },
  { id: 'invis-potion', name: 'Invis Potion', shortLabel: 'INVIS', category: 'potions', costLabel: '2 Em', preferredHotbarSlot: 8 },
  { id: 'bow', name: 'Bow', shortLabel: 'BOW', category: 'ranged', costLabel: '12 Gold', preferredHotbarSlot: 6 },
  { id: 'arrows', name: 'Arrows (8)', shortLabel: 'ARROW', category: 'ranged', costLabel: '2 Gold', preferredHotbarSlot: 9 },
  { id: 'bridge-egg', name: 'Bridge Egg', shortLabel: 'EGG', category: 'utility', costLabel: '2 Em', preferredHotbarSlot: 6 },
  { id: 'magic-milk', name: 'Magic Milk', shortLabel: 'MILK', category: 'utility', costLabel: '4 Gold', preferredHotbarSlot: 8 },
];

export const QUICKBUY_ITEM_MAP = new Map<QuickbuyItemId, QuickbuyItemDefinition>(
  QUICKBUY_ITEM_POOL.map((item) => [item.id, item]),
);

export function getQuickbuyItem(id: QuickbuyItemId | null): QuickbuyItemDefinition | null {
  if (!id) return null;
  return QUICKBUY_ITEM_MAP.get(id) ?? null;
}

/** Default 7x3 BedWars Quickbuy layout covering all 21 classic slots. */
export const DEFAULT_QUICKBUY_GRID: readonly QuickbuyItemId[] = [
  // Row 1 (7)
  'wool',
  'wood',
  'endstone',
  'stone-sword',
  'iron-sword',
  'chain-armor',
  'iron-armor',
  // Row 2 (7)
  'shears',
  'pickaxe',
  'axe',
  'gapple',
  'fireball',
  'tnt',
  'ladder',
  // Row 3 (7)
  'water-bucket',
  'ender-pearl',
  'jump-potion',
  'speed-potion',
  'invis-potion',
  'bow',
  'arrows',
];

export const DEFAULT_QUICKBUY_CONFIG: QuickbuyDrillConfig = {
  grid: [...DEFAULT_QUICKBUY_GRID],
  orderMix: 'mixed',
  ordersCount: 0,
  hotkeyAssign: false,
  showSlotCoordinates: false,
};

const VALID_ITEM_IDS = new Set<string>(QUICKBUY_ITEM_POOL.map((i) => i.id));
const VALID_ORDER_MIX = new Set<QuickbuyOrderMix>(['mixed', 'scenarios', 'random']);
const VALID_ORDERS_COUNT = new Set<QuickbuyRunOrdersCount>([5, 10, 15, 0]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sanitizeGrid(raw: unknown): (QuickbuyItemId | null)[] {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_QUICKBUY_GRID];
  }
  const result: (QuickbuyItemId | null)[] = [];
  for (let i = 0; i < QUICKBUY_SLOT_COUNT; i += 1) {
    const entry = raw[i];
    if (entry === null) {
      result.push(null);
    } else if (typeof entry === 'string' && VALID_ITEM_IDS.has(entry)) {
      result.push(entry as QuickbuyItemId);
    } else {
      result.push(DEFAULT_QUICKBUY_GRID[i] ?? null);
    }
  }
  return result;
}

function sanitizeConfig(raw: unknown): QuickbuyDrillConfig {
  if (!isRecord(raw)) {
    return {
      ...DEFAULT_QUICKBUY_CONFIG,
      grid: [...DEFAULT_QUICKBUY_GRID],
    };
  }
  return {
    grid: sanitizeGrid(raw.grid),
    orderMix:
      typeof raw.orderMix === 'string' && VALID_ORDER_MIX.has(raw.orderMix as QuickbuyOrderMix)
        ? (raw.orderMix as QuickbuyOrderMix)
        : DEFAULT_QUICKBUY_CONFIG.orderMix,
    ordersCount:
      typeof raw.ordersCount === 'number' &&
      VALID_ORDERS_COUNT.has(raw.ordersCount as QuickbuyRunOrdersCount)
        ? (raw.ordersCount as QuickbuyRunOrdersCount)
        : DEFAULT_QUICKBUY_CONFIG.ordersCount,
    hotkeyAssign:
      typeof raw.hotkeyAssign === 'boolean'
        ? raw.hotkeyAssign
        : DEFAULT_QUICKBUY_CONFIG.hotkeyAssign,
    showSlotCoordinates:
      typeof raw.showSlotCoordinates === 'boolean'
        ? raw.showSlotCoordinates
        : DEFAULT_QUICKBUY_CONFIG.showSlotCoordinates,
  };
}

export interface QuickbuyConfigStoreState {
  config: QuickbuyDrillConfig;
  setGridSlot: (slotIndex: number, itemId: QuickbuyItemId | null) => void;
  resetGrid: () => void;
  clearGrid: () => void;
  updateSettings: (partial: Partial<Omit<QuickbuyDrillConfig, 'grid'>>) => void;
}

export const useQuickbuyConfigStore = create<QuickbuyConfigStoreState>()(
  persist(
    (set) => ({
      config: {
        ...DEFAULT_QUICKBUY_CONFIG,
        grid: [...DEFAULT_QUICKBUY_GRID],
      },

      setGridSlot: (slotIndex, itemId) =>
        set((state) => {
          if (slotIndex < 0 || slotIndex >= QUICKBUY_SLOT_COUNT) {
            return state;
          }
          const nextGrid = [...state.config.grid];
          nextGrid[slotIndex] = itemId;
          return {
            config: {
              ...state.config,
              grid: nextGrid,
            },
          };
        }),

      resetGrid: () =>
        set((state) => ({
          config: {
            ...state.config,
            grid: [...DEFAULT_QUICKBUY_GRID],
          },
        })),

      clearGrid: () =>
        set((state) => ({
          config: {
            ...state.config,
            grid: Array.from({ length: QUICKBUY_SLOT_COUNT }, () => null),
          },
        })),

      updateSettings: (partial) =>
        set((state) => ({
          config: sanitizeConfig({
            ...state.config,
            ...partial,
            grid: state.config.grid,
          }),
        })),
    }),
    {
      name: QUICKBUY_STORAGE_KEY,
      ...localPersistence(2),
      migrate: raw => ({ config: sanitizeConfig(migrateLimits('quickbuy-drill', raw)) }),
      partialize: (state) => ({ config: state.config }),
      merge: (persisted, current) => {
        const raw = isRecord(persisted) ? persisted : {};
        return {
          ...current,
          config: sanitizeConfig(raw.config),
        };
      },
    },
  ),
);
