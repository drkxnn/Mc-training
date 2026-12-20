import { currentStep, playlistConfig } from '../../core/playlists/runtime';
import { useMemo, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { arenaOptions } from '../../core/render/roundRun';
import { TrainingController } from '../../core/render/trainingController';
import { useAppStore } from '../../core/storage/appStore';
import { Attempts, Range } from '../../ui/RoundControls';
import { ms, TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { ClutchRun, defaults, retryCode, survivalRates, type ClutchConfig } from './engine';

export function View() {
  const [config, set] = useState(() => playlistConfig('clutch-trainer', defaults));
  const keys = useAppStore(s => s.keybinds);
  const sessions = useAppStore(s => s.sessions);
  const retry = retryCode(keys);
  const controller = useMemo(() => new TrainingController(read => new ClutchRun(config, read, retry), arenaOptions, [retry]), [config, retry]);
  const canvas = useTraining(controller);
  const { run } = controller;

  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">[08] Clutch-Trainer</h2>
    <fieldset disabled={controller.active || !!currentStep()} className="flex flex-wrap items-center gap-3 [&_select]:border [&_select]:p-1">
      <label>Übung <select value={config.mode} onChange={e => {
        const mode = e.target.value as ClutchConfig['mode'];
        const drop = mode === 'ladder-clutch' || mode === 'water-mlg';
        set({ ...config, mode, height: drop === run.drop ? config.height : drop ? 25 : defaults.height });
      }}>
        <option value="single-hit">Einzeltreffer</option><option value="double-hit">Doppeltreffer</option>
        <option value="fireball-splash">Feuerball</option>
        <option value="ladder-clutch">Ladder-Clutch</option><option value="water-mlg">Water-MLG</option>
      </select></label>
      <Attempts value={config.goal} change={goal => set({ ...config, goal })} />
      {run.drop ? <Range label="Fallhöhe" min={15} max={40} value={run.dropHeight} change={height => set({ ...config, height })} /> : <>
      {config.mode !== 'fireball-splash' && <label><input type="checkbox" checked={config.sprint}
        onChange={e => set({ ...config, sprint: e.target.checked })} /> Sprint-KB</label>}
      <label>Richtung <select value={config.direction} onChange={e => set({ ...config, direction: e.target.value as ClutchConfig['direction'] })}>
        <option>links</option><option>rechts</option><option>zufällig</option>
      </select></label>
      <Range label="KB-Stärke" min={0.5} max={1.5} step={0.1} value={config.strength} change={strength => set({ ...config, strength })} />
      <Range label="Länge" min={5} max={25} value={config.length} change={length => set({ ...config, length })} />
      <Range label="Höhe" min={4} max={20} value={config.height} change={height => set({ ...config, height })} />
      </>}
    </fieldset>
    {run.drop ? <p>Nach dem Signal mit {formatInputCode(keys.useItem)} {config.mode === 'water-mlg'
      ? 'kurz vor der Landung Wasser unter die Füße setzen.' : 'im Fall eine Leiter auf Fußhöhe an die Wand setzen.'}
      {' '}Optional beim Signal mit {formatInputCode(keys.jump)} abspringen, um das Landetiming zu ändern. {formatInputCode(retry)} startet sofort neu.</p> :
      <p>Nach dem Signal zur Brückenseite drehen und mit {formatInputCode(keys.useItem)} bis zu drei Blöcke setzen.
        Bleib 10 Ticks auf der Verlängerung stehen.</p>}
    <TrainingViewport controller={controller} canvas={canvas}>
      {run.drop ? <>
        {run.confirmation > 0 && <div role="status" className="bg-emerald-700 px-3 py-2 font-bold text-white">
          {run.feedback} · Δ {run.lastLanding}
        </div>}
        <strong>{run.confirmation ? 'Geschafft' : run.countdown ? 'Start in ' + run.countdown + ' T' : 'Fall'} · {(run.sim.player.posY-1).toFixed(2)} Blöcke</strong>
        <div>Setzen → {config.mode === 'water-mlg' ? 'Landung' : 'Griff'} {run.lastLanding || '–'}</div>
      </> : <>
      <strong>{run.ready ? 'Bereit' : 'Clutch'} · nach {run.side === 1 ? 'links' : 'rechts'}</strong>
      <div>{run.placed}/3 Blöcke · Stabil {run.stable}/10 · Reaktion {ms(run.reactionMs)}</div>
      </>}
      <div>{run.wins} Saves aus {run.attempts} Versuchen · {run.rate.toFixed(1)} % · {run.feedback}</div>
    </TrainingViewport>
    {run.drop && <p>Ø Fallschaden {run.fallDamage.value?.toFixed(1) ?? '–'} · Ø Timing {run.timing.value?.toFixed(1) ?? '–'} T</p>}
    {!run.drop && controller.phase === 'finished' && <section>
      <h3 className="font-semibold">Auswertung · {run.label}</h3>
      <p>Überlebt {run.wins}/{run.attempts} ({run.rate.toFixed(1)} %) · Ø Reaktion {ms(run.reactions.value)}
        {' '}· {run.cps.toFixed(2)} Placement-CPS · {run.blocksPerSave.value?.toFixed(2) ?? '–'} Blöcke pro Save</p>
      <h3 className="mt-2 font-semibold">Überlebensquote je KB-Profil · gespeicherte Versuche</h3>
      {survivalRates(sessions).map(row => <p key={row.label}>
        {row.label} · {row.saves}/{row.attempts} ({row.rate.toFixed(1)} %)
      </p>)}
    </section>}
  </section>;
}
