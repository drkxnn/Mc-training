import { playlistConfig } from '../../core/playlists/runtime';
import { ReplaySave } from '../../ui/ReplaySave';
import { useEffect, useRef, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { BOW, TICK_MS } from '../../core/physics/mc189';
import { computeModuleStats, useAppStore } from '../../core/storage/appStore';
import type { ModuleViewProps } from '../../core/types';
import { ms, TimingGraph } from '../../ui/TrainingViewport';
import { useProjectileAimConfigStore } from './configStore';
import { ProjectileAimEngine } from './engine';
import type {
  ActiveWeapon,
  BowDrawRule,
  BridgeOrientation,
  FireballPresetId,
  GridTargetCount,
  GridVariant,
  ProjectileAimSnapshot,
  ProjectileMode,
  ProjectileWeapon,
  RunDurationSec,
  RunTargetGoal,
  RunnerPattern,
} from './types';

const MODES: readonly { value: ProjectileMode; label: string; hint: string }[] = [
  {
    value: 'grid-targets',
    label: 'Grid-Targets',
    hint: 'KovaaK-Stil: 3D-Zielboxen mit echter 1.8.9-Projektil-Flugbahn & Swept-Segment-Hitcheck.',
  },
  {
    value: 'bridge-runner',
    label: 'Bridge-Runner',
    hint: '1-Block-BedWars-Brücke mit 1.8.9-Dummy, Knockback & echter Void-Knock-off-Wertung.',
  },
  {
    value: 'fireball-deflect',
    label: 'Fireball-Deflect',
    hint: 'Gegenüberstehender Dummy feuert Feuerbälle – per Linksklick exakt zurückschlagen.',
  },
];

const WEAPONS: readonly { value: ProjectileWeapon; label: string }[] = [
  { value: 'bow', label: 'Bogen' },
  { value: 'snowball', label: 'Schneeball' },
  { value: 'fireball', label: 'Feuerball' },
  { value: 'mix', label: 'Mix (Hotbar)' },
];

const WEAPON_LABELS: Record<ActiveWeapon, string> = {
  bow: 'Bogen',
  snowball: 'Schneeball',
  fireball: 'Feuerball',
};

const BOW_RULES: readonly { value: BowDrawRule; label: string }[] = [
  { value: 'full', label: 'Voll (20T / Crit)' },
  { value: 'half', label: 'Halb (10T)' },
  { value: 'free', label: 'Frei (≥ 3T)' },
];

const FIREBALL_PRESET_OPTIONS: readonly { value: Exclude<FireballPresetId, 'custom'>; label: string }[] = [
  { value: 'bedwars', label: 'BedWars Standard' },
  { value: 'bedwars-high-kb', label: 'BedWars High-KB' },
  { value: 'vanilla-throwable', label: 'Vanilla (werfbar)' },
];

const ORIENTATIONS: readonly { value: BridgeOrientation; label: string }[] = [
  { value: 'lateral', label: 'Lateral (quer)' },
  { value: 'straight', label: 'Gerade (auf dich zu/weg)' },
  { value: 'diagonal', label: 'Diagonal (1-Block)' },
  { value: 'sloped', label: 'Ansteigend (Stufen)' },
];

const PATTERNS: readonly { value: RunnerPattern; label: string }[] = [
  { value: 'walk', label: 'Walk' },
  { value: 'sprint', label: 'Sprint' },
  { value: 'sprint-jump', label: 'Sprint-Jump' },
  { value: 'ninja-rhythm', label: 'Ninja-Rhythm' },
];

const DURATIONS: readonly RunDurationSec[] = [30, 60];
const TARGET_GOALS: readonly RunTargetGoal[] = [15, 30];
const GRID_COUNTS: readonly GridTargetCount[] = [3, 4];

function formatSec(msValue: number): string {
  return `${(Math.max(0, msValue) / 1000).toFixed(1)}s`;
}

function pct(value: number | null | undefined): string {
  return value == null ? '–' : `${value.toFixed(1)} %`;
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

export function ProjectileAimView({ module }: ModuleViewProps) {
  const config = playlistConfig('projectile-aim', useProjectileAimConfigStore((s) => s.config));
  const updateConfig = useProjectileAimConfigStore((s) => s.updateConfig);
  const selectFireballPreset = useProjectileAimConfigStore((s) => s.selectFireballPreset);
  const updateFireballProfile = useProjectileAimConfigStore((s) => s.updateFireballProfile);
  const resetConfig = useProjectileAimConfigStore((s) => s.resetConfig);

  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const keybinds = useAppStore((s) => s.keybinds);
  const sessions = useAppStore((s) => s.sessions);

  const [historyModeFilter, setHistoryModeFilter] = useState<'all' | ProjectileMode>('all');
  const [historyWeaponFilter, setHistoryWeaponFilter] = useState<'all' | ProjectileWeapon | 'deflect'>('all');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ProjectileAimEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new ProjectileAimEngine();
  }

  const [snapshot, setSnapshot] = useState<ProjectileAimSnapshot>(() =>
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

  const moduleSessions = sessions.filter((s) => s.moduleId === module.id);
  const filteredSessions = moduleSessions
    .filter((s) => {
      const m = String(s.metrics.custom?.mode ?? '');
      const w = String(s.metrics.custom?.weapon ?? '');
      if (historyModeFilter !== 'all' && m !== historyModeFilter) return false;
      if (historyWeaponFilter !== 'all' && w !== historyWeaponFilter) return false;
      return true;
    })
    .slice(0, 12);
  const moduleStats = computeModuleStats(sessions, module.id);

  const moveKeys = [
    keybinds.moveForward,
    keybinds.moveLeft,
    keybinds.moveBack,
    keybinds.moveRight,
  ]
    .map(formatInputCode)
    .join('/');

  const showBowOptions = config.mode !== 'fireball-deflect' && (config.weapon === 'bow' || config.weapon === 'mix');
  const showFireballOptions =
    config.mode === 'fireball-deflect' || config.weapon === 'fireball' || config.weapon === 'mix';

  const bowChargePct = Math.min(100, Math.round((snapshot.bowChargeTicks / BOW.fullChargeTicks) * 100));
  const bowMinPct = Math.min(100, Math.round((snapshot.bowMinChargeTicks / BOW.fullChargeTicks) * 100));
  const fbCooldownPct =
    snapshot.fireballCooldownMaxTicks > 0
      ? Math.min(100, Math.round((snapshot.fireballCooldownTicks / snapshot.fireballCooldownMaxTicks) * 100))
      : 0;

  return (
    <section className="space-y-4">
      <header className="border-b border-neutral-300 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">[06] PROJECTILE AIM // BOW · SNOWBALL · FIREBALL</h2>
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
          {/* Left: Mode, Weapon & BedWars Rules */}
          <div className="space-y-3 border border-neutral-300 p-3">
            <h3 className="text-sm font-semibold">Modus &amp; BedWars-Waffe</h3>

            <div className="space-y-1">
              <div className="text-xs font-medium text-neutral-600">Trainingsmodus</div>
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

            {config.mode !== 'fireball-deflect' ? (
              <div className="space-y-1">
                <div className="text-xs font-medium text-neutral-600">Waffe</div>
                <div className="flex flex-wrap gap-1.5">
                  {WEAPONS.map((w) => (
                    <ToggleButton
                      key={w.value}
                      active={config.weapon === w.value}
                      onClick={() => updateConfig({ weapon: w.value })}
                    >
                      {w.label}
                    </ToggleButton>
                  ))}
                </div>
                {config.weapon === 'mix' && (
                  <p className="font-mono text-[11px] text-neutral-500">
                    Hotbar-Wechsel: [{formatInputCode(keybinds.hotbar1)}] Bogen · [
                    {formatInputCode(keybinds.hotbar2)}] Schneeball · [
                    {formatInputCode(keybinds.hotbar3)}] Feuerball · Mausrad
                  </p>
                )}
              </div>
            ) : (
              <p className="border border-neutral-200 bg-neutral-50 px-2 py-1 text-xs text-neutral-700">
                Deflect-Steuerung: Linksklick (<span className="font-mono">{formatInputCode(keybinds.attack)}</span>)
                auf den anfliegenden Feuerball innerhalb der 1.8.9-Reach (3,0 B + 1,0 B Margin).
              </p>
            )}

            {showBowOptions && (
              <div className="space-y-1">
                <div className="text-xs font-medium text-neutral-600">Bogen-Draw-Zwang</div>
                <div className="flex flex-wrap gap-1.5">
                  {BOW_RULES.map((r) => (
                    <ToggleButton
                      key={r.value}
                      active={config.bowDrawRule === r.value}
                      onClick={() => updateConfig({ bowDrawRule: r.value })}
                    >
                      {r.label}
                    </ToggleButton>
                  ))}
                </div>
              </div>
            )}

            {showFireballOptions && (
              <div className="space-y-2 border-t border-neutral-200 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-neutral-600">
                    Fireball-Profil ({config.fireballPreset})
                  </span>
                  {config.mode !== 'fireball-deflect' && (
                    <label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={config.fireballCooldownEnabled}
                        onChange={(e) =>
                          updateConfig({ fireballCooldownEnabled: e.target.checked })
                        }
                      />
                      Feuerball-Cooldown ({config.fireballProfile.cooldownTicks}T /{' '}
                      {config.fireballProfile.cooldownTicks * TICK_MS} ms)
                    </label>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {FIREBALL_PRESET_OPTIONS.map((p) => (
                    <ToggleButton
                      key={p.value}
                      active={config.fireballPreset === p.value}
                      onClick={() => selectFireballPreset(p.value)}
                    >
                      {p.label}
                    </ToggleButton>
                  ))}
                </div>
                <details className="text-xs">
                  <summary className="cursor-pointer text-neutral-600">
                    Fireball-Parameter anpassen (Speed {config.fireballProfile.launchSpeed} · Radius{' '}
                    {config.fireballProfile.blastRadius} · KB {config.fireballProfile.horizontalForce}/
                    {config.fireballProfile.verticalForce})
                  </summary>
                  <div className="mt-2 grid grid-cols-2 gap-2 border border-neutral-200 bg-neutral-50 p-2">
                    <label className="block">
                      Launch-Speed ({config.fireballProfile.launchSpeed.toFixed(2)})
                      <input
                        type="range"
                        min={0.2}
                        max={2.0}
                        step={0.05}
                        value={config.fireballProfile.launchSpeed}
                        onChange={(e) =>
                          updateFireballProfile({ launchSpeed: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </label>
                    <label className="block">
                      Cooldown ({config.fireballProfile.cooldownTicks} Ticks)
                      <input
                        type="range"
                        min={0}
                        max={40}
                        step={1}
                        value={config.fireballProfile.cooldownTicks}
                        onChange={(e) =>
                          updateFireballProfile({ cooldownTicks: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </label>
                    <label className="block">
                      Blast-Radius ({config.fireballProfile.blastRadius.toFixed(1)} B)
                      <input
                        type="range"
                        min={1.5}
                        max={7}
                        step={0.5}
                        value={config.fireballProfile.blastRadius}
                        onChange={(e) =>
                          updateFireballProfile({ blastRadius: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </label>
                    <label className="block">
                      Horiz. KB ({config.fireballProfile.horizontalForce.toFixed(2)})
                      <input
                        type="range"
                        min={0.5}
                        max={3.5}
                        step={0.1}
                        value={config.fireballProfile.horizontalForce}
                        onChange={(e) =>
                          updateFireballProfile({ horizontalForce: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </label>
                    <label className="block">
                      Vert. KB ({config.fireballProfile.verticalForce.toFixed(2)})
                      <input
                        type="range"
                        min={0.5}
                        max={2.5}
                        step={0.1}
                        value={config.fireballProfile.verticalForce}
                        onChange={(e) =>
                          updateFireballProfile({ verticalForce: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 self-end pb-1">
                      <input
                        type="checkbox"
                        checked={config.fireballProfile.breakPlacedBlocks}
                        onChange={(e) =>
                          updateFireballProfile({ breakPlacedBlocks: e.target.checked })
                        }
                      />
                      Brückenblöcke zerstören
                    </label>
                  </div>
                </details>
              </div>
            )}

            {/* Mode-Specific Controls */}
            {config.mode === 'grid-targets' && (
              <div className="space-y-2 border-t border-neutral-200 pt-2">
                <div className="text-xs font-medium text-neutral-600">Grid-Targets Zone</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['single-flick', 'gridshot'] as const satisfies readonly GridVariant[]).map(
                    (variant) => (
                      <ToggleButton
                        key={variant}
                        active={config.gridVariant === variant}
                        onClick={() => updateConfig({ gridVariant: variant })}
                      >
                        {variant === 'single-flick' ? 'Single-Flick (1 Ziel)' : 'Gridshot (3–4 Ziele)'}
                      </ToggleButton>
                    ),
                  )}
                  {config.gridVariant === 'gridshot' &&
                    GRID_COUNTS.map((cnt) => (
                      <ToggleButton
                        key={cnt}
                        active={config.gridTargetCount === cnt}
                        onClick={() => updateConfig({ gridTargetCount: cnt })}
                      >
                        {cnt} Ziele
                      </ToggleButton>
                    ))}
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label>
                    Zielgröße: <span className="font-mono">{config.targetSize.toFixed(1)} B</span>
                    <input
                      type="range"
                      min={0.5}
                      max={1.5}
                      step={0.1}
                      value={config.targetSize}
                      onChange={(e) => updateConfig({ targetSize: Number(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label>
                    Zonen-Breite: <span className="font-mono">{config.zoneWidth} B</span>
                    <input
                      type="range"
                      min={6}
                      max={24}
                      step={1}
                      value={config.zoneWidth}
                      onChange={(e) => updateConfig({ zoneWidth: Number(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label>
                    Zonen-Höhe: <span className="font-mono">{config.zoneHeight} B</span>
                    <input
                      type="range"
                      min={3}
                      max={12}
                      step={1}
                      value={config.zoneHeight}
                      onChange={(e) => updateConfig({ zoneHeight: Number(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label>
                    Zonen-Tiefe: <span className="font-mono">{config.zoneDepth} B</span>
                    <input
                      type="range"
                      min={0}
                      max={12}
                      step={1}
                      value={config.zoneDepth}
                      onChange={(e) => updateConfig({ zoneDepth: Number(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                </div>
              </div>
            )}

            {config.mode === 'bridge-runner' && (
              <div className="space-y-2 border-t border-neutral-200 pt-2">
                <div className="text-xs font-medium text-neutral-600">Brücke &amp; Runner-Verhalten</div>
                <div className="flex flex-wrap gap-1.5">
                  {ORIENTATIONS.map((o) => (
                    <ToggleButton
                      key={o.value}
                      active={config.bridgeOrientation === o.value}
                      onClick={() => updateConfig({ bridgeOrientation: o.value })}
                    >
                      {o.label}
                    </ToggleButton>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PATTERNS.map((p) => (
                    <ToggleButton
                      key={p.value}
                      active={config.runnerPattern === p.value}
                      onClick={() => updateConfig({ runnerPattern: p.value })}
                    >
                      {p.label}
                    </ToggleButton>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={config.runnerBaiting}
                    onChange={(e) => updateConfig({ runnerBaiting: e.target.checked })}
                  />
                  Baiting aktivieren (gelegentliche kurze Stopps / Richtungswechsel)
                </label>
              </div>
            )}

            {config.mode === 'fireball-deflect' && (
              <div className="space-y-2 border-t border-neutral-200 pt-2 text-xs">
                <label className="block">
                  Schuss-Intervall: <span className="font-mono">{config.deflectIntervalMs} ms</span>
                  <input
                    type="range"
                    min={1200}
                    max={3500}
                    step={100}
                    value={config.deflectIntervalMs}
                    onChange={(e) => updateConfig({ deflectIntervalMs: Number(e.target.value) })}
                    className="w-full"
                  />
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.deflectVariableInterval}
                    onChange={(e) =>
                      updateConfig({ deflectVariableInterval: e.target.checked })
                    }
                  />
                  Variables Intervall (±25 % Jitter)
                </label>
              </div>
            )}
          </div>

          {/* Right: Distance, Elevation, Run Control, Camera */}
          <div className="space-y-3 border border-neutral-300 p-3">
            <h3 className="text-sm font-semibold">Distanz, Höhenversatz &amp; Run-Steuerung</h3>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label>
                Min.-Distanz: <span className="font-mono">{config.minDistance} B</span>
                <input
                  type="range"
                  min={8}
                  max={45}
                  step={1}
                  value={config.minDistance}
                  onChange={(e) => {
                    const nextMin = Number(e.target.value);
                    updateConfig({
                      minDistance: nextMin,
                      maxDistance: Math.max(nextMin, config.maxDistance),
                    });
                  }}
                  className="w-full"
                />
              </label>
              <label>
                Max.-Distanz: <span className="font-mono">{config.maxDistance} B</span>
                <input
                  type="range"
                  min={8}
                  max={45}
                  step={1}
                  value={config.maxDistance}
                  onChange={(e) => {
                    const nextMax = Number(e.target.value);
                    updateConfig({
                      minDistance: Math.min(config.minDistance, nextMax),
                      maxDistance: nextMax,
                    });
                  }}
                  className="w-full"
                />
              </label>
            </div>

            <label className="block text-xs">
              Höhenversatz:{' '}
              <span className="font-mono">
                {config.elevationOffset > 0 ? `+${config.elevationOffset}` : config.elevationOffset} B
              </span>{' '}
              <span className="text-neutral-500">
                ({config.elevationOffset < 0 ? 'Highground' : config.elevationOffset > 0 ? 'Lowground' : 'Ebene'})
              </span>
              <input
                type="range"
                min={-10}
                max={15}
                step={1}
                value={config.elevationOffset}
                onChange={(e) => updateConfig({ elevationOffset: Number(e.target.value) })}
                className="w-full"
              />
            </label>

            <div className="space-y-1.5 border-t border-neutral-200 pt-2">
              <div className="text-xs font-medium text-neutral-600">Run-Ziel</div>
              <div className="flex flex-wrap gap-1.5">
                {DURATIONS.map((d) => (
                  <ToggleButton
                    key={`dur-${d}`}
                    active={config.goalType === 'duration' && config.durationSec === d}
                    onClick={() => updateConfig({ goalType: 'duration', durationSec: d })}
                  >
                    {d}s Zeit
                  </ToggleButton>
                ))}
                {TARGET_GOALS.map((g) => (
                  <ToggleButton
                    key={`goal-${g}`}
                    active={config.goalType === 'targets' && config.targetGoal === g}
                    onClick={() => updateConfig({ goalType: 'targets', targetGoal: g })}
                  >
                    {g} {config.mode === 'bridge-runner' ? 'Kills' : config.mode === 'fireball-deflect' ? 'Deflects' : 'Treffer'}
                  </ToggleButton>
                ))}
                <ToggleButton
                  active={config.goalType === 'endless'}
                  onClick={() => updateConfig({ goalType: 'endless' })}
                >
                  Unendlich
                </ToggleButton>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={config.allowMovement}
                  onChange={(e) => updateConfig({ allowMovement: e.target.checked })}
                />
                Eigene Bewegung (Strafe-Shooting)
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={config.showProjectileTrails}
                  onChange={(e) => updateConfig({ showProjectileTrails: e.target.checked })}
                />
                Projektil-Trails (3D)
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={config.showHitboxes}
                  onChange={(e) => updateConfig({ showHitboxes: e.target.checked })}
                />
                Dummy-Hitboxen
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={config.disableRandomSpread}
                  onChange={(e) => updateConfig({ disableRandomSpread: e.target.checked })}
                />
                Ohne Zufallsstreuung
              </label>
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
                Schießen: <span className="font-mono">{formatInputCode(keybinds.useItem)}</span> ·
                Deflect: <span className="font-mono">{formatInputCode(keybinds.attack)}</span> ·
                Bewegung: <span className="font-mono">{moveKeys}</span> · Reset:{' '}
                <span className="font-mono">R</span> · Pause: <span className="font-mono">Esc</span>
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
                snapshot.bowCriticalReady
                  ? 'bg-emerald-500'
                  : snapshot.incomingActive
                    ? 'bg-amber-500'
                    : 'bg-neutral-900'
              }`}
            />
            <div
              className={`absolute top-1/2 left-0 h-0.5 w-full -translate-y-1/2 ${
                snapshot.bowCriticalReady
                  ? 'bg-emerald-500'
                  : snapshot.incomingActive
                    ? 'bg-amber-500'
                    : 'bg-neutral-900'
              }`}
            />
          </div>
        </div>

        {/* Live HUD */}
        {isActive && (
          <>
            <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 p-2 text-white">
              {/* Left HUD: Timer, Weapon, Charge/Cooldown, Stats */}
              <div className="min-w-60 space-y-1 bg-black/70 px-2.5 py-1.5 font-mono text-xs">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-base font-bold">
                    {snapshot.remainingMs !== null
                      ? formatSec(snapshot.remainingMs)
                      : snapshot.progressGoal !== null
                        ? `${snapshot.progressCount} / ${snapshot.progressGoal}`
                        : `${formatSec(snapshot.elapsedMs)} · ${snapshot.progressCount}`}
                  </span>
                  <span className="text-[11px] uppercase text-neutral-300">
                    {snapshot.config.mode === 'fireball-deflect'
                      ? 'DEFLECT (LMB)'
                      : WEAPON_LABELS[snapshot.activeWeapon]}
                  </span>
                </div>

                {/* Bow charge bar */}
                {snapshot.config.mode !== 'fireball-deflect' && snapshot.activeWeapon === 'bow' && (
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[10px]">
                      <span>
                        Bogen-Ladung {snapshot.bowDrawing ? `${snapshot.bowChargeTicks}T` : 'bereit'}
                      </span>
                      <span className={snapshot.bowCriticalReady ? 'font-bold text-emerald-300' : 'text-neutral-300'}>
                        {snapshot.bowCriticalReady
                          ? 'CRIT (100%)'
                          : `${Math.round(snapshot.bowChargeNormalized * 100)} %`}
                      </span>
                    </div>
                    <div className="relative h-2 w-full border border-white/50 bg-black/50">
                      <div
                        className={`h-full ${
                          snapshot.bowCriticalReady
                            ? 'bg-emerald-400'
                            : snapshot.bowChargeTicks >= snapshot.bowMinChargeTicks
                              ? 'bg-amber-400'
                              : 'bg-neutral-400'
                        }`}
                        style={{ width: `${bowChargePct}%` }}
                      />
                      <div
                        className="absolute inset-y-0 w-0.5 bg-white"
                        style={{ left: `${bowMinPct}%` }}
                        title="Mindestladung"
                      />
                    </div>
                  </div>
                )}

                {/* Fireball cooldown bar */}
                {snapshot.config.mode !== 'fireball-deflect' && snapshot.activeWeapon === 'fireball' && (
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[10px]">
                      <span>Feuerball-CD</span>
                      <span
                        className={
                          snapshot.fireballCooldownTicks === 0 ? 'text-emerald-300' : 'text-amber-300'
                        }
                      >
                        {snapshot.fireballCooldownTicks === 0
                          ? 'BEREIT'
                          : `${snapshot.fireballCooldownTicks * TICK_MS} ms`}
                      </span>
                    </div>
                    <div className="h-2 w-full border border-white/50 bg-black/50">
                      <div
                        className={`h-full ${
                          snapshot.fireballCooldownTicks === 0 ? 'bg-emerald-400' : 'bg-amber-400'
                        }`}
                        style={{
                          width: `${snapshot.fireballCooldownTicks === 0 ? 100 : 100 - fbCooldownPct}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                <div>
                  {snapshot.config.mode === 'bridge-runner'
                    ? `Kills ${snapshot.kills} (Hits ${snapshot.hits})`
                    : snapshot.config.mode === 'fireball-deflect'
                      ? `Deflects ${snapshot.deflectedCount} · Miss ${snapshot.deflectMissedCount}`
                      : `Treffer ${snapshot.hits} / ${snapshot.shotsFired}`}{' '}
                  · Acc {pct(snapshot.accuracyPercent)}
                </div>
                <div>
                  Ø Zeit {ms(snapshot.avgTimeToHitMs)} · Streak {snapshot.streak} (Best{' '}
                  {snapshot.bestStreak})
                </div>

                {snapshot.config.mode === 'bridge-runner' && (
                  <div className="text-[11px] text-amber-200">
                    Void-Kills {snapshot.voidKills} (Direkt {snapshot.directKills} / Splash{' '}
                    {snapshot.splashKills})
                  </div>
                )}

                {snapshot.config.mode === 'fireball-deflect' && (
                  <div className="text-[11px] text-amber-200">
                    Return-Acc {pct(snapshot.avgReturnAccuracyPercent)} · Return-Hits{' '}
                    {snapshot.returnHits}
                    {snapshot.incomingActive ? ' · ANFLUG!' : ''}
                  </div>
                )}

                {snapshot.underchargeNotice && (
                  <div className="text-[11px] font-bold text-red-300">
                    {snapshot.underchargeNotice}
                  </div>
                )}
                {snapshot.lastFeedback && !snapshot.underchargeNotice && (
                  <div className="text-[11px] text-emerald-300">{snapshot.lastFeedback}</div>
                )}
              </div>

              {/* Right HUD: Distance & Elevation */}
              <div className="space-y-0.5 bg-black/70 px-2.5 py-1.5 text-right font-mono text-xs">
                <div>Distanz {snapshot.targetDistanceBlocks.toFixed(1)} B</div>
                <div>
                  Höhenversatz{' '}
                  {snapshot.targetElevationDelta >= 0
                    ? `+${snapshot.targetElevationDelta.toFixed(1)}`
                    : snapshot.targetElevationDelta.toFixed(1)}{' '}
                  B
                </div>
                <div className="text-[10px] text-neutral-300">R = Reset · Esc = Pause</div>
              </div>
            </div>

            {/* Mix-mode 3-slot Hotbar */}
            {snapshot.config.weapon === 'mix' && snapshot.config.mode !== 'fireball-deflect' && (
              <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
                <div className="flex gap-1 bg-black/75 p-1 font-mono text-xs text-white">
                  {(
                    [
                      ['bow', keybinds.hotbar1, 'Bogen'],
                      ['snowball', keybinds.hotbar2, 'Schnee'],
                      ['fireball', keybinds.hotbar3, 'Fireball'],
                    ] as const
                  ).map(([slotWeapon, code, label]) => (
                    <div
                      key={slotWeapon}
                      className={`border px-2.5 py-1 ${
                        snapshot.activeWeapon === slotWeapon
                          ? 'border-white bg-white font-bold text-neutral-900'
                          : 'border-white/30 text-white/80'
                      }`}
                    >
                      [{formatInputCode(code)}] {label}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* Idle / Finished Overlay */}
        {(phase === 'idle' || phase === 'finished') && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-end gap-1 pb-3">
            <button
              type="button"
              onClick={() => engine.start()}
              className="pointer-events-auto border border-neutral-900 bg-neutral-900 px-5 py-2 text-sm font-semibold text-white hover:bg-neutral-700"
            >
              {phase === 'finished' ? 'Neuer Run (Pointer Lock)' : 'Start (Pointer Lock)'}
            </button>
            <p className="bg-white/90 px-2 text-xs text-neutral-700">
              {MODES.find((m) => m.value === config.mode)?.label} ·{' '}
              {config.mode === 'fireball-deflect'
                ? 'LMB Deflect'
                : WEAPONS.find((w) => w.value === config.weapon)?.label}{' '}
              · {config.minDistance}–{config.maxDistance} B · ΔY{' '}
              {config.elevationOffset >= 0 ? `+${config.elevationOffset}` : config.elevationOffset} B
            </p>
            {snapshot.pointerLockError && (
              <p className="max-w-md bg-white px-2 text-center text-xs text-red-700">
                {snapshot.pointerLockError}
              </p>
            )}
          </div>
        )}

        {/* Pause Overlay */}
        {phase === 'paused' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 text-white">
            <div className="text-sm font-semibold uppercase tracking-wide">Pausiert</div>
            <div className="font-mono text-xs">
              {snapshot.remainingMs !== null
                ? `Restzeit ${formatSec(snapshot.remainingMs)}`
                : snapshot.progressGoal !== null
                  ? `Fortschritt ${snapshot.progressCount} / ${snapshot.progressGoal}`
                  : `Zeit ${formatSec(snapshot.elapsedMs)} · Fortschritt ${snapshot.progressCount}`}{' '}
              · Treffer {snapshot.hits} · Acc {pct(snapshot.accuracyPercent)}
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
          <ReplaySave moduleId="projectile-aim" recorder={engine.recorder} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              Auswertung · {MODES.find((m) => m.value === summary.mode)?.label} ·{' '}
              {summary.mode === 'fireball-deflect'
                ? 'Deflect'
                : WEAPONS.find((w) => w.value === summary.weapon)?.label}{' '}
              · {formatSec(summary.durationMs)}
            </h3>
            <span className="font-mono text-sm">
              Score <span className="font-bold">{summary.score}</span>
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <MetricCard label="Score" value={String(summary.score)} />
            <MetricCard
              label={summary.mode === 'fireball-deflect' ? 'Deflect-Quote' : 'Trefferquote'}
              value={pct(
                summary.mode === 'fireball-deflect'
                  ? summary.deflectRatePercent
                  : summary.accuracyPercent,
              )}
              sub={
                summary.mode === 'fireball-deflect'
                  ? `${summary.deflectedCount} / ${summary.deflectedCount + summary.deflectMissedCount}`
                  : `${summary.hits} Treffer · ${summary.shotsFired} Schüsse`
              }
            />
            <MetricCard
              label={summary.mode === 'fireball-deflect' ? 'Ø Reaktionszeit' : 'Ø Time-to-Hit'}
              value={ms(summary.avgTimeToHitMs)}
            />
            <MetricCard label="Beste Streak" value={String(summary.bestStreak)} />
          </div>

          {summary.mode === 'bridge-runner' && (
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <MetricCard
                label="Void-Knock-off-Quote"
                value={pct(summary.voidKnockoffRatePercent)}
                sub={`${summary.voidKills} Void-Kills · ${summary.runnersEscaped} entkommen`}
              />
              <MetricCard label="Direkttreffer-Kills" value={String(summary.directKills)} />
              <MetricCard
                label="Splash-Kills (Feuerball)"
                value={String(summary.splashKills)}
                sub="Brücken-Explosions-Knock-off"
              />
              <MetricCard label="Gesamte Kills" value={String(summary.kills)} />
            </div>
          )}

          {summary.mode === 'fireball-deflect' && (
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
              <MetricCard
                label="Rückwurf-Genauigkeit"
                value={pct(summary.avgReturnAccuracyPercent)}
                sub="Winkel-Genauigkeit Richtung Gegner"
              />
              <MetricCard
                label="Rückwurf-Treffer"
                value={String(summary.returnHits)}
                sub="Direkt- &amp; Zonen-Treffer am Dummy"
              />
              <MetricCard
                label="Verpasst"
                value={String(summary.deflectMissedCount)}
                sub={`von ${summary.incomingFireballs} Feuerbällen`}
              />
            </div>
          )}

          <div className="border border-neutral-300 bg-white p-2 text-xs">
            <TimingGraph
              label={
                summary.mode === 'fireball-deflect'
                  ? 'Verlauf: Deflect-Reaktionszeit je Treffer'
                  : 'Verlauf: Time-to-Hit je Treffer'
              }
              samples={summary.hitSamples.map((s) => s.reactionMs)}
            />
          </div>

          <p className="text-xs text-neutral-600">
            {summary.savedSession
              ? 'Session über appStore gespeichert.'
              : 'Run zu kurz (< 1 s ohne Schüsse) – nicht gespeichert.'}
          </p>
        </div>
      )}

      {/* Session History (separated/filterable by Mode + Weapon) */}
      <div className="space-y-2 border border-neutral-300 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
          <h3 className="text-sm font-semibold text-neutral-900">
            Gespeicherte Sessions (Modus + Waffe)
          </h3>
          <span>
            Gesamt: {moduleStats.sessionsCount} · Highscore: {moduleStats.highScore ?? '–'} · Ø
            Acc: {moduleStats.avgAccuracyPercent ?? '–'} %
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
              <option value="grid-targets">Grid-Targets</option>
              <option value="bridge-runner">Bridge-Runner</option>
              <option value="fireball-deflect">Fireball-Deflect</option>
            </select>
          </label>
          <label className="flex items-center gap-1">
            Waffe:
            <select
              value={historyWeaponFilter}
              onChange={(e) => setHistoryWeaponFilter(e.target.value as typeof historyWeaponFilter)}
              className="border border-neutral-400 px-1.5 py-0.5"
            >
              <option value="all">Alle</option>
              <option value="bow">Bogen</option>
              <option value="snowball">Schneeball</option>
              <option value="fireball">Feuerball</option>
              <option value="mix">Mix</option>
              <option value="deflect">Deflect</option>
            </select>
          </label>
        </div>

        {filteredSessions.length === 0 ? (
          <p className="text-xs text-neutral-500">Keine passenden Sessions gespeichert.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-neutral-500">
                <tr>
                  <th className="py-1 font-medium">Datum</th>
                  <th className="py-1 font-medium">Modus</th>
                  <th className="py-1 font-medium">Waffe</th>
                  <th className="py-1 font-medium">Treffer / Quote</th>
                  <th className="py-1 font-medium">Ø Zeit</th>
                  <th className="py-1 font-medium">Details</th>
                  <th className="py-1 font-medium">Score</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {filteredSessions.map((s) => {
                  const custom = s.metrics.custom ?? {};
                  const modeLabel = String(custom.mode ?? '–');
                  const weaponLabel = String(custom.weapon ?? '–');
                  const details =
                    modeLabel === 'bridge-runner'
                      ? `Void ${custom.voidKnockoffRatePercent ?? '–'}% (${custom.directKills ?? 0}D/${custom.splashKills ?? 0}S)`
                      : modeLabel === 'fireball-deflect'
                        ? `Return ${custom.avgReturnAccuracyPercent ?? '–'}% (${custom.returnHits ?? 0} Hits)`
                        : `Streak ${s.metrics.bestStreak}`;
                  return (
                    <tr key={s.id} className="border-t border-neutral-200">
                      <td className="py-1">{new Date(s.endedAt).toLocaleString()}</td>
                      <td className="py-1">{modeLabel}</td>
                      <td className="py-1">{weaponLabel}</td>
                      <td className="py-1">
                        {s.metrics.hits} ({s.metrics.accuracyPercent.toFixed(1)} %)
                      </td>
                      <td className="py-1">{ms(s.metrics.avgDeltaMs)}</td>
                      <td className="py-1">{details}</td>
                      <td className="py-1 font-semibold">{s.score}</td>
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
