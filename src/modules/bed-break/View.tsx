import { SmartBotSkillSelect } from '../SmartBotSkillSelect';
import { useMemo, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { currentStep, playlistConfig } from '../../core/playlists/runtime';
import { TrainingController } from '../../core/render/trainingController';
import { useAppStore } from '../../core/storage/appStore';
import { Attempts, Range } from '../../ui/RoundControls';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { clock } from '../../core/render/roundRun';
import { BedRun, trainingDefaults, defenses, tiers, withBedTools, type BedConfig } from './engine';

export function View() {
  const [config, set] = useState<BedConfig>(() => withBedTools(playlistConfig('bed-break', trainingDefaults)));
  const keys = useAppStore(s => s.keybinds);
  const controller = useMemo(() => new TrainingController(read => new BedRun(config, read)), [config]);
  const canvas = useTraining(controller);
  const { run } = controller;
  const slots = [keys.hotbar1, keys.hotbar2, keys.hotbar3, keys.hotbar4, keys.hotbar5];
  const labels = ['Schere','Spitzhacke','Axt','Wolle ×' + run.blocks,'Schwert'];
  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">[14] Bed-Break</h2>
    <fieldset disabled={controller.active || !!currentStep()} className="flex flex-wrap items-center gap-3 [&_select]:border [&_select]:p-1">
      {run.pressure && <label><input type="checkbox" checked={config.smartBotAi}
        onChange={e => set({ ...config, smartBotAi: e.target.checked })} /> Smart-Bot-KI</label>}
      {run.pressure && config.smartBotAi && <SmartBotSkillSelect value={config.smartBotSkill}
        onChange={smartBotSkill => set({ ...config, smartBotSkill })} />}
      <label>Modus <select value={config.mode} onChange={e => set({ ...config, mode: e.target.value as BedConfig['mode'] })}>
        <option value="speed-break">Speed-Break</option><option value="block-in-pressure">Block-In unter Druck</option>
      </select></label>
      <label>Defense <select value={config.defense} onChange={e => set({ ...config, defense: e.target.value as BedConfig['defense'] })}>
        {Object.entries(defenses).map(([v,name]) => <option key={v} value={v}>{name}</option>)}
      </select></label>
      {(['pickaxe','axe'] as const).map(tool => <label key={tool}>{tool === 'axe' ? 'Axt' : 'Spitzhacke'} <select
        value={config[tool]} onChange={e => set({ ...config, [tool]: e.target.value })}>
        {Object.entries(tiers).map(([v,name]) => <option key={v} value={v}>{name}</option>)}
      </select></label>)}
      <Range label="Effizienz" min={0} max={5} value={config.efficiency} change={efficiency => set({ ...config, efficiency })} />
      <Range label="Haste" min={0} max={2} value={config.haste} change={haste => set({ ...config, haste })} />
      <label>Start <select value={config.spawnMode} onChange={e => set({ ...config, spawnMode: e.target.value as BedConfig['spawnMode'] })}>
        <option value="distance">Brücke mit Abstand</option><option value="high_island">Insel darüber</option>
      </select></label>
      {config.spawnMode === 'distance'
        ? <Range label="Abstand" min={10} max={18} value={config.distance} change={distance => set({ ...config, distance })} />
        : <Range label="Höhe" min={6} max={10} value={config.height} change={height => set({ ...config, height })} />}
      {run.pressure && <Range label="Bot-Start (s)" min={0} max={15} step={0.5} value={config.botDelaySec}
        change={botDelaySec => set({ ...config, botDelaySec })} />}
      <Attempts value={config.goal} change={goal => set({ ...config, goal })} />
    </fieldset>
    <p>{run.pressure && 'Zum Schutz vor dem Bot drei Seiten je zwei Blöcke hoch mit Wolle schließen. Eine Seite im Sprung erhöhen und daran ein Dach setzen. '}
      Mit {formatInputCode(keys.useItem)} bauen, {formatInputCode(keys.attack)} zum Abbauen halten. Zerstöre eine Betthälfte.</p>
    <TrainingViewport canvas={canvas} controller={controller}>
      <strong>{clock(run.elapsed)} · {run.wins}/{run.attempts} Betten</strong>
      {!run.started && <div className="font-bold">{config.spawnMode === 'high_island'
        ? 'Runterspringen zum Starten' : 'Graue Startlinie überqueren'}</div>}
      {run.pressure && <div>{run.secured ? 'Block-In geschlossen' : 'Ungeschützt'} · {!run.started ? 'Bot wartet' : run.rushIn ? 'Rush in ' + (run.rushIn/20).toFixed(1) + ' s' : 'Bot unterwegs · ' + run.botDistance.toFixed(1) + ' Blöcke'}</div>}
      <div className="flex gap-2">{labels.map((label,i) => <span key={i} className={run.slot === i ? 'font-bold underline' : ''}>
        {formatInputCode(slots[i])} {label}</span>)}</div>
      {run.sim.breaking.progress && <div>Abbau {Math.floor(run.sim.breaking.progress.curBlockDamageMP * 100)} %</div>}
      <div>Verlust · Wechsel {run.switchLoss} T · Luft {run.airLoss} T</div>
      <div>{run.feedback}</div>
    </TrainingViewport>
    <p>Bestzeit {run.best ? (run.best/20).toFixed(2) + ' s' : '–'} · Ø {run.times.value?.toFixed(1) ?? '–'} T ·
      Verlust gesamt durch Werkzeugwechsel {run.totalSwitch} T · Luft-Malus {run.totalAir} T</p>
  </section>;
}
