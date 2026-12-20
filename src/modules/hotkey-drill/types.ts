import type { InputCode, KeybindAction, SessionResult } from '../../core/types';

export type HotbarSlotNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type HotbarAction =
  | 'hotbar1'
  | 'hotbar2'
  | 'hotbar3'
  | 'hotbar4'
  | 'hotbar5'
  | 'hotbar6'
  | 'hotbar7'
  | 'hotbar8'
  | 'hotbar9';

export type BedWarsSlotRole =
  | 'sword'
  | 'blocks'
  | 'pickaxe'
  | 'axe'
  | 'shears'
  | 'projectile'
  | 'gapple'
  | 'utility'
  | 'extra';

export interface HotbarSlotConfig {
  slot: HotbarSlotNumber;
  action: HotbarAction;
  name: string;
  role: BedWarsSlotRole;
  enabled: boolean;
}

export type HotkeyDrillMode = 'single' | 'combo';

export type RunLengthPreset =
  | 'prompts-20'
  | 'prompts-40'
  | 'prompts-60'
  | 'time-30'
  | 'time-60'
  | 'endless';

export type ErrorMode = 'must-correct' | 'advance';

export interface HotkeyDrillConfig {
  slots: HotbarSlotConfig[];
  mode: HotkeyDrillMode;
  runLength: RunLengthPreset;
  errorMode: ErrorMode;
  weaknessFocus: boolean;
  sneakHoldRequired: boolean;
  showSlotHint: boolean;
}

export type DrillPhase = 'idle' | 'countdown' | 'running' | 'finished';

export type MissReason = 'wrong_key' | 'sneak_not_held';

export interface ComboTemplateStep {
  kind: 'slot' | 'action';
  role?: BedWarsSlotRole;
  action?: 'useItem' | 'attack';
  label?: string;
}

export interface ComboTemplate {
  id: string;
  name: string;
  steps: readonly ComboTemplateStep[];
}

export interface ResolvedComboStep {
  index: number;
  kind: 'slot' | 'action';
  slot: HotbarSlotNumber | null;
  action: KeybindAction;
  label: string;
  role: BedWarsSlotRole | null;
}

export interface ResolvedCombo {
  id: string;
  name: string;
  steps: ResolvedComboStep[];
}

export interface ActivePrompt {
  promptNumber: number;
  kind: 'slot' | 'action';
  expectedAction: KeybindAction;
  expectedSlot: HotbarSlotNumber | null;
  label: string;
  fromSlot: HotbarSlotNumber | null;
  promptedAtPerf: number;
  comboName: string | null;
  comboSteps: ResolvedComboStep[] | null;
  comboStepIndex: number | null;
}

export interface LastFeedback {
  type: 'hit' | 'miss';
  reactionMs: number | null;
  message: string;
  timestampPerf: number;
}

export interface TransitionStat {
  fromSlot: HotbarSlotNumber;
  toSlot: HotbarSlotNumber;
  avgMs: number;
  minMs: number;
  maxMs: number;
  count: number;
  isSlowest: boolean;
}

export interface ErrorStatEntry {
  key: string;
  expectedLabel: string;
  expectedSlot: HotbarSlotNumber | null;
  pressedCode: InputCode;
  pressedAction: KeybindAction | null;
  pressedSlot: HotbarSlotNumber | null;
  reason: MissReason;
  count: number;
}

export interface DrillSummary {
  score: number;
  durationMs: number;
  hits: number;
  misses: number;
  totalAttempts: number;
  promptsCompleted: number;
  combosCompleted: number;
  accuracyPercent: number;
  avgReactionMs: number | null;
  medianReactionMs: number | null;
  minReactionMs: number | null;
  maxReactionMs: number | null;
  bestStreak: number;
  transitions: TransitionStat[];
  slowestTransitions: TransitionStat[];
  errorTable: ErrorStatEntry[];
  activeSlots: HotbarSlotConfig[];
  savedSession: SessionResult | null;
}

export interface HotkeyDrillSnapshot {
  phase: DrillPhase;
  countdownValue: number;
  mode: HotkeyDrillMode;
  runLength: RunLengthPreset;
  isTimeMode: boolean;
  isEndless: boolean;
  targetPrompts: number | null;
  targetDurationMs: number | null;
  promptsCompleted: number;
  combosCompleted: number;
  elapsedMs: number;
  remainingMs: number | null;
  hits: number;
  misses: number;
  streak: number;
  bestStreak: number;
  liveAccuracyPercent: number;
  lastReactionMs: number | null;
  lastFeedback: LastFeedback | null;
  currentSlot: HotbarSlotNumber | null;
  activePrompt: ActivePrompt | null;
  sneakHoldRequired: boolean;
  isSneakHeld: boolean;
  summary: DrillSummary | null;
  validationError: string | null;
}
