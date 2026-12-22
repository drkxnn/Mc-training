import { isTrainingSession, normalizeSession, sessionModuleId, splitLegacyId } from './sessionIdentity';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { localPersistence } from './localPersistence';
import type { DrillBlueprintV1 } from '../scenarios/schema';
import { validateScenarioHeadless } from '../scenarios/validator';
import { activeStep, completeStep, readPlaylists, starters, type PlaylistRun, type WarmupPlaylist } from '../playlists/model';
import type {
  AppBackupPayload,
  AppSettings,
  AudioSettings,
  CrosshairSettings,
  RawInputStatus,
  InputCode,
  KeybindAction,
  KeybindConfig,
  KeybindDefinition,
  ModuleId,
  ModeOptions,
  ModuleStatsSummary,
  SessionResult,
  TimingEvent,
} from '../types';

export const STORAGE_KEY = 'mc-trainer:v1';
export const MAX_STORED_SESSIONS = 500;

function recentSessions(sessions: SessionResult[]) {
  // A diagnostic must never take up one of the training history slots.
  const real = sessions.filter(isTrainingSession).slice(0, MAX_STORED_SESSIONS);
  const diagnostic = sessions.find(s => !isTrainingSession(s));
  return diagnostic && real.length < MAX_STORED_SESSIONS ? [...real, diagnostic] : real;
}

function readScenarios(raw: unknown) {
  const valid = new Map<string, DrillBlueprintV1>();
  if (Array.isArray(raw)) for (const item of raw) {
    const checked = validateScenarioHeadless(item);
    if (checked.ok) valid.set(checked.value.id, checked.value);
  }
  return [...valid.values()];
}

export const KEYBIND_DEFINITIONS: readonly KeybindDefinition[] = [
  // Movement
  { action: 'moveForward', label: 'Vorwärts (W)', group: 'movement', defaultCode: 'KeyW' },
  { action: 'moveBack', label: 'Rückwärts (S)', group: 'movement', defaultCode: 'KeyS' },
  { action: 'moveLeft', label: 'Links (A)', group: 'movement', defaultCode: 'KeyA' },
  { action: 'moveRight', label: 'Rechts (D)', group: 'movement', defaultCode: 'KeyD' },
  { action: 'jump', label: 'Springen', group: 'movement', defaultCode: 'Space' },
  { action: 'sneak', label: 'Sneak / Ducken', group: 'movement', defaultCode: 'ShiftLeft' },
  { action: 'sprint', label: 'Sprint', group: 'movement', defaultCode: 'ControlLeft' },

  // Combat & Interaction
  { action: 'attack', label: 'Angreifen / Abbauen (LMB)', group: 'combat', defaultCode: 'Mouse0' },
  { action: 'useItem', label: 'Benutzen / Platzieren (RMB)', group: 'combat', defaultCode: 'Mouse2' },
  { action: 'dropItem', label: 'Item droppen', group: 'combat', defaultCode: 'KeyQ' },
  { action: 'inventory', label: 'Inventar / Shop schließen', group: 'combat', defaultCode: 'KeyE' },
  { action: 'restartRun', label: 'Versuch neu starten', group: 'combat', defaultCode: 'KeyR' },

  // Hotbar 1-9
  { action: 'hotbar1', label: 'Hotbar Slot 1', group: 'hotbar', defaultCode: 'Digit1' },
  { action: 'hotbar2', label: 'Hotbar Slot 2', group: 'hotbar', defaultCode: 'Digit2' },
  { action: 'hotbar3', label: 'Hotbar Slot 3', group: 'hotbar', defaultCode: 'Digit3' },
  { action: 'hotbar4', label: 'Hotbar Slot 4', group: 'hotbar', defaultCode: 'Digit4' },
  { action: 'hotbar5', label: 'Hotbar Slot 5', group: 'hotbar', defaultCode: 'Digit5' },
  { action: 'hotbar6', label: 'Hotbar Slot 6', group: 'hotbar', defaultCode: 'Digit6' },
  { action: 'hotbar7', label: 'Hotbar Slot 7', group: 'hotbar', defaultCode: 'Digit7' },
  { action: 'hotbar8', label: 'Hotbar Slot 8', group: 'hotbar', defaultCode: 'Digit8' },
  { action: 'hotbar9', label: 'Hotbar Slot 9', group: 'hotbar', defaultCode: 'Digit9' },
] as const;

export const DEFAULT_KEYBINDS: KeybindConfig = KEYBIND_DEFINITIONS.reduce(
  (acc, def) => {
    acc[def.action] = def.defaultCode;
    return acc;
  },
  {} as KeybindConfig,
);

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'light',
  developerMode: false,
  autoBrowserFullscreen: true,
  graphicPreset: 'modern-clean',
  blockOutlineThickness: 1.2,
  showParticles: true,
  showRangeGuides: true,
  audio: {
    enabled: true,
    masterVolume: 0.6,
    metronomeEnabled: true,
    feedbackEnabled: true,
  },
  preventContextMenuDuringTraining: true,
  ignoreKeyRepeat: true,
  defaultBpm: 120,
  mcSensitivity: 100,
  fov: 90,
  fovEffects: 100,
  viewBobbing: true,
  renderScale: 'balanced',
  showFpsHud: false,
  showIngameScoreboard: true,
  crosshair: { color: '#ffffff', length: 7, thickness: 2, gap: 2, centerDot: false, outline: true },
  simulatedPingMs: 0,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readModeOptions(raw: unknown): ModeOptions {
  // Field types and ranges are checked against the selected mode at launch.
  return isRecord(raw) ? Object.fromEntries(Object.entries(raw)
    .filter((entry): entry is [string, Record<string, unknown>] => isRecord(entry[1]))) : {};
}

function sanitizeAudioSettings(raw: unknown): AudioSettings {
  if (!isRecord(raw)) {
    return { ...DEFAULT_APP_SETTINGS.audio };
  }
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_APP_SETTINGS.audio.enabled,
    masterVolume:
      typeof raw.masterVolume === 'number' && Number.isFinite(raw.masterVolume)
        ? clamp(raw.masterVolume, 0, 1)
        : DEFAULT_APP_SETTINGS.audio.masterVolume,
    metronomeEnabled:
      typeof raw.metronomeEnabled === 'boolean'
        ? raw.metronomeEnabled
        : DEFAULT_APP_SETTINGS.audio.metronomeEnabled,
    feedbackEnabled:
      typeof raw.feedbackEnabled === 'boolean'
        ? raw.feedbackEnabled
        : DEFAULT_APP_SETTINGS.audio.feedbackEnabled,
  };
}

function integer(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(clamp(value, min, max)) : fallback;
}

function sanitizeCrosshair(raw: unknown): CrosshairSettings {
  const d = DEFAULT_APP_SETTINGS.crosshair;
  if (!isRecord(raw)) return { ...d };
  return {
    color: typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : d.color,
    length: integer(raw.length, 2, 16, d.length),
    thickness: integer(raw.thickness, 1, 4, d.thickness),
    gap: integer(raw.gap, 0, 10, d.gap),
    centerDot: typeof raw.centerDot === 'boolean' ? raw.centerDot : d.centerDot,
    outline: typeof raw.outline === 'boolean' ? raw.outline : d.outline,
  };
}

function graphicPreset(value: unknown, legacy: unknown): AppSettings['graphicPreset'] {
  switch (value) {
    case 'mc-classic': case 'modern-clean': case 'flat-toon': case 'competitive': case 'warm-stylized':
      return value;
    default:
      return legacy === 'flat' ? 'flat-toon' : legacy === 'strong' ? 'mc-classic' : DEFAULT_APP_SETTINGS.graphicPreset;
  }
}

function sanitizeSettings(raw: unknown): AppSettings {
  if (!isRecord(raw)) {
    return {
      ...DEFAULT_APP_SETTINGS,
      crosshair: { ...DEFAULT_APP_SETTINGS.crosshair },
      audio: { ...DEFAULT_APP_SETTINGS.audio },
    };
  }
  return {
    developerMode: raw.developerMode === true,
    autoBrowserFullscreen: raw.autoBrowserFullscreen !== false,
    theme: raw.theme === 'dark' ? 'dark' : DEFAULT_APP_SETTINGS.theme,
    fovEffects: integer(raw.fovEffects, 0, 100, DEFAULT_APP_SETTINGS.fovEffects),
    viewBobbing: typeof raw.viewBobbing === 'boolean' ? raw.viewBobbing : DEFAULT_APP_SETTINGS.viewBobbing,
    renderScale: raw.renderScale === 'performance' || raw.renderScale === 'native' ? raw.renderScale : 'balanced',
    showFpsHud: typeof raw.showFpsHud === 'boolean' ? raw.showFpsHud : DEFAULT_APP_SETTINGS.showFpsHud,
    showIngameScoreboard: typeof raw.showIngameScoreboard === 'boolean'
      ? raw.showIngameScoreboard : DEFAULT_APP_SETTINGS.showIngameScoreboard,
    crosshair: sanitizeCrosshair(raw.crosshair),
    graphicPreset: graphicPreset(raw.graphicPreset, raw.spatialDepth),
    blockOutlineThickness: typeof raw.blockOutlineThickness === 'number' && Number.isFinite(raw.blockOutlineThickness)
      ? clamp(raw.blockOutlineThickness, 0, 3) : DEFAULT_APP_SETTINGS.blockOutlineThickness,
    showParticles: typeof raw.showParticles === 'boolean' ? raw.showParticles : DEFAULT_APP_SETTINGS.showParticles,
    showRangeGuides: typeof raw.showRangeGuides === 'boolean'
      ? raw.showRangeGuides : DEFAULT_APP_SETTINGS.showRangeGuides,
    audio: sanitizeAudioSettings(raw.audio),
    preventContextMenuDuringTraining:
      typeof raw.preventContextMenuDuringTraining === 'boolean'
        ? raw.preventContextMenuDuringTraining
        : DEFAULT_APP_SETTINGS.preventContextMenuDuringTraining,
    ignoreKeyRepeat:
      typeof raw.ignoreKeyRepeat === 'boolean'
        ? raw.ignoreKeyRepeat
        : DEFAULT_APP_SETTINGS.ignoreKeyRepeat,
    defaultBpm:
      typeof raw.defaultBpm === 'number' && Number.isFinite(raw.defaultBpm)
        ? Math.round(clamp(raw.defaultBpm, 30, 300))
        : DEFAULT_APP_SETTINGS.defaultBpm,
    mcSensitivity:
      typeof raw.mcSensitivity === 'number' && Number.isFinite(raw.mcSensitivity)
        ? Math.round(clamp(raw.mcSensitivity, 0, 200))
        : DEFAULT_APP_SETTINGS.mcSensitivity,
    fov:
      typeof raw.fov === 'number' && Number.isFinite(raw.fov)
        ? Math.round(clamp(raw.fov, 70, 110))
        : DEFAULT_APP_SETTINGS.fov,
    simulatedPingMs:
      typeof raw.simulatedPingMs === 'number' && Number.isFinite(raw.simulatedPingMs)
        ? Math.round(clamp(raw.simulatedPingMs, 0, 150))
        : DEFAULT_APP_SETTINGS.simulatedPingMs,
  };
}

function sanitizeKeybinds(raw: unknown): KeybindConfig {
  const result: KeybindConfig = { ...DEFAULT_KEYBINDS };
  if (!isRecord(raw)) {
    return result;
  }
  for (const def of KEYBIND_DEFINITIONS) {
    const candidate = raw[def.action];
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      result[def.action] = candidate.trim();
    }
  }
  result.restartRun = restartBinding(result);
  return result;
}

// An older profile may already use R for a slot. Preserve that binding.
export function restartBinding({ restartRun, ...bindings }: KeybindConfig) {
  const occupied = new Set(Object.values(bindings));
  if (restartRun && !occupied.has(restartRun) && !['Escape', 'End'].includes(restartRun)) return restartRun;
  return [...'RTFGHJKLZXVBNMYUIOPQWASDEC'].map(k => 'Key' + k).find(k => !occupied.has(k))!;
}

function scalarFields(value: unknown): SessionResult['metrics']['custom'] {
  if (!isRecord(value)) return undefined;
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string | number | boolean] =>
    typeof entry[1] === 'string' || typeof entry[1] === 'boolean' || Number.isFinite(entry[1])));
}

function isTimingEvent(value: unknown): value is TimingEvent {
  return isRecord(value) && typeof value.id === 'string' && typeof value.code === 'string' &&
    Number.isFinite(value.timestamp) && Number.isFinite(value.deltaMs) &&
    (value.expectedAt === undefined || Number.isFinite(value.expectedAt)) &&
    (value.action === null || typeof value.action === 'string' && Object.hasOwn(DEFAULT_KEYBINDS, value.action)) &&
    typeof value.outcome === 'string' && ['perfect', 'good', 'early', 'late', 'miss'].includes(value.outcome);
}

function readSessions(raw: unknown[]) {
  const valid: SessionResult[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id ||
      typeof item.moduleId !== 'string' || !item.moduleId ||
      typeof item.startedAt !== 'string' || typeof item.endedAt !== 'string' ||
      typeof item.durationMs !== 'number' || !Number.isFinite(item.durationMs) || item.durationMs < 0 ||
      typeof item.score !== 'number' || !Number.isFinite(item.score) || !isRecord(item.metrics)) continue;
    const { accuracyPercent, bestStreak, totalAttempts, hits, misses, avgDeltaMs, custom } = item.metrics;
    if (typeof accuracyPercent !== 'number' || typeof bestStreak !== 'number' || typeof totalAttempts !== 'number' ||
      typeof hits !== 'number' || typeof misses !== 'number' ||
      ![accuracyPercent, bestStreak, totalAttempts, hits, misses].every(Number.isFinite)) continue;
    valid.push(normalizeSession({
      id: item.id, moduleId: item.moduleId, startedAt: item.startedAt, endedAt: item.endedAt,
      score: item.score, durationMs: item.durationMs,
      ...(item.diagnostic === true && { diagnostic: true }),
      ...(typeof item.notes === 'string' && { notes: item.notes }),
      metrics: { accuracyPercent, bestStreak, totalAttempts, hits, misses,
        avgDeltaMs: typeof avgDeltaMs === 'number' && Number.isFinite(avgDeltaMs) ? avgDeltaMs : null,
        ...(isRecord(custom) && { custom: scalarFields(custom) }) },
      ...(Array.isArray(item.events) && { events: item.events.filter(isTimingEvent).map(event =>
        event.meta === undefined ? event : { ...event, meta: scalarFields(event.meta) }) }),
    }));
  }
  return recentSessions(valid);
}

export type BackupImportResult =
  | { ok: true; importedSessions: number }
  | { ok: false; error: string };

export function parseBackupJson(rawJson: string):
  | { ok: true; payload: AppBackupPayload }
  | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Ungültiges JSON-Format.' };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Backup muss ein JSON-Objekt sein.' };
  }

  if (parsed.schemaVersion !== 1) {
    return {
      ok: false,
      error: `Nicht unterstützte Schema-Version: ${typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 'unbekannt'} (erwartet: 1).`,
    };
  }

  if (!Array.isArray(parsed.sessions)) {
    return { ok: false, error: 'Feld "sessions" fehlt oder ist kein Array.' };
  }

  const payload: AppBackupPayload = {
    schemaVersion: 1,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    settings: sanitizeSettings(parsed.settings),
    modeOptions: readModeOptions(parsed.modeOptions),
    keybinds: sanitizeKeybinds(parsed.keybinds),
    sessions: readSessions(parsed.sessions),
    scenarios: readScenarios(parsed.scenarios),
    playlists: readPlaylists(parsed.playlists),
  };

  return { ok: true, payload };
}

export function findKeybindConflict(
  keybinds: KeybindConfig,
  targetAction: KeybindAction,
  candidateCode: InputCode,
): KeybindAction | null {
  for (const def of KEYBIND_DEFINITIONS) {
    if (def.action !== targetAction && keybinds[def.action] === candidateCode) {
      return def.action;
    }
  }
  return null;
}

export function getKeybindLabel(action: KeybindAction): string {
  const def = KEYBIND_DEFINITIONS.find((item) => item.action === action);
  return def ? def.label : action;
}

export function computeModuleStats(
  sessions: readonly SessionResult[],
  moduleId: ModuleId,
): ModuleStatsSummary {
  const matching = sessions.filter(s => isTrainingSession(s) && sessionModuleId(s) === splitLegacyId(moduleId));
  if (matching.length === 0) {
    return {
      moduleId,
      sessionsCount: 0,
      highScore: null,
      avgScore: null,
      avgAccuracyPercent: null,
      bestAccuracyPercent: null,
      avgDeltaMs: null,
      lastPlayedAt: null,
    };
  }

  let highScore = -Infinity;
  let scoreSum = 0;
  let scoredCount = 0;
  let accuracySum = 0;
  let bestAccuracy = -Infinity;
  let deltaSum = 0;
  let deltaCount = 0;
  let lastPlayedAt = matching[0].endedAt;

  for (const session of matching) {
    if (!session.metrics.custom?.endless) {
      if (session.score > highScore) highScore = session.score;
      scoreSum += session.score;
      scoredCount += 1;
    }
    accuracySum += session.metrics.accuracyPercent;
    if (session.metrics.accuracyPercent > bestAccuracy) {
      bestAccuracy = session.metrics.accuracyPercent;
    }
    if (session.metrics.avgDeltaMs !== null && Number.isFinite(session.metrics.avgDeltaMs)) {
      deltaSum += session.metrics.avgDeltaMs;
      deltaCount += 1;
    }
    if (session.endedAt > lastPlayedAt) {
      lastPlayedAt = session.endedAt;
    }
  }

  return {
    moduleId,
    sessionsCount: matching.length,
    highScore: scoredCount > 0 ? highScore : null,
    avgScore: scoredCount > 0 ? Math.round((scoreSum / scoredCount) * 10) / 10 : null,
    avgAccuracyPercent: Math.round((accuracySum / matching.length) * 10) / 10,
    bestAccuracyPercent: Math.round(bestAccuracy * 10) / 10,
    avgDeltaMs: deltaCount > 0 ? Math.round((deltaSum / deltaCount) * 10) / 10 : null,
    lastPlayedAt,
  };
}

export interface GlobalStatsSummary {
  totalSessions: number;
  totalDurationMs: number;
  avgAccuracyPercent: number | null;
}

export function computeGlobalStats(sessions: readonly SessionResult[]): GlobalStatsSummary {
  sessions = sessions.filter(isTrainingSession);
  if (sessions.length === 0) {
    return {
      totalSessions: 0,
      totalDurationMs: 0,
      avgAccuracyPercent: null,
    };
  }

  let totalDurationMs = 0;
  let accuracySum = 0;
  for (const session of sessions) {
    totalDurationMs += session.durationMs;
    accuracySum += session.metrics.accuracyPercent;
  }

  return {
    totalSessions: sessions.length,
    totalDurationMs,
    avgAccuracyPercent: Math.round((accuracySum / sessions.length) * 10) / 10,
  };
}

export interface AppStoreState {
  modeOptions: ModeOptions;
  setModeOptions: (key: string, value: Record<string, unknown>) => void;
  /** Last granted pointer lock in this browser session. Never restored from a backup. */
  rawInputSupported: RawInputStatus;
  setRawInputSupported: (status: RawInputStatus) => void;
  playlists: WarmupPlaylist[];
  playlistRun: PlaylistRun | null;
  savePlaylist: (playlist: WarmupPlaylist) => void;
  deletePlaylist: (id: string) => void;
  startPlaylist: (playlist: WarmupPlaylist) => void;
  skipStep: () => void;
  nextStep: () => void;
  stopPlaylist: () => void;
  scenarios: DrillBlueprintV1[];
  saveScenario: (scenario: DrillBlueprintV1) => void;
  deleteScenario: (id: string) => void;
  settings: AppSettings;
  keybinds: KeybindConfig;
  sessions: SessionResult[];

  updateSettings: (partial: Partial<Omit<AppSettings, 'audio'>>) => void;
  updateAudioSettings: (partial: Partial<AudioSettings>) => void;
  setKeybind: (action: KeybindAction, code: InputCode) => void;
  resetKeybinds: () => void;
  recordSession: (result: SessionResult) => void;
  addSession: (result: SessionResult) => void;
  deleteSession: (sessionId: string) => void;
  clearSessions: (moduleId?: ModuleId) => void;
  exportBackupJson: () => string;
  importBackupJson: (rawJson: string) => BackupImportResult;
  resetAllData: () => void;
}

export const useAppStore = create<AppStoreState>()(
  persist(
    (set, get) => ({
      modeOptions: {},
      setModeOptions: (key, value) => set(state => ({ modeOptions: { ...state.modeOptions, [key]: value } })),
      rawInputSupported: 'unknown',
      setRawInputSupported: rawInputSupported => {
        if (get().rawInputSupported !== rawInputSupported) set({ rawInputSupported });
      },
      settings: sanitizeSettings(null),
      keybinds: { ...DEFAULT_KEYBINDS },
      sessions: [],
      scenarios: [],
      playlists: starters(),
      playlistRun: null,
      savePlaylist: playlist => set(state => ({
        playlists: [playlist, ...state.playlists.filter(p => p.id !== playlist.id)],
      })),
      deletePlaylist: id => set(state => ({ playlists: state.playlists.filter(p => p.id !== id) })),
      startPlaylist: playlist => set({ playlistRun: { playlist, index: 0, results: [], phase: 'active' } }),
      skipStep: () => set(state => ({ playlistRun: completeStep(state.playlistRun, null) })),
      nextStep: () => set(({ playlistRun }) => playlistRun?.phase === 'between'
        ? { playlistRun: { ...playlistRun, phase: 'active' } } : {}),
      stopPlaylist: () => set({ playlistRun: null }),
      saveScenario: scenario => {
        const checked = validateScenarioHeadless(scenario);
        if (!checked.ok) throw new Error(checked.errors.join('\n'));
        set(state => ({ scenarios: [checked.value, ...state.scenarios.filter(s => s.id !== scenario.id)] }));
      },
      deleteScenario: id => set(state => ({ scenarios: state.scenarios.filter(s => s.id !== id) })),

      updateSettings: (partial) =>
        set((state) => ({
          settings: sanitizeSettings({
            ...state.settings,
            ...partial,
            audio: state.settings.audio,
          }),
        })),

      updateAudioSettings: (partial) =>
        set((state) => ({
          settings: {
            ...state.settings,
            audio: sanitizeAudioSettings({
              ...state.settings.audio,
              ...partial,
            }),
          },
        })),

      setKeybind: (action, code) =>
        set((state) => ({
          keybinds: sanitizeKeybinds({ ...state.keybinds, [action]: code }),
        })),

      resetKeybinds: () =>
        set({
          keybinds: { ...DEFAULT_KEYBINDS },
        }),

      addSession: (result) => get().recordSession(result),
      recordSession: input => set(state => {
        const result = normalizeSession(input);
        if (result.diagnostic) {
          // Keep the latest diagnostic without evicting any real sessions.
          return { sessions: recentSessions([result, ...state.sessions]) };
        }
        const step = activeStep(state.playlistRun);
        const session = step?.moduleId === result.moduleId && step ? {
          ...result, metrics: { ...result.metrics, custom: {
            ...result.metrics.custom, playlistStep: step.id, endless: step.goalType === 'manual',
          } },
        } : result;
        return {
          sessions: recentSessions([session, ...state.sessions]),
          playlistRun: completeStep(state.playlistRun, session),
        };
      }),

      deleteSession: (sessionId) =>
        set((state) => ({
          sessions: state.sessions.filter((s) => s.id !== sessionId),
        })),

      clearSessions: (moduleId) =>
        set((state) => ({
          sessions: moduleId ? state.sessions.filter((s) => s.moduleId !== moduleId) : [],
        })),

      exportBackupJson: () => {
        const { settings, keybinds, sessions, scenarios } = get();
        const payload: AppBackupPayload = {
          playlists: get().playlists,
          modeOptions: get().modeOptions,
          scenarios,
          schemaVersion: 1,
          exportedAt: new Date().toISOString(),
          settings,
          keybinds,
          sessions,
        };
        return JSON.stringify(payload, null, 2);
      },

      importBackupJson: (rawJson) => {
        const parsed = parseBackupJson(rawJson);
        if (!parsed.ok) {
          return parsed;
        }
        set({
          settings: parsed.payload.settings,
          modeOptions: parsed.payload.modeOptions ?? {},
          keybinds: parsed.payload.keybinds,
          sessions: parsed.payload.sessions,
          scenarios: parsed.payload.scenarios ?? [],
          playlists: parsed.payload.playlists ?? starters(),
          playlistRun: null,
        });
        return {
          ok: true,
          importedSessions: parsed.payload.sessions.length,
        };
      },

      resetAllData: () =>
        set({
          settings: sanitizeSettings(null),
          modeOptions: {},
          rawInputSupported: 'unknown',
          keybinds: { ...DEFAULT_KEYBINDS },
          sessions: [],
          scenarios: [],
          playlists: starters(),
          playlistRun: null,
        }),
    }),
    {
      name: STORAGE_KEY,
      ...localPersistence(1),
      // Version zero used the same field names. The merge below validates every
      // field and adds defaults before Zustand persists the upgraded profile.
      migrate: raw => raw,
      partialize: (state) => ({
        settings: state.settings,
        modeOptions: state.modeOptions,
        keybinds: state.keybinds,
        sessions: state.sessions,
        scenarios: state.scenarios,
        playlists: state.playlists,
      }),
      merge: (persistedState, currentState) => {
        const raw = isRecord(persistedState) ? persistedState : {};
        const rawSessions = Array.isArray(raw.sessions)
          ? readSessions(raw.sessions)
          : currentState.sessions;

        return {
          ...currentState,
          settings: sanitizeSettings(raw.settings),
          modeOptions: readModeOptions(raw.modeOptions),
          keybinds: sanitizeKeybinds(raw.keybinds),
          sessions: rawSessions,
          scenarios: readScenarios(raw.scenarios),
          playlists: readPlaylists(raw.playlists),
        };
      },
    },
  ),
);
