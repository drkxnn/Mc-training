import { SmartBotSkillSelect } from '../SmartBotSkillSelect';
import { useMemo, useState } from 'react';
import { currentStep, playlistConfig } from '../../core/playlists/runtime';
import { arenaOptions } from '../../core/render/roundRun';
import { TrainingController } from '../../core/render/trainingController';
import { Attempts, Range } from '../../ui/RoundControls';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { defaults, jumpLabel, ReduceRun, type ReduceConfig } from './engine';

export function View() {
  const [config, set] = useState(() => playlistConfig('kb-reducing', defaults));
  const controller = useMemo(() => new TrainingController(read => new ReduceRun(config, read), arenaOptions), [config]);
  const canvas = useTraining(controller);
  const { run } = controller;
  const jump = config.mode === 'jump-reset';
  const select = config.mode === 'hitselect';
  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">[12] KB-Reducing</h2>
    <fieldset disabled={controller.active || !!currentStep()} className="flex flex-wrap gap-3 [&_select]:border [&_select]:p-1">
      {!run.stationary && <label><input type="checkbox" checked={config.smartBotAi}
        onChange={e => set({ ...config, smartBotAi: e.target.checked })} /> Smart-Bot-KI</label>}
      {!run.stationary && config.smartBotAi && <SmartBotSkillSelect value={config.smartBotSkill}
        onChange={smartBotSkill => set({ ...config, smartBotSkill })} />}
      <label>Modus <select value={config.mode} onChange={e => set({ ...config, mode: e.target.value as ReduceConfig['mode'] })}>
        <option value="cps-reduce">CPS-Reduce</option><option value="jump-reset">Jump Reset</option><option value="hitselect">Hitselect</option>
        <option value="stationary-infinity">Stationärer Bot · Unendlich</option>
      </select></label>
      {!run.stationary && <label>Brücke <select value={config.width} onChange={e => set({ ...config, width: e.target.value === '1' ? 1 : 2 })}>
        <option value="1">1 Block</option><option value="2">2 Blöcke</option>
      </select></label>}
      {!jump && !select && <label>Bot <select value={config.hit} onChange={e => set({ ...config, hit: e.target.value as ReduceConfig['hit'] })}>
        <option value="normal">Normal-Hit</option><option value="sprint">Sprint-Hit</option><option value="stick">KB-Stick I</option>
      </select></label>}
      {!jump && <>
        <label>Waffe <select value={config.weapon} onChange={e => set({ ...config, weapon: e.target.value as ReduceConfig['weapon'] })}>
          <option value="sword">Schwert (kein KB)</option><option value="kb_stick">KB-Stick I</option>
        </select></label>
        <label>Preset <select value={config.server} onChange={e => set({ ...config, server: e.target.value as ReduceConfig['server'] })}>
          <option value="unlimited">MLGRush / Unbegrenzt</option><option value="capped">Hypixel CPS-Cap (Übung mit 1 Klick/Tick)</option>
        </select></label>
      </>}
      {run.stationary ? <Range label="Serie unter (Blöcke)" min={0.25} max={4} step={0.25} value={config.threshold}
        change={threshold => set({ ...config, threshold })} /> : <>
      <label>Rhythmus <select value={config.rhythm} onChange={e => set({ ...config, rhythm: e.target.value as ReduceConfig['rhythm'] })}>
        <option value="signal">Fest mit Signal</option><option value="variable">Variabel ohne Signal</option>
      </select></label>
      <Attempts value={config.goal} change={goal => set({ ...config, goal })} />
      </>}
    </fieldset>
    <p>{run.stationary ? 'Halte die Position. Der Bot schlägt alle 14 Ticks, solange du in Reichweite bist. Esc pausiert zum Auswerten.' : jump ? 'Springe genau beim Sprint-Hit. Sprinte entgegen, um den Rückstoß zu reduzieren.' :
      select ? 'Lass den Bot zuerst treffen. Kontere binnen 10 Ticks mit Slowdown und lande drei Treffer in Folge.' :
      'Bleib auf der Brücke und triff den Bot beim Impuls. Schwert im Sprint reduziert einmal pro Tick, KB-Stick bei jedem Treffer.'}</p>
    <TrainingViewport controller={controller} canvas={canvas}>
      {run.stationary ? <strong>Ø KB {run.distances.value?.toFixed(2) ?? '–'} · Beste Serie unter {config.threshold} Blöcken {run.bestStreak}
        {' · '}Peak {run.peakCps} CPS · {run.received} Treffer</strong> : <>
      {run.locked && <div>Bewegung gesperrt · Start in {run.signalTick - run.sim.tickCount} T</div>}
      <strong>{run.countdown > 0 ? config.rhythm === 'signal' ? 'Impuls in ' + run.countdown + ' T' : 'Bot im Anlauf' : 'Impuls'}
        {' · '}{run.wins}/{run.attempts} Erfolge · Überlebt in Folge {run.survived}</strong>
      <div>{jump ? jumpLabel(run.delta) : select ? 'Combo ' + run.combo + '/3' : run.impactClicks + ' Klicks im Treffer-Tick · Peak ' + run.peakCps + ' CPS'}</div>
      </>}
      {run.sample && <div>KB {run.sample.actual.toFixed(2)} / Referenz {run.sample.baseline.toFixed(2)} · {run.sample.saved.toFixed(2)} Blöcke gespart</div>}
      <div>{run.feedback}</div>
    </TrainingViewport>
    <p>Ø KB {run.distances.value?.toFixed(2) ?? '–'} Blöcke · Reduktion {run.reductions.value?.toFixed(1) ?? '–'} %
      {' · '}{jump ? '0-Tick Perfect ' + run.perfectRate.toFixed(1) + ' %' : select ? 'Hitselect ' + run.selectRate.toFixed(1) + ' %' :
        'Ø Klicks im Treffer-Tick ' + (run.clicks.value?.toFixed(2) ?? '–')} · {run.stationary ? 'Beste Serie ' + run.bestStreak : 'Beste Überlebensserie ' + run.longest}</p>
  </section>;
}
