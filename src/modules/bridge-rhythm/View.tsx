import { useEffect, useRef, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { computeModuleStats, useAppStore } from '../../core/storage/appStore';
import type { ModuleViewProps } from '../../core/types';
import { useBridgeRhythmConfigStore } from './configStore';
import { BridgeRhythmEngine, parseBridgeRunLength } from './engine';
import type {
  BridgeBlockRecord,
  BridgeMode,
  BridgeRhythmSnapshot,
  BridgeRunLength,
} from './types';

const MODE_OPTIONS: readonly { id: BridgeMode; title: string; desc: string }[] = [
  {
    id: 'ninja',
    title: 'Ninja-Bridge',
    desc: 'Zyklus: Sneak Down → Use (RMB) → Sneak Up im Block-Takt.',
  },
  {
    id: 'breezily',
    title: 'Breezily',
    desc: 'Reiner Use-Klick-Rhythmus kombiniert mit A/D-Strafe-Wechsel.',
  },
  {
    id: 'calibrate',
    title: 'Kalibrieren (10 Zyklen)',
    desc: 'Freies natürliches Ninja-Tempo messen und als Ziel (5 % schneller) übernehmen.',
  },
];

const RUN_LENGTH_OPTIONS: readonly { id: BridgeRunLength; label: string }[] = [
  { id: 'blocks-20', label: '20 Blöcke' },
  { id: 'blocks-40', label: '40 Blöcke' },
  { id: 'blocks-60', label: '60 Blöcke' },
  { id: 'sudden-death', label: 'Sudden Death' },
];

const TIMING_BAR_RANGE_MS = 80;

function deltaToSvgX(deltaMs: number, width: number): number {
  const clamped = Math.max(-TIMING_BAR_RANGE_MS, Math.min(TIMING_BAR_RANGE_MS, deltaMs));
  return ((clamped + TIMING_BAR_RANGE_MS) / (TIMING_BAR_RANGE_MS * 2)) * width;
}

function TimingGaugeSvg({
  toleranceMs,
  beatPhase,
  recentBlocks,
}: {
  toleranceMs: number;
  beatPhase: number;
  recentBlocks: readonly BridgeBlockRecord[];
}) {
  const width = 560;
  const height = 84;
  const centerX = width / 2;
  const innerTol = toleranceMs * 0.55;

  const outerLeft = deltaToSvgX(-toleranceMs, width);
  const outerRight = deltaToSvgX(toleranceMs, width);
  const innerLeft = deltaToSvgX(-innerTol, width);
  const innerRight = deltaToSvgX(innerTol, width);

  // Beat pulse indicator sweeps from left edge to center as next beat approaches
  const beatMarkerX = beatPhase * width;
  const plotted = recentBlocks.slice(-10);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs text-neutral-600">
        <span>Timing-Leiste (Abweichung vom Soll-Takt in ms)</span>
        <span className="font-mono">
          Fenster: ±{toleranceMs} ms (sauber ≤ ±{Math.round(innerTol)} ms)
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full border border-neutral-300 bg-white"
        role="img"
        aria-label="Timing-Abweichungsleiste"
      >
        {/* Outer tolerance band (yellow) */}
        <rect
          x={outerLeft}
          y={16}
          width={Math.max(2, outerRight - outerLeft)}
          height={36}
          fill="#fef3c7"
        />
        {/* Inner clean band (green) */}
        <rect
          x={innerLeft}
          y={16}
          width={Math.max(2, innerRight - innerLeft)}
          height={36}
          fill="#dcfce7"
        />

        {/* Horizontal track baseline */}
        <line x1={0} y1={34} x2={width} y2={34} stroke="#d4d4d4" strokeWidth={1} />

        {/* Scale ticks */}
        {[-60, -40, -20, 0, 20, 40, 60].map((tick) => {
          const x = deltaToSvgX(tick, width);
          return (
            <g key={tick}>
              <line
                x1={x}
                y1={tick === 0 ? 10 : 24}
                x2={x}
                y2={tick === 0 ? 58 : 44}
                stroke={tick === 0 ? '#171717' : '#a3a3a3'}
                strokeWidth={tick === 0 ? 2 : 1}
              />
              <text
                x={x}
                y={74}
                textAnchor="middle"
                fontSize={10}
                fill="#525252"
                fontFamily="monospace"
              >
                {tick > 0 ? `+${tick}` : `${tick}`}
              </text>
            </g>
          );
        })}

        {/* Beat phase sweep strip along top */}
        <rect x={0} y={0} width={width} height={6} fill="#f5f5f5" />
        <rect x={0} y={0} width={beatMarkerX} height={6} fill="#737373" />
        <line x1={centerX} y1={0} x2={centerX} y2={6} stroke="#171717" strokeWidth={2} />

        {/* Recent block markers */}
        {plotted.map((block, idx) => {
          const isLatest = idx === plotted.length - 1;
          const cx = deltaToSvgX(block.deltaMs, width);
          const fill =
            block.quality === 'clean'
              ? '#15803d'
              : block.quality === 'tight'
                ? '#d97706'
                : '#dc2626';
          return (
            <circle
              key={block.index}
              cx={cx}
              cy={34}
              r={isLatest ? 6 : 4}
              fill={fill}
              opacity={isLatest ? 1 : 0.35 + (idx / Math.max(1, plotted.length)) * 0.45}
              stroke={isLatest ? '#171717' : 'none'}
              strokeWidth={isLatest ? 1.5 : 0}
            />
          );
        })}
      </svg>
      <div className="flex justify-between text-[11px] text-neutral-500">
        <span>← Zu früh (ms)</span>
        <span>0 ms (Takt)</span>
        <span>Zu spät (ms) →</span>
      </div>
    </div>
  );
}

function BlockChainStrip({ blocks }: { blocks: readonly BridgeBlockRecord[] }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs text-neutral-600">
        <span>Block-Kette (letzte {blocks.length} Blöcke)</span>
        <span>Grün = sauber · Gelb = knapp · Rot = Fehler</span>
      </div>
      <div className="flex min-h-14 flex-wrap gap-1 border border-neutral-300 bg-neutral-50 p-2">
        {blocks.length === 0 ? (
          <span className="self-center text-xs text-neutral-500">
            Noch keine Blöcke platziert…
          </span>
        ) : (
          blocks.map((block) => {
            const cls =
              block.quality === 'clean'
                ? 'border-green-700 bg-green-100 text-green-950'
                : block.quality === 'tight'
                  ? 'border-amber-600 bg-amber-100 text-amber-950'
                  : 'border-red-700 bg-red-100 text-red-950';
            return (
              <div
                key={block.index}
                className={`flex min-w-14 flex-col items-center justify-center border px-1.5 py-1 text-center ${cls}`}
                title={`Block #${block.index} · ${block.shortLabel}${
                  block.sneakDurationMs !== null ? ` · Sneak ${block.sneakDurationMs}ms` : ''
                }`}
              >
                <span className="font-mono text-[10px] opacity-70">#{block.index}</span>
                <span className="font-mono text-[11px] font-semibold">{block.shortLabel}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function BridgeRhythmView({ module }: ModuleViewProps) {
  const config = useBridgeRhythmConfigStore((s) => s.config);
  const updateConfig = useBridgeRhythmConfigStore((s) => s.updateConfig);
  const resetConfig = useBridgeRhythmConfigStore((s) => s.resetConfig);

  const keybinds = useAppStore((s) => s.keybinds);
  const sessions = useAppStore((s) => s.sessions);
  const moduleStats = computeModuleStats(sessions, module.id);

  const engineRef = useRef<BridgeRhythmEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new BridgeRhythmEngine();
  }

  const [snapshot, setSnapshot] = useState<BridgeRhythmSnapshot>(() =>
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

  const sneakKeyLabel = formatInputCode(keybinds.sneak);
  const useKeyLabel = formatInputCode(keybinds.useItem);
  const backKeyLabel = formatInputCode(keybinds.moveBack);
  const leftKeyLabel = formatInputCode(keybinds.moveLeft);
  const rightKeyLabel = formatInputCode(keybinds.moveRight);

  const movementRequiredLabel =
    config.mode === 'breezily'
      ? `${backKeyLabel} (Rückwärts)`
      : config.strafeSide === 'right'
        ? `${backKeyLabel} + ${rightKeyLabel}`
        : `${backKeyLabel} + ${leftKeyLabel}`;

  const summary = snapshot.summary;

  return (
    <section className="space-y-5">
      <header className="border-b border-neutral-300 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">[02] BRIDGE // RHYTHMUS</h2>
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
            </strong>{' '}
            · Ø Abweichung:{' '}
            <strong className="font-mono">
              {moduleStats.avgDeltaMs === null ? '–' : `${moduleStats.avgDeltaMs.toFixed(1)} ms`}
            </strong>
          </div>
        </div>
        <p className="mt-1 text-sm text-neutral-600">{module.shortDescription}</p>
      </header>

      {/* SETUP / IDLE */}
      {snapshot.phase === 'idle' && (
        <div className="space-y-5">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Mode & Run Length */}
            <div className="space-y-4 border border-neutral-300 p-4">
              <h3 className="text-sm font-semibold">Trainings-Modus</h3>
              <div className="space-y-2">
                {MODE_OPTIONS.map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex cursor-pointer items-start gap-2 border p-2.5 text-sm ${
                      config.mode === opt.id
                        ? 'border-neutral-800 bg-neutral-100'
                        : 'border-neutral-300 bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="bridge-mode"
                      checked={config.mode === opt.id}
                      onChange={(e) => {
                        updateConfig({ mode: opt.id });
                        e.currentTarget.blur();
                      }}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-medium">{opt.title}</div>
                      <div className="text-xs text-neutral-600">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>

              {config.mode !== 'calibrate' && (
                <div className="space-y-2 border-t border-neutral-200 pt-3">
                  <div className="text-xs font-semibold uppercase text-neutral-500">Run-Länge</div>
                  <div className="flex flex-wrap gap-1.5">
                    {RUN_LENGTH_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={(e) => {
                          updateConfig({ runLength: opt.id });
                          e.currentTarget.blur();
                        }}
                        className={`border px-2.5 py-1 text-xs ${
                          config.runLength === opt.id
                            ? 'border-neutral-800 bg-neutral-800 text-white'
                            : 'border-neutral-400 bg-white hover:bg-neutral-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Parameters */}
            <div className="space-y-4 border border-neutral-300 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Tempo &amp; Parameter</h3>
                <button
                  type="button"
                  onClick={(e) => {
                    resetConfig();
                    e.currentTarget.blur();
                  }}
                  className="border border-neutral-400 px-2 py-0.5 text-xs hover:bg-neutral-100"
                >
                  Defaults
                </button>
              </div>

              <div className="space-y-1 text-sm">
                <div className="flex items-center justify-between">
                  <label htmlFor="bridge-bps">Ziel-Tempo (Blöcke/s)</label>
                  <span className="font-mono text-xs">
                    {config.blocksPerSecond.toFixed(1)} Bl/s ({Math.round(1000 / config.blocksPerSecond)}{' '}
                    ms/Block)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="bridge-bps"
                    type="range"
                    min={3.0}
                    max={6.5}
                    step={0.1}
                    value={config.blocksPerSecond}
                    onChange={(e) =>
                      updateConfig({ blocksPerSecond: Number(e.target.value) })
                    }
                    className="flex-1"
                  />
                  <input
                    type="number"
                    min={3.0}
                    max={6.5}
                    step={0.1}
                    value={config.blocksPerSecond}
                    onChange={(e) =>
                      updateConfig({ blocksPerSecond: Number(e.target.value) })
                    }
                    className="w-20 border border-neutral-400 px-2 py-1 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1 text-sm">
                <div className="flex items-center justify-between">
                  <label htmlFor="bridge-tol">Toleranzfenster (±ms)</label>
                  <span className="font-mono text-xs">±{config.toleranceMs} ms</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="bridge-tol"
                    type="range"
                    min={10}
                    max={50}
                    step={1}
                    value={config.toleranceMs}
                    onChange={(e) => updateConfig({ toleranceMs: Number(e.target.value) })}
                    className="flex-1"
                  />
                  <input
                    type="number"
                    min={10}
                    max={50}
                    step={1}
                    value={config.toleranceMs}
                    onChange={(e) => updateConfig({ toleranceMs: Number(e.target.value) })}
                    className="w-20 border border-neutral-400 px-2 py-1 font-mono text-xs"
                  />
                </div>
              </div>

              {config.mode !== 'breezily' && (
                <div className="space-y-1.5 text-sm">
                  <span className="text-xs font-semibold uppercase text-neutral-500">
                    Bridge-Richtung (Bewegungstasten)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        updateConfig({ strafeSide: 'right' });
                        e.currentTarget.blur();
                      }}
                      className={`border px-2.5 py-1 text-xs ${
                        config.strafeSide === 'right'
                          ? 'border-neutral-800 bg-neutral-800 text-white'
                          : 'border-neutral-400 hover:bg-neutral-100'
                      }`}
                    >
                      {backKeyLabel} + {rightKeyLabel} (Rechts)
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        updateConfig({ strafeSide: 'left' });
                        e.currentTarget.blur();
                      }}
                      className={`border px-2.5 py-1 text-xs ${
                        config.strafeSide === 'left'
                          ? 'border-neutral-800 bg-neutral-800 text-white'
                          : 'border-neutral-400 hover:bg-neutral-100'
                      }`}
                    >
                      {backKeyLabel} + {leftKeyLabel} (Links)
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2 border-t border-neutral-200 pt-3 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.requireMovementHold}
                    onChange={(e) => {
                      updateConfig({ requireMovementHold: e.target.checked });
                      e.currentTarget.blur();
                    }}
                  />
                  <span>Bewegungs-Hold-Zwang ({movementRequiredLabel} gedrückt halten)</span>
                </label>

                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.metronomeEnabled}
                    onChange={(e) => {
                      updateConfig({ metronomeEnabled: e.target.checked });
                      e.currentTarget.blur();
                    }}
                  />
                  <span>Audio-Metronom im Block-Takt aktivieren</span>
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border border-neutral-300 bg-neutral-50 p-4">
            <div className="text-xs text-neutral-700">
              Keybinds: Sneak = <strong className="font-mono">{sneakKeyLabel}</strong> · Use ={' '}
              <strong className="font-mono">{useKeyLabel}</strong> · Bewegung ={' '}
              <strong className="font-mono">{movementRequiredLabel}</strong> · Start ={' '}
              <strong className="font-mono">Leertaste</strong> · Abbruch ={' '}
              <strong className="font-mono">Esc</strong>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                engineRef.current?.start();
              }}
              className="border border-neutral-900 bg-neutral-900 px-5 py-2 text-sm font-medium text-white hover:bg-neutral-800"
            >
              {config.mode === 'calibrate'
                ? 'Kalibrierung starten (Leertaste)'
                : 'Drill starten (Leertaste)'}
            </button>
          </div>
        </div>
      )}

      {/* COUNTDOWN & RUNNING */}
      {(snapshot.phase === 'countdown' || snapshot.phase === 'running') && (
        <div className="space-y-4">
          {/* Live Hold Status */}
          <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="border border-neutral-400 bg-white px-2 py-0.5 font-mono uppercase">
                {snapshot.mode}
              </span>
              {snapshot.mode !== 'calibrate' && (
                <span className="font-mono">
                  Soll: {Math.round(snapshot.blockIntervalMs)} ms/Block (±{snapshot.toleranceMs} ms)
                </span>
              )}
              {snapshot.mode !== 'breezily' && (
                <span
                  className={`border px-2 py-0.5 font-mono ${
                    snapshot.sneakHeld
                      ? 'border-green-700 bg-green-100 text-green-900'
                      : 'border-neutral-300 bg-white text-neutral-600'
                  }`}
                >
                  Sneak ({sneakKeyLabel}): {snapshot.sneakHeld ? 'GEDRÜCKT' : 'LOS'}
                </span>
              )}
              <span
                className={`border px-2 py-0.5 font-mono ${
                  snapshot.movementHeld
                    ? 'border-green-700 bg-green-100 text-green-900'
                    : 'border-red-700 bg-red-100 text-red-900'
                }`}
              >
                Movement ({movementRequiredLabel}): {snapshot.movementHeld ? 'OK' : 'FEHLT'}
              </span>
              {snapshot.mode === 'breezily' && (
                <span className="border border-neutral-300 bg-white px-2 py-0.5 font-mono">
                  Strafe: {snapshot.lastStrafeKey ? snapshot.lastStrafeKey.toUpperCase() : '–'}
                </span>
              )}
            </div>
            <div className="flex gap-2">
              {snapshot.phase === 'running' &&
                snapshot.mode !== 'calibrate' &&
                snapshot.blocksCompleted > 0 && (
                  <button
                    type="button"
                    onClick={() => engineRef.current?.finishEarly()}
                    className="border border-neutral-400 bg-white px-2.5 py-1 hover:bg-neutral-100"
                  >
                    Beenden &amp; Auswerten
                  </button>
                )}
              <button
                type="button"
                onClick={() => engineRef.current?.cancel()}
                className="border border-neutral-400 bg-white px-2.5 py-1 hover:bg-neutral-100"
              >
                Abbrechen (Esc)
              </button>
            </div>
          </div>

          {snapshot.phase === 'countdown' ? (
            <div className="flex min-h-48 flex-col items-center justify-center border border-neutral-400 bg-neutral-50 p-6 text-center">
              <div className="text-xs uppercase tracking-wide text-neutral-500">Bereit machen</div>
              <div className="mt-2 font-mono text-6xl font-bold">{snapshot.countdownValue}</div>
              <p className="mt-3 text-xs text-neutral-600">
                Halte {movementRequiredLabel} bereit. Zyklus:{' '}
                {snapshot.mode === 'breezily'
                  ? `${useKeyLabel} im Takt + ${leftKeyLabel}/${rightKeyLabel} wechseln`
                  : `${sneakKeyLabel} Down → ${useKeyLabel} → ${sneakKeyLabel} Up`}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Live Metrics Strip */}
              <div className="grid gap-3 sm:grid-cols-5">
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Fortschritt</div>
                  <div className="mt-1 font-mono text-lg font-semibold">
                    {snapshot.blocksCompleted}
                    {snapshot.targetBlocks !== null
                      ? ` / ${snapshot.targetBlocks}`
                      : ' (Sudden Death)'}
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Letzte Abweichung</div>
                  <div className="mt-1 font-mono text-lg font-semibold">
                    {snapshot.lastDeltaMs === null
                      ? '–'
                      : snapshot.mode === 'calibrate'
                        ? `${Math.round(snapshot.lastDeltaMs)} ms`
                        : `${snapshot.lastDeltaMs >= 0 ? '+' : ''}${snapshot.lastDeltaMs.toFixed(1)} ms`}
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Letzte Sneak-Dauer</div>
                  <div className="mt-1 font-mono text-lg font-semibold">
                    {snapshot.lastSneakDurationMs === null
                      ? '–'
                      : `${Math.round(snapshot.lastSneakDurationMs)} ms`}
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Trefferquote</div>
                  <div className="mt-1 font-mono text-lg font-semibold">
                    {snapshot.liveAccuracyPercent.toFixed(1)} %
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Streak (Best)</div>
                  <div className="mt-1 font-mono text-lg font-semibold">
                    {snapshot.streak} ({snapshot.bestStreak})
                  </div>
                </div>
              </div>

              {snapshot.mode === 'calibrate' ? (
                <div className="border border-neutral-400 bg-neutral-50 p-5 text-center">
                  <p className="text-sm font-medium">
                    Kalibrierung: Führe {snapshot.calibrationTarget} natürliche Ninja-Zyklen aus
                  </p>
                  <p className="mt-1 text-xs text-neutral-600">
                    Zyklus: <strong>{sneakKeyLabel}</strong> drücken → <strong>{useKeyLabel}</strong>{' '}
                    klicken → <strong>{sneakKeyLabel}</strong> loslassen (ohne Zeitdruck).
                  </p>
                  <div className="mt-3 font-mono text-3xl font-bold">
                    {snapshot.blocksCompleted} / {snapshot.calibrationTarget}
                  </div>
                </div>
              ) : (
                <TimingGaugeSvg
                  toleranceMs={snapshot.toleranceMs}
                  beatPhase={snapshot.beatPhase}
                  recentBlocks={snapshot.recentBlocks}
                />
              )}

              <BlockChainStrip blocks={snapshot.recentBlocks} />
            </div>
          )}
        </div>
      )}

      {/* RESULT SCREEN */}
      {snapshot.phase === 'finished' && summary && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-300 bg-neutral-50 p-4">
            <div>
              <h3 className="text-base font-semibold">
                {summary.mode === 'calibrate'
                  ? 'Kalibrierung abgeschlossen'
                  : `Auswertung (${summary.mode} · ${parseBridgeRunLength(snapshot.runLength).label})`}
              </h3>
              <p className="text-xs text-neutral-600">
                {summary.savedSession
                  ? 'Session automatisch im Dashboard gespeichert.'
                  : summary.mode === 'calibrate'
                    ? 'Kalibrierungsdaten berechnet (nicht als gewertete Session gespeichert).'
                    : 'Keine Blöcke gewertet.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  engineRef.current?.start();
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

          {/* Calibration Results */}
          {summary.calibration && (
            <div className="space-y-3 border border-neutral-400 bg-neutral-50 p-4">
              <h4 className="text-sm font-semibold">Messwerte deiner 10 natürlichen Zyklen</h4>
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="border border-neutral-300 bg-white p-3">
                  <div className="text-xs text-neutral-500">Median-Intervall</div>
                  <div className="mt-1 font-mono text-lg font-semibold">
                    {summary.calibration.medianIntervalMs.toFixed(1)} ms
                  </div>
                </div>
                <div className="border border-neutral-300 bg-white p-3">
                  <div className="text-xs text-neutral-500">Natürliches Tempo</div>
                  <div className="mt-1 font-mono text-lg font-semibold">
                    {summary.calibration.measuredBlocksPerSecond.toFixed(1)} Bl/s
                  </div>
                </div>
                <div className="border border-neutral-300 bg-white p-3">
                  <div className="text-xs text-neutral-500">Median Sneak-Dauer</div>
                  <div className="mt-1 font-mono text-lg font-semibold">
                    {summary.calibration.medianSneakDurationMs === null
                      ? '–'
                      : `${summary.calibration.medianSneakDurationMs.toFixed(1)} ms`}
                  </div>
                </div>
                <div className="border border-neutral-300 bg-white p-3">
                  <div className="text-xs text-neutral-500">Empfohlenes Ziel (+5 %)</div>
                  <div className="mt-1 font-mono text-lg font-semibold">
                    {summary.calibration.recommendedBlocksPerSecond.toFixed(1)} Bl/s · ±
                    {summary.calibration.recommendedToleranceMs} ms
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => engineRef.current?.applyCalibrationTarget()}
                className="border border-neutral-900 bg-neutral-900 px-4 py-2 text-xs font-medium text-white hover:bg-neutral-800"
              >
                Kalibrierung als Ziel übernehmen (5 % schneller / enger)
              </button>
            </div>
          )}

          {/* Standard Run Summary */}
          {summary.mode !== 'calibrate' && (
            <>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Score</div>
                  <div className="mt-1 font-mono text-xl font-semibold">{summary.score}</div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Trefferquote</div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {summary.accuracyPercent.toFixed(1)} %
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Ø Abweichung</div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {summary.avgAbsDeltaMs === null ? '–' : `${summary.avgAbsDeltaMs.toFixed(1)} ms`}
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Ø Sneak-Dauer</div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {summary.avgSneakDurationMs === null
                      ? '–'
                      : `${summary.avgSneakDurationMs.toFixed(1)} ms`}
                  </div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Max. Block-Streak</div>
                  <div className="mt-1 font-mono text-xl font-semibold">{summary.bestStreak}</div>
                </div>
                <div className="border border-neutral-300 p-3">
                  <div className="text-xs uppercase text-neutral-500">Sauber / Knapp / Fehler</div>
                  <div className="mt-1 font-mono text-base font-semibold">
                    {summary.cleanBlocks} / {summary.tightBlocks} / {summary.errorBlocks}
                  </div>
                </div>
              </div>

              <BlockChainStrip blocks={summary.blocks} />

              {/* Error Breakdown Table */}
              <div className="space-y-2 border border-neutral-300 p-4">
                <h4 className="text-sm font-semibold">Fehler-Aufschlüsselung nach Ursache</h4>
                {summary.errorBreakdown.length === 0 ? (
                  <p className="text-xs text-neutral-600">
                    Keine Fehler in diesem Run – perfekter Rhythmus!
                  </p>
                ) : (
                  <table className="w-full border-collapse border border-neutral-300 text-xs">
                    <thead>
                      <tr className="bg-neutral-100 text-left">
                        <th className="border border-neutral-300 px-2.5 py-1.5">Code</th>
                        <th className="border border-neutral-300 px-2.5 py-1.5">Beschreibung</th>
                        <th className="border border-neutral-300 px-2.5 py-1.5">Anzahl</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.errorBreakdown.map((item) => (
                        <tr key={item.reason} className="border-t border-neutral-200">
                          <td className="border border-neutral-300 px-2.5 py-1.5 font-mono font-medium">
                            {item.reason}
                          </td>
                          <td className="border border-neutral-300 px-2.5 py-1.5">{item.label}</td>
                          <td className="border border-neutral-300 px-2.5 py-1.5 font-mono">
                            {item.count}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
