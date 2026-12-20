import { currentStep, playlistConfig } from '../../core/playlists/runtime';
import { useMemo, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { BEDWARS_FIREBALL_PROFILE, TICK_MS } from '../../core/physics/mc189';
import { arenaOptions } from '../../core/render/roundRun';
import { TrainingController } from '../../core/render/trainingController';
import { useAppStore } from '../../core/storage/appStore';
import { Attempts, Range } from '../../ui/RoundControls';
import { ms, TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { defaults, JumpRun, type JumpConfig } from './engine';

const parameters = [
  ['launchSpeed', 'Tempo', 0.5, 2],
  ['blastRadius', 'Radius', 2, 6],
  ['horizontalForce', 'Horizontal', 0.5, 4],
  ['verticalForce', 'Vertikal', 0.5, 3],
] as const;

export function View() {
  const [config, set] = useState(() => playlistConfig('fireball-jump', defaults));
  const keys = useAppStore(s => s.keybinds);
  const controller = useMemo(() => new TrainingController(read => new JumpRun(config, read), arenaOptions), [config]);
  const canvas = useTraining(controller);
  const { run } = controller;

  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">[09] Fireball-Jump</h2>
    <fieldset disabled={controller.active || !!currentStep()} className="flex flex-wrap items-center gap-3 [&_select]:border [&_select]:p-1">
      <label>Drill <select value={config.mode} onChange={e => set({ ...config, mode: e.target.value as JumpConfig['mode'] })}>
        <option value="gap-jump">Gap-Jump</option><option value="highground">Highground</option>
      </select></label>
      {config.mode === 'gap-jump'
        ? <Range label="Lücke" min={8} max={18} value={config.gap} change={gap => set({ ...config, gap })} />
        : <Range label="Höhe +" min={3} max={8} value={config.height} change={height => set({ ...config, height })} />}
      <Attempts value={config.goal} change={goal => set({ ...config, goal })} />
      <label><input type="checkbox" checked={config.progressive} onChange={e => set({ ...config, progressive: e.target.checked })} />
        {' '}Progressiv (+1 Block je Erfolg bis zum Maximum)</label>
      <label><input type="checkbox" checked={config.requireSwitch} onChange={e => set({ ...config, requireSwitch: e.target.checked })} />
        {' '}Hotbar-Wechsel erforderlich</label>
      <details className="basis-full">
        <summary className="cursor-pointer">Feuerball-Profil</summary>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {parameters.map(([key, label, min, max]) => <Range key={key} label={label} min={min} max={max} step={0.1}
            value={config.fireballProfile[key]} change={value => set({ ...config, fireballProfile: { ...config.fireballProfile, [key]: value } })} />)}
          <button className="border px-2" onClick={() => set({ ...config, fireballProfile: { ...BEDWARS_FIREBALL_PROFILE } })}>
            BedWars-Werte wiederherstellen
          </button>
        </div>
      </details>
    </fieldset>
    <p>Mit {formatInputCode(keys.jump)} abspringen und mit {formatInputCode(keys.useItem)} hinter die Füße werfen.
      Lande auf Grün. Pro Versuch hast du einen Feuerball.</p>
    <TrainingViewport controller={controller} canvas={canvas}>
      <strong>{run.gap} Blöcke Lücke · Höhe +{run.height} · {run.wins}/{run.attempts} erfolgreich ({run.rate.toFixed(1)} %)</strong>
      <div className="flex gap-2">
        <span className={run.slot === 'sword' ? 'font-bold underline' : ''}>{formatInputCode(keys.hotbar1)} Schwert</span>
        <span className={run.slot === 'fireball' ? 'font-bold underline' : ''}>{formatInputCode(keys.hotbar2)} Feuerball ×{run.pitch === undefined ? 1 : 0}</span>
      </div>
      <div>Absprung → Einschlag {run.deltaTicks ?? '–'} T / {ms(run.deltaMs)} · Pitch {(run.pitch ?? run.sim.player.pitch).toFixed(1)}°</div>
      <div>Weite {run.distance.toFixed(2)} · Höhe {run.peak.toFixed(2)}</div>
      {run.last && <div>{run.feedback} · {run.last}</div>}
    </TrainingViewport>
    {controller.phase === 'finished' && <section>
      <h3 className="font-semibold">Auswertung · {run.wins}/{run.attempts} erfolgreich ({run.rate.toFixed(1)} %)</h3>
      <p>Ø Absprung → Einschlag {run.deltas.value?.toFixed(2) ?? '–'} T / {ms(run.deltas.value === null ? null : run.deltas.value * TICK_MS)}
        {' '}· Ø Pitch {run.pitches.value?.toFixed(1) ?? '–'}° · Ø Weite {run.distances.value?.toFixed(2) ?? '–'}
        {' '}· Ø Maximalhöhe {run.peaks.value?.toFixed(2) ?? '–'} Blöcke</p>
    </section>}
  </section>;
}
