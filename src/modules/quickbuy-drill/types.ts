import type { SessionResult } from '../../core/types';

export type QuickbuyItemId =
  | 'wool'
  | 'wood'
  | 'endstone'
  | 'glass'
  | 'obsidian'
  | 'stone-sword'
  | 'iron-sword'
  | 'kb-stick'
  | 'chain-armor'
  | 'iron-armor'
  | 'shears'
  | 'pickaxe'
  | 'axe'
  | 'gapple'
  | 'fireball'
  | 'tnt'
  | 'ladder'
  | 'water-bucket'
  | 'ender-pearl'
  | 'jump-potion'
  | 'speed-potion'
  | 'invis-potion'
  | 'bow'
  | 'arrows'
  | 'bridge-egg'
  | 'magic-milk';

export type QuickbuyCategory =
  | 'blocks'
  | 'weapons'
  | 'armor'
  | 'tools'
  | 'utility'
  | 'potions'
  | 'ranged';

export interface QuickbuyItemDefinition {
  id: QuickbuyItemId;
  name: string;
  shortLabel: string;
  category: QuickbuyCategory;
  costLabel: string;
  preferredHotbarSlot: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
}

export type QuickbuyOrderMix = 'mixed' | 'scenarios' | 'random';

export type QuickbuyRunOrdersCount = 5 | 10 | 15 | 0;

export type QuickbuyPhase = 'idle' | 'countdown' | 'running' | 'finished';

export type QuickbuyMisclickKind = 'wrong-cell' | 'wrong-hotbar' | 'click-instead-of-hotkey' | 'empty-hover';

export interface QuickbuyDrillConfig {
  /** Exactly 21 slots (7 columns x 3 rows). null = empty slot. */
  grid: (QuickbuyItemId | null)[];
  orderMix: QuickbuyOrderMix;
  ordersCount: QuickbuyRunOrdersCount;
  hotkeyAssign: boolean;
  showSlotCoordinates: boolean;
}

export interface OrderRequirement {
  itemId: QuickbuyItemId;
  itemName: string;
  quantity: number;
  completed: number;
  targetHotbarSlot: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
}

export interface ActiveOrder {
  orderNumber: number;
  title: string;
  isScenario: boolean;
  startedAtPerf: number;
  requirements: OrderRequirement[];
  activeRequirementIndex: number;
}

export interface CompletedOrderRecord {
  orderNumber: number;
  title: string;
  isScenario: boolean;
  totalItems: number;
  durationMs: number;
  misclicks: number;
}

export interface SlotPerformanceStat {
  slotIndex: number;
  row: number;
  col: number;
  itemId: QuickbuyItemId;
  itemName: string;
  count: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
  misclicks: number;
  isSlowest: boolean;
}

export interface QuickbuyFeedback {
  type: 'hit' | 'miss';
  slotIndex: number | null;
  message: string;
  reactionMs: number | null;
  timestampPerf: number;
}

export interface QuickbuySummary {
  score: number;
  durationMs: number;
  ordersCompleted: number;
  totalItemsBought: number;
  misclicks: number;
  wrongCellMisclicks: number;
  wrongHotbarMisclicks: number;
  accuracyPercent: number;
  avgOrderMs: number | null;
  avgItemMs: number | null;
  bestStreak: number;
  hotkeyAssign: boolean;
  completedOrders: CompletedOrderRecord[];
  slotStats: SlotPerformanceStat[];
  slowestSlots: SlotPerformanceStat[];
  savedSession: SessionResult | null;
}

export interface QuickbuyDrillSnapshot {
  phase: QuickbuyPhase;
  countdownValue: number;
  orderMix: QuickbuyOrderMix;
  ordersCount: QuickbuyRunOrdersCount;
  isEndless: boolean;
  hotkeyAssign: boolean;
  grid: readonly (QuickbuyItemId | null)[];
  hoveredSlotIndex: number | null;
  ordersCompleted: number;
  itemsBought: number;
  misclicks: number;
  streak: number;
  bestStreak: number;
  liveAccuracyPercent: number;
  liveAvgItemMs: number | null;
  elapsedMs: number;
  currentOrderElapsedMs: number;
  activeOrder: ActiveOrder | null;
  lastFeedback: QuickbuyFeedback | null;
  validationError: string | null;
  summary: QuickbuySummary | null;
}
