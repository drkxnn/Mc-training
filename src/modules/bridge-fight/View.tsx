import { SmartBotSkillSelect } from '../SmartBotSkillSelect';
import { currentStep, playlistConfig } from '../../core/playlists/runtime';
import { useMemo, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { arenaOptions } from '../../core/render/roundRun';
import { TrainingController } from '../../core/render/trainingController';
import { useAppStore } from '../../core/storage/appStore';
import { Range } from '../../ui/RoundControls';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { defaults, FightRun, type FightConfig } from './engine';

const tips = {
  rush: 'Weiche dem Ansturm aus und triff den Gegner seitlich.',
  blocker: 'Setze ein bis zwei Blöcke in seinen Laufweg. Spring darüber oder bau seitlich vorbei.',
  'trade-hold': 'Unterbrich nach einem Treffer kurz den Sprint und ändere deinen Trefferwinkel.',
};

export function View() {
  const [config, set] = useState(() => playlistConfig('bridge-fight', defaults));
  const keys = useAppStore(s => s.keybinds);
  const controller = useMemo(() => new TrainingController(read => new FightRun(config, read), arenaOptions), [config]);
  const canvas = useTraining(controller);
  const { run } = controller;

  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">[10] Bridge-Fight</h2>
    <fieldset disabled={controller.active || !!currentStep()} className="flex flex-wrap items-center gap-3 [&_select]:border [&_select]:p-1">
      <label><input type="checkbox" checked={config.smartBotAi}
        onChange={e => set({ ...config, smartBotAi: e.target.checked })} /> Smart-Bot-KI</label>
      {config.smartBotAi && <SmartBotSkillSelect value={config.smartBotSkill}
        onChange={smartBotSkill => set({ ...config, smartBotSkill })} />}
      <label>Bot <select value={config.bot} onChange={e => set({ ...config, bot: e.target.value as FightConfig['bot'] })}>
        <option value="rush">Rush</option><option value="blocker">Blocker</option><option value="trade-hold">Trade-Hold</option>
      </select></label>
      <label>Modus <select value={config.mode} onChange={e => set({ ...config, mode: e.target.value as FightConfig['mode'] })}>
        <option value="first-to-5">Bis 5 Siege</option><option value="first-to-10">Bis 10 Siege</option>
        <option value="timed">60 s</option><option value="endless">Unendlich</option>
      </select></label>
      <Range label="Länge" min={20} max={36} value={config.length} change={length => set({ ...config, length })} />
      <label>Breite <select value={config.width} onChange={e => set({ ...config, width: e.target.value === '1' ? 1 : 2 })}>
        <option>1</option><option>2</option>
      </select></label>
      <label><input type="checkbox" checked={config.blockLimit !== null}
        onChange={e => set({ ...config, blockLimit: e.target.checked ? 16 : null })} /> Blocklimit pro Runde</label>
      {config.blockLimit !== null && <Range label="Blöcke" min={1} max={64} value={config.blockLimit}
        change={blockLimit => set({ ...config, blockLimit })} />}
    </fieldset>
    <p>Wirf den Bot ins Void oder erreiche die grüne Plattform. {tips[config.bot]}</p>
    <TrainingViewport controller={controller} canvas={canvas}>
      <strong>Du {run.wins} · Bot {run.losses} · {config.mode === 'timed' ? run.timeLeft.toFixed(1) + ' s übrig'
        : config.mode === 'endless' ? 'Unendlich' : 'bis ' + run.goal}</strong>
      <div className="flex gap-2">
        <span className={run.slot === 'sword' ? 'font-bold underline' : ''}>{formatInputCode(keys.hotbar1)} Schwert</span>
        <span className={run.slot === 'block' ? 'font-bold underline' : ''}>{formatInputCode(keys.hotbar2)} Blöcke ×{config.blockLimit === null ? '∞' : run.remaining}</span>
      </div>
      <div>{run.voidKills} Void-Kills · Sprint-KB {run.sprintRate.toFixed(1)} % · Hit {run.lastDistance?.toFixed(2) ?? '–'} Blöcke</div>
      <div>{run.feedback} {run.sim.player.hurtTime > 0 && <strong className="text-red-800">Gegentreffer</strong>}</div>
    </TrainingViewport>
    {controller.phase === 'finished' && <section>
      <h3 className="font-semibold">Auswertung · {run.wins} Siege aus {run.attempts} Runden ({run.rate.toFixed(1)} %)</h3>
      <p>{run.voidKills} Void-Kills · {run.sprintRate.toFixed(1)} % Sprint-KB · Ø Hit-Distanz {run.hitDistances.value?.toFixed(2) ?? '–'} Blöcke</p>
      <p>Ø {run.blocks.value?.toFixed(2) ?? '–'} Bypass-Blöcke pro Runde · Ø Dauer {run.durations.value === null ? '–' : (run.durations.value / 1000).toFixed(2) + ' s'}</p>
    </section>}
  </section>;
}
