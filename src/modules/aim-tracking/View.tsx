import { McHotbar } from '../../core/ui/McHotbar';
import { FullscreenButton, useScenePhase } from '../../ui/ModuleViewport';
import { playlistConfig } from '../../core/playlists/runtime';
import { ReplaySave } from '../../ui/ReplaySave';
import { useEffect, useRef, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { computeModuleStats, useAppStore } from '../../core/storage/appStore';
import type { ModuleViewProps } from '../../core/types';
import { useAimTrackingConfigStore } from './configStore';
import {
  AimTrackingEngine,
  computeMinecraftDegPerPixel,
  OPTIMAL_SPACING_MAX,
  OPTIMAL_SPACING_MIN,
} from './engine';
import type { AimRunDurationSec, AimTrackingSnapshot, StrafeProfile } from './types';

const DURATIONS: readonly AimRunDurationSec[] = [20, 30, 60, 0];

const PROFILES: readonly { value: StrafeProfile; label: string; hint: string }[] = [
  {
    value: 'long-strafes',
    label: 'Long Strafes',
    hint: 'Lange, gleichmäßige Links/Rechts-Bewegungen.',
  },
  {
    value: 'fast-strafes',
    label: 'Fast Strafes',
    hint: 'Schnelle, unregelmäßige Richtungswechsel.',
  },
  {
    value: 'combo-circle',
    label: 'Combo Circle',
    hint: 'Kreist in wechselnder Distanz (≈1.7–4.0 Blöcke) – Spacing aktiv halten.',
  },
];

/** Distance bar range shown in the HUD (blocks). */
const DIST_BAR_MAX = 5;

function formatSec(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

function pct(v: number): string {
  return `${v.toFixed(1)} %`;
}

function DistanceBar({ distance, inZone }: { distance: number; inZone: boolean }) {
  const toPct = (d: number) => `${Math.max(0, Math.min(100, (d / DIST_BAR_MAX) * 100))}%`;
  return (
    <div className="w-56">
      <div className="mb-0.5 flex items-center justify-between font-mono text-[10px]">
        <span>Distanz</span>
        <span className={inZone ? 'font-bold text-green-400' : 'font-bold text-red-300'}>
          {distance.toFixed(2)} Blöcke
        </span>
      </div>
      <div className="relative h-2.5 w-full border border-white/60 bg-black/40">
        <div
          className="absolute inset-y-0 bg-green-500/60"
          style={{
            left: toPct(OPTIMAL_SPACING_MIN),
            width: toPct(OPTIMAL_SPACING_MAX - OPTIMAL_SPACING_MIN),
          }}
        />
        <div
          className={`absolute -top-0.5 -bottom-0.5 w-0.5 ${inZone ? 'bg-green-300' : 'bg-red-400'}`}
          style={{ left: toPct(Math.min(distance, DIST_BAR_MAX)) }}
        />
      </div>
      <div className="mt-0.5 flex justify-between font-mono text-[9px] text-white/70">
        <span>0</span>
        <span>
          Zone {OPTIMAL_SPACING_MIN}–{OPTIMAL_SPACING_MAX}
        </span>
        <span>{DIST_BAR_MAX}</span>
      </div>
    </div>
  );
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

export function AimTrackingView({ module }: ModuleViewProps) {
  const config = playlistConfig('aim-tracking', useAimTrackingConfigStore((s) => s.config));
  const updateConfig = useAimTrackingConfigStore((s) => s.updateConfig);
  const resetConfig = useAimTrackingConfigStore((s) => s.resetConfig);

  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const keybinds = useAppStore((s) => s.keybinds);
  const sessions = useAppStore((s) => s.sessions);
  const moduleStats = computeModuleStats(sessions, module.id);
  const recentSessions = sessions.filter((s) => s.moduleId === module.id).slice(0, 8);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<AimTrackingEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new AimTrackingEngine();
  }

  const [showHitboxes, setShowHitboxes] = useState(true);
  const [showExpanded, setShowExpanded] = useState(false);
  const [snapshot, setSnapshot] = useState<AimTrackingSnapshot>(() =>
    engineRef.current!.getSnapshot(),
  );

  useEffect(() => {
    const engine = engineRef.current!;
    const unsubscribe = engine.subscribe(setSnapshot);
    engine.bindCanvas(canvasRef.current);
    return () => {
      unsubscribe();
      // Disposes Three.js geometries/materials/renderer, RAF loop, pointer lock & all listeners
      engine.dispose();
    };
  }, []);

  const engine = engineRef.current;
  const { phase, summary } = snapshot;
  const scene = useScenePhase(phase);
  const isActive = phase === 'running' || phase === 'paused';
  const degPerPx = computeMinecraftDegPerPixel(settings.mcSensitivity);
  const pxPer360 = degPerPx > 0 ? 360 / degPerPx : Infinity;

  const moveKeys = [
    keybinds.moveForward,
    keybinds.moveLeft,
    keybinds.moveBack,
    keybinds.moveRight,
  ]
    .map(formatInputCode)
    .join(' / ');

  useEffect(() => {
    engine.setHitboxes(showHitboxes, showExpanded);
  }, [engine, showHitboxes, showExpanded]);

  return (
    <section className="space-y-4">
      <header className="border-b border-neutral-300 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">[05] TRACKING // AIM + STRAFE</h2>
          <span className="border border-neutral-400 px-2 py-0.5 text-xs uppercase">
            {module.status}
          </span>
          <span className="border border-neutral-300 px-2 py-0.5 text-xs">v{module.version}</span>
        </div>
        <p className="mt-1 text-sm text-neutral-600">{module.shortDescription}</p>
      </header>

      {/* Setup */}
      {!isActive && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-3 border border-neutral-300 p-3">
            <h3 className="text-sm font-semibold">Run-Konfiguration</h3>

            <div className="space-y-1 text-sm">
              <div className="text-xs font-medium text-neutral-600">Dummy-Strafe-Profil</div>
              <div className="flex flex-wrap gap-1.5">
                {PROFILES.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => updateConfig({ strafeProfile: p.value })}
                    className={`border px-2.5 py-1 text-xs ${
                      config.strafeProfile === p.value
                        ? 'border-neutral-900 bg-neutral-900 text-white'
                        : 'border-neutral-400 bg-white hover:bg-neutral-100'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-neutral-500">
                {PROFILES.find((p) => p.value === config.strafeProfile)?.hint}
              </p>
            </div>

            <div className="space-y-1 text-sm">
              <div className="text-xs font-medium text-neutral-600">Run-Dauer</div>
              <div className="flex gap-1.5">
                {DURATIONS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => updateConfig({ durationSec: d })}
                    className={`border px-3 py-1 font-mono text-xs ${
                      config.durationSec === d
                        ? 'border-neutral-900 bg-neutral-900 text-white'
                        : 'border-neutral-400 bg-white hover:bg-neutral-100'
                    }`}
                  >
                    {d === 0 ? 'Unendlich' : `${d}s`}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={config.clickTracking}
                onChange={(e) => updateConfig({ clickTracking: e.target.checked })}
              />
              Linksklick-Tracking (Hit-Reg, 500 ms Hurt-Cooldown, ≈ 3 Blöcke Reach)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={config.autoSprint}
                onChange={(e) => updateConfig({ autoSprint: e.target.checked })}
              />
              Auto-Sprint beim Vorwärtslaufen (5.6 statt 4.3 Blöcke/s)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={config.enemyKnockback}
                onChange={(e) => updateConfig({ enemyKnockback: e.target.checked })}
              />
              Gegner-Knockback (echtes 1.8.9-KB am Dummy, Strafe via MovementInput)
            </label>

            <div className="flex flex-wrap gap-3 text-sm">
              <label>
                <input type="checkbox" checked={showHitboxes}
                  onChange={event => setShowHitboxes(event.target.checked)} /> Hitbox
              </label>
              <label>
                <input type="checkbox" checked={showExpanded}
                  onChange={event => setShowExpanded(event.target.checked)} /> Zielbereich (+0,1 Block)
              </label>
            </div>

            <button
              type="button"
              onClick={resetConfig}
              className="border border-neutral-300 px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-100"
            >
              Konfiguration zurücksetzen
            </button>
          </div>

          <div className="space-y-3 border border-neutral-300 p-3">
            <h3 className="text-sm font-semibold">Minecraft-Kamera (global gespeichert)</h3>

            <div className="space-y-1 text-sm">
              <div className="flex items-center justify-between">
                <label htmlFor="aim-sens">Sensitivity</label>
                <span className="font-mono text-xs">
                  {settings.mcSensitivity} % (intern {(settings.mcSensitivity / 200).toFixed(3)})
                </span>
              </div>
              <input
                id="aim-sens"
                type="range"
                min={0}
                max={200}
                step={1}
                value={settings.mcSensitivity}
                onChange={(e) => updateSettings({ mcSensitivity: Number(e.target.value) })}
                className="w-full"
              />
              <p className="font-mono text-[11px] text-neutral-500">
                f = sens·0.6+0.2 · factor = f³·8 · Δ = px·factor·0.15° → {degPerPx.toFixed(4)}°/px
                · {Number.isFinite(pxPer360) ? Math.round(pxPer360) : '∞'} px (Counts) pro 360°
              </p>
            </div>

            <div className="space-y-1 text-sm">
              <div className="flex items-center justify-between">
                <label htmlFor="aim-fov">FOV</label>
                <span className="font-mono text-xs">{settings.fov}°</span>
              </div>
              <input
                id="aim-fov"
                type="range"
                min={70}
                max={110}
                step={1}
                value={settings.fov}
                onChange={(e) => updateSettings({ fov: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            <div className="border border-neutral-200 bg-neutral-50 p-2 text-xs text-neutral-700">
              <div>
                Simulierter Ping: <span className="font-mono">{settings.simulatedPingMs} ms</span>{' '}
                (in Einstellungen anpassbar)
              </div>
              <div className="mt-1">
                Bewegung: <span className="font-mono">{moveKeys}</span> · Sprint:{' '}
                <span className="font-mono">{formatInputCode(keybinds.sprint)}</span> · Hit:{' '}
                <span className="font-mono">{formatInputCode(keybinds.attack)}</span>
              </div>
              <div className="mt-1">
                <span className="font-mono">Esc</span> = Pause (Pointer Lock frei) · erneut{' '}
                <span className="font-mono">Esc</span> = Run beenden & auswerten.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3D Viewport */}
      <div
        {...scene}
        className="relative w-full overflow-hidden border border-neutral-900 bg-neutral-100"
        style={{ aspectRatio: '16 / 9', maxHeight: '70vh' }}
      >
        <canvas
          ref={canvasRef}
          className={`block h-full w-full ${phase === 'running' ? 'cursor-none' : 'cursor-pointer'}`}
        />
        <McHotbar active={1} items={['sword']} />

        {/* Crosshair (always centered = ray origin direction) */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative h-5 w-5">
            <div
              className={`absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 ${
                snapshot.onTarget ? 'bg-green-500' : 'crosshair-bar bg-neutral-900'
              }`}
            />
            <div
              className={`absolute top-1/2 left-0 h-0.5 w-full -translate-y-1/2 ${
                snapshot.onTarget ? 'bg-green-500' : 'crosshair-bar bg-neutral-900'
              }`}
            />
          </div>
        </div>

        {/* HUD */}
        {isActive && (
          <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 p-2 text-white">
            <div className="space-y-0.5 bg-black/65 px-2 py-1 font-mono text-xs">
              <div className="text-base font-bold">
                {snapshot.isEndless ? formatSec(snapshot.elapsedMs) : formatSec(snapshot.remainingMs)}
              </div>
              <div>Aim {pct(snapshot.liveTimeOnTargetPercent)}</div>
              <div>Spacing {pct(snapshot.liveSpacingPercent)}</div>
              <div>Combined {pct(snapshot.liveCombinedPercent)}</div>
              {snapshot.clickTracking && (
                <div>
                  Hits {snapshot.clickHits} · Miss {snapshot.clickMisses} ·{' '}
                  <span className={snapshot.hitCooldownReady ? 'text-green-300' : 'text-amber-300'}>
                    {snapshot.hitCooldownReady ? 'CD bereit' : 'CD…'}
                  </span>
                </div>
              )}
            </div>
            <div className="bg-black/65 px-2 py-1">
              <DistanceBar distance={snapshot.distanceBlocks} inZone={snapshot.inOptimalSpacing} />
            </div>
          </div>
        )}

        {/* Idle / pending overlay */}
        {(phase === 'idle' || phase === 'finished') && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-end gap-1 pb-17">
            <button
              type="button"
              onClick={() => engine.start()}
              className="pointer-events-auto border border-neutral-900 bg-neutral-900 px-5 py-2 text-sm font-semibold text-white hover:bg-neutral-700"
            >
              {phase === 'finished' ? 'Neuer Run (Pointer Lock)' : 'Start (Pointer Lock)'}
            </button>
            <p className="bg-white/90 px-2 text-xs text-neutral-700">
              {PROFILES.find((p) => p.value === config.strafeProfile)?.label} ·{' '}
              {config.durationSec === 0 ? 'Unendlich' : `${config.durationSec}s`}
              · Sens {settings.mcSensitivity} % · FOV {settings.fov}°
            </p>
            {snapshot.pointerLockError && (
              <p className="max-w-md bg-white px-2 text-center text-xs text-red-700">
                {snapshot.pointerLockError}
              </p>
            )}
          </div>
        )}

        {/* Pause overlay */}
        {phase === 'paused' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 text-white">
            <div className="text-sm font-semibold uppercase tracking-wide">Pausiert</div>
            <div className="font-mono text-xs">
              {snapshot.isEndless
                ? `Zeit ${formatSec(snapshot.elapsedMs)}`
                : `Restzeit ${formatSec(snapshot.remainingMs)}`}{' '}
              · Aim{' '}
              {pct(snapshot.liveTimeOnTargetPercent)} · Spacing {pct(snapshot.liveSpacingPercent)}
            </div>
            <div className="pointer-events-auto flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => engine.resume()}
                className="border border-white bg-white px-3 py-1 text-xs font-semibold text-neutral-900 hover:bg-neutral-200"
              >
                Fortsetzen
              </button>
              <FullscreenButton />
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
            {snapshot.pointerLockError && (
              <p className="max-w-md text-center text-xs text-red-300">
                {snapshot.pointerLockError}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Results */}
      {phase === 'finished' && summary && (
        <div className="space-y-2 border border-neutral-300 bg-neutral-50 p-3">
          <ReplaySave moduleId="aim-tracking" recorder={engine.recorder} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              Auswertung · {PROFILES.find((p) => p.value === summary.strafeProfile)?.label} ·{' '}
              {formatSec(summary.durationMs)}
            </h3>
            <span className="font-mono text-sm">
              Score <span className="font-bold">{summary.score}</span>
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <MetricCard
              label="Time on Target"
              value={pct(summary.timeOnTargetPercent)}
              sub="Zielbereich im Fadenkreuz und in Reichweite"
            />
            <MetricCard
              label="Spacing-Quote"
              value={pct(summary.spacingPercent)}
              sub={`Zeit in ${OPTIMAL_SPACING_MIN}–${OPTIMAL_SPACING_MAX} Blöcken`}
            />
            <MetricCard
              label="Combined"
              value={pct(summary.combinedPercent)}
              sub="Aim + Spacing gleichzeitig"
            />
            <MetricCard
              label="Ø Distanz"
              value={`${summary.avgDistanceBlocks.toFixed(2)} B`}
              sub="Auge → nächster Hitbox-Punkt"
            />
          </div>
          {summary.clickTrackingEnabled && (
            <div className="grid grid-cols-3 gap-2">
              <MetricCard label="Hits" value={String(summary.clickHits)} />
              <MetricCard label="Misses" value={String(summary.clickMisses)} />
              <MetricCard
                label="Klick-Genauigkeit"
                value={
                  summary.clickAccuracyPercent === null ? '–' : pct(summary.clickAccuracyPercent)
                }
              />
            </div>
          )}
          <p className="text-xs text-neutral-600">
            {summary.savedSession
              ? 'Session gespeichert.'
              : 'Run zu kurz (< 1 s) – nicht gespeichert.'}
          </p>
        </div>
      )}

      {/* History */}
      <div className="space-y-1 border border-neutral-300 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
          <h3 className="text-sm font-semibold text-neutral-900">Letzte Sessions</h3>
          <span>
            Sessions: {moduleStats.sessionsCount} · Highscore: {moduleStats.highScore ?? '–'} · Ø
            Aim: {moduleStats.avgAccuracyPercent ?? '–'} %
          </span>
        </div>
        {recentSessions.length === 0 ? (
          <p className="text-xs text-neutral-500">Noch keine Runs gespeichert.</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="text-neutral-500">
              <tr>
                <th className="py-1 font-medium">Datum</th>
                <th className="py-1 font-medium">Profil</th>
                <th className="py-1 font-medium">Aim</th>
                <th className="py-1 font-medium">Spacing</th>
                <th className="py-1 font-medium">Combined</th>
                <th className="py-1 font-medium">Score</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {recentSessions.map((s) => (
                <tr key={s.id} className="border-t border-neutral-200">
                  <td className="py-1">{new Date(s.endedAt).toLocaleString()}</td>
                  <td className="py-1">{String(s.metrics.custom?.profile ?? '–')}</td>
                  <td className="py-1">{String(s.metrics.custom?.timeOnTargetPercent ?? '–')} %</td>
                  <td className="py-1">{String(s.metrics.custom?.spacingPercent ?? '–')} %</td>
                  <td className="py-1">{String(s.metrics.custom?.combinedPercent ?? '–')} %</td>
                  <td className="py-1">{s.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
