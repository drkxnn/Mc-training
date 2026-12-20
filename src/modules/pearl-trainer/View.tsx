import { playlistConfig } from '../../core/playlists/runtime';
import { ReplaySave } from '../../ui/ReplaySave';
import { useEffect, useRef, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { replayShortcutCode } from '../../core/physics/mc189';
import { computeModuleStats, useAppStore } from '../../core/storage/appStore';
import type { KeybindAction, ModuleViewProps } from '../../core/types';
import { ms } from '../../ui/TrainingViewport';
import { usePearlTrainerConfigStore } from './configStore';
import { pearlResetCode, PearlTrainerEngine } from './engine';
import type {
  FlickTimerSec,
  ObstacleType,
  PearlRunMode,
  PearlThrowOutcome,
  PearlTrainerMode,
  PearlTrainerSnapshot,
  PlatformSize,
  ThrowRecord,
  VoidClutchEntryMode,
  VoidClutchStructure,
} from './types';

const MODES: readonly { value: PearlTrainerMode; label: string; hint: string }[] = [
  {
    value: 'progressive-platforms',
    label: 'Eskalierende Plattformen',
    hint: 'Schrumpfende Zielplattformen (5×5 → 3×3 → 2×2 → 1×1), Distanz 12–55 B, bergauf & bergab.',
  },
  {
    value: 'void-clutch',
    label: 'Void-Clutch',
    hint: 'Knockback von Brücke oder direkter Freifall – umdrehen, Wand/Kante treffen & optional Block-Clutchen.',
  },
  {
    value: 'obstacle-arc',
    label: 'Über-Wand / High-Arc',
    hint: 'Wand oder erhöhte Brücke blockiert direkte Sichtlinie – kontrollierter Bogenwurf unter Zeitdruck.',
  },
];

const FLICK_TIMERS: readonly { value: FlickTimerSec; label: string }[] = [
  { value: 0, label: 'Aus' },
  { value: 1.5, label: '1.5s' },
  { value: 2.5, label: '2.5s' },
  { value: 4, label: '4.0s' },
];

const TARGET_SIZES: readonly PlatformSize[] = [5, 3, 2, 1];
const ROUND_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 5, label: '5 Runden' },
  { value: 10, label: '10 Runden' },
  { value: 15, label: '15 Runden' },
  { value: 0, label: 'Unendlich' },
];

const HOTBAR_ACTIONS: readonly KeybindAction[] = [
  'hotbar1',
  'hotbar2',
  'hotbar3',
  'hotbar4',
  'hotbar5',
  'hotbar6',
  'hotbar7',
  'hotbar8',
  'hotbar9',
];

function formatSec(msValue: number): string {
  return `${(Math.max(0, msValue) / 1000).toFixed(1)}s`;
}

function signedBlocks(value: number) {
  return `${value > 0 ? '+' : ''}${value} B`;
}

function pct(value: number | null | undefined): string {
  return value == null ? '–' : `${value.toFixed(1)} %`;
}

function outcomeLabel(outcome: PearlThrowOutcome): string {
  switch (outcome) {
    case 'CLEAN_LANDING':
      return 'Clean Landing';
    case 'CLUTCH_SUCCESS':
      return 'Block-Clutch';
    case 'SIDE_WALL_HIT':
      return 'Side-Wall-Hit';
    case 'MISS':
      return 'Miss';
  }
}

function outcomeToneClass(outcome: PearlThrowOutcome): string {
  if (outcome === 'CLEAN_LANDING' || outcome === 'CLUTCH_SUCCESS') return 'text-emerald-300';
  if (outcome === 'SIDE_WALL_HIT') return 'text-amber-300';
  return 'text-red-300';
}

function MetricCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="border border-neutral-300 bg-white p-2">
      <div className="text-[11px] uppercase tracking-wide text-neutral-500">{label}</div>
      <div className="font-mono text-lg font-semibold">{value}</div>
      {sub && <div className="text-[11px] text-neutral-500">{sub}</div>}
    </div>
  );
}

function ToggleButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`border px-2.5 py-1 text-xs ${
        active
          ? 'border-neutral-900 bg-neutral-900 text-white'
          : 'border-neutral-400 bg-white hover:bg-neutral-100'
      }`}
    >
      {children}
    </button>
  );
}

function ThrowHistoryGraph({ throws }: { throws: readonly ThrowRecord[] }) {
  if (throws.length === 0) {
    return <p className="text-xs text-neutral-500">Keine Würfe aufgezeichnet.</p>;
  }
  const maxDev = Math.max(
    1,
    ...throws.map((t) => t.missDistanceBlocks),
  );
  const w = 600;
  const h = 110;
  const padX = 16;
  const padY = 12;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;

  const coords = throws.map((t, i) => {
    const x =
      throws.length === 1
        ? padX + innerW / 2
        : padX + (innerW * i) / (throws.length - 1);
    const y = padY + innerH - (innerH * t.missDistanceBlocks) / maxDev;
    const color =
      t.outcome === 'CLEAN_LANDING' || t.outcome === 'CLUTCH_SUCCESS'
        ? '#16a34a'
        : t.outcome === 'SIDE_WALL_HIT'
          ? '#d97706'
          : '#dc2626';
    return { x, y, color, record: t };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');

  return (
    <figure className="space-y-1">
      <figcaption className="text-xs text-neutral-600">
        Verlauf: Wurf-Abweichung je Versuch (0 B = Treffer · Max {maxDev.toFixed(1)} B ·{' '}
        <span className="text-emerald-700">Grün = Clean/Clutch</span> ·{' '}
        <span className="text-amber-700">Gelb = Side-Wall</span> ·{' '}
        <span className="text-red-700">Rot = Miss</span>)
      </figcaption>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full max-w-3xl border border-neutral-300 bg-white"
        role="img"
        aria-label="Verlaufsgraph Wurf-Abweichung"
      >
        <line
          x1={padX}
          y1={h - padY}
          x2={w - padX}
          y2={h - padY}
          stroke="#d4d4d4"
          strokeWidth="1"
        />
        {coords.length >= 2 && (
          <polyline
            points={polyline}
            fill="none"
            stroke="#525252"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {coords.map((c) => (
          <circle
            key={c.record.attemptIndex}
            cx={c.x}
            cy={c.y}
            r="4"
            fill={c.color}
            stroke="#ffffff"
            strokeWidth="1"
          >
            <title>
              #{c.record.attemptIndex}: {c.record.headline} ({c.record.missDistanceBlocks.toFixed(1)} B)
            </title>
          </circle>
        ))}
      </svg>
    </figure>
  );
}

export function PearlTrainerView({ module }: ModuleViewProps) {
  const config = playlistConfig('pearl-trainer', usePearlTrainerConfigStore((s) => s.config));
  const updateConfig = usePearlTrainerConfigStore((s) => s.updateConfig);
  const updateHotbar = usePearlTrainerConfigStore((s) => s.updateHotbar);
  const updateProgressive = usePearlTrainerConfigStore((s) => s.updateProgressive);
  const updateVoidClutch = usePearlTrainerConfigStore((s) => s.updateVoidClutch);
  const updateObstacleArc = usePearlTrainerConfigStore((s) => s.updateObstacleArc);
  const resetConfig = usePearlTrainerConfigStore((s) => s.resetConfig);

  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const keybinds = useAppStore((s) => s.keybinds);
  const sessions = useAppStore((s) => s.sessions);

  const [historyModeFilter, setHistoryModeFilter] = useState<'all' | PearlTrainerMode>('all');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<PearlTrainerEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new PearlTrainerEngine();
  }

  const [snapshot, setSnapshot] = useState<PearlTrainerSnapshot>(() =>
    engineRef.current!.getSnapshot(),
  );

  useEffect(() => {
    const engine = engineRef.current!;
    const unsubscribe = engine.subscribe(setSnapshot);
    engine.bindCanvas(canvasRef.current);
    return () => {
      unsubscribe();
      engine.dispose();
    };
  }, []);

  const engine = engineRef.current;
  const { phase, summary } = snapshot;
  const isActive = phase === 'running' || phase === 'paused';
  const elevationLabel = snapshot.config.mode === 'void-clutch'
    ? `ΔY Brücke − Insel ${signedBlocks(snapshot.config.voidClutch.bridgeHeightOffset)}`
    : `ΔY Ziel − Start ${signedBlocks(snapshot.targetElevationDelta)}`;

  const moduleSessions = sessions.filter((s) => s.moduleId === module.id);
  const filteredSessions = moduleSessions
    .filter((s) => {
      const m = String(s.metrics.custom?.mode ?? '');
      return historyModeFilter === 'all' || m === historyModeFilter;
    })
    .slice(0, 12);
  const moduleStats = computeModuleStats(sessions, module.id);

  const slotKeyLabel = (slot: number) => {
    const action = HOTBAR_ACTIONS[Math.max(0, Math.min(8, slot - 1))];
    return formatInputCode(keybinds[action]);
  };
  const resetKeyLabel = formatInputCode(pearlResetCode(keybinds));
  const replayKeyLabel = formatInputCode(
    replayShortcutCode(keybinds, [pearlResetCode(keybinds), 'KeyV']),
  );
  const moveKeys = [
    keybinds.moveForward,
    keybinds.moveLeft,
    keybinds.moveBack,
    keybinds.moveRight,
  ]
    .map(formatInputCode)
    .join('/');

  const flickPct =
    snapshot.flickTimerRemainingMs !== null && snapshot.flickTimerTotalMs
      ? Math.max(
          0,
          Math.min(100, Math.round((snapshot.flickTimerRemainingMs / snapshot.flickTimerTotalMs) * 100)),
        )
      : 0;

  return (
    <section className="space-y-4">
      <header className="border-b border-neutral-300 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">[07] PEARL TRAINER // 1.8.9 ENDER PEARL &amp; CLUTCH</h2>
          <span className="border border-neutral-400 px-2 py-0.5 text-xs uppercase">
            {module.status}
          </span>
          <span className="border border-neutral-300 px-2 py-0.5 text-xs">v{module.version}</span>
        </div>
        <p className="mt-1 text-sm text-neutral-600">{module.shortDescription}</p>
      </header>

      {/* Setup Panels */}
      {!isActive && (
        <div className="grid gap-3 lg:grid-cols-2">
          {/* Left: Mode & Mode Parameters */}
          <div className="space-y-3 border border-neutral-300 p-3">
            <h3 className="text-sm font-semibold">Trainingsmodus &amp; Szenario</h3>

            <div className="space-y-1">
              <div className="text-xs font-medium text-neutral-600">Modus</div>
              <div className="flex flex-wrap gap-1.5">
                {MODES.map((m) => (
                  <ToggleButton
                    key={m.value}
                    active={config.mode === m.value}
                    onClick={() => updateConfig({ mode: m.value })}
                  >
                    {m.label}
                  </ToggleButton>
                ))}
              </div>
              <p className="text-xs text-neutral-500">
                {MODES.find((m) => m.value === config.mode)?.hint}
              </p>
            </div>

            {config.mode === 'progressive-platforms' && (
              <div className="space-y-2 border-t border-neutral-200 pt-2 text-xs">
                <div className="font-medium text-neutral-600">Progressive Plattformen</div>
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    Start-Level: <span className="font-mono">{config.progressive.startLevel}</span>
                    <input
                      type="range"
                      min={1}
                      max={config.progressive.maxLevels}
                      step={1}
                      value={config.progressive.startLevel}
                      onChange={(e) => updateProgressive({ startLevel: Number(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label>
                    Versuche pro Level:{' '}
                    <span className="font-mono">
                      {config.progressive.livesPerLevel === 0
                        ? 'Unbegrenzt'
                        : config.progressive.livesPerLevel}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={5}
                      step={1}
                      value={config.progressive.livesPerLevel}
                      onChange={(e) => updateProgressive({ livesPerLevel: Number(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.progressive.randomizeLateral}
                    onChange={(e) => updateProgressive({ randomizeLateral: e.target.checked })}
                  />
                  Seitlichen Versatz links/rechts variieren
                </label>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-neutral-600">Run-Ziel:</span>
                  <ToggleButton
                    active={!config.progressive.endless}
                    onClick={() => updateProgressive({ endless: false })}
                  >
                    {config.progressive.maxLevels} Level
                  </ToggleButton>
                  <ToggleButton
                    active={!!config.progressive.endless}
                    onClick={() => updateProgressive({ endless: true })}
                  >
                    Unendlich
                  </ToggleButton>
                </div>
                <p className="text-[11px] text-neutral-500">
                  12 Level: 5×5 → 3×3 → 2×2 → 1×1 · Distanz 14–54 B · bergauf &amp; bergab · jedes
                  Level per 1.8.9-Trajektorie als erreichbar validiert.
                </p>
              </div>
            )}

            {config.mode === 'void-clutch' && (
              <div className="space-y-2 border-t border-neutral-200 pt-2 text-xs">
                <div className="font-medium text-neutral-600">Void-Clutch Setup</div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['knockback-bridge', 'Brücke + Knockback'],
                      ['freefall', 'Direkter Freifall'],
                    ] as const satisfies readonly [VoidClutchEntryMode, string][]
                  ).map(([val, lbl]) => (
                    <ToggleButton
                      key={val}
                      active={config.voidClutch.entryMode === val}
                      onClick={() => updateVoidClutch({ entryMode: val })}
                    >
                      {lbl}
                    </ToggleButton>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['island', 'Insel (5×5 + Steilwand)'],
                      ['bridge', '1-Block-Brücke'],
                    ] as const satisfies readonly [VoidClutchStructure, string][]
                  ).map(([val, lbl]) => (
                    <ToggleButton
                      key={val}
                      active={config.voidClutch.targetStructure === val}
                      onClick={() => updateVoidClutch({ targetStructure: val })}
                    >
                      {lbl}
                    </ToggleButton>
                  ))}
                </div>
                <label className="block">
                  Brückenhöhe relativ zur Insel (ΔY){' '}
                  <span className="font-mono">{signedBlocks(config.voidClutch.bridgeHeightOffset)}</span>
                  <input
                    type="range"
                    min={-10}
                    max={15}
                    step={1}
                    value={config.voidClutch.bridgeHeightOffset}
                    onChange={(e) => updateVoidClutch({ bridgeHeightOffset: Number(e.target.value) })}
                    className="w-full"
                  />
                  <span className="flex justify-between text-[11px] text-neutral-500">
                    <span>−10 B (tiefer)</span><span>0 B (gleich hoch)</span><span>+15 B (höher)</span>
                  </span>
                </label>
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={config.voidClutch.blockClutchEnabled}
                    onChange={(e) => updateVoidClutch({ blockClutchEnabled: e.target.checked })}
                  />
                  Rettung auf selbst gesetzten Blöcken nach Wandtreffer als Block-Clutch werten
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.voidClutch.startFacingAway}
                    onChange={(e) => updateVoidClutch({ startFacingAway: e.target.checked })}
                  />
                  Abgewandt starten (180°-Turn im Fall erzwingen)
                </label>

                {config.voidClutch.entryMode === 'knockback-bridge' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      Horiz. Knockback:{' '}
                      <span className="font-mono">{config.voidClutch.knockbackHorizontal.toFixed(2)}</span>
                      <input
                        type="range"
                        min={0.45}
                        max={1.0}
                        step={0.05}
                        value={config.voidClutch.knockbackHorizontal}
                        onChange={(e) =>
                          updateVoidClutch({ knockbackHorizontal: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </label>
                    <label>
                      Vert. Knockback:{' '}
                      <span className="font-mono">{config.voidClutch.knockbackVertical.toFixed(2)}</span>
                      <input
                        type="range"
                        min={0.2}
                        max={0.5}
                        step={0.02}
                        value={config.voidClutch.knockbackVertical}
                        onChange={(e) =>
                          updateVoidClutch({ knockbackVertical: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </label>
                  </div>
                ) : (
                  <label className="block">
                    Fall-Starttiefe unter der Brückenoberkante{' '}
                    <span className="font-mono">{config.voidClutch.freefallDropOffset} B</span>
                    <input
                      type="range"
                      min={1}
                      max={6}
                      step={1}
                      value={config.voidClutch.freefallDropOffset}
                      onChange={(e) =>
                        updateVoidClutch({ freefallDropOffset: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </label>
                )}

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {ROUND_OPTIONS.map((opt) => (
                    <ToggleButton
                      key={opt.value}
                      active={config.voidClutch.rounds === opt.value}
                      onClick={() => updateVoidClutch({ rounds: opt.value })}
                    >
                      {opt.label}
                    </ToggleButton>
                  ))}
                </div>
              </div>
            )}

            {config.mode === 'obstacle-arc' && (
              <div className="space-y-2 border-t border-neutral-200 pt-2 text-xs">
                <div className="font-medium text-neutral-600">Hindernis &amp; BedWars-Druck</div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['wall', 'Hohe Wand'],
                      ['elevated-bridge', 'Erhöhte Brücke'],
                    ] as const satisfies readonly [ObstacleType, string][]
                  ).map(([val, lbl]) => (
                    <ToggleButton
                      key={val}
                      active={config.obstacleArc.obstacleType === val}
                      onClick={() => updateObstacleArc({ obstacleType: val })}
                    >
                      {lbl}
                    </ToggleButton>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label>
                    {config.obstacleArc.obstacleType === 'wall' ? 'Wand' : 'Hindernisbrücke'} über Start{' '}
                    <span className="font-mono">{config.obstacleArc.wallHeight} B</span>
                    <input
                      type="range"
                      min={4}
                      max={12}
                      step={1}
                      value={config.obstacleArc.wallHeight}
                      onChange={(e) => updateObstacleArc({ wallHeight: Number(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label>
                    Ziel-Distanz: <span className="font-mono">{config.obstacleArc.targetDistance} B</span>
                    <input
                      type="range"
                      min={18}
                      max={42}
                      step={1}
                      value={config.obstacleArc.targetDistance}
                      onChange={(e) => updateObstacleArc({ targetDistance: Number(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label>
                    Ziel relativ zum Start (ΔY){' '}
                    <span className="font-mono">
                      {config.obstacleArc.targetElevation >= 0
                        ? `+${config.obstacleArc.targetElevation}`
                        : config.obstacleArc.targetElevation}{' '}
                      B
                    </span>
                    <input
                      type="range"
                      min={-5}
                      max={5}
                      step={1}
                      value={config.obstacleArc.targetElevation}
                      onChange={(e) => updateObstacleArc({ targetElevation: Number(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <div>
                    <div className="mb-1">Zielgröße</div>
                    <div className="flex flex-wrap gap-1">
                      {TARGET_SIZES.map((sz) => (
                        <ToggleButton
                          key={sz}
                          active={config.obstacleArc.targetSize === sz}
                          onClick={() => updateObstacleArc({ targetSize: sz })}
                        >
                          {sz}×{sz}
                        </ToggleButton>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-neutral-600">Flick-Timer pro Versuch</div>
                  <div className="flex flex-wrap gap-1.5">
                    {FLICK_TIMERS.map((ft) => (
                      <ToggleButton
                        key={ft.value}
                        active={config.obstacleArc.flickTimerSec === ft.value}
                        onClick={() => updateObstacleArc({ flickTimerSec: ft.value })}
                      >
                        {ft.label}
                      </ToggleButton>
                    ))}
                  </div>
                </div>

                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.obstacleArc.requireHotbarSwitch}
                    onChange={(e) => updateObstacleArc({ requireHotbarSwitch: e.target.checked })}
                  />
                  Hotbar-Switch-Zwang (Start auf Schwert → Wechsel auf Pearl, misst Switch-to-Throw)
                </label>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {ROUND_OPTIONS.map((opt) => (
                    <ToggleButton
                      key={opt.value}
                      active={config.obstacleArc.rounds === opt.value}
                      onClick={() => updateObstacleArc({ rounds: opt.value })}
                    >
                      {opt.label}
                    </ToggleButton>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: Run Mode, Arc-Preview, Hotbar & Camera */}
          <div className="space-y-3 border border-neutral-300 p-3">
            <h3 className="text-sm font-semibold">Analyse, Lern-Hilfen &amp; Hotbar</h3>

            <div className="space-y-1">
              <div className="text-xs font-medium text-neutral-600">Wertung &amp; Lernmodus</div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['score', 'Score-Modus (Arc-Vorschau aus)'],
                    ['practice', 'Übungsmodus (Arc-Vorschau erlaubt)'],
                  ] as const satisfies readonly [PearlRunMode, string][]
                ).map(([rm, lbl]) => (
                  <ToggleButton
                    key={rm}
                    active={config.runMode === rm}
                    onClick={() =>
                      updateConfig({
                        runMode: rm,
                        showArcPreview: rm === 'practice' ? true : false,
                      })
                    }
                  >
                    {lbl}
                  </ToggleButton>
                ))}
              </div>
              <p className="text-[11px] text-neutral-500">
                Im Score-Modus ist die Live-Arc-Vorschau automatisch deaktiviert. Übungs-Runs werden
                separat als Practice markiert, damit Highscores sauber bleiben.
              </p>
            </div>

            <div className="space-y-1.5 border-t border-neutral-200 pt-2 text-xs">
              <label
                className={`flex items-center gap-2 ${
                  config.runMode !== 'practice' ? 'text-neutral-400' : ''
                }`}
              >
                <input
                  type="checkbox"
                  disabled={config.runMode !== 'practice'}
                  checked={config.runMode === 'practice' && config.showArcPreview}
                  onChange={(e) => updateConfig({ showArcPreview: e.target.checked })}
                />
                Live Arc-Vorschau (100 % echte 1.8.9-Tick-Trajektorie, im Spiel per V umschaltbar)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={config.showPostThrowTrail}
                  onChange={(e) => updateConfig({ showPostThrowTrail: e.target.checked })}
                />
                Post-Throw-Spur &amp; Einschlagsmarker im 3D-Viewport anzeigen
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={config.disableRandomSpread}
                  onChange={(e) => updateConfig({ disableRandomSpread: e.target.checked })}
                />
                Ohne Zufallsstreuung (deterministische 1.8.9-Flugbahn)
              </label>
            </div>

            <div className="space-y-1.5 border-t border-neutral-200 pt-2 text-xs">
              <div className="font-medium text-neutral-600">
                Hotbar-Slots (nutzt Keybinds aus Einstellungen)
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['swordSlot', 'Schwert', config.hotbar.swordSlot],
                    ['pearlSlot', 'Enderperle', config.hotbar.pearlSlot],
                    ['blocksSlot', 'Blöcke', config.hotbar.blocksSlot],
                  ] as const
                ).map(([field, label, val]) => (
                  <label key={field} className="block">
                    {label} ({slotKeyLabel(val)})
                    <select
                      value={val}
                      onChange={(e) => updateHotbar({ [field]: Number(e.target.value) })}
                      className="mt-0.5 w-full border border-neutral-400 bg-white px-1.5 py-0.5 font-mono"
                    >
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((slot) => (
                        <option key={slot} value={slot}>
                          Slot {slot} [{slotKeyLabel(slot)}]
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-neutral-200 pt-2 text-xs">
              <label>
                Sensitivity: <span className="font-mono">{settings.mcSensitivity} %</span>
                <input
                  type="range"
                  min={0}
                  max={200}
                  step={1}
                  value={settings.mcSensitivity}
                  onChange={(e) => updateSettings({ mcSensitivity: Number(e.target.value) })}
                  className="w-full"
                />
              </label>
              <label>
                FOV: <span className="font-mono">{settings.fov}°</span>
                <input
                  type="range"
                  min={70}
                  max={110}
                  step={1}
                  value={settings.fov}
                  onChange={(e) => updateSettings({ fov: Number(e.target.value) })}
                  className="w-full"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-200 bg-neutral-50 p-2 text-xs text-neutral-700">
              <div>
                Werfen/Platzieren: <span className="font-mono">{formatInputCode(keybinds.useItem)}</span> ·
                Bewegung: <span className="font-mono">{moveKeys}</span> · Reset:{' '}
                <span className="font-mono">{resetKeyLabel}</span> · Pause:{' '}
                <span className="font-mono">Esc</span>
              </div>
              <button
                type="button"
                onClick={resetConfig}
                className="border border-neutral-300 bg-white px-2 py-0.5 text-[11px] hover:bg-neutral-100"
              >
                Reset Config
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3D Viewport */}
      <div
        className="relative w-full overflow-hidden border border-neutral-900 bg-neutral-100"
        style={{ aspectRatio: '16 / 9', maxHeight: '72vh' }}
      >
        <canvas
          ref={canvasRef}
          className={`block h-full w-full ${phase === 'running' ? 'cursor-none' : 'cursor-pointer'}`}
        />

        {/* Crisp Centered Crosshair */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative h-5 w-5">
            <div
              className={`absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 ${
                snapshot.clutchWindowActive
                  ? 'bg-amber-400'
                  : snapshot.switchRequiredPending
                    ? 'bg-red-500'
                    : 'bg-neutral-900'
              }`}
            />
            <div
              className={`absolute top-1/2 left-0 h-0.5 w-full -translate-y-1/2 ${
                snapshot.clutchWindowActive
                  ? 'bg-amber-400'
                  : snapshot.switchRequiredPending
                    ? 'bg-red-500'
                    : 'bg-neutral-900'
              }`}
            />
          </div>
        </div>

        {/* Live HUD */}
        {isActive && !snapshot.replay?.active && (
          <>
            <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 p-2 text-white">
              {/* Top-Left HUD */}
              <div className="min-w-64 space-y-1 bg-black/75 px-2.5 py-1.5 font-mono text-xs">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-bold">
                    {snapshot.config.mode === 'progressive-platforms'
                      ? `Level ${snapshot.level} / ${snapshot.maxLevels}`
                      : snapshot.totalRounds !== null
                        ? `Versuch ${Math.min(snapshot.roundIndex + 1, snapshot.totalRounds)} / ${snapshot.totalRounds}`
                        : `Versuch ${snapshot.roundIndex + 1}`}
                  </span>
                  <span
                    className={`border px-1.5 py-0.5 text-[10px] uppercase ${
                      snapshot.effectiveArcPreview
                        ? 'border-sky-400 text-sky-300'
                        : snapshot.config.runMode === 'practice'
                          ? 'border-neutral-400 text-neutral-300'
                          : 'border-emerald-400 text-emerald-300'
                    }`}
                  >
                    {snapshot.effectiveArcPreview
                      ? 'Übung · Arc AN'
                      : snapshot.config.runMode === 'practice'
                        ? 'Übung · Arc AUS'
                        : 'Score-Run'}
                  </span>
                </div>

                <div>
                  Erfolg {snapshot.cleanLandings + snapshot.blockClutchSaves} / {snapshot.totalAttempts}{' '}
                  ({pct(snapshot.successRatePercent)}) · Streak {snapshot.streak} (Best{' '}
                  {snapshot.bestStreak}) · {formatSec(snapshot.elapsedMs)}
                </div>

                {snapshot.levelLivesRemaining !== null && (
                  <div className="text-[11px] text-amber-300">
                    Verbleibende Versuche im Level: {snapshot.levelLivesRemaining}
                  </div>
                )}

                {snapshot.flickTimerRemainingMs !== null && snapshot.flickTimerTotalMs !== null && (
                  <div className="space-y-0.5 pt-0.5">
                    <div className="flex justify-between text-[10px]">
                      <span>FLICK-TIMER</span>
                      <span className={flickPct < 35 ? 'font-bold text-red-300' : 'text-amber-200'}>
                        {(snapshot.flickTimerRemainingMs / 1000).toFixed(2)}s
                      </span>
                    </div>
                    <div className="h-2 w-full border border-white/40 bg-black/50">
                      <div
                        className={`h-full ${flickPct < 35 ? 'bg-red-500' : 'bg-amber-400'}`}
                        style={{ width: `${flickPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {snapshot.clutchWindowActive && (
                  <div className="border border-amber-400 bg-amber-950/80 px-1.5 py-0.5 text-[11px] font-bold text-amber-200">
                    CLUTCH-FENSTER! [{slotKeyLabel(snapshot.config.hotbar.blocksSlot)}] Blöcke
                    platzieren ({snapshot.blocksPlacedInAttempt} gesetzt)
                  </div>
                )}

                {snapshot.switchRequiredPending && !snapshot.clutchWindowActive && (
                  <div className="border border-red-400 bg-red-950/75 px-1.5 py-0.5 text-[11px] text-red-200">
                    Zum Werfen auf Pearl-Slot [{slotKeyLabel(snapshot.config.hotbar.pearlSlot)}] wechseln
                  </div>
                )}
              </div>

              {/* Top-Right HUD: Target Geometry & Controls */}
              <div className="space-y-0.5 bg-black/75 px-2.5 py-1.5 text-right font-mono text-xs">
                <div>Plattform: {snapshot.platformSizeLabel}</div>
                <div>
                  Distanz {snapshot.targetDistanceBlocks.toFixed(1)} B · {elevationLabel}
                </div>
                <div className="text-[10px] text-neutral-300">
                  {resetKeyLabel} = Reset · Esc = Pause
                  {snapshot.config.runMode === 'practice' ? ' · V = Arc-Vorschau' : ''}
                </div>
              </div>
            </div>

            {/* Last Throw Diagnosis Banner */}
            {snapshot.lastDiagnosis && (
              <div className="pointer-events-none absolute inset-x-0 bottom-14 flex justify-center px-2">
                <div className="max-w-xl border border-white/25 bg-black/80 px-3 py-1.5 text-center font-mono text-xs text-white">
                  <div className={`font-bold ${outcomeToneClass(snapshot.lastDiagnosis.outcome)}`}>
                    Letzter Versuch · {snapshot.lastDiagnosis.headline}
                  </div>
                  <div className="text-[11px] text-neutral-300">
                    {snapshot.lastDiagnosis.telemetryLine}
                    {snapshot.canReplayLastFail &&
                      (snapshot.lastDiagnosis.outcome === 'MISS' ||
                        snapshot.lastDiagnosis.outcome === 'SIDE_WALL_HIT') &&
                      ` · [${replayKeyLabel}] Letzte 3s in 0.25×`}
                  </div>
                </div>
              </div>
            )}

            {/* 3-Slot Active Hotbar */}
            <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
              <div className="flex gap-1 bg-black/80 p-1 font-mono text-xs text-white">
                {(
                  [
                    ['sword', snapshot.config.hotbar.swordSlot, 'Schwert'],
                    ['pearl', snapshot.config.hotbar.pearlSlot, 'Enderperle'],
                    ['blocks', snapshot.config.hotbar.blocksSlot, 'Blöcke'],
                  ] as const
                ).map(([role, slot, label]) => {
                  const selected = snapshot.activeRole === role;
                  const highlightPrompt =
                    (role === 'pearl' && snapshot.switchRequiredPending) ||
                    (role === 'blocks' && snapshot.clutchWindowActive);
                  return (
                    <div
                      key={role}
                      className={`border px-2.5 py-1 ${
                        selected
                          ? 'border-white bg-white font-bold text-neutral-900'
                          : highlightPrompt
                            ? 'border-amber-400 bg-amber-900/70 text-amber-100'
                            : 'border-white/30 text-white/80'
                      }`}
                    >
                      [{slotKeyLabel(slot)}] {label}
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* 0.25x Fail-Replay Overlay */}
        {snapshot.replay?.active && (
          <div className="pointer-events-none absolute inset-x-2 top-2 space-y-1 border border-neutral-800 bg-black/80 p-2 font-mono text-xs text-white">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>
                0.25× FAIL-REPLAY · Tick T{snapshot.replay.currentTick} ({snapshot.replay.frameIndex + 1}/
                {snapshot.replay.totalFrames})
                {snapshot.lastFailReason ? ` · ${snapshot.lastFailReason}` : ''}
              </strong>
              <span>{snapshot.replay.playing ? 'Läuft (0.25×)' : 'Beendet'}</span>
            </div>
            <div className="text-[11px] text-amber-200">
              {snapshot.replay.eventsLine || 'Keine Tick-Events bis hier'}
            </div>
            <div className="pointer-events-auto flex flex-wrap gap-2 pt-1 font-sans">
              <button
                type="button"
                onClick={() => engine.restartFailReplay()}
                className="border border-white bg-white px-2.5 py-0.5 text-neutral-900"
              >
                Erneut 0.25×
              </button>
              <button
                type="button"
                onClick={() => engine.stopFailReplay()}
                className="border border-white px-2.5 py-0.5 text-white hover:bg-white/10"
              >
                Replay schließen (Esc)
              </button>
            </div>
          </div>
        )}

        {/* Idle / Finished Overlay */}
        {(phase === 'idle' || phase === 'finished') && !snapshot.replay?.active && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-end gap-1 pb-3">
            <button
              type="button"
              onClick={() => engine.start()}
              className="pointer-events-auto border border-neutral-900 bg-neutral-900 px-5 py-2 text-sm font-semibold text-white hover:bg-neutral-700"
            >
              {phase === 'finished' ? 'Neuer Run (Pointer Lock)' : 'Start (Pointer Lock)'}
            </button>
            <p className="bg-white/90 px-2 text-xs text-neutral-700">
              {MODES.find((m) => m.value === config.mode)?.label} · Plattform{' '}
              {snapshot.platformSizeLabel} · Distanz {snapshot.targetDistanceBlocks.toFixed(1)} B ·
              {elevationLabel}
            </p>
            {snapshot.pointerLockError && (
              <p className="max-w-md bg-white px-2 text-center text-xs text-red-700">
                {snapshot.pointerLockError}
              </p>
            )}
          </div>
        )}

        {/* Pause Overlay */}
        {phase === 'paused' && !snapshot.replay?.active && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 text-white">
            <div className="text-sm font-semibold uppercase tracking-wide">Pausiert</div>
            <div className="font-mono text-xs">
              {snapshot.config.mode === 'progressive-platforms'
                ? `Level ${snapshot.level}/${snapshot.maxLevels}`
                : `Versuche ${snapshot.totalAttempts}`}{' '}
              · Zeit {formatSec(snapshot.elapsedMs)} · Erfolgsquote {pct(snapshot.successRatePercent)} · Streak {snapshot.streak}
            </div>
            <div className="pointer-events-auto flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => engine.resume()}
                className="border border-white bg-white px-3 py-1 text-xs font-semibold text-neutral-900 hover:bg-neutral-200"
              >
                Weiter
              </button>
              <button
                type="button"
                onClick={() => engine.manualReset()}
                className="border border-white px-3 py-1 text-xs hover:bg-white/10"
              >
                Versuch zurücksetzen
              </button>
              {snapshot.canReplayLastFail && (
                <button
                  type="button"
                  onClick={() => engine.startFailReplay()}
                  className="border border-amber-300 px-3 py-1 text-xs text-amber-200 hover:bg-white/10"
                >
                  Letzte 3s in 0.25× ({replayKeyLabel})
                </button>
              )}
              <button
                type="button"
                onClick={() => engine.finishEarly()}
                className="border border-white px-3 py-1 text-xs hover:bg-white/10"
              >
                Beenden &amp; Auswerten
              </button>
              <button
                type="button"
                onClick={() => engine.cancel()}
                className="border border-white/60 px-3 py-1 text-xs text-white/80 hover:bg-white/10"
              >
                Abbrechen (nicht speichern)
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Result Screen */}
      {phase === 'finished' && summary && (
        <div className="space-y-3 border border-neutral-300 bg-neutral-50 p-3">
          <ReplaySave moduleId="pearl-trainer" recorder={engine.recorder} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              Auswertung · {MODES.find((m) => m.value === summary.mode)?.label} ·{' '}
              {formatSec(summary.durationMs)}
              {summary.runMode === 'practice' || summary.arcPreviewUsed ? ' [Practice-Run]' : ''}
            </h3>
            <span className="font-mono text-sm">
              {summary.runMode === 'practice' || summary.arcPreviewUsed ? (
                <>
                  Übungs-Score <span className="font-bold">{summary.practiceScore}</span>{' '}
                  <span className="text-xs text-neutral-500">(Highscore-neutral)</span>
                </>
              ) : (
                <>
                  Score <span className="font-bold">{summary.score}</span>
                </>
              )}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {summary.mode === 'progressive-platforms' ? (
              <MetricCard
                label="Erreichtes Level"
                value={`${summary.reachedLevel} / ${summary.maxLevels}`}
                sub={`Beste Streak: ${summary.bestStreak}`}
              />
            ) : (
              <MetricCard
                label="Erfolge"
                value={`${summary.successes} / ${summary.totalAttempts}`}
                sub={`Beste Streak: ${summary.bestStreak}`}
              />
            )}
            <MetricCard
              label="Erfolgsquote"
              value={pct(summary.successRatePercent)}
              sub={`${summary.totalAttempts} Versuche gesamt`}
            />
            <MetricCard
              label={
                summary.avgSwitchToThrowMs !== null
                  ? 'Ø Switch-to-Throw'
                  : 'Ø Wurf-Reaktionszeit'
              }
              value={ms(summary.avgSwitchToThrowMs ?? summary.avgReactionMs)}
              sub={
                summary.avgSwitchToThrowMs !== null && summary.avgReactionMs !== null
                  ? `Ø Reaktion: ${ms(summary.avgReactionMs)}`
                  : undefined
              }
            />
            <MetricCard
              label="Ø Abweichung (Fehlwürfe)"
              value={
                summary.avgMissDeviationBlocks === null
                  ? '–'
                  : `${summary.avgMissDeviationBlocks.toFixed(1)} B`
              }
              sub="Distanz zur Zielplattform"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <MetricCard label="Clean Landing" value={String(summary.cleanLandings)} />
            <MetricCard label="Block-Clutch-Saves" value={String(summary.blockClutchSaves)} />
            <MetricCard label="Side-Wall-Hit" value={String(summary.sideWallHits)} />
            <MetricCard label="Miss" value={String(summary.misses)} />
          </div>

          <div className="border border-neutral-300 bg-white p-2">
            <ThrowHistoryGraph throws={summary.throws} />
          </div>

          {summary.throws.length > 0 && (
            <details className="border border-neutral-300 bg-white p-2 text-xs">
              <summary className="cursor-pointer font-medium">
                Wurf-Protokoll ({summary.throws.length} Versuche)
              </summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="text-neutral-500">
                    <tr>
                      <th className="py-1">#</th>
                      <th className="py-1">Ergebnis</th>
                      <th className="py-1">Diagnose</th>
                      <th className="py-1">Telemetrie</th>
                      <th className="py-1">Abw.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.throws.slice(-20).map((t) => (
                      <tr key={t.attemptIndex} className="border-t border-neutral-200">
                        <td className="py-1">{t.attemptIndex}</td>
                        <td className="py-1">{outcomeLabel(t.outcome)}</td>
                        <td className="py-1">{t.headline}</td>
                        <td className="py-1">{t.telemetryLine}</td>
                        <td className="py-1">
                          {t.missDistanceBlocks === 0 ? '0.0 B' : `${t.missDistanceBlocks.toFixed(1)} B`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-neutral-600">
              {summary.savedSession
                ? 'Session über appStore gespeichert.'
                : 'Run ohne Versuche – nicht gespeichert.'}
            </p>
            {snapshot.canReplayLastFail && (
              <button
                type="button"
                onClick={() => engine.startFailReplay()}
                className="border border-neutral-800 bg-white px-2.5 py-1 text-xs hover:bg-neutral-100"
              >
                Letzte 3s in 0.25× ({replayKeyLabel})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Session History */}
      <div className="space-y-2 border border-neutral-300 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
          <h3 className="text-sm font-semibold text-neutral-900">Gespeicherte Pearl-Sessions</h3>
          <span>
            Gesamt: {moduleStats.sessionsCount} · Highscore: {moduleStats.highScore ?? '–'} · Ø
            Erfolg: {moduleStats.avgAccuracyPercent ?? '–'} %
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1">
            Modus:
            <select
              value={historyModeFilter}
              onChange={(e) => setHistoryModeFilter(e.target.value as typeof historyModeFilter)}
              className="border border-neutral-400 px-1.5 py-0.5"
            >
              <option value="all">Alle</option>
              <option value="progressive-platforms">Eskalierende Plattformen</option>
              <option value="void-clutch">Void-Clutch</option>
              <option value="obstacle-arc">Über-Wand / High-Arc</option>
            </select>
          </label>
        </div>

        {filteredSessions.length === 0 ? (
          <p className="text-xs text-neutral-500">Noch keine passenden Sessions gespeichert.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-neutral-500">
                <tr>
                  <th className="py-1 font-medium">Datum</th>
                  <th className="py-1 font-medium">Modus</th>
                  <th className="py-1 font-medium">Erfolg</th>
                  <th className="py-1 font-medium">Clean / Wall / Clutch / Miss</th>
                  <th className="py-1 font-medium">Ø Zeit</th>
                  <th className="py-1 font-medium">Ø Abw.</th>
                  <th className="py-1 font-medium">Score</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {filteredSessions.map((s) => {
                  const c = s.metrics.custom ?? {};
                  const isPractice = c.practiceRun === 'yes';
                  return (
                    <tr key={s.id} className="border-t border-neutral-200">
                      <td className="py-1">{new Date(s.endedAt).toLocaleString()}</td>
                      <td className="py-1">
                        {String(c.mode ?? '–')}
                        {isPractice ? ' [Practice]' : ''}
                      </td>
                      <td className="py-1">
                        {s.metrics.hits}/{s.metrics.totalAttempts} (
                        {s.metrics.accuracyPercent.toFixed(1)} %)
                      </td>
                      <td className="py-1">
                        {Number(c.cleanLandings ?? 0)} / {Number(c.sideWallHits ?? 0)} /{' '}
                        {Number(c.blockClutchSaves ?? 0)} / {Number(c.misses ?? 0)}
                      </td>
                      <td className="py-1">{ms(s.metrics.avgDeltaMs)}</td>
                      <td className="py-1">
                        {typeof c.avgMissDeviationBlocks === 'number'
                          ? `${c.avgMissDeviationBlocks.toFixed(1)} B`
                          : '–'}
                      </td>
                      <td className="py-1 font-semibold">
                        {isPractice ? `${c.practiceScore ?? 0}*` : s.score}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
