import { playlistConfig, currentStep, reachedGoal } from '../../core/playlists/runtime';
import { soundEngine } from '../../core/audio/soundEngine';
import { formatInputCode, inputManager, isRestartInput } from '../../core/input/inputManager';
import { useAppStore } from '../../core/storage/appStore';
import type {
  InputCode,
  KeybindAction,
  ModuleId,
  NormalizedInputEvent,
  SessionResult,
  TimingEvent,
  TimingOutcome,
} from '../../core/types';
import { actionToSlotNumber, useHotkeyDrillConfigStore } from './configStore';
import type {
  ActivePrompt,
  BedWarsSlotRole,
  ComboTemplate,
  DrillPhase,
  DrillSummary,
  ErrorStatEntry,
  HotbarSlotConfig,
  HotbarSlotNumber,
  HotkeyDrillConfig,
  HotkeyDrillSnapshot,
  LastFeedback,
  MissReason,
  ResolvedCombo,
  ResolvedComboStep,
  RunLengthPreset,
  TransitionStat,
} from './types';

const MODULE_ID: ModuleId = 'hotkey-drill';
const COUNTDOWN_STEP_MS = 700;
const TIMER_TICK_MS = 50;
const MAX_STORED_EVENTS = 400;

export const BEDWARS_COMBO_TEMPLATES: readonly ComboTemplate[] = [
  {
    id: 'sword-blocks-use-sword',
    name: 'Block-Clutch / Trade',
    steps: [
      { kind: 'slot', role: 'sword' },
      { kind: 'slot', role: 'blocks' },
      { kind: 'action', action: 'useItem', label: 'Use (Rechtsklick)' },
      { kind: 'slot', role: 'sword' },
    ],
  },
  {
    id: 'sword-projectile-use-sword',
    name: 'Fireball / Rod Throw',
    steps: [
      { kind: 'slot', role: 'sword' },
      { kind: 'slot', role: 'projectile' },
      { kind: 'action', action: 'useItem', label: 'Use (Rechtsklick)' },
      { kind: 'slot', role: 'sword' },
    ],
  },
  {
    id: 'sword-gapple-use-sword',
    name: 'Gapple Eat & Back',
    steps: [
      { kind: 'slot', role: 'sword' },
      { kind: 'slot', role: 'gapple' },
      { kind: 'action', action: 'useItem', label: 'Use (Rechtsklick)' },
      { kind: 'slot', role: 'sword' },
    ],
  },
  {
    id: 'blocks-pickaxe-attack',
    name: 'Bed-Break (Pickaxe)',
    steps: [
      { kind: 'slot', role: 'blocks' },
      { kind: 'slot', role: 'pickaxe' },
      { kind: 'action', action: 'attack', label: 'Attack (Linksklick)' },
    ],
  },
  {
    id: 'sword-axe-attack-sword',
    name: 'Wood-Break (Axe)',
    steps: [
      { kind: 'slot', role: 'sword' },
      { kind: 'slot', role: 'axe' },
      { kind: 'action', action: 'attack', label: 'Attack (Linksklick)' },
      { kind: 'slot', role: 'sword' },
    ],
  },
  {
    id: 'blocks-shears-attack',
    name: 'Wool-Break (Shears)',
    steps: [
      { kind: 'slot', role: 'blocks' },
      { kind: 'slot', role: 'shears' },
      { kind: 'action', action: 'attack', label: 'Attack (Linksklick)' },
    ],
  },
  {
    id: 'sword-utility-use-sword',
    name: 'Pearl / Water Clutch',
    steps: [
      { kind: 'slot', role: 'sword' },
      { kind: 'slot', role: 'utility' },
      { kind: 'action', action: 'useItem', label: 'Use (Rechtsklick)' },
      { kind: 'slot', role: 'sword' },
    ],
  },
];

export function parseRunLength(preset: RunLengthPreset): {
  isTimeMode: boolean;
  isEndless: boolean;
  targetPrompts: number | null;
  targetDurationMs: number | null;
  label: string;
} {
  switch (preset) {
    case 'prompts-20':
      return { isTimeMode: false, isEndless: false, targetPrompts: 20, targetDurationMs: null, label: '20 Prompts' };
    case 'prompts-40':
      return { isTimeMode: false, isEndless: false, targetPrompts: 40, targetDurationMs: null, label: '40 Prompts' };
    case 'prompts-60':
      return { isTimeMode: false, isEndless: false, targetPrompts: 60, targetDurationMs: null, label: '60 Prompts' };
    case 'time-30':
      return { isTimeMode: true, isEndless: false, targetPrompts: null, targetDurationMs: 30_000, label: '30s Zeitmodus' };
    case 'time-60':
      return { isTimeMode: true, isEndless: false, targetPrompts: null, targetDurationMs: 60_000, label: '60s Zeitmodus' };
    case 'endless':
      return { isTimeMode: false, isEndless: true, targetPrompts: null, targetDurationMs: null, label: 'Unendlich' };
  }
}

export function resolveAvailableCombos(slots: readonly HotbarSlotConfig[]): ResolvedCombo[] {
  const activeByRole = new Map<BedWarsSlotRole, HotbarSlotConfig>();
  for (const slot of slots) {
    if (slot.enabled && !activeByRole.has(slot.role)) {
      activeByRole.set(slot.role, slot);
    }
  }

  const resolved: ResolvedCombo[] = [];

  for (const template of BEDWARS_COMBO_TEMPLATES) {
    const steps: ResolvedComboStep[] = [];
    let valid = true;

    for (let i = 0; i < template.steps.length; i += 1) {
      const step = template.steps[i];
      if (step.kind === 'slot') {
        const slotCfg = step.role ? activeByRole.get(step.role) : undefined;
        if (!slotCfg) {
          valid = false;
          break;
        }
        steps.push({
          index: i,
          kind: 'slot',
          slot: slotCfg.slot,
          action: slotCfg.action,
          label: slotCfg.name.trim() || `Slot ${slotCfg.slot}`,
          role: slotCfg.role,
        });
      } else {
        const action: KeybindAction = step.action ?? 'useItem';
        steps.push({
          index: i,
          kind: 'action',
          slot: null,
          action,
          label: step.label ?? (action === 'attack' ? 'Attack (Linksklick)' : 'Use (Rechtsklick)'),
          role: null,
        });
      }
    }

    if (valid && steps.length > 0) {
      resolved.push({
        id: template.id,
        name: template.name,
        steps,
      });
    }
  }

  return resolved;
}

export function validateDrillConfig(config: HotkeyDrillConfig): string | null {
  const activeSlots = config.slots.filter((s) => s.enabled);
  if (config.mode === 'single') {
    if (activeSlots.length < 2) {
      return 'Mindestens 2 aktive Hotbar-Slots werden für den Single-Modus benötigt.';
    }
    return null;
  }

  const combos = resolveAvailableCombos(config.slots);
  if (combos.length === 0) {
    return 'Keine Combo verfügbar. Aktiviere zusammengehörige BedWars-Rollen (z. B. Schwert + Blöcke oder Blöcke + Pickaxe).';
  }
  return null;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function computeMedian(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return round1(sorted[mid]);
  }
  return round1((sorted[mid - 1] + sorted[mid]) / 2);
}

function classifyReactionOutcome(reactionMs: number): TimingOutcome {
  if (reactionMs <= 220) return 'perfect';
  if (reactionMs <= 420) return 'good';
  return 'late';
}

interface SlotPerfStats {
  rtSum: number;
  rtCount: number;
  hits: number;
  misses: number;
}

interface TransitionAccumulator {
  fromSlot: HotbarSlotNumber;
  toSlot: HotbarSlotNumber;
  sumMs: number;
  minMs: number;
  maxMs: number;
  count: number;
}

interface ErrorAccumulator {
  key: string;
  expectedLabel: string;
  expectedSlot: HotbarSlotNumber | null;
  pressedCode: InputCode;
  pressedAction: KeybindAction | null;
  pressedSlot: HotbarSlotNumber | null;
  reason: MissReason;
  count: number;
}

export type HotkeyDrillListener = (snapshot: HotkeyDrillSnapshot) => void;

/**
 * Pure TypeScript training engine for `[01] hotkey-drill`.
 * Handles input events via `inputManager`, audio cues via `soundEngine`,
 * high-resolution `performance.now()` timing, weakness weighting, combo generation,
 * transition matrix analytics, error breakdown, and session persistence.
 */
export class HotkeyDrillEngine {
  private phase: DrillPhase = 'idle';
  private countdownValue = 0;

  private runConfig: HotkeyDrillConfig;
  private activeSlots: HotbarSlotConfig[] = [];
  private availableCombos: ResolvedCombo[] = [];

  private runStartedAtPerf = 0;
  private startedAtIso = '';
  private elapsedMs = 0;
  private remainingMs: number | null = null;

  private hits = 0;
  private misses = 0;
  private streak = 0;
  private bestStreak = 0;
  private scorePoints = 0;
  private promptsCompleted = 0;
  private combosCompleted = 0;
  private promptCounter = 0;

  private currentSlot: HotbarSlotNumber | null = null;
  private lastPromptedSlot: HotbarSlotNumber | null = null;
  private activeCombo: ResolvedCombo | null = null;
  private activeComboStepIndex = 0;
  private lastComboId: string | null = null;
  private activePrompt: ActivePrompt | null = null;

  private lastReactionMs: number | null = null;
  private lastFeedback: LastFeedback | null = null;
  private isSneakHeld = false;
  private summary: DrillSummary | null = null;
  private validationError: string | null = null;

  private hitReactionTimes: number[] = [];
  private rawEvents: TimingEvent[] = [];
  private transitionMap = new Map<string, TransitionAccumulator>();
  private errorMap = new Map<string, ErrorAccumulator>();
  private slotPerfMap = new Map<HotbarSlotNumber, SlotPerfStats>();

  private countdownTimerId: ReturnType<typeof setTimeout> | null = null;
  private tickIntervalId: ReturnType<typeof setInterval> | null = null;

  private unsubscribeInput: (() => void) | null = null;
  private unsubscribePressed: (() => void) | null = null;
  private unsubscribeConfig: (() => void) | null = null;
  private listeners = new Set<HotkeyDrillListener>();

  public constructor() {
    this.runConfig = this.readCurrentConfig();
    this.validationError = validateDrillConfig(this.runConfig);
    this.isSneakHeld = inputManager.isActionPressed('sneak');
    this.attach();
  }

  public attach(): void {
    inputManager.start();
    if (!this.unsubscribeInput) {
      this.unsubscribeInput = inputManager.subscribe(this.handleInput);
    }
    if (!this.unsubscribePressed) {
      this.unsubscribePressed = inputManager.subscribePressedChange(this.handlePressedChange);
    }
    if (!this.unsubscribeConfig) {
      this.unsubscribeConfig = useHotkeyDrillConfigStore.subscribe((state) => {
        if (this.phase === 'idle' || this.phase === 'finished') {
          this.runConfig = this.cloneConfig(playlistConfig('hotkey-drill', state.config));
          this.validationError = validateDrillConfig(this.runConfig);
          this.notify();
        }
      });
    }
    this.isSneakHeld = inputManager.isActionPressed('sneak');
  }

  public subscribe(listener: HotkeyDrillListener): () => void {
    this.attach();
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): HotkeyDrillSnapshot {
    const runMeta = parseRunLength(this.runConfig.runLength);
    const totalAttempts = this.hits + this.misses;
    const liveAccuracyPercent =
      totalAttempts > 0 ? round1((this.hits / totalAttempts) * 100) : 100;

    return {
      phase: this.phase,
      countdownValue: this.countdownValue,
      mode: this.runConfig.mode,
      runLength: this.runConfig.runLength,
      isTimeMode: runMeta.isTimeMode,
      isEndless: runMeta.isEndless,
      targetPrompts: runMeta.targetPrompts,
      targetDurationMs: runMeta.targetDurationMs,
      promptsCompleted: this.promptsCompleted,
      combosCompleted: this.combosCompleted,
      elapsedMs: this.elapsedMs,
      remainingMs: this.remainingMs,
      hits: this.hits,
      misses: this.misses,
      streak: this.streak,
      bestStreak: this.bestStreak,
      liveAccuracyPercent,
      lastReactionMs: this.lastReactionMs,
      lastFeedback: this.lastFeedback,
      currentSlot: this.currentSlot,
      activePrompt: this.activePrompt,
      sneakHoldRequired: this.runConfig.sneakHoldRequired,
      isSneakHeld: this.isSneakHeld,
      summary: this.summary,
      validationError: this.validationError,
    };
  }

  public start(immediate = false): boolean {
    if (!immediate && (this.phase === 'countdown' || this.phase === 'running')) {
      return false;
    }

    this.runConfig = this.readCurrentConfig();
    const error = validateDrillConfig(this.runConfig);
    this.validationError = error;
    if (error) {
      this.notify();
      return false;
    }

    this.clearTimers();
    this.activeSlots = this.runConfig.slots.filter((s) => s.enabled);
    this.availableCombos = resolveAvailableCombos(this.runConfig.slots);

    this.hits = 0;
    this.misses = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.scorePoints = 0;
    this.promptsCompleted = 0;
    this.combosCompleted = 0;
    this.promptCounter = 0;
    this.elapsedMs = 0;

    const runMeta = parseRunLength(this.runConfig.runLength);
    this.remainingMs = runMeta.targetDurationMs;

    this.activeCombo = null;
    this.activeComboStepIndex = 0;
    this.lastComboId = null;
    this.activePrompt = null;
    this.lastReactionMs = null;
    this.lastFeedback = null;
    this.summary = null;
    this.hitReactionTimes = [];
    this.rawEvents = [];
    this.transitionMap.clear();
    this.errorMap.clear();
    this.seedSlotPerfFromHistory();

    // Start holding first active slot (typically Slot 1: Schwert) in single mode
    // so the very first prompt already measures a real transition.
    this.currentSlot =
      this.runConfig.mode === 'single' && this.activeSlots.length > 0
        ? this.activeSlots[0].slot
        : null;
    this.lastPromptedSlot = this.currentSlot;

    this.isSneakHeld = inputManager.isActionPressed('sneak');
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
    if (this.phase === 'idle') {
      return;
    }
    this.clearTimers();
    inputManager.setTrainingActive(false);

    this.phase = 'idle';
    this.countdownValue = 0;
    this.activePrompt = null;
    this.activeCombo = null;
    this.activeComboStepIndex = 0;
    this.lastFeedback = null;
    this.elapsedMs = 0;
    this.remainingMs = null;
    this.runConfig = this.readCurrentConfig();
    this.validationError = validateDrillConfig(this.runConfig);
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
      this.runConfig = this.readCurrentConfig();
      this.validationError = validateDrillConfig(this.runConfig);
      this.notify();
    } else if (this.phase !== 'idle') {
      this.cancel();
    }
  }

  public dispose(): void {
    this.clearTimers();
    if (this.phase === 'countdown' || this.phase === 'running') {
      inputManager.setTrainingActive(false);
    }
    this.unsubscribeInput?.();
    this.unsubscribeInput = null;
    this.unsubscribePressed?.();
    this.unsubscribePressed = null;
    this.unsubscribeConfig?.();
    this.unsubscribeConfig = null;
    this.listeners.clear();
  }

  private readCurrentConfig(): HotkeyDrillConfig {
    return this.cloneConfig(playlistConfig('hotkey-drill', useHotkeyDrillConfigStore.getState().config));
  }

  private cloneConfig(cfg: HotkeyDrillConfig): HotkeyDrillConfig {
    return {
      ...cfg,
      slots: cfg.slots.map((s) => ({ ...s })),
    };
  }

  private clearTimers(): void {
    if (this.countdownTimerId !== null) {
      clearTimeout(this.countdownTimerId);
      this.countdownTimerId = null;
    }
    if (this.tickIntervalId !== null) {
      clearInterval(this.tickIntervalId);
      this.tickIntervalId = null;
    }
  }

  private scheduleCountdownTick(nextValue: number): void {
    this.countdownTimerId = setTimeout(() => {
      if (this.phase !== 'countdown') return;

      if (nextValue > 0) {
        this.countdownValue = nextValue;
        soundEngine.play('countdown');
        this.notify();
        this.scheduleCountdownTick(nextValue - 1);
      } else {
        this.countdownTimerId = null;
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

    const runMeta = parseRunLength(this.runConfig.runLength);
    this.remainingMs = runMeta.targetDurationMs;

    soundEngine.play('start');
    this.spawnNextPrompt();

    this.tickIntervalId = setInterval(() => {
      if (this.phase !== 'running') return;
      const now = performance.now();
      this.elapsedMs = Math.max(0, Math.round(now - this.runStartedAtPerf));
      if (reachedGoal(this.elapsedMs, this.hits)) return this.finishRun();

      if (runMeta.isTimeMode && runMeta.targetDurationMs !== null) {
        const remaining = Math.max(0, runMeta.targetDurationMs - this.elapsedMs);
        this.remainingMs = remaining;
        if (remaining <= 0) {
          this.finishRun();
          return;
        }
      }
      this.notify();
    }, TIMER_TICK_MS);

    this.notify();
  }

  private handlePressedChange = (): void => {
    const nextSneak = inputManager.isActionPressed('sneak');
    if (nextSneak !== this.isSneakHeld) {
      this.isSneakHeld = nextSneak;
      if (this.phase === 'countdown' || this.phase === 'running') {
        this.notify();
      }
    }
  };

  private handleInput = (event: NormalizedInputEvent): void => {
    if (isRestartInput(event) && this.phase !== 'idle') return this.restart();
    if (event.repeat) {
      return;
    }

    if (event.kind === 'up') {
      return;
    }

    if (event.code === 'Escape' && event.kind === 'down') {
      if (this.phase === 'running') {
        this.finishRun();
      } else if (this.phase === 'countdown') {
        this.cancel();
      }
      return;
    }

    if (event.code === 'Space' && event.kind === 'down') {
      if (this.phase === 'idle' || this.phase === 'finished') {
        this.start();
        return;
      }
    }

    if (this.phase !== 'running' || !this.activePrompt) {
      return;
    }

    // Ignore OS meta keys
    if (event.code === 'MetaLeft' || event.code === 'MetaRight') {
      return;
    }

    const keybinds = useAppStore.getState().keybinds;

    // Ignore wheel scrolling unless a relevant keybind actually uses the wheel
    if (event.kind === 'wheel') {
      const expectedCode = keybinds[this.activePrompt.expectedAction];
      const wheelIsBoundToHotbar = this.runConfig.slots.some(
        (s) => keybinds[s.action] === event.code,
      );
      if (event.code !== expectedCode && !wheelIsBoundToHotbar) {
        return;
      }
    }

    // When sneak-hold modifier is active, pressing the sneak key itself is never penalized
    if (
      this.runConfig.sneakHoldRequired &&
      (event.action === 'sneak' || event.code === keybinds.sneak)
    ) {
      this.isSneakHeld = inputManager.isActionPressed('sneak');
      this.notify();
      return;
    }

    this.evaluateDrillInput(event);
  };

  private evaluateDrillInput(event: NormalizedInputEvent): void {
    const prompt = this.activePrompt;
    if (!prompt) return;

    const keybinds = useAppStore.getState().keybinds;
    const expectedCode = keybinds[prompt.expectedAction];
    const isTargetKey = event.code === expectedCode || event.action === prompt.expectedAction;
    const sneakHeld = inputManager.isActionPressed('sneak');
    this.isSneakHeld = sneakHeld;

    const reactionMs = Math.max(0, round1(event.timestamp - prompt.promptedAtPerf));

    if (isTargetKey && (!this.runConfig.sneakHoldRequired || sneakHeld)) {
      this.recordHit(event, prompt, reactionMs, sneakHeld);
      return;
    }

    const reason: MissReason =
      isTargetKey && this.runConfig.sneakHoldRequired && !sneakHeld
        ? 'sneak_not_held'
        : 'wrong_key';

    this.recordMiss(event, prompt, reactionMs, reason, sneakHeld);
  }

  private recordHit(
    event: NormalizedInputEvent,
    prompt: ActivePrompt,
    reactionMs: number,
    sneakHeld: boolean,
  ): void {
    this.hits += 1;
    this.streak += 1;
    if (this.streak > this.bestStreak) {
      this.bestStreak = this.streak;
    }
    this.promptsCompleted += 1;
    this.hitReactionTimes.push(reactionMs);
    this.lastReactionMs = reactionMs;

    const speedPoints = Math.round(clamp(200 - reactionMs * 0.18, 20, 200));
    const streakBonus = Math.min(this.streak, 20) * 5;
    this.scorePoints += speedPoints + streakBonus;

    // Track transition when moving from a previous slot to a different target slot
    if (prompt.expectedSlot !== null) {
      const fromSlot = prompt.fromSlot;
      if (fromSlot !== null && fromSlot !== prompt.expectedSlot) {
        this.recordTransition(fromSlot, prompt.expectedSlot, reactionMs);
      }
      this.updateLiveSlotPerf(prompt.expectedSlot, reactionMs, true);
      this.currentSlot = prompt.expectedSlot;
    }

    this.rawEvents.push({
      id: `evt-${this.rawEvents.length + 1}`,
      timestamp: event.timestamp,
      expectedAt: prompt.promptedAtPerf,
      deltaMs: reactionMs,
      action: event.action,
      code: event.code,
      outcome: classifyReactionOutcome(reactionMs),
      meta: {
        promptNumber: prompt.promptNumber,
        expectedAction: prompt.expectedAction,
        expectedSlot: prompt.expectedSlot ?? 0,
        fromSlot: prompt.fromSlot ?? 0,
        sneakHeld,
        ...(prompt.comboName ? { combo: prompt.comboName, step: (prompt.comboStepIndex ?? 0) + 1 } : {}),
      },
    });

    this.lastFeedback = {
      type: 'hit',
      reactionMs,
      message: `${prompt.label} (${reactionMs.toFixed(0)} ms)`,
      timestampPerf: event.timestamp,
    };

    soundEngine.play('hit');

    // Track combo completion
    if (this.runConfig.mode === 'combo' && this.activeCombo) {
      if (this.activeComboStepIndex >= this.activeCombo.steps.length - 1) {
        this.combosCompleted += 1;
        this.activeCombo = null;
        this.activeComboStepIndex = 0;
      } else {
        this.activeComboStepIndex += 1;
      }
    }

    this.advanceAfterPrompt();
  }

  private recordMiss(
    event: NormalizedInputEvent,
    prompt: ActivePrompt,
    reactionMs: number,
    reason: MissReason,
    sneakHeld: boolean,
  ): void {
    this.misses += 1;
    this.streak = 0;
    this.scorePoints = Math.max(0, this.scorePoints - 25);

    if (prompt.expectedSlot !== null) {
      this.updateLiveSlotPerf(prompt.expectedSlot, null, false);
    }

    const pressedSlot = this.resolveSlotForCode(event.code, event.action);
    if (pressedSlot) this.currentSlot = pressedSlot;
    const errKey = `${prompt.label}|${event.code}|${reason}`;
    const existing = this.errorMap.get(errKey);
    if (existing) {
      existing.count += 1;
    } else {
      this.errorMap.set(errKey, {
        key: errKey,
        expectedLabel: prompt.label,
        expectedSlot: prompt.expectedSlot,
        pressedCode: event.code,
        pressedAction: event.action,
        pressedSlot,
        reason,
        count: 1,
      });
    }

    this.rawEvents.push({
      id: `evt-${this.rawEvents.length + 1}`,
      timestamp: event.timestamp,
      expectedAt: prompt.promptedAtPerf,
      deltaMs: reactionMs,
      action: event.action,
      code: event.code,
      outcome: 'miss',
      meta: {
        promptNumber: prompt.promptNumber,
        expectedAction: prompt.expectedAction,
        expectedSlot: prompt.expectedSlot ?? 0,
        fromSlot: prompt.fromSlot ?? 0,
        missReason: reason,
        sneakHeld,
        ...(prompt.comboName ? { combo: prompt.comboName, step: (prompt.comboStepIndex ?? 0) + 1 } : {}),
      },
    });

    const keybinds = useAppStore.getState().keybinds;
    const feedbackMsg =
      reason === 'sneak_not_held'
        ? `Sneak halten! (${formatInputCode(keybinds.sneak)})`
        : `Falsch: ${formatInputCode(event.code)}${pressedSlot ? ` (Slot ${pressedSlot})` : ''} statt ${prompt.label}`;

    this.lastFeedback = {
      type: 'miss',
      reactionMs: null,
      message: feedbackMsg,
      timestampPerf: event.timestamp,
    };

    soundEngine.play('miss');

    if (this.runConfig.errorMode === 'advance') {
      this.promptsCompleted += 1;
      if (this.runConfig.mode === 'combo' && this.activeCombo) {
        if (this.activeComboStepIndex >= this.activeCombo.steps.length - 1) {
          this.activeCombo = null;
          this.activeComboStepIndex = 0;
        } else {
          this.activeComboStepIndex += 1;
        }
      }
      this.advanceAfterPrompt();
    } else {
      this.notify();
    }
  }

  private advanceAfterPrompt(): void {
    if (reachedGoal(performance.now() - this.runStartedAtPerf, this.hits)) return this.finishRun();
    const runMeta = parseRunLength(this.runConfig.runLength);
    if (!runMeta.isTimeMode && runMeta.targetPrompts !== null) {
      if (this.promptsCompleted >= runMeta.targetPrompts) {
        this.finishRun();
        return;
      }
    }

    this.spawnNextPrompt();
    this.notify();
  }

  private spawnNextPrompt(): void {
    this.promptCounter += 1;
    const now = performance.now();

    if (this.runConfig.mode === 'single') {
      const nextSlotCfg = this.pickNextSingleSlot();
      this.lastPromptedSlot = nextSlotCfg.slot;
      this.activePrompt = {
        promptNumber: this.promptCounter,
        kind: 'slot',
        expectedAction: nextSlotCfg.action,
        expectedSlot: nextSlotCfg.slot,
        label: nextSlotCfg.name.trim() || `Slot ${nextSlotCfg.slot}`,
        fromSlot: this.currentSlot,
        promptedAtPerf: now,
        comboName: null,
        comboSteps: null,
        comboStepIndex: null,
      };
      return;
    }

    if (!this.activeCombo) {
      this.activeCombo = this.pickNextCombo();
      this.activeComboStepIndex = 0;
      this.lastComboId = this.activeCombo.id;
    }

    const step = this.activeCombo.steps[this.activeComboStepIndex];
    if (step.slot !== null) {
      this.lastPromptedSlot = step.slot;
    }

    this.activePrompt = {
      promptNumber: this.promptCounter,
      kind: step.kind,
      expectedAction: step.action,
      expectedSlot: step.slot,
      label: step.label,
      fromSlot: this.currentSlot,
      promptedAtPerf: now,
      comboName: this.activeCombo.name,
      comboSteps: this.activeCombo.steps,
      comboStepIndex: this.activeComboStepIndex,
    };
  }

  private pickNextSingleSlot(): HotbarSlotConfig {
    const candidates = this.activeSlots.filter(
      (s) => s.slot !== this.currentSlot && s.slot !== this.lastPromptedSlot,
    );
    const pool =
      candidates.length > 0
        ? candidates
        : this.activeSlots.filter((s) => s.slot !== this.lastPromptedSlot);
    const finalPool = pool.length > 0 ? pool : this.activeSlots;

    if (!this.runConfig.weaknessFocus) {
      const idx = Math.floor(Math.random() * finalPool.length);
      return finalPool[idx];
    }

    return this.pickWeightedSlot(finalPool);
  }

  private pickWeightedSlot(pool: readonly HotbarSlotConfig[]): HotbarSlotConfig {
    const overallAvgRt = this.computeOverallSlotAvgRt();
    const weights = pool.map((slot) => this.computeSlotWeaknessWeight(slot.slot, overallAvgRt));
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);

    let r = Math.random() * totalWeight;
    for (let i = 0; i < pool.length; i += 1) {
      r -= weights[i];
      if (r <= 0) {
        return pool[i];
      }
    }
    return pool[pool.length - 1];
  }

  private pickNextCombo(): ResolvedCombo {
    const candidates =
      this.availableCombos.length > 1
        ? this.availableCombos.filter((c) => c.id !== this.lastComboId)
        : this.availableCombos;

    if (!this.runConfig.weaknessFocus) {
      const idx = Math.floor(Math.random() * candidates.length);
      return candidates[idx];
    }

    const overallAvgRt = this.computeOverallSlotAvgRt();
    const weights = candidates.map((combo) => {
      let maxWeight = 1;
      for (const step of combo.steps) {
        if (step.slot !== null) {
          const w = this.computeSlotWeaknessWeight(step.slot, overallAvgRt);
          if (w > maxWeight) maxWeight = w;
        }
      }
      return maxWeight;
    });

    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    let r = Math.random() * totalWeight;
    for (let i = 0; i < candidates.length; i += 1) {
      r -= weights[i];
      if (r <= 0) {
        return candidates[i];
      }
    }
    return candidates[candidates.length - 1];
  }

  private seedSlotPerfFromHistory(): void {
    this.slotPerfMap.clear();
    const sessions = useAppStore
      .getState()
      .sessions.filter((s) => s.moduleId === MODULE_ID)
      .slice(0, 30);

    for (const session of sessions) {
      if (!session.events) continue;
      for (const evt of session.events) {
        const metaSlot = typeof evt.meta?.expectedSlot === 'number' ? evt.meta.expectedSlot : 0;
        const slotNum =
          metaSlot >= 1 && metaSlot <= 9
            ? (metaSlot as HotbarSlotNumber)
            : actionToSlotNumber(evt.action);
        if (!slotNum) continue;

        if (evt.outcome === 'miss') {
          this.updateLiveSlotPerf(slotNum, null, false);
        } else {
          this.updateLiveSlotPerf(slotNum, Math.max(0, evt.deltaMs), true);
        }
      }
    }
  }

  private updateLiveSlotPerf(
    slot: HotbarSlotNumber,
    reactionMs: number | null,
    isHit: boolean,
  ): void {
    const stats = this.slotPerfMap.get(slot) ?? { rtSum: 0, rtCount: 0, hits: 0, misses: 0 };
    if (isHit) {
      stats.hits += 1;
      if (reactionMs !== null) {
        stats.rtSum += reactionMs;
        stats.rtCount += 1;
      }
    } else {
      stats.misses += 1;
    }
    this.slotPerfMap.set(slot, stats);
  }

  private computeOverallSlotAvgRt(): number {
    let sum = 0;
    let count = 0;
    for (const slot of this.activeSlots) {
      const stats = this.slotPerfMap.get(slot.slot);
      if (stats && stats.rtCount > 0) {
        sum += stats.rtSum;
        count += stats.rtCount;
      }
    }
    return count > 0 ? sum / count : 320;
  }

  private computeSlotWeaknessWeight(slot: HotbarSlotNumber, overallAvgRt: number): number {
    const stats = this.slotPerfMap.get(slot);
    if (!stats || stats.hits + stats.misses === 0) {
      return 1.25;
    }
    const slotAvgRt = stats.rtCount > 0 ? stats.rtSum / stats.rtCount : overallAvgRt;
    const errorRate = stats.misses / (stats.hits + stats.misses);
    const rtDeltaFactor = Math.max(0, (slotAvgRt - overallAvgRt) / Math.max(80, overallAvgRt * 0.45));
    return clamp(1 + rtDeltaFactor * 1.8 + errorRate * 3.5, 1, 6);
  }

  private recordTransition(
    fromSlot: HotbarSlotNumber,
    toSlot: HotbarSlotNumber,
    reactionMs: number,
  ): void {
    const key = `${fromSlot}->${toSlot}`;
    const existing = this.transitionMap.get(key);
    if (existing) {
      existing.sumMs += reactionMs;
      existing.minMs = Math.min(existing.minMs, reactionMs);
      existing.maxMs = Math.max(existing.maxMs, reactionMs);
      existing.count += 1;
    } else {
      this.transitionMap.set(key, {
        fromSlot,
        toSlot,
        sumMs: reactionMs,
        minMs: reactionMs,
        maxMs: reactionMs,
        count: 1,
      });
    }
  }

  private resolveSlotForCode(
    code: InputCode,
    action: KeybindAction | null,
  ): HotbarSlotNumber | null {
    const fromAction = actionToSlotNumber(action);
    if (fromAction !== null) return fromAction;

    const keybinds = useAppStore.getState().keybinds;
    for (const slot of this.runConfig.slots) {
      if (keybinds[slot.action] === code) {
        return slot.slot;
      }
    }
    return null;
  }

  private finishRun(): void {
    if (this.phase !== 'running') return;

    this.clearTimers();
    inputManager.setTrainingActive(false);

    const durationMs = Math.max(1, Math.round(performance.now() - this.runStartedAtPerf));
    this.elapsedMs = durationMs;
    const runMeta = parseRunLength(this.runConfig.runLength);
    if (runMeta.isTimeMode) {
      this.remainingMs = 0;
    }

    const totalAttempts = this.hits + this.misses;
    const accuracyPercent =
      totalAttempts > 0 ? round1((this.hits / totalAttempts) * 100) : 0;

    const avgReactionMs =
      this.hitReactionTimes.length > 0
        ? round1(
            this.hitReactionTimes.reduce((sum, v) => sum + v, 0) / this.hitReactionTimes.length,
          )
        : null;
    const medianReactionMs = computeMedian(this.hitReactionTimes);
    const minReactionMs =
      this.hitReactionTimes.length > 0 ? round1(Math.min(...this.hitReactionTimes)) : null;
    const maxReactionMs =
      this.hitReactionTimes.length > 0 ? round1(Math.max(...this.hitReactionTimes)) : null;

    // Build transitions and mark top 3 slowest
    const rawTransitions: TransitionStat[] = Array.from(this.transitionMap.values()).map((t) => ({
      fromSlot: t.fromSlot,
      toSlot: t.toSlot,
      avgMs: round1(t.sumMs / t.count),
      minMs: round1(t.minMs),
      maxMs: round1(t.maxMs),
      count: t.count,
      isSlowest: false,
    }));

    const sortedBySlowest = [...rawTransitions].sort((a, b) => {
      if (b.avgMs !== a.avgMs) return b.avgMs - a.avgMs;
      if (b.count !== a.count) return b.count - a.count;
      if (a.fromSlot !== b.fromSlot) return a.fromSlot - b.fromSlot;
      return a.toSlot - b.toSlot;
    });

    const slowestKeys = new Set(
      sortedBySlowest.slice(0, 3).map((t) => `${t.fromSlot}->${t.toSlot}`),
    );
    const transitions = rawTransitions.map((t) => ({
      ...t,
      isSlowest: slowestKeys.has(`${t.fromSlot}->${t.toSlot}`),
    }));
    const slowestTransitions = sortedBySlowest.slice(0, 3).map((t) => ({
      ...t,
      isSlowest: true,
    }));

    const errorTable: ErrorStatEntry[] = Array.from(this.errorMap.values()).sort(
      (a, b) => b.count - a.count || a.expectedLabel.localeCompare(b.expectedLabel),
    );

    const score = Math.max(0, Math.round(this.scorePoints));

    let savedSession: SessionResult | null = null;
    if (totalAttempts > 0 || currentStep('hotkey-drill')) {
      const modeLabel = this.runConfig.mode === 'single' ? 'Single' : 'Combo';
      const noteParts = [modeLabel, runMeta.label];
      if (this.runConfig.sneakHoldRequired) noteParts.push('Sneak-Hold');
      if (this.runConfig.weaknessFocus) noteParts.push('Schwächen-Fokus');

      const sessionResult: SessionResult = {
        id: `${MODULE_ID}-${Date.now()}`,
        moduleId: MODULE_ID,
        startedAt: this.startedAtIso,
        endedAt: new Date().toISOString(),
        durationMs,
        score,
        metrics: {
          accuracyPercent,
          avgDeltaMs: avgReactionMs,
          bestStreak: this.bestStreak,
          totalAttempts,
          hits: this.hits,
          misses: this.misses,
          custom: {
            mode: this.runConfig.mode,
            runLength: this.runConfig.runLength,
            errorMode: this.runConfig.errorMode,
            promptsCompleted: this.promptsCompleted,
            combosCompleted: this.combosCompleted,
            medianReactionMs: medianReactionMs ?? 0,
            sneakHoldRequired: this.runConfig.sneakHoldRequired ? 'ja' : 'nein',
            weaknessFocus: this.runConfig.weaknessFocus ? 'ja' : 'nein',
            ...(runMeta.isEndless ? { endless: true } : {}),
          },
        },
        events: this.rawEvents.slice(-MAX_STORED_EVENTS),
        notes: noteParts.join(' · '),
      };

      useAppStore.getState().addSession(sessionResult);
      savedSession = sessionResult;
    }

    this.summary = {
      score,
      durationMs,
      hits: this.hits,
      misses: this.misses,
      totalAttempts,
      promptsCompleted: this.promptsCompleted,
      combosCompleted: this.combosCompleted,
      accuracyPercent,
      avgReactionMs,
      medianReactionMs,
      minReactionMs,
      maxReactionMs,
      bestStreak: this.bestStreak,
      transitions,
      slowestTransitions,
      errorTable,
      activeSlots: this.activeSlots.map((s) => ({ ...s })),
      savedSession,
    };

    this.phase = 'finished';
    this.activePrompt = null;
    soundEngine.play('end');
    this.notify();
  }

  private notify(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
