import { playlistConfig, currentStep, reachedGoal } from '../../core/playlists/runtime';
import { soundEngine } from '../../core/audio/soundEngine';
import { formatInputCode, inputManager, isRestartInput } from '../../core/input/inputManager';
import { useAppStore } from '../../core/storage/appStore';
import type {
  KeybindAction,
  ModuleId,
  NormalizedInputEvent,
  SessionResult,
  TimingEvent,
  TimingOutcome,
} from '../../core/types';
import {
  getQuickbuyItem,
  QUICKBUY_COLS,
  QUICKBUY_SLOT_COUNT,
  useQuickbuyConfigStore,
} from './configStore';
import type {
  ActiveOrder,
  CompletedOrderRecord,
  OrderRequirement,
  QuickbuyDrillConfig,
  QuickbuyDrillSnapshot,
  QuickbuyFeedback,
  QuickbuyItemId,
  QuickbuyMisclickKind,
  QuickbuyPhase,
  QuickbuySummary,
  SlotPerformanceStat,
} from './types';

const MODULE_ID: ModuleId = 'quickbuy-drill';
const COUNTDOWN_STEP_MS = 650;
const TICK_MS = 40;
const MAX_STORED_EVENTS = 450;

interface ScenarioTemplate {
  id: string;
  title: string;
  items: readonly { itemId: QuickbuyItemId; quantity: number }[];
}

export const BEDWARS_SCENARIOS: readonly ScenarioTemplate[] = [
  {
    id: 'start-rush',
    title: 'Start-Rush',
    items: [
      { itemId: 'wool', quantity: 1 },
      { itemId: 'stone-sword', quantity: 1 },
    ],
  },
  {
    id: 'mid-fight',
    title: 'Mid-Fight',
    items: [
      { itemId: 'wool', quantity: 1 },
      { itemId: 'gapple', quantity: 1 },
      { itemId: 'fireball', quantity: 1 },
    ],
  },
  {
    id: 'bed-break',
    title: 'Bed-Break',
    items: [
      { itemId: 'pickaxe', quantity: 1 },
      { itemId: 'axe', quantity: 1 },
      { itemId: 'tnt', quantity: 1 },
      { itemId: 'wool', quantity: 1 },
    ],
  },
  {
    id: 'late-game',
    title: 'Late-Game',
    items: [
      { itemId: 'iron-armor', quantity: 1 },
      { itemId: 'iron-sword', quantity: 1 },
      { itemId: 'ender-pearl', quantity: 1 },
      { itemId: 'gapple', quantity: 2 },
    ],
  },
  {
    id: 'def-setup',
    title: 'Base-Defense',
    items: [
      { itemId: 'endstone', quantity: 1 },
      { itemId: 'wood', quantity: 1 },
      { itemId: 'shears', quantity: 1 },
    ],
  },
  {
    id: 'invis-rush',
    title: 'Invis-Rush',
    items: [
      { itemId: 'invis-potion', quantity: 1 },
      { itemId: 'jump-potion', quantity: 1 },
      { itemId: 'pickaxe', quantity: 1 },
      { itemId: 'wool', quantity: 1 },
    ],
  },
];

const STACKABLE_RANDOM_ITEMS = new Set<QuickbuyItemId>([
  'wool',
  'gapple',
  'fireball',
  'tnt',
  'arrows',
]);

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function hotbarSlotToAction(slot: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9): KeybindAction {
  return `hotbar${slot}` as KeybindAction;
}

function resolvePressedHotbarSlot(
  event: NormalizedInputEvent,
): (1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9) | null {
  const keybinds = useAppStore.getState().keybinds;
  for (let s = 1; s <= 9; s += 1) {
    const action = hotbarSlotToAction(s as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9);
    if (event.action === action || event.code === keybinds[action]) {
      return s as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
    }
  }
  return null;
}

export function getAvailableScenarios(
  grid: readonly (QuickbuyItemId | null)[],
): ScenarioTemplate[] {
  const present = new Set<QuickbuyItemId>(
    grid.filter((id): id is QuickbuyItemId => id !== null),
  );
  return BEDWARS_SCENARIOS.filter((scenario) =>
    scenario.items.every((entry) => present.has(entry.itemId)),
  );
}

export function validateQuickbuyConfig(config: QuickbuyDrillConfig): string | null {
  const uniqueItems = new Set<QuickbuyItemId>(
    config.grid.filter((id): id is QuickbuyItemId => id !== null),
  );
  if (uniqueItems.size < 2) {
    return 'Mindestens 2 verschiedene Items müssen im 7×3-Quickbuy-Grid belegt sein.';
  }
  if (config.orderMix === 'scenarios' && getAvailableScenarios(config.grid).length === 0) {
    return 'Kein vordefiniertes BedWars-Szenario ist mit dem aktuellen Grid vollständig abdeckbar. Wechsle auf "Gemischt"/"Zufall" oder füge Standard-Items hinzu.';
  }
  return null;
}

function classifyItemOutcome(ms: number): TimingOutcome {
  if (ms <= 350) return 'perfect';
  if (ms <= 650) return 'good';
  return 'late';
}

interface SlotAcc {
  slotIndex: number;
  itemId: QuickbuyItemId;
  itemName: string;
  sumMs: number;
  minMs: number;
  maxMs: number;
  count: number;
  misclicks: number;
}

export type QuickbuyDrillListener = (snapshot: QuickbuyDrillSnapshot) => void;

/**
 * Pure TypeScript training engine for `[04] BEDWARS // QUICKBUY`.
 * Tracks mouse hover over the 7x3 grid via pure DOM listeners bound to the grid container,
 * receives all clicks & hotbar keypresses exclusively through `inputManager`,
 * plays feedback via `soundEngine`, and saves completed sessions to `useAppStore`.
 */
export class QuickbuyDrillEngine {
  private listeners = new Set<QuickbuyDrillListener>();
  private unsubInput: (() => void) | null = null;
  private unsubConfig: (() => void) | null = null;
  private attached = false;

  private gridEl: HTMLElement | null = null;
  private hoveredSlotIndex: number | null = null;
  private editModeActive = false;

  private phase: QuickbuyPhase = 'idle';
  private countdownValue = 0;
  private runConfig: QuickbuyDrillConfig;
  private validationError: string | null = null;

  private startedAtIso = '';
  private runStartedAtPerf = 0;
  private elapsedMs = 0;
  private itemPromptedAtPerf = 0;

  private activeOrder: ActiveOrder | null = null;
  private currentOrderMisclicks = 0;
  private completedOrders: CompletedOrderRecord[] = [];
  private lastScenarioId: string | null = null;

  private itemsBought = 0;
  private misclicks = 0;
  private wrongCellMisclicks = 0;
  private wrongHotbarMisclicks = 0;
  private streak = 0;
  private bestStreak = 0;
  private scorePoints = 0;

  private itemDurationsMs: number[] = [];
  private slotAccMap = new Map<number, SlotAcc>();
  private rawEvents: TimingEvent[] = [];
  private lastFeedback: QuickbuyFeedback | null = null;
  private summary: QuickbuySummary | null = null;

  private countdownTimer: ReturnType<typeof setTimeout> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  public constructor() {
    this.runConfig = this.cloneConfig(playlistConfig('quickbuy-drill', useQuickbuyConfigStore.getState().config));
    this.validationError = validateQuickbuyConfig(this.runConfig);
  }

  public attach(): void {
    if (this.attached) return;
    this.attached = true;
    inputManager.start();
    this.unsubInput = inputManager.subscribe(this.handleInput);
    this.unsubConfig = useQuickbuyConfigStore.subscribe((state) => {
      if (this.phase === 'idle' || this.phase === 'finished') {
        this.runConfig = this.cloneConfig(playlistConfig('quickbuy-drill', state.config));
        this.validationError = validateQuickbuyConfig(this.runConfig);
        this.notify();
      }
    });
  }

  public setEditMode(editing: boolean): void {
    this.editModeActive = editing;
  }

  public bindGridElement(el: HTMLElement | null): void {
    if (this.gridEl === el) return;
    if (this.gridEl) {
      this.gridEl.removeEventListener('mousemove', this.handleGridMouseMove);
      this.gridEl.removeEventListener('mouseleave', this.handleGridMouseLeave);
    }
    this.gridEl = el;
    this.hoveredSlotIndex = null;
    if (this.gridEl) {
      this.gridEl.addEventListener('mousemove', this.handleGridMouseMove);
      this.gridEl.addEventListener('mouseleave', this.handleGridMouseLeave);
    }
  }

  public subscribe(listener: QuickbuyDrillListener): () => void {
    this.attach();
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public dispose(): void {
    this.clearTimers();
    this.bindGridElement(null);
    if (this.phase === 'countdown' || this.phase === 'running') {
      inputManager.setTrainingActive(false);
    }
    this.unsubInput?.();
    this.unsubInput = null;
    this.unsubConfig?.();
    this.unsubConfig = null;
    this.attached = false;
    this.listeners.clear();
  }

  public getSnapshot(): QuickbuyDrillSnapshot {
    const cfg =
      this.phase === 'idle'
        ? playlistConfig('quickbuy-drill', useQuickbuyConfigStore.getState().config)
        : this.runConfig;
    const totalAttempts = this.itemsBought + this.misclicks;
    const liveAccuracyPercent =
      totalAttempts > 0 ? round1((this.itemsBought / totalAttempts) * 100) : 100;
    const liveAvgItemMs =
      this.itemDurationsMs.length > 0
        ? round1(
            this.itemDurationsMs.reduce((a, b) => a + b, 0) / this.itemDurationsMs.length,
          )
        : null;
    const now = performance.now();
    const currentOrderElapsedMs =
      this.phase === 'running' && this.activeOrder
        ? Math.max(0, Math.round(now - this.activeOrder.startedAtPerf))
        : 0;

    return {
      phase: this.phase,
      countdownValue: this.countdownValue,
      orderMix: cfg.orderMix,
      ordersCount: cfg.ordersCount,
      isEndless: cfg.ordersCount === 0,
      hotkeyAssign: cfg.hotkeyAssign,
      grid: cfg.grid,
      hoveredSlotIndex: this.hoveredSlotIndex,
      ordersCompleted: this.completedOrders.length,
      itemsBought: this.itemsBought,
      misclicks: this.misclicks,
      streak: this.streak,
      bestStreak: this.bestStreak,
      liveAccuracyPercent,
      liveAvgItemMs,
      elapsedMs: this.elapsedMs,
      currentOrderElapsedMs,
      activeOrder: this.activeOrder
        ? {
            ...this.activeOrder,
            requirements: this.activeOrder.requirements.map((r) => ({ ...r })),
          }
        : null,
      lastFeedback: this.lastFeedback,
      validationError: this.validationError,
      summary: this.summary,
    };
  }

  public start(immediate = false): boolean {
    if (!immediate && (this.phase === 'countdown' || this.phase === 'running')) {
      return false;
    }

    this.attach();
    this.runConfig = this.cloneConfig(playlistConfig('quickbuy-drill', useQuickbuyConfigStore.getState().config));
    const err = validateQuickbuyConfig(this.runConfig);
    this.validationError = err;
    if (err) {
      this.notify();
      return false;
    }

    this.clearTimers();
    this.editModeActive = false;
    this.activeOrder = null;
    this.currentOrderMisclicks = 0;
    this.completedOrders = [];
    this.lastScenarioId = null;
    this.itemsBought = 0;
    this.misclicks = 0;
    this.wrongCellMisclicks = 0;
    this.wrongHotbarMisclicks = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.scorePoints = 0;
    this.elapsedMs = 0;
    this.itemDurationsMs = [];
    this.slotAccMap.clear();
    this.rawEvents = [];
    this.lastFeedback = null;
    this.summary = null;

    inputManager.start();
    inputManager.setTrainingActive(true);
    void soundEngine.unlock();

    if (immediate) {
      this.beginRunning();
      return true;
    }
    this.phase = 'countdown';
    this.countdownValue = 3;
    soundEngine.play('countdown');
    this.notify();
    this.scheduleCountdownTick(2);
    return true;
  }

  public cancel(): void {
    if (this.phase === 'idle') return;
    this.clearTimers();
    inputManager.setTrainingActive(false);
    this.phase = 'idle';
    this.countdownValue = 0;
    this.activeOrder = null;
    this.lastFeedback = null;
    this.elapsedMs = 0;
    this.hoveredSlotIndex = null;
    this.runConfig = this.cloneConfig(playlistConfig('quickbuy-drill', useQuickbuyConfigStore.getState().config));
    this.validationError = validateQuickbuyConfig(this.runConfig);
    this.notify();
  }

  public finishEarly(): void {
    if (this.phase === 'running') {
      this.finishRun();
    } else if (this.phase === 'countdown') {
      this.cancel();
    }
  }

  public restart(): void {
    this.start(true);
  }

  public returnToConfig(): void {
    if (this.phase === 'finished') {
      this.phase = 'idle';
      this.runConfig = this.cloneConfig(playlistConfig('quickbuy-drill', useQuickbuyConfigStore.getState().config));
      this.validationError = validateQuickbuyConfig(this.runConfig);
      this.notify();
    } else if (this.phase !== 'idle') {
      this.cancel();
    }
  }

  private cloneConfig(cfg: QuickbuyDrillConfig): QuickbuyDrillConfig {
    return {
      ...cfg,
      grid: [...cfg.grid],
    };
  }

  private clearTimers(): void {
    if (this.countdownTimer !== null) {
      clearTimeout(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private scheduleCountdownTick(nextValue: number): void {
    this.countdownTimer = setTimeout(() => {
      if (this.phase !== 'countdown') return;
      if (nextValue > 0) {
        this.countdownValue = nextValue;
        soundEngine.play('countdown');
        this.notify();
        this.scheduleCountdownTick(nextValue - 1);
      } else {
        this.countdownTimer = null;
        this.beginRunning();
      }
    }, COUNTDOWN_STEP_MS);
  }

  private beginRunning(): void {
    this.phase = 'running';
    this.countdownValue = 0;
    this.runStartedAtPerf = performance.now();
    this.startedAtIso = new Date().toISOString();
    this.elapsedMs = 0;

    soundEngine.play('start');
    this.spawnNextOrder(this.runStartedAtPerf);

    this.tickTimer = setInterval(() => {
      if (this.phase !== 'running') return;
      this.elapsedMs = Math.max(0, Math.round(performance.now() - this.runStartedAtPerf));
      if (reachedGoal(this.elapsedMs, this.itemsBought)) return this.finishRun();
      this.notify();
    }, TICK_MS);

    this.notify();
  }

  private handleGridMouseMove = (e: MouseEvent): void => {
    const target = e.target instanceof HTMLElement ? e.target : null;
    const cell = target?.closest<HTMLElement>('[data-qb-slot]') ?? null;
    const rawIdx = cell?.dataset.qbSlot;
    const nextIdx = rawIdx !== undefined ? Number(rawIdx) : null;
    const validIdx =
      nextIdx !== null && Number.isInteger(nextIdx) && nextIdx >= 0 && nextIdx < QUICKBUY_SLOT_COUNT
        ? nextIdx
        : null;

    if (validIdx !== this.hoveredSlotIndex) {
      this.hoveredSlotIndex = validIdx;
      if (this.phase === 'running' || this.phase === 'countdown') {
        this.notify();
      }
    }
  };

  private handleGridMouseLeave = (): void => {
    if (this.hoveredSlotIndex !== null) {
      this.hoveredSlotIndex = null;
      if (this.phase === 'running' || this.phase === 'countdown') {
        this.notify();
      }
    }
  };

  private handleInput = (event: NormalizedInputEvent): void => {
    if (isRestartInput(event) && this.phase !== 'idle' && !this.editModeActive) return this.restart();
    if (event.repeat || event.kind !== 'down') {
      return;
    }

    if (event.code === 'Escape') {
      if (this.phase === 'running') {
        this.finishRun();
      } else if (this.phase === 'countdown') {
        this.cancel();
      }
      return;
    }

    if (event.code === 'Space') {
      if ((this.phase === 'idle' || this.phase === 'finished') && !this.editModeActive) {
        this.start();
      }
      return;
    }

    if (this.phase !== 'running' || !this.activeOrder) {
      return;
    }

    const isAttackClick = event.action === 'attack' || event.code === 'Mouse0';
    const pressedHotbarSlot = resolvePressedHotbarSlot(event);

    if (!this.runConfig.hotkeyAssign) {
      // Standard click mode: only process clicks while hovering over a grid slot
      if (!isAttackClick) return;
      if (this.hoveredSlotIndex === null) return;
      this.evaluateSlotAction(event, this.hoveredSlotIndex, null);
      return;
    }

    // Hotkey-Assign mode: Hover over Quickbuy slot + press Hotbar key 1..9
    if (isAttackClick) {
      if (this.hoveredSlotIndex !== null) {
        this.recordMisclick(
          event,
          this.hoveredSlotIndex,
          'click-instead-of-hotkey',
          'Hotkey-Modus aktiv: Über Slot hovern + Hotbar-Taste drücken!',
        );
      }
      return;
    }

    if (pressedHotbarSlot !== null) {
      if (this.hoveredSlotIndex === null) {
        this.recordMisclick(
          event,
          null,
          'empty-hover',
          'Mauszeiger zuerst über den gewünschten Quickbuy-Slot bewegen!',
        );
        return;
      }
      this.evaluateSlotAction(event, this.hoveredSlotIndex, pressedHotbarSlot);
    }
  };

  private evaluateSlotAction(
    event: NormalizedInputEvent,
    slotIndex: number,
    pressedHotbarSlot: (1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9) | null,
  ): void {
    const order = this.activeOrder;
    if (!order) return;

    const itemId = this.runConfig.grid[slotIndex] ?? null;
    if (!itemId) {
      this.recordMisclick(event, slotIndex, 'wrong-cell', `Slot ${slotIndex + 1} ist leer!`);
      return;
    }

    // Allow purchasing any remaining item in the current shopping list
    const reqIndex = order.requirements.findIndex(
      (req) => req.itemId === itemId && req.completed < req.quantity,
    );

    if (reqIndex === -1) {
      const clickedDef = getQuickbuyItem(itemId);
      this.recordMisclick(
        event,
        slotIndex,
        'wrong-cell',
        `Falscher Slot: ${clickedDef?.name ?? itemId} nicht auf der Einkaufsliste`,
      );
      return;
    }

    const req = order.requirements[reqIndex];

    // Verify hotbar slot if hotkey-assign is enabled
    if (this.runConfig.hotkeyAssign) {
      if (pressedHotbarSlot !== req.targetHotbarSlot) {
        const expectedCode =
          useAppStore.getState().keybinds[hotbarSlotToAction(req.targetHotbarSlot)];
        this.recordMisclick(
          event,
          slotIndex,
          'wrong-hotbar',
          `Falsche Hotbar-Taste [${pressedHotbarSlot ?? '?'}] für ${req.itemName} (erwartet: Slot ${req.targetHotbarSlot} / ${formatInputCode(expectedCode)})`,
        );
        return;
      }
    }

    // HIT!
    const reactionMs = Math.max(0, round1(event.timestamp - this.itemPromptedAtPerf));
    this.itemPromptedAtPerf = event.timestamp;

    req.completed += 1;
    this.itemsBought += 1;
    this.streak += 1;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.itemDurationsMs.push(reactionMs);

    const speedBonus = Math.round(clamp(220 - reactionMs * 0.16, 25, 220));
    const streakBonus = Math.min(this.streak, 20) * 6;
    const hotkeyBonus = this.runConfig.hotkeyAssign ? 40 : 0;
    this.scorePoints += speedBonus + streakBonus + hotkeyBonus;

    this.recordSlotLatency(slotIndex, itemId, req.itemName, reactionMs);

    this.rawEvents.push({
      id: `qb-${this.rawEvents.length + 1}`,
      timestamp: event.timestamp,
      deltaMs: reactionMs,
      action: event.action,
      code: event.code,
      outcome: classifyItemOutcome(reactionMs),
      meta: {
        orderNumber: order.orderNumber,
        itemId,
        slotIndex,
        ...(pressedHotbarSlot !== null ? { hotbarSlot: pressedHotbarSlot } : {}),
      },
    });

    this.lastFeedback = {
      type: 'hit',
      slotIndex,
      message: this.runConfig.hotkeyAssign
        ? `${req.itemName} → Slot ${req.targetHotbarSlot} (${Math.round(reactionMs)} ms)`
        : `${req.itemName} (${Math.round(reactionMs)} ms)`,
      reactionMs,
      timestampPerf: event.timestamp,
    };

    soundEngine.play('hit');

    if (reachedGoal(event.timestamp - this.runStartedAtPerf, this.itemsBought)) return this.finishRun();
    // Update suggested active requirement index
    const nextIncomplete = order.requirements.findIndex((r) => r.completed < r.quantity);
    if (nextIncomplete !== -1) {
      order.activeRequirementIndex = nextIncomplete;
      this.notify();
      return;
    }

    // Entire order completed!
    const orderDurationMs = Math.max(1, round1(event.timestamp - order.startedAtPerf));
    const totalOrderItems = order.requirements.reduce((sum, r) => sum + r.quantity, 0);
    this.completedOrders.push({
      orderNumber: order.orderNumber,
      title: order.title,
      isScenario: order.isScenario,
      totalItems: totalOrderItems,
      durationMs: orderDurationMs,
      misclicks: this.currentOrderMisclicks,
    });

    if (this.runConfig.ordersCount > 0 && this.completedOrders.length >= this.runConfig.ordersCount) {
      this.finishRun();
      return;
    }

    this.spawnNextOrder(event.timestamp);
    this.notify();
  }

  private recordMisclick(
    event: NormalizedInputEvent,
    slotIndex: number | null,
    kind: QuickbuyMisclickKind,
    message: string,
  ): void {
    this.misclicks += 1;
    this.currentOrderMisclicks += 1;
    this.streak = 0;
    this.scorePoints = Math.max(0, this.scorePoints - 40);

    if (kind === 'wrong-hotbar' || kind === 'click-instead-of-hotkey') {
      this.wrongHotbarMisclicks += 1;
    } else {
      this.wrongCellMisclicks += 1;
    }

    if (slotIndex !== null) {
      const itemId = this.runConfig.grid[slotIndex];
      if (itemId) {
        const def = getQuickbuyItem(itemId);
        const existing = this.slotAccMap.get(slotIndex);
        if (existing) {
          existing.misclicks += 1;
        } else {
          this.slotAccMap.set(slotIndex, {
            slotIndex,
            itemId,
            itemName: def?.name ?? itemId,
            sumMs: 0,
            minMs: Infinity,
            maxMs: 0,
            count: 0,
            misclicks: 1,
          });
        }
      }
    }

    this.rawEvents.push({
      id: `qb-${this.rawEvents.length + 1}`,
      timestamp: event.timestamp,
      deltaMs: Math.max(0, round1(event.timestamp - this.itemPromptedAtPerf)),
      action: event.action,
      code: event.code,
      outcome: 'miss',
      meta: {
        orderNumber: this.activeOrder?.orderNumber ?? 0,
        misclickKind: kind,
        ...(slotIndex !== null ? { slotIndex } : {}),
      },
    });

    this.lastFeedback = {
      type: 'miss',
      slotIndex,
      message,
      reactionMs: null,
      timestampPerf: event.timestamp,
    };

    soundEngine.play('miss');
    this.notify();
  }

  private recordSlotLatency(
    slotIndex: number,
    itemId: QuickbuyItemId,
    itemName: string,
    ms: number,
  ): void {
    const existing = this.slotAccMap.get(slotIndex);
    if (existing) {
      existing.sumMs += ms;
      existing.minMs = Math.min(existing.minMs, ms);
      existing.maxMs = Math.max(existing.maxMs, ms);
      existing.count += 1;
    } else {
      this.slotAccMap.set(slotIndex, {
        slotIndex,
        itemId,
        itemName,
        sumMs: ms,
        minMs: ms,
        maxMs: ms,
        count: 1,
        misclicks: 0,
      });
    }
  }

  private spawnNextOrder(nowPerf: number): void {
    const orderNumber = this.completedOrders.length + 1;
    const availableScenarios = getAvailableScenarios(this.runConfig.grid);

    const pickScenario =
      this.runConfig.orderMix === 'scenarios' ||
      (this.runConfig.orderMix === 'mixed' &&
        availableScenarios.length > 0 &&
        (orderNumber % 2 === 1 || Math.random() < 0.6));

    let title = `Zufalls-Einkauf #${orderNumber}`;
    let isScenario = false;
    let requirements: OrderRequirement[] = [];

    if (pickScenario && availableScenarios.length > 0) {
      const pool =
        availableScenarios.length > 1
          ? availableScenarios.filter((s) => s.id !== this.lastScenarioId)
          : availableScenarios;
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      this.lastScenarioId = chosen.id;
      title = chosen.title;
      isScenario = true;
      requirements = chosen.items.map((entry) => {
        const def = getQuickbuyItem(entry.itemId);
        return {
          itemId: entry.itemId,
          itemName: def?.name ?? entry.itemId,
          quantity: entry.quantity,
          completed: 0,
          targetHotbarSlot: def?.preferredHotbarSlot ?? 1,
        };
      });
    } else {
      requirements = this.generateRandomRequirements();
    }

    this.activeOrder = {
      orderNumber,
      title,
      isScenario,
      startedAtPerf: nowPerf,
      requirements,
      activeRequirementIndex: 0,
    };
    this.currentOrderMisclicks = 0;
    this.itemPromptedAtPerf = nowPerf;
  }

  private generateRandomRequirements(): OrderRequirement[] {
    const uniqueIds = Array.from(
      new Set<QuickbuyItemId>(
        this.runConfig.grid.filter((id): id is QuickbuyItemId => id !== null),
      ),
    );
    const shuffled = [...uniqueIds].sort(() => Math.random() - 0.5);
    const count = Math.min(shuffled.length, 2 + Math.floor(Math.random() * 3)); // 2-4 items
    const picked = shuffled.slice(0, count);

    return picked.map((itemId) => {
      const def = getQuickbuyItem(itemId);
      const quantity = STACKABLE_RANDOM_ITEMS.has(itemId) && Math.random() < 0.3 ? 2 : 1;
      return {
        itemId,
        itemName: def?.name ?? itemId,
        quantity,
        completed: 0,
        targetHotbarSlot: def?.preferredHotbarSlot ?? 1,
      };
    });
  }

  private finishRun(): void {
    this.clearTimers();
    inputManager.setTrainingActive(false);
    this.phase = 'finished';
    this.activeOrder = null;
    this.hoveredSlotIndex = null;

    const durationMs = Math.max(1, Math.round(performance.now() - this.runStartedAtPerf));
    const totalAttempts = this.itemsBought + this.misclicks;
    const accuracyPercent =
      totalAttempts > 0 ? round1((this.itemsBought / totalAttempts) * 100) : 0;

    const avgOrderMs =
      this.completedOrders.length > 0
        ? round1(
            this.completedOrders.reduce((sum, o) => sum + o.durationMs, 0) /
              this.completedOrders.length,
          )
        : null;

    const avgItemMs =
      this.itemDurationsMs.length > 0
        ? round1(
            this.itemDurationsMs.reduce((sum, ms) => sum + ms, 0) / this.itemDurationsMs.length,
          )
        : null;

    // Build slot stats and mark top 3 slowest measured slots
    const measuredStats: SlotPerformanceStat[] = [];
    for (const acc of this.slotAccMap.values()) {
      if (acc.count === 0) continue;
      measuredStats.push({
        slotIndex: acc.slotIndex,
        row: Math.floor(acc.slotIndex / QUICKBUY_COLS) + 1,
        col: (acc.slotIndex % QUICKBUY_COLS) + 1,
        itemId: acc.itemId,
        itemName: acc.itemName,
        count: acc.count,
        avgMs: round1(acc.sumMs / acc.count),
        minMs: round1(acc.minMs),
        maxMs: round1(acc.maxMs),
        misclicks: acc.misclicks,
        isSlowest: false,
      });
    }

    measuredStats.sort((a, b) => b.avgMs - a.avgMs);
    const slowestSlots = measuredStats.slice(0, 3).map((s) => ({ ...s, isSlowest: true }));
    const slowestSet = new Set(slowestSlots.map((s) => s.slotIndex));
    const slotStats = measuredStats.map((s) => ({
      ...s,
      isSlowest: slowestSet.has(s.slotIndex),
    }));

    const score = Math.max(0, Math.round(this.scorePoints));

    let savedSession: SessionResult | null = null;
    if (totalAttempts > 0 || currentStep('quickbuy-drill')) {
      const session: SessionResult = {
        id: `${MODULE_ID}-${Date.now()}`,
        moduleId: MODULE_ID,
        startedAt: this.startedAtIso,
        endedAt: new Date().toISOString(),
        durationMs,
        score,
        metrics: {
          accuracyPercent,
          avgDeltaMs: avgItemMs,
          bestStreak: this.bestStreak,
          totalAttempts,
          hits: this.itemsBought,
          misses: this.misclicks,
          custom: {
            mode: this.runConfig.hotkeyAssign ? 'order-hotkey-assign' : 'order-click',
            ordersCompleted: this.completedOrders.length,
            ...(avgOrderMs !== null ? { avgOrderMs } : {}),
            ...(avgItemMs !== null ? { avgItemMs } : {}),
            wrongCellMisclicks: this.wrongCellMisclicks,
            wrongHotbarMisclicks: this.wrongHotbarMisclicks,
            ...(this.runConfig.ordersCount === 0 ? { endless: true } : {}),
          },
        },
        events: this.rawEvents.slice(-MAX_STORED_EVENTS),
        notes: `${this.completedOrders.length} Listen · ${
          this.runConfig.hotkeyAssign ? 'Hotkey-Assign' : 'Klick'
        } · Ø ${avgItemMs !== null ? `${avgItemMs.toFixed(0)} ms/Item` : '–'}`,
      };
      useAppStore.getState().addSession(session);
      savedSession = session;
    }

    this.summary = {
      score,
      durationMs,
      ordersCompleted: this.completedOrders.length,
      totalItemsBought: this.itemsBought,
      misclicks: this.misclicks,
      wrongCellMisclicks: this.wrongCellMisclicks,
      wrongHotbarMisclicks: this.wrongHotbarMisclicks,
      accuracyPercent,
      avgOrderMs,
      avgItemMs,
      bestStreak: this.bestStreak,
      hotkeyAssign: this.runConfig.hotkeyAssign,
      completedOrders: [...this.completedOrders],
      slotStats,
      slowestSlots,
      savedSession,
    };

    soundEngine.play('end');
    this.notify();
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
