import type { ComponentType } from 'react';

export type KnownModuleId =
  | 'hotkey-drill'
  | 'bridge-rhythm'
  | 'combat-duel'
  | 'bedwars'
  | 'cps-drift'
  | 'quickbuy-drill'
  | 'aim-tracking'
  | 'projectile-aim'
  | 'pearl-trainer'
  | 'clutch-trainer'
  | 'block-extensions'
  | 'fireball-jump'
  | 'bridge-fight'
  | 'kb-reducing'
  | 'parkour-trainer'
  | 'bed-break'
  | 'custom-scenarios';

export type ModuleId = KnownModuleId | (string & {});

export type ModuleStatus = 'ready' | 'beta' | 'planned';

export type ModuleCategory = 'hotkeys' | 'movement' | 'combat' | 'shop' | 'aim';

export type ModulePhase = 1 | 2 | 3;

export type InputDevice = 'keyboard' | 'mouse';

export type InputEventKind = 'down' | 'up' | 'wheel';

/**
 * Normalized input code:
 * - Keyboard: standard KeyboardEvent.code (e.g. 'KeyW', 'Digit1', 'ShiftLeft', 'Space')
 * - Mouse buttons: 'Mouse0' (LMB), 'Mouse1' (MMB), 'Mouse2' (RMB), 'Mouse3' (Back), 'Mouse4' (Forward)
 * - Mouse wheel: 'WheelUp', 'WheelDown'
 */
export type InputCode = string;

export type KeybindAction =
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'jump'
  | 'sneak'
  | 'sprint'
  | 'attack'
  | 'useItem'
  | 'dropItem'
  | 'inventory'
  | 'restartRun'
  | 'hotbar1'
  | 'hotbar2'
  | 'hotbar3'
  | 'hotbar4'
  | 'hotbar5'
  | 'hotbar6'
  | 'hotbar7'
  | 'hotbar8'
  | 'hotbar9';

export type KeybindGroup = 'movement' | 'combat' | 'hotbar';

export interface KeybindDefinition {
  action: KeybindAction;
  label: string;
  group: KeybindGroup;
  defaultCode: InputCode;
}

export type KeybindConfig = Record<KeybindAction, InputCode>;

export interface InputModifiers {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
}

export interface NormalizedInputEvent {
  timestamp: number;
  epochMs: number;
  device: InputDevice;
  kind: InputEventKind;
  code: InputCode;
  action: KeybindAction | null;
  repeat: boolean;
  deltaMs: number | null;
  modifiers: InputModifiers;
}

export type TimingOutcome = 'perfect' | 'good' | 'early' | 'late' | 'miss';

export interface TimingEvent {
  id: string;
  timestamp: number;
  expectedAt?: number;
  deltaMs: number;
  action: KeybindAction | null;
  code: InputCode;
  outcome: TimingOutcome;
  meta?: Record<string, string | number | boolean>;
}

export interface SessionMetrics {
  accuracyPercent: number;
  avgDeltaMs: number | null;
  bestStreak: number;
  totalAttempts: number;
  hits: number;
  misses: number;
  custom?: Record<string, number | string | boolean>;
}

export interface SessionResult {
  id: string;
  diagnostic?: boolean;
  moduleId: ModuleId;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  score: number;
  metrics: SessionMetrics;
  events?: TimingEvent[];
  notes?: string;
}

export interface ModuleStatsSummary {
  moduleId: ModuleId;
  sessionsCount: number;
  highScore: number | null;
  avgScore: number | null;
  avgAccuracyPercent: number | null;
  bestAccuracyPercent: number | null;
  avgDeltaMs: number | null;
  lastPlayedAt: string | null;
}

export type AudioCueType =
  | 'tick'
  | 'accent'
  | 'hit'
  | 'miss'
  | 'countdown'
  | 'start'
  | 'end';

export interface AudioSettings {
  enabled: boolean;
  masterVolume: number;
  metronomeEnabled: boolean;
  feedbackEnabled: boolean;
}

export type RawInputStatus = 'active' | 'fallback' | 'unknown';
export interface CrosshairSettings {
  color: string;
  length: number;
  thickness: number;
  gap: number;
  centerDot: boolean;
  outline: boolean;
}

export type GraphicPreset = 'mc-classic' | 'modern-clean' | 'flat-toon' | 'competitive' | 'warm-stylized';

export interface AppSettings {
  theme: 'light' | 'dark';
  developerMode: boolean;
  autoBrowserFullscreen: boolean;
  graphicPreset: GraphicPreset;
  blockOutlineThickness: number;
  showParticles: boolean;
  showRangeGuides: boolean;
  audio: AudioSettings;
  preventContextMenuDuringTraining: boolean;
  ignoreKeyRepeat: boolean;
  defaultBpm: number;
  /** Minecraft in-game sensitivity in percent (0–200 %, default 100 % = 0.5 internal). */
  mcSensitivity: number;
  /** Vertical field of view in degrees (70–110, default 90). */
  fov: number;
  fovEffects: number;
  viewBobbing: boolean;
  renderScale: 'performance' | 'balanced' | 'native';
  showFpsHud: boolean;
  showIngameScoreboard: boolean;
  crosshair: CrosshairSettings;
  /** Simulated server round-trip ping in ms (0–150, default 0). */
  simulatedPingMs: number;
}

export interface ModuleViewProps {
  module: ModuleContract;
}

export interface ModuleContract {
  id: ModuleId;
  dimension: '3d' | '2d';
  name: string;
  shortDescription: string;
  category: ModuleCategory;
  phase: ModulePhase;
  status: ModuleStatus;
  version: string;
  plannedFeatures: string[];
  Component: ComponentType<ModuleViewProps>;
}

export type ModeOptions = Record<string, Record<string, unknown>>;

export interface AppBackupPayload {
  modeOptions?: ModeOptions;
  playlists?: import('../playlists/model').WarmupPlaylist[];
  scenarios?: import('../scenarios/schema').DrillBlueprintV1[];
  schemaVersion: 1;
  exportedAt: string;
  settings: AppSettings;
  keybinds: KeybindConfig;
  sessions: SessionResult[];
}

export type AppPageId = 'dashboard' | 'community' | 'diagnostics' | 'settings' | 'playlists' | 'replays';

export type NavigationTarget =
  | { type: 'page'; pageId: AppPageId; replayId?: string }
  | { type: 'module'; moduleId: ModuleId };
