import { playlistConfig } from '../../core/playlists/runtime';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { getKeybindLabel, useAppStore } from '../../core/storage/appStore';
import type { ModuleViewProps } from '../../core/types';
import { SLOT_ROLE_OPTIONS, useHotkeyDrillConfigStore } from './configStore';
import { HotkeyDrillEngine, resolveAvailableCombos } from './engine';
import type {
  BedWarsSlotRole,
  ErrorMode,
  HotbarSlotNumber,
  HotkeyDrillMode,
  HotkeyDrillSnapshot,
  RunLengthPreset,
  TransitionStat,
} from './types';

const RUN_LENGTH_OPTIONS: readonly { value: RunLengthPreset; label: string }[] = [
  { value: 'prompts-20', label: '20 Prompts' },
  { value: 'prompts-40', label: '40 Prompts' },
  { value: 'prompts-60', label: '60 Prompts' },
  { value: 'time-30', label: '30s Zeit' },
  { value: 'time-60', label: '60s Zeit' },
  { value: 'endless', label: 'Unendlich' },
];

function formatSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

function formatMs(ms: number | null): string {
  return ms === null ? '–' : `${ms.toFixed(1)} ms`;
}

export function HotkeyDrillView({ module }: ModuleViewProps) {
  const engineRef = useRef<HotkeyDrillEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new HotkeyDrillEngine();
  }

  const [snapshot, setSnapshot] = useState<HotkeyDrillSnapshot>(() =>
    engineRef.current!.getSnapshot(),
  );

  const config = playlistConfig('hotkey-drill', useHotkeyDrillConfigStore((s) => s.config));
  const setSlotName = useHotkeyDrillConfigStore((s) => s.setSlotName);
  const setSlotRole = useHotkeyDrillConfigStore((s) => s.setSlotRole);
  const setSlotEnabled = useHotkeyDrillConfigStore((s) => s.setSlotEnabled);
  const applySlotPreset = useHotkeyDrillConfigStore((s) => s.applySlotPreset);
  const resetLoadout = useHotkeyDrillConfigStore((s) => s.resetLoadout);
  const updateSettings = useHotkeyDrillConfigStore((s) => s.updateSettings);

  const keybinds = useAppStore((s) => s.keybinds);

  useEffect(() => {
    const engine = engineRef.current!;
    const unsubscribe = engine.subscribe(setSnapshot);
    return () => {
      unsubscribe();
      engine.dispose();
    };
  }, []);

  const availableCombos = useMemo(() => resolveAvailableCombos(config.slots), [config.slots]);
  const activeSlotCount = useMemo(
    () => config.slots.filter((s) => s.enabled).length,
    [config.slots],
  );

  const slotMap = useMemo(() => {
    const map = new Map<HotbarSlotNumber, (typeof config.slots)[number]>();
    for (const slot of config.slots) {
      map.set(slot.slot, slot);
    }
    return map;
  }, [config.slots]);

  const transitionLookup = useMemo(() => {
    const map = new Map<string, TransitionStat>();
    if (!snapshot.summary) return map;
    for (const t of snapshot.summary.transitions) {
      map.set(`${t.fromSlot}->${t.toSlot}`, t);
    }
    return map;
  }, [snapshot.summary]);

  const handleStart = (target?: HTMLButtonElement | null) => {
    target?.blur();
    engineRef.current?.start();
  };

  const handleRestart = (target?: HTMLButtonElement | null) => {
    target?.blur();
    engineRef.current?.restart();
  };

  const handleReturnToConfig = (target?: HTMLButtonElement | null) => {
    target?.blur();
    engineRef.current?.returnToConfig();
  };

  const isActivePhase = snapshot.phase === 'countdown' || snapshot.phase === 'running';
  const summary = snapshot.summary;

  return (
    <section className="space-y-5">
      <header className="border-b border-neutral-300 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">{module.name}</h2>
            <span className="border border-neutral-400 px-2 py-0.5 text-xs uppercase">
              {module.status}
            </span>
          </div>
          <div className="text-xs text-neutral-600">
            Start: <kbd className="border border-neutral-400 px-1 font-mono">Space</kbd> | Abbruch:{' '}
            <kbd className="border border-neutral-400 px-1 font-mono">Esc</kbd>
          </div>
        </div>
        <p className="mt-1 text-sm text-neutral-600">{module.shortDescription}</p>
      </header>

      {/* ACTIVE DRILL / COUNTDOWN AREA */}
      {isActivePhase && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-4 font-mono">
              <span>
                Modus: <strong>{snapshot.mode === 'single' ? 'Single' : 'Combo'}</strong>
              </span>
              <span>
                Fortschritt:{' '}
                <strong>
                  {snapshot.isEndless
                    ? `${formatSeconds(snapshot.elapsedMs)} · ${snapshot.promptsCompleted} Prompts`
                    : snapshot.isTimeMode
                      ? formatSeconds(snapshot.remainingMs ?? 0)
                      : `${snapshot.promptsCompleted} / ${snapshot.targetPrompts ?? 0}`}
                </strong>
              </span>
              {snapshot.mode === 'combo' && (
                <span>
                  Combos: <strong>{snapshot.combosCompleted}</strong>
                </span>
              )}
              <span>
                Trefferquote: <strong>{snapshot.liveAccuracyPercent.toFixed(1)}%</strong>
              </span>
              <span>
                Streak: <strong>{snapshot.streak}</strong>
              </span>
              <span>
                Letzte RT: <strong>{formatMs(snapshot.lastReactionMs)}</strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => handleRestart(e.currentTarget)}
                className="border border-neutral-400 bg-white px-2.5 py-1 text-xs hover:bg-neutral-100"
              >
                Neustart
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  engineRef.current?.finishEarly();
                }}
                className="border border-neutral-900 bg-neutral-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-neutral-800"
              >
                Beenden &amp; Auswerten (Esc)
              </button>
            </div>
          </div>

          {snapshot.sneakHoldRequired && (
            <div
              className={`flex items-center justify-between border px-3 py-2 text-xs font-medium ${
                snapshot.isSneakHeld
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-amber-600 bg-amber-50 text-amber-900'
              }`}
            >
              <span>
                Sneak-Hold-Zwang aktiv ({formatInputCode(keybinds.sneak)} gedrückt halten)
              </span>
              <span className="font-mono uppercase">
                {snapshot.isSneakHeld ? 'Sneak: GEDRÜCKT' : 'Sneak: NICHT GEDRÜCKT'}
              </span>
            </div>
          )}

          {/* MAIN TARGET BOX */}
          <div className="flex min-h-52 flex-col items-center justify-center border-2 border-neutral-800 bg-white p-6 text-center">
            {snapshot.phase === 'countdown' ? (
              <div className="space-y-2">
                <p className="text-xs uppercase tracking-wider text-neutral-500">Bereit machen</p>
                <p className="font-mono text-6xl font-bold">{snapshot.countdownValue}</p>
                {snapshot.sneakHoldRequired && (
                  <p className="text-xs text-neutral-600">
                    Halte <strong>{formatInputCode(keybinds.sneak)}</strong> bereits gedrückt.
                  </p>
                )}
              </div>
            ) : snapshot.activePrompt ? (
              <div className="w-full max-w-2xl space-y-4">
                {snapshot.activePrompt.comboName && snapshot.activePrompt.comboSteps && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                      Combo: {snapshot.activePrompt.comboName}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs">
                      {snapshot.activePrompt.comboSteps.map((step, idx) => {
                        const currentIdx = snapshot.activePrompt?.comboStepIndex ?? 0;
                        const isDone = idx < currentIdx;
                        const isCurrent = idx === currentIdx;
                        return (
                          <div key={`${step.index}-${step.action}`} className="flex items-center gap-1.5">
                            <span
                              className={`border px-2 py-1 ${
                                isCurrent
                                  ? 'border-neutral-900 bg-neutral-900 font-semibold text-white'
                                  : isDone
                                    ? 'border-neutral-300 bg-neutral-100 text-neutral-400 line-through'
                                    : 'border-neutral-300 bg-white text-neutral-700'
                              }`}
                            >
                              {step.label}
                              {config.showSlotHint && step.slot !== null ? ` [${step.slot}]` : ''}
                            </span>
                            {idx < (snapshot.activePrompt?.comboSteps?.length ?? 0) - 1 && (
                              <span className="text-neutral-400">→</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <p className="text-xs uppercase tracking-wider text-neutral-500">
                    {snapshot.activePrompt.kind === 'slot' ? 'Wechsle zu Slot' : 'Aktion ausführen'}
                  </p>
                  <p className="text-4xl font-bold tracking-tight">{snapshot.activePrompt.label}</p>
                  {config.showSlotHint ? (
                    <p className="font-mono text-sm text-neutral-600">
                      {snapshot.activePrompt.expectedSlot !== null
                        ? `Slot ${snapshot.activePrompt.expectedSlot} · Taste: ${formatInputCode(
                            keybinds[snapshot.activePrompt.expectedAction],
                          )}`
                        : `Taste: ${formatInputCode(keybinds[snapshot.activePrompt.expectedAction])}`}
                    </p>
                  ) : (
                    <p className="text-xs text-neutral-400">
                      (Slot-Hinweis ausgeblendet – Muskelgedächtnis)
                    </p>
                  )}
                </div>

                <div className="min-h-6 text-xs">
                  {snapshot.lastFeedback && (
                    <span
                      className={`inline-block border px-2 py-0.5 font-mono ${
                        snapshot.lastFeedback.type === 'hit'
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                          : 'border-red-600 bg-red-50 text-red-900'
                      }`}
                    >
                      {snapshot.lastFeedback.type === 'hit' ? 'OK: ' : 'FEHLER: '}
                      {snapshot.lastFeedback.message}
                    </span>
                  )}
                </div>
              </div>
            ) : null}
          </div>

          {/* 9-SLOT HOTBAR VISUALIZATION */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs text-neutral-600">
              <span>Aktive Hotbar (aktueller Slot hervorgehoben)</span>
              <span>
                Aktuell gehalten:{' '}
                <strong className="font-mono">
                  {snapshot.currentSlot
                    ? `Slot ${snapshot.currentSlot} (${slotMap.get(snapshot.currentSlot)?.name ?? ''})`
                    : '–'}
                </strong>
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-9">
              {config.slots.map((slot) => {
                const isCurrent = snapshot.currentSlot === slot.slot;
                return (
                  <div
                    key={slot.slot}
                    className={`border p-2 text-xs ${
                      isCurrent
                        ? 'border-2 border-neutral-900 bg-neutral-200 font-semibold'
                        : slot.enabled
                          ? 'border-neutral-300 bg-white'
                          : 'border-neutral-200 bg-neutral-100 text-neutral-400'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span>{slot.slot}</span>
                      <span>{formatInputCode(keybinds[slot.action])}</span>
                    </div>
                    <div className="mt-1 truncate text-xs" title={slot.name}>
                      {slot.name || `Slot ${slot.slot}`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* RESULT SCREEN */}
      {snapshot.phase === 'finished' && summary && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-400 bg-neutral-50 p-3">
            <div>
              <h3 className="text-sm font-semibold">Run abgeschlossen – Auswertung</h3>
              <p className="text-xs text-neutral-600">
                {summary.savedSession
                  ? 'Session automatisch im lokalen Verlauf gespeichert (sofort im Dashboard sichtbar).'
                  : 'Keine Eingaben erfasst – nicht im Verlauf gespeichert.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={(e) => handleStart(e.currentTarget)}
                className="border border-neutral-900 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800"
              >
                Nochmal starten (Space)
              </button>
              <button
                type="button"
                onClick={(e) => handleReturnToConfig(e.currentTarget)}
                className="border border-neutral-400 bg-white px-3 py-1.5 text-xs hover:bg-neutral-100"
              >
                Zur Konfiguration
              </button>
            </div>
          </div>

          {/* CORE METRICS */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="border border-neutral-300 p-3">
              <p className="text-xs uppercase text-neutral-500">Gesamt-Score</p>
              <p className="mt-1 font-mono text-xl font-semibold">{summary.score}</p>
            </div>
            <div className="border border-neutral-300 p-3">
              <p className="text-xs uppercase text-neutral-500">Trefferquote</p>
              <p className="mt-1 font-mono text-xl font-semibold">
                {summary.accuracyPercent.toFixed(1)} %
              </p>
              <p className="text-xs text-neutral-500">
                {summary.hits} Treffer / {summary.misses} Fehler
              </p>
            </div>
            <div className="border border-neutral-300 p-3">
              <p className="text-xs uppercase text-neutral-500">Ø Reaktionszeit</p>
              <p className="mt-1 font-mono text-xl font-semibold">
                {formatMs(summary.avgReactionMs)}
              </p>
              <p className="text-xs text-neutral-500">
                Min {formatMs(summary.minReactionMs)} · Max{' '}
                {formatMs(summary.maxReactionMs)}
              </p>
            </div>
            <div className="border border-neutral-300 p-3">
              <p className="text-xs uppercase text-neutral-500">Median</p>
              <p className="mt-1 font-mono text-xl font-semibold">
                {formatMs(summary.medianReactionMs)}
              </p>
              <p className="text-xs text-neutral-500">
                Dauer: {formatSeconds(summary.durationMs)}
              </p>
            </div>
            <div className="border border-neutral-300 p-3">
              <p className="text-xs uppercase text-neutral-500">Beste Streak</p>
              <p className="mt-1 font-mono text-xl font-semibold">{summary.bestStreak}</p>
              <p className="text-xs text-neutral-500">
                Prompts: {summary.promptsCompleted}
                {snapshot.mode === 'combo' ? ` (${summary.combosCompleted} Combos)` : ''}
              </p>
            </div>
          </div>

          {/* TOP 3 SLOWEST TRANSITIONS */}
          <div className="space-y-2 border border-neutral-300 p-4">
            <h4 className="text-sm font-semibold">Top 3 langsamste Übergänge</h4>
            {summary.slowestTransitions.length === 0 ? (
              <p className="text-xs text-neutral-500">
                Keine Slot-zu-Slot-Übergänge in diesem Run erfasst.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-3">
                {summary.slowestTransitions.map((t, index) => {
                  const fromName = slotMap.get(t.fromSlot)?.name ?? `Slot ${t.fromSlot}`;
                  const toName = slotMap.get(t.toSlot)?.name ?? `Slot ${t.toSlot}`;
                  return (
                    <div
                      key={`${t.fromSlot}-${t.toSlot}`}
                      className="border border-amber-600 bg-amber-50 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-amber-950">#{index + 1}</span>
                        <span className="font-mono font-semibold text-amber-950">
                          {t.avgMs.toFixed(1)} ms
                        </span>
                      </div>
                      <p className="mt-1 font-medium text-neutral-900">
                        [{t.fromSlot}] {fromName} → [{t.toSlot}] {toName}
                      </p>
                      <p className="text-neutral-600">
                        {t.count}× gemessen (Min {t.minMs.toFixed(0)} / Max {t.maxMs.toFixed(0)} ms)
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* TRANSITION MATRIX (VON SLOT -> ZU SLOT) */}
          <div className="space-y-2 border border-neutral-300 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">Übergangs-Matrix (Von Slot → Zu Slot, Ø ms)</h4>
              <span className="text-xs text-neutral-600">
                Gelb markiert = Top 3 langsamste Übergänge
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-neutral-300 text-xs">
                <thead>
                  <tr className="bg-neutral-100">
                    <th className="border border-neutral-300 px-2 py-1.5 text-left">Von \ Zu</th>
                    {summary.activeSlots.map((colSlot) => (
                      <th
                        key={colSlot.slot}
                        className="border border-neutral-300 px-2 py-1.5 text-center font-mono"
                        title={colSlot.name}
                      >
                        <div>S{colSlot.slot}</div>
                        <div className="max-w-20 truncate font-sans font-normal text-[10px] text-neutral-600">
                          {colSlot.name}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {summary.activeSlots.map((rowSlot) => (
                    <tr key={rowSlot.slot}>
                      <th
                        className="border border-neutral-300 bg-neutral-50 px-2 py-1.5 text-left font-mono"
                        title={rowSlot.name}
                      >
                        S{rowSlot.slot}{' '}
                        <span className="font-sans font-normal text-neutral-600">
                          ({rowSlot.name})
                        </span>
                      </th>
                      {summary.activeSlots.map((colSlot) => {
                        if (rowSlot.slot === colSlot.slot) {
                          return (
                            <td
                              key={colSlot.slot}
                              className="border border-neutral-300 bg-neutral-100 px-2 py-1.5 text-center text-neutral-400"
                            >
                              –
                            </td>
                          );
                        }
                        const stat = transitionLookup.get(`${rowSlot.slot}->${colSlot.slot}`);
                        if (!stat) {
                          return (
                            <td
                              key={colSlot.slot}
                              className="border border-neutral-300 px-2 py-1.5 text-center text-neutral-400"
                            >
                              ·
                            </td>
                          );
                        }
                        return (
                          <td
                            key={colSlot.slot}
                            className={`border border-neutral-300 px-2 py-1.5 text-center font-mono ${
                              stat.isSlowest
                                ? 'bg-amber-100 font-semibold text-amber-950'
                                : 'bg-white'
                            }`}
                            title={`Von S${rowSlot.slot} zu S${colSlot.slot}: Ø ${stat.avgMs} ms (${stat.count}×)`}
                          >
                            <div>{stat.avgMs.toFixed(0)} ms</div>
                            <div className="text-[10px] font-normal text-neutral-500">
                              n={stat.count}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* ERROR TABLE */}
          <div className="space-y-2 border border-neutral-300 p-4">
            <h4 className="text-sm font-semibold">Fehlertabelle (häufigste Fehleingaben)</h4>
            {summary.errorTable.length === 0 ? (
              <p className="text-xs text-neutral-600">Keine Fehler in diesem Run.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse border border-neutral-300 text-xs">
                  <thead>
                    <tr className="bg-neutral-100 text-left uppercase text-neutral-600">
                      <th className="border border-neutral-300 px-2.5 py-1.5">Ziel</th>
                      <th className="border border-neutral-300 px-2.5 py-1.5">
                        Gedrückte Taste (Code)
                      </th>
                      <th className="border border-neutral-300 px-2.5 py-1.5">
                        Gemappter Slot / Aktion
                      </th>
                      <th className="border border-neutral-300 px-2.5 py-1.5">Grund</th>
                      <th className="border border-neutral-300 px-2.5 py-1.5 text-right">Anzahl</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.errorTable.map((err) => {
                      const mappedSlotName = err.pressedSlot
                        ? `Slot ${err.pressedSlot} (${slotMap.get(err.pressedSlot)?.name ?? ''})`
                        : err.pressedAction
                          ? getKeybindLabel(err.pressedAction)
                          : 'Nicht belegt';
                      return (
                        <tr key={err.key} className="border-t border-neutral-200">
                          <td className="border border-neutral-300 px-2.5 py-1.5 font-medium">
                            {err.expectedLabel}
                            {err.expectedSlot ? ` (Slot ${err.expectedSlot})` : ''}
                          </td>
                          <td className="border border-neutral-300 px-2.5 py-1.5 font-mono">
                            {formatInputCode(err.pressedCode)}{' '}
                            <span className="text-neutral-500">({err.pressedCode})</span>
                          </td>
                          <td className="border border-neutral-300 px-2.5 py-1.5">
                            {mappedSlotName}
                          </td>
                          <td className="border border-neutral-300 px-2.5 py-1.5">
                            {err.reason === 'sneak_not_held'
                              ? 'Sneak nicht gehalten'
                              : 'Falsche Taste'}
                          </td>
                          <td className="border border-neutral-300 px-2.5 py-1.5 text-right font-mono font-semibold">
                            {err.count}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* IDLE / CONFIGURATION SCREEN */}
      {snapshot.phase === 'idle' && (
        <div className="space-y-5">
          {/* START BAR & VALIDATION */}
          <div className="flex flex-wrap items-center justify-between gap-3 border border-neutral-400 bg-neutral-50 p-3">
            <div className="space-y-0.5 text-xs">
              <p className="font-semibold text-neutral-900">
                Bereit: {config.mode === 'single' ? 'Single Slot-Switch' : 'BedWars Micro-Combos'} ·{' '}
                {RUN_LENGTH_OPTIONS.find((o) => o.value === config.runLength)?.label}
              </p>
              <p className="text-neutral-600">
                {activeSlotCount} / 9 Slots aktiv
                {config.mode === 'combo' ? ` · ${availableCombos.length} aktive Combos` : ''}
                {config.sneakHoldRequired ? ' · Sneak-Hold aktiv' : ''}
                {config.weaknessFocus ? ' · Schwächen-Fokus aktiv' : ''}
              </p>
              {snapshot.validationError && (
                <p className="font-medium text-red-700">{snapshot.validationError}</p>
              )}
            </div>
            <button
              type="button"
              onClick={(e) => handleStart(e.currentTarget)}
              disabled={snapshot.validationError !== null}
              className="border border-neutral-900 bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Drill starten (Space)
            </button>
          </div>

          {/* MODE & RUN PARAMETERS */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3 border border-neutral-300 p-4">
              <h3 className="text-sm font-semibold">Trainingsmodus &amp; Run-Länge</h3>

              <div className="space-y-1.5">
                <p className="text-xs font-medium uppercase text-neutral-500">Modus</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'single', label: 'Single (Slot-Switch Reaktion)' },
                      { id: 'combo', label: 'Combo (BedWars Micro-Sequenzen)' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={(e) => {
                        updateSettings({ mode: item.id as HotkeyDrillMode });
                        e.currentTarget.blur();
                      }}
                      className={`border px-3 py-1.5 text-xs ${
                        config.mode === item.id
                          ? 'border-neutral-900 bg-neutral-900 font-medium text-white'
                          : 'border-neutral-400 bg-white hover:bg-neutral-100'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium uppercase text-neutral-500">Run-Länge</p>
                <div className="flex flex-wrap gap-1.5">
                  {RUN_LENGTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={(e) => {
                        updateSettings({ runLength: opt.value });
                        e.currentTarget.blur();
                      }}
                      className={`border px-2.5 py-1 text-xs ${
                        config.runLength === opt.value
                          ? 'border-neutral-900 bg-neutral-200 font-semibold'
                          : 'border-neutral-300 bg-white hover:bg-neutral-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium uppercase text-neutral-500">Fehlerverhalten</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'must-correct', label: 'Muss korrigieren (Standard)' },
                      { id: 'advance', label: 'Weiter bei Fehler' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={(e) => {
                        updateSettings({ errorMode: opt.id as ErrorMode });
                        e.currentTarget.blur();
                      }}
                      className={`border px-2.5 py-1 text-xs ${
                        config.errorMode === opt.id
                          ? 'border-neutral-900 bg-neutral-200 font-semibold'
                          : 'border-neutral-300 bg-white hover:bg-neutral-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-3 border border-neutral-300 p-4">
              <h3 className="text-sm font-semibold">Modifier &amp; Hilfen</h3>

              <label className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={config.weaknessFocus}
                  onChange={(e) => {
                    updateSettings({ weaknessFocus: e.target.checked });
                    e.currentTarget.blur();
                  }}
                  className="mt-0.5"
                />
                <span>
                  <strong>Schwächen-Fokus:</strong> Slots mit bisher hoher Reaktionszeit oder vielen
                  Fehlern erscheinen häufiger.
                </span>
              </label>

              <label className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={config.sneakHoldRequired}
                  onChange={(e) => {
                    updateSettings({ sneakHoldRequired: e.target.checked });
                    e.currentTarget.blur();
                  }}
                  className="mt-0.5"
                />
                <span>
                  <strong>Sneak-Hold-Zwang (Sprint-Lock / Bridge-Modifier):</strong>{' '}
                  <span className="font-mono">{formatInputCode(keybinds.sneak)}</span> muss während
                  des Slot-Wechsels gedrückt bleiben (trainiert sauberes Shift+Slot-Hotkeying).
                </span>
              </label>

              <label className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={config.showSlotHint}
                  onChange={(e) => {
                    updateSettings({ showSlotHint: e.target.checked });
                    e.currentTarget.blur();
                  }}
                  className="mt-0.5"
                />
                <span>
                  <strong>Slot-Nummer &amp; Taste im Ziel anzeigen:</strong> Deaktivieren, um nur
                  über den Item-Namen (echtes Muskelgedächtnis) zu reagieren.
                </span>
              </label>

              {config.mode === 'combo' && (
                <div className="border-t border-neutral-200 pt-2.5">
                  <p className="text-xs font-medium text-neutral-700">
                    Aktive Combos ({availableCombos.length}):
                  </p>
                  {availableCombos.length === 0 ? (
                    <p className="mt-1 text-xs text-red-700">
                      Keine Combo aktiv – aktiviere passende Rollen im Loadout unten.
                    </p>
                  ) : (
                    <ul className="mt-1 space-y-1 text-xs text-neutral-600">
                      {availableCombos.map((combo) => (
                        <li key={combo.id} className="truncate">
                          <span className="font-medium text-neutral-800">{combo.name}:</span>{' '}
                          {combo.steps
                            .map((st) => (st.slot ? `${st.label}[${st.slot}]` : st.label))
                            .join(' → ')}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* CONFIGURABLE 9-SLOT BEDWARS LOADOUT */}
          <div className="space-y-2 border border-neutral-300 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">BedWars-Hotbar-Loadout (9 Slots)</h3>
                <p className="text-xs text-neutral-600">
                  Wird automatisch gespeichert. Keybinds kommen direkt aus den globalen
                  Einstellungen.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    applySlotPreset('combat-5');
                    e.currentTarget.blur();
                  }}
                  className="border border-neutral-400 px-2 py-1 text-xs hover:bg-neutral-100"
                >
                  Kampf-Core (5)
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    applySlotPreset('bedwars-8');
                    e.currentTarget.blur();
                  }}
                  className="border border-neutral-400 px-2 py-1 text-xs hover:bg-neutral-100"
                >
                  Slots 1–8
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    applySlotPreset('all');
                    e.currentTarget.blur();
                  }}
                  className="border border-neutral-400 px-2 py-1 text-xs hover:bg-neutral-100"
                >
                  Alle 9
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    resetLoadout();
                    e.currentTarget.blur();
                  }}
                  className="border border-neutral-400 px-2 py-1 text-xs hover:bg-neutral-100"
                >
                  Defaults
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-neutral-300 text-xs">
                <thead>
                  <tr className="bg-neutral-100 text-left uppercase text-neutral-600">
                    <th className="border border-neutral-300 px-2.5 py-1.5">Aktiv</th>
                    <th className="border border-neutral-300 px-2.5 py-1.5">Slot</th>
                    <th className="border border-neutral-300 px-2.5 py-1.5">Keybind (Store)</th>
                    <th className="border border-neutral-300 px-2.5 py-1.5">Name / Anzeige</th>
                    <th className="border border-neutral-300 px-2.5 py-1.5">Combo-Rolle</th>
                  </tr>
                </thead>
                <tbody>
                  {config.slots.map((slot) => (
                    <tr
                      key={slot.slot}
                      className={`border-t border-neutral-200 ${
                        slot.enabled ? 'bg-white' : 'bg-neutral-50 text-neutral-500'
                      }`}
                    >
                      <td className="border border-neutral-300 px-2.5 py-1.5">
                        <input
                          type="checkbox"
                          checked={slot.enabled}
                          aria-label={`Slot ${slot.slot} aktivieren`}
                          onChange={(e) => {
                            setSlotEnabled(slot.slot, e.target.checked);
                            e.currentTarget.blur();
                          }}
                        />
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5 font-mono font-medium">
                        Slot {slot.slot}
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5 font-mono">
                        {formatInputCode(keybinds[slot.action])}{' '}
                        <span className="text-neutral-400">({keybinds[slot.action]})</span>
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1">
                        <input
                          type="text"
                          value={slot.name}
                          maxLength={32}
                          onChange={(e) => setSlotName(slot.slot, e.target.value)}
                          className="w-full min-w-36 border border-neutral-300 bg-white px-2 py-1 text-xs text-neutral-900"
                        />
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1">
                        <select
                          value={slot.role}
                          onChange={(e) => {
                            setSlotRole(slot.slot, e.target.value as BedWarsSlotRole);
                            e.currentTarget.blur();
                          }}
                          className="border border-neutral-300 bg-white px-2 py-1 text-xs text-neutral-900"
                        >
                          {SLOT_ROLE_OPTIONS.map((opt) => (
                            <option key={opt.role} value={opt.role}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
