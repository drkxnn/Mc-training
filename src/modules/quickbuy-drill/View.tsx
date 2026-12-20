import { playlistConfig } from '../../core/playlists/runtime';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { computeModuleStats, useAppStore } from '../../core/storage/appStore';
import type { KeybindAction, ModuleViewProps } from '../../core/types';
import {
  getQuickbuyItem,
  QUICKBUY_COLS,
  QUICKBUY_ITEM_POOL,
  useQuickbuyConfigStore,
} from './configStore';
import { getAvailableScenarios, QuickbuyDrillEngine } from './engine';
import type {
  QuickbuyDrillSnapshot,
  QuickbuyItemId,
  QuickbuyOrderMix,
  QuickbuyRunOrdersCount,
  SlotPerformanceStat,
} from './types';

const ORDERS_COUNT_OPTIONS: readonly QuickbuyRunOrdersCount[] = [5, 10, 15, 0];

const ORDER_MIX_OPTIONS: readonly { value: QuickbuyOrderMix; label: string }[] = [
  { value: 'mixed', label: 'Gemischt (Szenarien + Zufall)' },
  { value: 'scenarios', label: 'Nur BedWars-Szenarien' },
  { value: 'random', label: 'Nur Zufalls-Listen (2–4 Items)' },
];

function formatMs(ms: number | null): string {
  return ms === null ? '–' : `${ms.toFixed(0)} ms`;
}

function formatSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(2)}s`;
}

export function QuickbuyDrillView({ module }: ModuleViewProps) {
  const config = playlistConfig('quickbuy-drill', useQuickbuyConfigStore((s) => s.config));
  const setGridSlot = useQuickbuyConfigStore((s) => s.setGridSlot);
  const resetGrid = useQuickbuyConfigStore((s) => s.resetGrid);
  const clearGrid = useQuickbuyConfigStore((s) => s.clearGrid);
  const updateSettings = useQuickbuyConfigStore((s) => s.updateSettings);

  const keybinds = useAppStore((s) => s.keybinds);
  const sessions = useAppStore((s) => s.sessions);
  const moduleStats = computeModuleStats(sessions, module.id);

  const [editMode, setEditMode] = useState(false);

  const engineRef = useRef<QuickbuyDrillEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new QuickbuyDrillEngine();
  }

  const [snapshot, setSnapshot] = useState<QuickbuyDrillSnapshot>(() =>
    engineRef.current!.getSnapshot(),
  );

  useEffect(() => {
    const engine = engineRef.current!;
    const unsubscribe = engine.subscribe(setSnapshot);
    return () => {
      unsubscribe();
      engine.dispose();
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setEditMode(editMode);
  }, [editMode]);

  const gridContainerRef = useCallback((el: HTMLDivElement | null) => {
    engineRef.current?.bindGridElement(el);
  }, []);

  const availableScenarios = useMemo(() => getAvailableScenarios(config.grid), [config.grid]);
  const populatedCount = useMemo(
    () => config.grid.filter((id) => id !== null).length,
    [config.grid],
  );

  const slotStatMap = useMemo(() => {
    const map = new Map<number, SlotPerformanceStat>();
    if (!snapshot.summary) return map;
    for (const st of snapshot.summary.slotStats) {
      map.set(st.slotIndex, st);
    }
    return map;
  }, [snapshot.summary]);

  const getHotbarKeyLabel = (slot: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9): string => {
    const action = `hotbar${slot}` as KeybindAction;
    return formatInputCode(keybinds[action]);
  };

  const handleStart = (target?: HTMLButtonElement | null) => {
    target?.blur();
    setEditMode(false);
    engineRef.current?.start();
  };

  const isActive = snapshot.phase === 'countdown' || snapshot.phase === 'running';
  const summary = snapshot.summary;

  return (
    <section className="space-y-5">
      <header className="border-b border-neutral-300 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">[04] BEDWARS // QUICKBUY</h2>
            <span className="border border-neutral-500 px-2 py-0.5 text-xs uppercase">
              {module.status}
            </span>
            <span className="border border-neutral-300 px-2 py-0.5 text-xs font-mono">
              v{module.version}
            </span>
          </div>
          <div className="text-xs text-neutral-600">
            Runs: <strong className="font-mono">{moduleStats.sessionsCount}</strong> · Best Score:{' '}
            <strong className="font-mono">{moduleStats.highScore ?? '–'}</strong> · Ø Item-Zeit:{' '}
            <strong className="font-mono">
              {moduleStats.avgDeltaMs === null ? '–' : `${moduleStats.avgDeltaMs.toFixed(0)} ms`}
            </strong>
          </div>
        </div>
        <p className="mt-1 text-sm text-neutral-600">{module.shortDescription}</p>
      </header>

      {/* ================= ACTIVE DRILL / COUNTDOWN ================= */}
      {isActive && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-4 font-mono">
              <span>
                Zeit: <strong>{formatSeconds(snapshot.elapsedMs)}</strong>
              </span>
              <span>
                Aufträge:{' '}
                <strong>
                  {snapshot.isEndless
                    ? snapshot.ordersCompleted
                    : `${snapshot.ordersCompleted} / ${snapshot.ordersCount}`}
                </strong>
              </span>
              <span>
                Modus: <strong>{snapshot.hotkeyAssign ? 'Hover + Hotkey' : 'Linksklick'}</strong>
              </span>
              <span>
                Genauigkeit: <strong>{snapshot.liveAccuracyPercent.toFixed(1)}%</strong>
              </span>
              <span>
                Ø Item: <strong>{formatMs(snapshot.liveAvgItemMs)}</strong>
              </span>
              <span>
                Streak: <strong>{snapshot.streak}</strong>
              </span>
              <span>
                Misclicks: <strong>{snapshot.misclicks}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  engineRef.current?.restart();
                }}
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

          {/* ACTIVE SHOPPING LIST PROMPT */}
          <div className="border-2 border-neutral-900 bg-white p-4">
            {snapshot.phase === 'countdown' ? (
              <div className="py-6 text-center">
                <p className="text-xs uppercase tracking-wider text-neutral-500">
                  Shop öffnet in…
                </p>
                <p className="mt-1 font-mono text-5xl font-bold">{snapshot.countdownValue}</p>
                <p className="mt-2 text-xs text-neutral-600">
                  {snapshot.hotkeyAssign
                    ? 'Über Quickbuy-Slot hovern + geforderte Hotbar-Taste drücken'
                    : `Item im 7×3-Raster mit ${formatInputCode(keybinds.attack)} anklicken`}
                </p>
              </div>
            ) : snapshot.activeOrder ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="border border-neutral-800 bg-neutral-900 px-2 py-0.5 font-mono text-xs text-white">
                      Auftrag #{snapshot.activeOrder.orderNumber}
                    </span>
                    <span className="text-sm font-semibold">{snapshot.activeOrder.title}</span>
                    <span className="text-xs text-neutral-500">
                      ({snapshot.activeOrder.isScenario ? 'Szenario' : 'Zufallsliste'})
                    </span>
                  </div>
                  <span className="font-mono text-xs text-neutral-600">
                    Liste: {formatSeconds(snapshot.currentOrderElapsedMs)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {snapshot.activeOrder.requirements.map((req, idx) => {
                    const isDone = req.completed >= req.quantity;
                    const isNext = idx === snapshot.activeOrder?.activeRequirementIndex && !isDone;
                    return (
                      <div
                        key={`${req.itemId}-${idx}`}
                        className={`flex items-center gap-2 border px-3 py-1.5 text-sm ${
                          isDone
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-900 line-through'
                            : isNext
                              ? 'border-2 border-neutral-900 bg-amber-50 font-semibold text-neutral-950'
                              : 'border-neutral-400 bg-white text-neutral-800'
                        }`}
                      >
                        <span className="font-mono text-xs">
                          {req.completed}/{req.quantity}
                        </span>
                        <span>{req.itemName}</span>
                        {snapshot.hotkeyAssign && !isDone && (
                          <span className="border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 font-mono text-[11px] text-white">
                            Slot {req.targetHotbarSlot} ({getHotbarKeyLabel(req.targetHotbarSlot)})
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="min-h-5 text-xs">
                  {snapshot.lastFeedback ? (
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
                  ) : (
                    <span className="text-neutral-500">
                      {snapshot.hotkeyAssign
                        ? 'Maus über das gewünschte Item führen und die angezeigte Hotbar-Taste drücken.'
                        : 'Alle Items der Liste im 7×3-Quickbuy-Grid anklicken (Reihenfolge frei).'}
                    </span>
                  )}
                </div>
              </div>
            ) : null}
          </div>

          {/* 7x3 INTERACTIVE QUICKBUY GRID */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-neutral-600">
              <span>BedWars Quickbuy (7 × 3 Slots)</span>
              <span className="font-mono">
                Hover:{' '}
                {snapshot.hoveredSlotIndex !== null
                  ? (() => {
                      const def = getQuickbuyItem(snapshot.grid[snapshot.hoveredSlotIndex]);
                      return def
                        ? `Slot ${snapshot.hoveredSlotIndex + 1} (${def.name})`
                        : `Slot ${snapshot.hoveredSlotIndex + 1} (Leer)`;
                    })()
                  : '–'}
              </span>
            </div>

            <div
              ref={gridContainerRef}
              className="grid select-none grid-cols-7 gap-1.5 border-2 border-neutral-800 bg-neutral-200 p-2"
            >
              {snapshot.grid.map((itemId, index) => {
                const def = getQuickbuyItem(itemId);
                const isHovered = snapshot.hoveredSlotIndex === index;
                const isLastFeedbackSlot = snapshot.lastFeedback?.slotIndex === index;
                const row = Math.floor(index / QUICKBUY_COLS) + 1;
                const col = (index % QUICKBUY_COLS) + 1;

                let cellStyle = def
                  ? 'border-neutral-400 bg-white text-neutral-900'
                  : 'border-neutral-300 bg-neutral-100 text-neutral-400';

                if (isLastFeedbackSlot && snapshot.lastFeedback?.type === 'hit') {
                  cellStyle = 'border-emerald-700 bg-emerald-100 text-emerald-950';
                } else if (isLastFeedbackSlot && snapshot.lastFeedback?.type === 'miss') {
                  cellStyle = 'border-red-700 bg-red-100 text-red-950';
                } else if (isHovered) {
                  cellStyle = 'border-2 border-neutral-950 bg-neutral-100 text-neutral-950';
                }

                return (
                  <div
                    key={index}
                    data-qb-slot={index}
                    className={`flex min-h-20 cursor-crosshair flex-col justify-between border p-2 text-left ${cellStyle}`}
                  >
                    <div className="flex items-center justify-between font-mono text-[10px] text-neutral-500">
                      <span>{config.showSlotCoordinates ? `R${row}C${col}` : `#${index + 1}`}</span>
                      <span>{def ? def.costLabel : ''}</span>
                    </div>
                    <div className="my-1 font-mono text-xs font-bold leading-tight">
                      {def ? def.shortLabel : 'LEER'}
                    </div>
                    <div className="truncate text-[11px] text-neutral-700" title={def?.name ?? 'Leer'}>
                      {def ? def.name : '–'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* HOTBAR KEY REFERENCE WHEN HOTKEY-ASSIGN IS ON */}
          {snapshot.hotkeyAssign && (
            <div className="space-y-1">
              <div className="text-xs text-neutral-600">Hotbar-Keybinds (1–9)</div>
              <div className="grid grid-cols-3 gap-1 sm:grid-cols-9">
                {([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map((slotNum) => (
                  <div
                    key={slotNum}
                    className="flex items-center justify-between border border-neutral-300 bg-neutral-50 px-2 py-1 font-mono text-xs"
                  >
                    <span className="text-neutral-500">S{slotNum}</span>
                    <strong>{getHotbarKeyLabel(slotNum)}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= FINISHED RESULT SCREEN ================= */}
      {snapshot.phase === 'finished' && summary && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-400 bg-neutral-50 p-3">
            <div>
              <h3 className="text-sm font-semibold">Run abgeschlossen – Quickbuy-Auswertung</h3>
              <p className="text-xs text-neutral-600">
                {summary.savedSession
                  ? 'Session automatisch im lokalen Verlauf gespeichert.'
                  : 'Keine gewerteten Eingaben.'}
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
                onClick={(e) => {
                  e.currentTarget.blur();
                  engineRef.current?.returnToConfig();
                }}
                className="border border-neutral-400 bg-white px-3 py-1.5 text-xs hover:bg-neutral-100"
              >
                Zur Konfiguration
              </button>
            </div>
          </div>

          {/* KPI CARDS */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="border border-neutral-300 p-3">
              <p className="text-xs uppercase text-neutral-500">Score</p>
              <p className="mt-1 font-mono text-xl font-semibold">{summary.score}</p>
            </div>
            <div className="border border-neutral-300 p-3">
              <p className="text-xs uppercase text-neutral-500">Ø Zeit / Liste</p>
              <p className="mt-1 font-mono text-xl font-semibold">{formatMs(summary.avgOrderMs)}</p>
              <p className="text-xs text-neutral-500">{summary.ordersCompleted} Listen</p>
            </div>
            <div className="border border-neutral-300 p-3">
              <p className="text-xs uppercase text-neutral-500">Ø Zeit / Item</p>
              <p className="mt-1 font-mono text-xl font-semibold">{formatMs(summary.avgItemMs)}</p>
              <p className="text-xs text-neutral-500">{summary.totalItemsBought} Items</p>
            </div>
            <div className="border border-neutral-300 p-3">
              <p className="text-xs uppercase text-neutral-500">Trefferquote</p>
              <p className="mt-1 font-mono text-xl font-semibold">
                {summary.accuracyPercent.toFixed(1)} %
              </p>
            </div>
            <div className="border border-neutral-300 p-3">
              <p className="text-xs uppercase text-neutral-500">Misclicks</p>
              <p className="mt-1 font-mono text-xl font-semibold">{summary.misclicks}</p>
              <p className="text-xs text-neutral-500">
                Zelle: {summary.wrongCellMisclicks} · Hotkey: {summary.wrongHotbarMisclicks}
              </p>
            </div>
            <div className="border border-neutral-300 p-3">
              <p className="text-xs uppercase text-neutral-500">Beste Serie</p>
              <p className="mt-1 font-mono text-xl font-semibold">{summary.bestStreak}</p>
              <p className="text-xs text-neutral-500">Dauer: {formatSeconds(summary.durationMs)}</p>
            </div>
          </div>

          {/* SLOWEST SLOTS / ITEMS */}
          <div className="space-y-2 border border-neutral-300 p-4">
            <h4 className="text-sm font-semibold">Langsamste Items / Positionen im 7×3-Grid</h4>
            {summary.slowestSlots.length === 0 ? (
              <p className="text-xs text-neutral-500">Keine Slot-Zeiten erfasst.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-3">
                {summary.slowestSlots.map((st, idx) => (
                  <div
                    key={st.slotIndex}
                    className="border border-amber-600 bg-amber-50 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between font-mono font-semibold text-amber-950">
                      <span>
                        #{idx + 1} · R{st.row}C{st.col} (Slot {st.slotIndex + 1})
                      </span>
                      <span>{st.avgMs.toFixed(0)} ms</span>
                    </div>
                    <p className="mt-1 font-medium text-neutral-900">{st.itemName}</p>
                    <p className="text-neutral-600">
                      {st.count}× gekauft (Min {st.minMs.toFixed(0)} / Max {st.maxMs.toFixed(0)} ms)
                      {st.misclicks > 0 ? ` · ${st.misclicks} Misclicks` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 7x3 GRID LATENCY MAP */}
          <div className="space-y-2 border border-neutral-300 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">7×3-Grid Auswertung (Ø ms pro Position)</h4>
              <span className="text-xs text-neutral-600">Gelb = Top 3 langsamste Positionen</span>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {snapshot.grid.map((itemId, index) => {
                const def = getQuickbuyItem(itemId);
                const st = slotStatMap.get(index);
                return (
                  <div
                    key={index}
                    className={`border p-2 text-xs ${
                      st?.isSlowest
                        ? 'border-amber-600 bg-amber-100 text-amber-950'
                        : st
                          ? 'border-neutral-400 bg-white'
                          : 'border-neutral-200 bg-neutral-50 text-neutral-400'
                    }`}
                  >
                    <div className="truncate font-medium" title={def?.name ?? 'Leer'}>
                      {def ? def.shortLabel : '–'}
                    </div>
                    <div className="mt-1 font-mono text-xs font-semibold">
                      {st ? `${st.avgMs.toFixed(0)} ms` : '·'}
                    </div>
                    <div className="font-mono text-[10px] text-neutral-500">
                      {st ? `n=${st.count}` : `#${index + 1}`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* ORDER BREAKDOWN TABLE */}
          <div className="space-y-2 border border-neutral-300 p-4">
            <h4 className="text-sm font-semibold">Einkaufslisten im Verlauf</h4>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-neutral-300 text-xs">
                <thead>
                  <tr className="bg-neutral-100 text-left uppercase text-neutral-600">
                    <th className="border border-neutral-300 px-2.5 py-1.5">#</th>
                    <th className="border border-neutral-300 px-2.5 py-1.5">Einkaufsliste</th>
                    <th className="border border-neutral-300 px-2.5 py-1.5">Typ</th>
                    <th className="border border-neutral-300 px-2.5 py-1.5 text-right">Items</th>
                    <th className="border border-neutral-300 px-2.5 py-1.5 text-right">Zeit</th>
                    <th className="border border-neutral-300 px-2.5 py-1.5 text-right">
                      Misclicks
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {summary.completedOrders.map((ord) => (
                    <tr key={ord.orderNumber} className="border-t border-neutral-200">
                      <td className="border border-neutral-300 px-2.5 py-1.5 font-mono">
                        {ord.orderNumber}
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5 font-medium">
                        {ord.title}
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5 text-neutral-600">
                        {ord.isScenario ? 'Szenario' : 'Zufall'}
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5 text-right font-mono">
                        {ord.totalItems}
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5 text-right font-mono font-semibold">
                        {ord.durationMs.toFixed(0)} ms
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5 text-right font-mono">
                        {ord.misclicks}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= IDLE / CONFIGURATION SCREEN ================= */}
      {snapshot.phase === 'idle' && (
        <div className="space-y-5">
          {/* START BAR */}
          <div className="flex flex-wrap items-center justify-between gap-3 border border-neutral-400 bg-neutral-50 p-3">
            <div className="space-y-0.5 text-xs">
              <p className="font-semibold text-neutral-900">
                Bereit: {config.ordersCount === 0 ? 'Unendlich' : `${config.ordersCount} Einkaufslisten`} ·{' '}
                {config.hotkeyAssign ? 'Hover + Hotbar-Taste (1–9)' : 'Standard-Klick'}
              </p>
              <p className="text-neutral-600">
                {populatedCount} / 21 Slots belegt · {availableScenarios.length} BedWars-Szenarien
                verfügbar · Start: <kbd className="border border-neutral-400 px-1 font-mono">Space</kbd>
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
              Quickbuy-Drill starten (Space)
            </button>
          </div>

          {/* SETTINGS */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3 border border-neutral-300 p-4">
              <h3 className="text-sm font-semibold">Einkaufs-Modus &amp; Run-Länge</h3>

              <div className="space-y-1.5">
                <p className="text-xs font-medium uppercase text-neutral-500">Einkaufslisten</p>
                <div className="flex flex-wrap gap-1.5">
                  {ORDER_MIX_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={(e) => {
                        updateSettings({ orderMix: opt.value });
                        e.currentTarget.blur();
                      }}
                      className={`border px-2.5 py-1 text-xs ${
                        config.orderMix === opt.value
                          ? 'border-neutral-900 bg-neutral-900 font-medium text-white'
                          : 'border-neutral-400 bg-white hover:bg-neutral-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium uppercase text-neutral-500">
                  Anzahl Einkaufslisten pro Run
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ORDERS_COUNT_OPTIONS.map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={(e) => {
                        updateSettings({ ordersCount: cnt });
                        e.currentTarget.blur();
                      }}
                      className={`border px-3 py-1 text-xs ${
                        config.ordersCount === cnt
                          ? 'border-neutral-900 bg-neutral-200 font-semibold'
                          : 'border-neutral-300 bg-white hover:bg-neutral-100'
                      }`}
                    >
                      {cnt === 0 ? 'Unendlich' : `${cnt} Listen`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-3 border border-neutral-300 p-4">
              <h3 className="text-sm font-semibold">1.8.9 Hotkey-Assign &amp; Optionen</h3>

              <label className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={config.hotkeyAssign}
                  onChange={(e) => {
                    updateSettings({ hotkeyAssign: e.target.checked });
                    e.currentTarget.blur();
                  }}
                  className="mt-0.5"
                />
                <span>
                  <strong>Hotbar-Zuweisung (Hover + Zahlentaste 1–9):</strong> Statt Linksklick
                  fährst du über das Item und drückst die geforderte Hotbar-Taste aus deinen globalen
                  Keybinds – exakt wie beim schnellen Einsortieren in 1.8.9.
                </span>
              </label>

              <label className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={config.showSlotCoordinates}
                  onChange={(e) => {
                    updateSettings({ showSlotCoordinates: e.target.checked });
                    e.currentTarget.blur();
                  }}
                  className="mt-0.5"
                />
                <span>
                  <strong>Reihe/Spalte (R1C1–R3C7) im Grid anzeigen</strong> statt Slot-Nummern
                  #1–#21.
                </span>
              </label>

              <div className="border-t border-neutral-200 pt-2 text-xs text-neutral-600">
                <strong>Verfügbare Szenarien ({availableScenarios.length}):</strong>{' '}
                {availableScenarios.length > 0
                  ? availableScenarios.map((s) => s.title).join(', ')
                  : 'Keine (Standard-Items im Grid fehlen)'}
              </div>
            </div>
          </div>

          {/* CONFIGURABLE 7x3 QUICKBUY GRID */}
          <div className="space-y-3 border border-neutral-300 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">
                  Dein 7×3 BedWars-Quickbuy-Grid (lokal gespeichert)
                </h3>
                <p className="text-xs text-neutral-600">
                  Belege alle 21 Slots im Edit-Modus genau wie auf deinem Server (z. B. Hypixel).
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    setEditMode((v) => !v);
                    e.currentTarget.blur();
                  }}
                  className={`border px-3 py-1 text-xs font-medium ${
                    editMode
                      ? 'border-neutral-900 bg-neutral-900 text-white'
                      : 'border-neutral-500 bg-white hover:bg-neutral-100'
                  }`}
                >
                  {editMode ? 'Edit-Modus beenden' : 'Grid bearbeiten (Edit-Modus)'}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    resetGrid();
                    e.currentTarget.blur();
                  }}
                  className="border border-neutral-400 px-2.5 py-1 text-xs hover:bg-neutral-100"
                >
                  Standard-Layout
                </button>
                {editMode && (
                  <button
                    type="button"
                    onClick={(e) => {
                      clearGrid();
                      e.currentTarget.blur();
                    }}
                    className="border border-red-700 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50"
                  >
                    Alle leeren
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
              {config.grid.map((itemId, index) => {
                const def = getQuickbuyItem(itemId);
                const row = Math.floor(index / QUICKBUY_COLS) + 1;
                const col = (index % QUICKBUY_COLS) + 1;
                return (
                  <div
                    key={index}
                    className={`flex min-h-20 flex-col justify-between border p-2 text-xs ${
                      def
                        ? 'border-neutral-400 bg-white'
                        : 'border-dashed border-neutral-300 bg-neutral-50 text-neutral-400'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[10px] text-neutral-500">
                      <span>
                        R{row}C{col}
                      </span>
                      <span>{def ? `S${def.preferredHotbarSlot}` : 'Leer'}</span>
                    </div>

                    {editMode ? (
                      <select
                        aria-label={`Quickbuy Slot R${row}C${col}`}
                        value={itemId ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setGridSlot(index, val === '' ? null : (val as QuickbuyItemId));
                        }}
                        className="mt-1.5 w-full border border-neutral-400 bg-white px-1 py-1 text-[11px] text-neutral-900"
                      >
                        <option value="">(Leer)</option>
                        {QUICKBUY_ITEM_POOL.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <>
                        <div className="my-1 font-mono text-xs font-bold text-neutral-900">
                          {def ? def.shortLabel : 'LEER'}
                        </div>
                        <div className="truncate text-[11px] text-neutral-600" title={def?.name}>
                          {def ? def.name : 'Nicht belegt'}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
