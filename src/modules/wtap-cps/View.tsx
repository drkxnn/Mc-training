import { useCallback, useEffect, useRef, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { computeModuleStats, useAppStore } from '../../core/storage/appStore';
import type { ModuleViewProps } from '../../core/types';
import { useWtapCpsConfigStore } from './configStore';
import { WtapCpsEngine } from './engine';
import type {
  CpsDurationSec,
  ResetCycleRecord,
  WtapCpsSnapshot,
  WtapCpsTab,
} from './types';

const CPS_DURATIONS: readonly CpsDurationSec[] = [5, 10, 15, 30];
const TARGET_CYCLES: readonly (15 | 25 | 40)[] = [15, 25, 40];

function ResetTimingBar({
  lastCycle,
  delayMin,
  delayMax,
  holdMin,
  holdMax,
}: {
  lastCycle: ResetCycleRecord | null;
  delayMin: number;
  delayMax: number;
  holdMin: number;
  holdMax: number;
}) {
  const maxMs = 300;
  const toPct = (ms: number) => `${Math.max(0, Math.min(100, (ms / maxMs) * 100))}%`;

  const delayMs = lastCycle?.delayMs ?? null;
  const holdMs = lastCycle?.holdDurationMs ?? null;

  return (
    <div className="space-y-1.5 border border-neutral-300 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold">Letzter Zyklus: Hit → Release → Re-press (0–300 ms)</span>
        <span className="font-mono text-neutral-600">
          Ziel-Delay: {delayMin}–{delayMax} ms · Ziel-Dauer: {holdMin}–{holdMax} ms
        </span>
      </div>
      <div className="relative h-8 w-full border border-neutral-300 bg-neutral-50">
        {/* Target delay window */}
        <div
          className="absolute inset-y-0 bg-green-100/80 border-x border-green-400"
          style={{
            left: toPct(delayMin),
            width: toPct(Math.max(0, delayMax - delayMin)),
          }}
          title={`Ziel-Delay: ${delayMin}–${delayMax} ms`}
        />
        {/* Actual release/hold bar */}
        {delayMs !== null && holdMs !== null && (
          <div
            className={`absolute top-1.5 bottom-1.5 border ${
              lastCycle?.outcome === 'clean'
                ? 'border-green-800 bg-green-600/80'
                : 'border-red-800 bg-red-500/80'
            }`}
            style={{
              left: toPct(delayMs),
              width: toPct(Math.max(4, holdMs)),
            }}
            title={`Delay ${delayMs} ms · Dauer ${holdMs} ms`}
          />
        )}
      </div>
      <div className="flex items-center justify-between text-xs">
        <span className="font-mono text-neutral-500">0 ms (Hit)</span>
        <span className="font-mono font-medium">
          {lastCycle ? lastCycle.label : 'Warte auf ersten Zyklus…'}
        </span>
        <span className="font-mono text-neutral-500">300 ms</span>
      </div>
    </div>
  );
}

function TrendLineSvg({
  title,
  unit,
  values,
  bandMin,
  bandMax,
}: {
  title: string;
  unit: string;
  values: readonly number[];
  bandMin?: number;
  bandMax?: number;
}) {
  const width = 560;
  const height = 130;
  const padX = 34;
  const padY = 14;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  if (values.length < 2) {
    return (
      <div className="border border-neutral-300 p-3 text-xs text-neutral-500">
        {title}: Zu wenige Datenpunkte für Verlaufsdiagramm.
      </div>
    );
  }

  const rawMax = Math.max(...values, bandMax ?? 0, 10);
  const maxY = Math.ceil(rawMax * 1.15);

  const toX = (idx: number) =>
    padX + (idx / Math.max(1, values.length - 1)) * innerW;
  const toY = (val: number) => padY + innerH - (Math.min(maxY, Math.max(0, val)) / maxY) * innerH;

  const polyline = values.map((v, i) => `${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(' ');

  return (
    <div className="space-y-1 border border-neutral-300 p-3">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold">{title}</span>
        <span className="font-mono text-neutral-500">
          n={values.length} · max {Math.round(rawMax)} {unit}
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full bg-white" role="img" aria-label={title}>
        {bandMin !== undefined && bandMax !== undefined && (
          <rect
            x={padX}
            y={toY(bandMax)}
            width={innerW}
            height={Math.max(2, toY(bandMin) - toY(bandMax))}
            fill="#dcfce7"
          />
        )}
        <line x1={padX} y1={padY} x2={padX} y2={padY + innerH} stroke="#a3a3a3" />
        <line
          x1={padX}
          y1={padY + innerH}
          x2={padX + innerW}
          y2={padY + innerH}
          stroke="#a3a3a3"
        />
        <text x={4} y={padY + 4} fontSize={9} fill="#525252" fontFamily="monospace">
          {maxY}
        </text>
        <text x={4} y={padY + innerH} fontSize={9} fill="#525252" fontFamily="monospace">
          0
        </text>
        <polyline fill="none" stroke="#171717" strokeWidth={1.75} points={polyline} />
        {values.length <= 45 &&
          values.map((v, i) => (
            <circle key={i} cx={toX(i)} cy={toY(v)} r={2.5} fill="#171717" />
          ))}
      </svg>
    </div>
  );
}

export function WtapCpsView({ module }: ModuleViewProps) {
  const config = useWtapCpsConfigStore((s) => s.config);
  const updateConfig = useWtapCpsConfigStore((s) => s.updateConfig);
  const resetConfig = useWtapCpsConfigStore((s) => s.resetConfig);

  const keybinds = useAppStore((s) => s.keybinds);
  const sessions = useAppStore((s) => s.sessions);
  const moduleStats = computeModuleStats(sessions, module.id);

  const engineRef = useRef<WtapCpsEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new WtapCpsEngine();
  }

  const [snapshot, setSnapshot] = useState<WtapCpsSnapshot>(() =>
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

  const targetArenaRef = useCallback((el: HTMLDivElement | null) => {
    engineRef.current?.bindTargetElement(el);
  }, []);

  const handleSwitchTab = (tab: WtapCpsTab) => {
    if (snapshot.phase === 'running' || snapshot.phase === 'ready') {
      engineRef.current?.cancel();
    }
    updateConfig({ activeTab: tab });
  };

  const forwardKey = formatInputCode(keybinds.moveForward);
  const backKey = formatInputCode(keybinds.moveBack);
  const attackKey = formatInputCode(keybinds.attack);
  const useKey = formatInputCode(keybinds.useItem);
  const cpsKeyLabel = config.cpsButton === 'attack' ? attackKey : useKey;

  const summary = snapshot.summary;

  return (
    <section className="space-y-5">
      <header className="border-b border-neutral-300 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">[03] COMBAT // W-TAP &amp; CPS</h2>
            <span className="border border-neutral-500 px-2 py-0.5 text-xs uppercase">
              {module.status}
            </span>
            <span className="border border-neutral-300 px-2 py-0.5 text-xs font-mono">
              v{module.version}
            </span>
          </div>
          <div className="text-xs text-neutral-600">
            Runs: <strong className="font-mono">{moduleStats.sessionsCount}</strong> · Best Score:{' '}
            <strong className="font-mono">{moduleStats.highScore ?? '–'}</strong> · Ø Genauigkeit:{' '}
            <strong className="font-mono">
              {moduleStats.avgAccuracyPercent === null
                ? '–'
                : `${moduleStats.avgAccuracyPercent.toFixed(1)} %`}
            </strong>
          </div>
        </div>
        <p className="mt-1 text-sm text-neutral-600">{module.shortDescription}</p>
      </header>

      {/* Sub-Mode Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-neutral-300 pb-3">
        <button
          type="button"
          onClick={(e) => {
            handleSwitchTab('sprint-reset');
            e.currentTarget.blur();
          }}
          className={`border px-3 py-1.5 text-xs font-medium ${
            config.activeTab === 'sprint-reset'
              ? 'border-neutral-900 bg-neutral-900 text-white'
              : 'border-neutral-400 bg-white hover:bg-neutral-100'
          }`}
        >
          A: W-Tap / S-Tap (Sprint-Reset)
        </button>
        <button
          type="button"
          onClick={(e) => {
            handleSwitchTab('cps-stability');
            e.currentTarget.blur();
          }}
          className={`border px-3 py-1.5 text-xs font-medium ${
            config.activeTab === 'cps-stability'
              ? 'border-neutral-900 bg-neutral-900 text-white'
              : 'border-neutral-400 bg-white hover:bg-neutral-100'
          }`}
        >
          B: CPS-Stabilität &amp; Cursor-Drift
        </button>
      </div>

      {/* ================= SUB-MODE A: SPRINT-RESET ================= */}
      {config.activeTab === 'sprint-reset' && snapshot.phase === 'idle' && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3 border border-neutral-300 p-4">
              <h3 className="text-sm font-semibold">Reset-Technik &amp; Hit-Trigger</h3>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    updateConfig({ technique: 'wtap' });
                    e.currentTarget.blur();
                  }}
                  className={`flex-1 border px-3 py-1.5 text-xs ${
                    config.technique === 'wtap'
                      ? 'border-neutral-900 bg-neutral-900 text-white'
                      : 'border-neutral-400 hover:bg-neutral-100'
                  }`}
                >
                  W-Tap ({forwardKey} loslassen &amp; drücken)
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    updateConfig({ technique: 'stap' });
                    e.currentTarget.blur();
                  }}
                  className={`flex-1 border px-3 py-1.5 text-xs ${
                    config.technique === 'stap'
                      ? 'border-neutral-900 bg-neutral-900 text-white'
                      : 'border-neutral-400 hover:bg-neutral-100'
                  }`}
                >
                  S-Tap ({backKey} kurz tippen)
                </button>
              </div>

              <div className="space-y-1.5 pt-2 text-xs">
                <div className="font-semibold uppercase text-neutral-500">Hit-Auslösung</div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      updateConfig({ hitTriggerMode: 'click-hit' });
                      e.currentTarget.blur();
                    }}
                    className={`flex-1 border px-2.5 py-1.5 ${
                      config.hitTriggerMode === 'click-hit'
                        ? 'border-neutral-800 bg-neutral-800 text-white'
                        : 'border-neutral-400 hover:bg-neutral-100'
                    }`}
                  >
                    Mit {attackKey}-Klick auf Hit-Signal
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      updateConfig({ hitTriggerMode: 'auto-hit' });
                      e.currentTarget.blur();
                    }}
                    className={`flex-1 border px-2.5 py-1.5 ${
                      config.hitTriggerMode === 'auto-hit'
                        ? 'border-neutral-800 bg-neutral-800 text-white'
                        : 'border-neutral-400 hover:bg-neutral-100'
                    }`}
                  >
                    Auto-Hit (nur Reset timen)
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 pt-2 text-xs">
                <div className="font-semibold uppercase text-neutral-500">Zyklen pro Run</div>
                <div className="flex gap-2">
                  {TARGET_CYCLES.map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={(e) => {
                        updateConfig({ targetCycles: cnt });
                        e.currentTarget.blur();
                      }}
                      className={`border px-3 py-1 ${
                        config.targetCycles === cnt
                          ? 'border-neutral-800 bg-neutral-800 text-white'
                          : 'border-neutral-400 hover:bg-neutral-100'
                      }`}
                    >
                      {cnt} Hits
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-3 border border-neutral-300 p-4 text-sm">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">1.8.9 Timing-Fenster</h3>
                <button
                  type="button"
                  onClick={() => resetConfig()}
                  className="border border-neutral-400 px-2 py-0.5 text-xs hover:bg-neutral-100"
                >
                  Defaults
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <label htmlFor="wt-interval">Hit-Intervall (1.8.9 Invulnerability)</label>
                  <span className="font-mono">{config.hitIntervalMs} ms</span>
                </div>
                <input
                  id="wt-interval"
                  type="range"
                  min={450}
                  max={550}
                  step={5}
                  value={config.hitIntervalMs}
                  onChange={(e) => updateConfig({ hitIntervalMs: Number(e.target.value) })}
                  className="w-full"
                />
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={config.jitterEnabled}
                    onChange={(e) => {
                      updateConfig({ jitterEnabled: e.target.checked });
                      e.currentTarget.blur();
                    }}
                  />
                  <span>Realistischer Jitter (±65 ms Zufallsvariation)</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span>Delay Min (ms)</span>
                  <input
                    type="number"
                    min={5}
                    max={150}
                    value={config.resetDelayMinMs}
                    onChange={(e) => updateConfig({ resetDelayMinMs: Number(e.target.value) })}
                    className="w-full border border-neutral-400 px-2 py-1 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span>Delay Max (ms)</span>
                  <input
                    type="number"
                    min={40}
                    max={260}
                    value={config.resetDelayMaxMs}
                    onChange={(e) => updateConfig({ resetDelayMaxMs: Number(e.target.value) })}
                    className="w-full border border-neutral-400 px-2 py-1 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span>Release/Tap Min (ms)</span>
                  <input
                    type="number"
                    min={15}
                    max={120}
                    value={config.resetHoldMinMs}
                    onChange={(e) => updateConfig({ resetHoldMinMs: Number(e.target.value) })}
                    className="w-full border border-neutral-400 px-2 py-1 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span>Release/Tap Max (ms)</span>
                  <input
                    type="number"
                    min={50}
                    max={300}
                    value={config.resetHoldMaxMs}
                    onChange={(e) => updateConfig({ resetHoldMaxMs: Number(e.target.value) })}
                    className="w-full border border-neutral-400 px-2 py-1 font-mono"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-300 bg-neutral-50 p-4">
            <span className="text-xs text-neutral-700">
              Halte <strong>{forwardKey}</strong> gedrückt. Nach jedem Hit{' '}
              {config.technique === 'wtap'
                ? `${forwardKey} kurz loslassen & wieder drücken.`
                : `${backKey} kurz antippen.`}{' '}
              Start: <strong>Leertaste</strong> · Abbruch: <strong>Esc</strong>
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                engineRef.current?.startSprintReset();
              }}
              className="border border-neutral-900 bg-neutral-900 px-5 py-2 text-sm font-medium text-white hover:bg-neutral-800"
            >
              Sprint-Reset starten (Leertaste)
            </button>
          </div>
        </div>
      )}

      {config.activeTab === 'sprint-reset' && snapshot.phase === 'running' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="border border-neutral-400 bg-white px-2 py-0.5 font-mono uppercase">
                {snapshot.technique}
              </span>
              <span
                className={`border px-2 py-0.5 font-mono ${
                  snapshot.forwardHeld
                    ? 'border-green-700 bg-green-100 text-green-900'
                    : 'border-amber-600 bg-amber-100 text-amber-950'
                }`}
              >
                {forwardKey}: {snapshot.forwardHeld ? 'GEDRÜCKT' : 'LOS'}
              </span>
              {snapshot.technique === 'stap' && (
                <span
                  className={`border px-2 py-0.5 font-mono ${
                    snapshot.backHeld
                      ? 'border-neutral-800 bg-neutral-200'
                      : 'border-neutral-300 bg-white'
                  }`}
                >
                  {backKey}: {snapshot.backHeld ? 'GEDRÜCKT' : 'LOS'}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => engineRef.current?.cancel()}
              className="border border-neutral-400 bg-white px-2.5 py-1 hover:bg-neutral-100"
            >
              Abbrechen (Esc)
            </button>
          </div>

          {/* Hit Signal Box */}
          <div
            className={`flex min-h-40 flex-col items-center justify-center border-2 p-6 text-center ${
              snapshot.hitActive
                ? 'border-neutral-900 bg-amber-100'
                : snapshot.awaitingReset
                  ? 'border-green-700 bg-green-50'
                  : 'border-neutral-300 bg-neutral-50'
            }`}
          >
            <div className="text-xs uppercase tracking-wide text-neutral-600">
              Zyklus {snapshot.cyclesCompleted} / {snapshot.targetCycles}
            </div>
            <div className="mt-2 text-3xl font-bold">
              {snapshot.hitActive
                ? `JETZT HIT (${attackKey})`
                : snapshot.awaitingReset
                  ? snapshot.resetInProgress
                    ? snapshot.technique === 'wtap'
                      ? `${forwardKey} WIEDER DRÜCKEN!`
                      : `${backKey} LOSLASSEN!`
                    : snapshot.technique === 'wtap'
                      ? `JETZT ${forwardKey} LOSLASSEN (W-TAP)`
                      : `JETZT ${backKey} TIPPEN (S-TAP)`
                  : 'Warte auf nächstes Hit-Fenster…'}
            </div>
            <div className="mt-4 h-2 w-full max-w-md border border-neutral-400 bg-white">
              <div
                className="h-full bg-neutral-800"
                style={{ width: `${Math.round(snapshot.hitCooldownProgress * 100)}%` }}
              />
            </div>
          </div>

          <ResetTimingBar
            lastCycle={snapshot.lastCycle}
            delayMin={snapshot.resetDelayMinMs}
            delayMax={snapshot.resetDelayMaxMs}
            holdMin={snapshot.resetHoldMinMs}
            holdMax={snapshot.resetHoldMaxMs}
          />

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="border border-neutral-300 p-3">
              <div className="text-xs uppercase text-neutral-500">Saubere Resets</div>
              <div className="mt-1 font-mono text-lg font-semibold">
                {snapshot.liveResetAccuracyPercent.toFixed(1)} %
              </div>
            </div>
            <div className="border border-neutral-300 p-3">
              <div className="text-xs uppercase text-neutral-500">Streak (Best)</div>
              <div className="mt-1 font-mono text-lg font-semibold">
                {snapshot.streak} ({snapshot.bestStreak})
              </div>
            </div>
            <div className="border border-neutral-300 p-3">
              <div className="text-xs uppercase text-neutral-500">Letzte Zyklen</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {snapshot.recentCycles.slice(-8).map((c) => (
                  <span
                    key={c.index}
                    className={`border px-1.5 py-0.5 font-mono text-[11px] ${
                      c.outcome === 'clean'
                        ? 'border-green-700 bg-green-100 text-green-900'
                        : 'border-red-700 bg-red-100 text-red-900'
                    }`}
                  >
                    {c.delayMs !== null ? `${Math.round(c.delayMs)}ms` : 'MISS'}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= SUB-MODE B: CPS STABILITY ================= */}
      {config.activeTab === 'cps-stability' && snapshot.phase === 'idle' && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3 border border-neutral-300 p-4">
              <h3 className="text-sm font-semibold">CPS-Test Dauer &amp; Maustaste</h3>
              <div className="space-y-1.5">
                <div className="text-xs font-semibold uppercase text-neutral-500">Dauer</div>
                <div className="flex flex-wrap gap-2">
                  {CPS_DURATIONS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={(e) => {
                        updateConfig({ cpsDurationSec: sec });
                        e.currentTarget.blur();
                      }}
                      className={`border px-3 py-1 text-xs ${
                        config.cpsDurationSec === sec
                          ? 'border-neutral-900 bg-neutral-900 text-white'
                          : 'border-neutral-400 hover:bg-neutral-100'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5 pt-2">
                <div className="text-xs font-semibold uppercase text-neutral-500">Maustaste</div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      updateConfig({ cpsButton: 'attack' });
                      e.currentTarget.blur();
                    }}
                    className={`flex-1 border px-3 py-1.5 text-xs ${
                      config.cpsButton === 'attack'
                        ? 'border-neutral-900 bg-neutral-900 text-white'
                        : 'border-neutral-400 hover:bg-neutral-100'
                    }`}
                  >
                    Attack / LMB ({attackKey})
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      updateConfig({ cpsButton: 'useItem' });
                      e.currentTarget.blur();
                    }}
                    className={`flex-1 border px-3 py-1.5 text-xs ${
                      config.cpsButton === 'useItem'
                        ? 'border-neutral-900 bg-neutral-900 text-white'
                        : 'border-neutral-400 hover:bg-neutral-100'
                    }`}
                  >
                    Use / RMB ({useKey})
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-3 border border-neutral-300 p-4">
              <h3 className="text-sm font-semibold">Ziel-Modus &amp; Cursor-Drift</h3>
              <div className="space-y-2">
                <label
                  className={`flex cursor-pointer items-start gap-2 border p-2.5 text-sm ${
                    !config.cpsMovingTarget
                      ? 'border-neutral-800 bg-neutral-100'
                      : 'border-neutral-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="cps-target"
                    checked={!config.cpsMovingTarget}
                    onChange={(e) => {
                      updateConfig({ cpsMovingTarget: false });
                      e.currentTarget.blur();
                    }}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium">Statisches Ziel</div>
                    <div className="text-xs text-neutral-600">
                      Misst CPS-Konstanz und Cursor-Drift vom ersten Klickpunkt (Jitter-/Butterfly-Kontrolle).
                    </div>
                  </div>
                </label>
                <label
                  className={`flex cursor-pointer items-start gap-2 border p-2.5 text-sm ${
                    config.cpsMovingTarget
                      ? 'border-neutral-800 bg-neutral-100'
                      : 'border-neutral-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="cps-target"
                    checked={config.cpsMovingTarget}
                    onChange={(e) => {
                      updateConfig({ cpsMovingTarget: true });
                      e.currentTarget.blur();
                    }}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium">Bewegtes Ziel (Tracking + CPS)</div>
                    <div className="text-xs text-neutral-600">
                      Ein Zielkreis bewegt sich konstant über das Feld – misst zusätzlich die Trefferquote im Ziel.
                    </div>
                  </div>
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-300 bg-neutral-50 p-4">
            <span className="text-xs text-neutral-700">
              Test startet beim ersten Klick ({cpsKeyLabel}) im Klickfeld. Abbruch:{' '}
              <strong>Esc</strong>.
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                engineRef.current?.prepareCpsTest();
              }}
              className="border border-neutral-900 bg-neutral-900 px-5 py-2 text-sm font-medium text-white hover:bg-neutral-800"
            >
              Klickfeld öffnen (Leertaste)
            </button>
          </div>
        </div>
      )}

      {config.activeTab === 'cps-stability' &&
        (snapshot.phase === 'ready' || snapshot.phase === 'running') && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs">
              <span>
                {snapshot.phase === 'ready'
                  ? `Bereit – erster Klick (${cpsKeyLabel}) im Feld startet den ${config.cpsDurationSec}s-Timer.`
                  : `Läuft – Restzeit: ${(snapshot.cpsRemainingMs / 1000).toFixed(1)}s`}
              </span>
              <button
                type="button"
                onClick={() => engineRef.current?.cancel()}
                className="border border-neutral-400 bg-white px-2.5 py-1 hover:bg-neutral-100"
              >
                Abbrechen (Esc)
              </button>
            </div>

            {/* Live KPIs */}
            <div className="grid gap-3 sm:grid-cols-5">
              <div className="border border-neutral-300 p-3">
                <div className="text-xs uppercase text-neutral-500">Aktuelle CPS</div>
                <div className="mt-1 font-mono text-xl font-semibold">{snapshot.currentCps}</div>
              </div>
              <div className="border border-neutral-300 p-3">
                <div className="text-xs uppercase text-neutral-500">Ø / Peak CPS</div>
                <div className="mt-1 font-mono text-lg font-semibold">
                  {snapshot.avgCps.toFixed(1)} / {snapshot.peakCps}
                </div>
              </div>
              <div className="border border-neutral-300 p-3">
                <div className="text-xs uppercase text-neutral-500">Stabilität</div>
                <div className="mt-1 font-mono text-xl font-semibold">
                  {snapshot.liveStabilityPercent.toFixed(1)} %
                </div>
              </div>
              <div className="border border-neutral-300 p-3">
                <div className="text-xs uppercase text-neutral-500">Ø / Max Drift</div>
                <div className="mt-1 font-mono text-base font-semibold">
                  {snapshot.liveAvgDriftPx.toFixed(1)} / {snapshot.liveMaxDriftPx.toFixed(1)} px
                </div>
              </div>
              <div className="border border-neutral-300 p-3">
                <div className="text-xs uppercase text-neutral-500">
                  {snapshot.cpsMovingTarget ? 'Ziel-Treffer' : 'Klicks gesamt'}
                </div>
                <div className="mt-1 font-mono text-xl font-semibold">
                  {snapshot.cpsMovingTarget
                    ? snapshot.liveTargetHitPercent === null
                      ? '–'
                      : `${snapshot.liveTargetHitPercent.toFixed(1)} %`
                    : snapshot.totalClicks}
                </div>
              </div>
            </div>

            {/* Click Arena (mousemove tracked via pure TS inside engine) */}
            <div
              ref={targetArenaRef}
              className="relative select-none border-2 border-neutral-800 bg-neutral-50"
              style={{ maxWidth: snapshot.arenaWidth }}
            >
              <svg
                viewBox={`0 0 ${snapshot.arenaWidth} ${snapshot.arenaHeight}`}
                className="block w-full cursor-crosshair"
              >
                {/* Static anchor or moving target */}
                {snapshot.cpsMovingTarget ? (
                  <circle
                    cx={snapshot.targetX}
                    cy={snapshot.targetY}
                    r={snapshot.targetRadius}
                    fill="#fef3c7"
                    stroke="#171717"
                    strokeWidth={2}
                  />
                ) : snapshot.anchorX !== null && snapshot.anchorY !== null ? (
                  <g>
                    <circle
                      cx={snapshot.anchorX}
                      cy={snapshot.anchorY}
                      r={snapshot.targetRadius}
                      fill="none"
                      stroke="#737373"
                      strokeDasharray="4 3"
                    />
                    <circle cx={snapshot.anchorX} cy={snapshot.anchorY} r={3} fill="#171717" />
                  </g>
                ) : (
                  <text
                    x={snapshot.arenaWidth / 2}
                    y={snapshot.arenaHeight / 2}
                    textAnchor="middle"
                    fontSize={14}
                    fill="#525252"
                  >
                    Hier mit {cpsKeyLabel} klicken zum Starten
                  </text>
                )}

                {/* Recent click dots */}
                {snapshot.recentClicks.map((click) => (
                  <circle
                    key={click.index}
                    cx={click.x}
                    cy={click.y}
                    r={2.5}
                    fill={
                      snapshot.cpsMovingTarget
                        ? click.insideTarget
                          ? '#15803d'
                          : '#dc2626'
                        : '#404040'
                    }
                    opacity={0.7}
                  />
                ))}
              </svg>
            </div>
          </div>
        )}

      {/* ================= FINISHED RESULT SCREEN ================= */}
      {snapshot.phase === 'finished' && summary && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-300 bg-neutral-50 p-4">
            <div>
              <h3 className="text-base font-semibold">
                Auswertung ({summary.sessionMode.toUpperCase()})
              </h3>
              <p className="text-xs text-neutral-600">
                {summary.savedSession
                  ? 'Session automatisch im Dashboard gespeichert.'
                  : 'Keine gewerteten Eingaben.'}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  if (config.activeTab === 'sprint-reset') {
                    engineRef.current?.startSprintReset();
                  } else {
                    engineRef.current?.prepareCpsTest();
                  }
                }}
                className="border border-neutral-900 bg-neutral-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-neutral-800"
              >
                Nochmal starten (Leertaste)
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.returnToSetup()}
                className="border border-neutral-400 bg-white px-4 py-1.5 text-xs hover:bg-neutral-100"
              >
                Zur Konfiguration
              </button>
            </div>
          </div>

          {summary.sessionMode === 'wtap' || summary.sessionMode === 'stap' ? (
            <>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Score</div>
                  <div className="mt-1 font-mono text-xl font-semibold">{summary.score}</div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Saubere Resets</div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {summary.accuracyPercent.toFixed(1)} %
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Ø Reset-Delay</div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {summary.avgDelayMs === null ? '–' : `${summary.avgDelayMs.toFixed(1)} ms`}
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Ø Release-Dauer</div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {summary.avgHoldDurationMs === null
                      ? '–'
                      : `${summary.avgHoldDurationMs.toFixed(1)} ms`}
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Beste Streak</div>
                  <div className="mt-1 font-mono text-xl font-semibold">{summary.bestStreak}</div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Treffer / Zyklen</div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {summary.cleanCycles} / {summary.cyclesCompleted}
                  </div>
                </div>
              </div>

              <TrendLineSvg
                title="W-Tap / S-Tap Reset-Delay Verlauf (ms)"
                unit="ms"
                values={summary.resetCycles
                  .map((c) => c.delayMs)
                  .filter((v): v is number => v !== null)}
                bandMin={config.resetDelayMinMs}
                bandMax={config.resetDelayMaxMs}
              />
            </>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Score</div>
                  <div className="mt-1 font-mono text-xl font-semibold">{summary.score}</div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Ø / Peak CPS</div>
                  <div className="mt-1 font-mono text-lg font-semibold">
                    {summary.avgCps.toFixed(1)} / {summary.peakCps}
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Stabilitäts-Score</div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {summary.stabilityScorePercent.toFixed(1)} %
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Intervall-StdAbw</div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {summary.intervalStdDevMs === null
                      ? '–'
                      : `${summary.intervalStdDevMs.toFixed(1)} ms`}
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Ø / Max Drift</div>
                  <div className="mt-1 font-mono text-base font-semibold">
                    {summary.avgDriftPx.toFixed(1)} / {summary.maxDriftPx.toFixed(1)} px
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">
                    {summary.targetHitPercent !== null ? 'Ziel-Treffer' : 'Klicks'}
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {summary.targetHitPercent !== null
                      ? `${summary.targetHitPercent.toFixed(1)} %`
                      : summary.totalClicks}
                  </div>
                </div>
              </div>

              <TrendLineSvg
                title="Klick-Intervalle über den Run (ms)"
                unit="ms"
                values={summary.clickSamples
                  .map((s) => s.intervalMs)
                  .filter((v): v is number => v !== null)}
              />
            </>
          )}
        </div>
      )}
    </section>
  );
}
