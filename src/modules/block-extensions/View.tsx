import { useMemo, useState } from 'react';
import { currentStep, playlistConfig } from '../../core/playlists/runtime';
import { TrainingController } from '../../core/render/trainingController';
import { Attempts, Range } from '../../ui/RoundControls';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { BlockExtensionsRun, defaults, needsSideWall, type BlockExtensionsConfig } from './engine';

export function View() {
  const [config, set] = useState(() => playlistConfig('block-extensions', defaults));
  const controller = useMemo(() => new TrainingController(read => new BlockExtensionsRun(config, read)), [config]);
  const canvas = useTraining(controller);
  const { run } = controller;
  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">[15] Block-Extensions</h2>
    <fieldset disabled={controller.active || !!currentStep()} className="flex flex-wrap items-center gap-3 [&_select]:border [&_select]:p-1">
      <Attempts value={config.goal} change={goal => set({ ...config, goal })}/>
      <label>Abstand <select value={config.gapBlocks} onChange={e => set({ ...config, gapBlocks: Number(e.target.value) })}>
        {Array.from({ length: 8 }, (_, i) => <option value={5+i} key={i}>{5+i}b
          {i <= 4 && !(i % 2) ? ' (' + (1+i/2) + '-Block-Extension)' : ''}</option>)}
      </select></label>
      <label><input type="checkbox" checked={config.progressive}
        onChange={e => set({ ...config, progressive: e.target.checked })}/> Progressiv (+1 je Save bis 12b)</label>
      <Range label="Höhe" min={-4} max={3} value={config.heightOffset} change={heightOffset => set({ ...config, heightOffset })}/>
      <Range label="Versatz" min={0} max={4} value={config.lateralOffset} change={lateralOffset => set({ ...config, lateralOffset })}/>
      <label>Blocklimit <select value={config.blockLimit} onChange={e => set({ ...config,
        blockLimit: e.target.value === 'unlimited' ? 'unlimited' : Number(e.target.value) as BlockExtensionsConfig['blockLimit'] })}>
        <option value="unlimited">Unbegrenzt</option><option>2</option><option>3</option><option>5</option>
      </select></label>
    </fieldset>
    <p>Sprinte bis zur grauen Kante. Spring ab, setze im Flug mindestens einen Block an die Zielinsel und bleib kurz auf Grün.
      {needsSideWall(run.gap, config.heightOffset) && ' Nutze die vorgezogene blaue Seitenwand für Zwischenlandungen.'}</p>
    <TrainingViewport controller={controller} canvas={canvas}>
      {run.confirmation > 0 && <div role="status" className="bg-emerald-700 px-3 py-2 font-bold text-white">
        Gerettet · {run.placed} gesetzt · {run.peakCps} Peak-Placement-CPS
      </div>}
      <strong>{run.gap}b · {run.wins} Saves aus {run.attempts} Versuchen · {run.rate.toFixed(1)} %</strong>
      <div>{run.placed} gesetzt · {run.peakCps} Peak-Placement-CPS · Stabil {run.stable}/4</div>
      {!run.confirmation && run.feedback}
    </TrainingViewport>
    {controller.phase === 'finished' && <p>Auswertung · {run.wins}/{run.attempts} Saves · Beste Serie {run.bestStreak}
      {' · '}Ø {run.blocksPerSave.value?.toFixed(1) ?? '–'} Blöcke je Save · {run.sessionPeak} Peak-Placement-CPS</p>}
  </section>;
}
