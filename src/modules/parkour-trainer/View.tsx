import { fuseTime, TntTimer } from '../TntTimer';
import { useMemo, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { currentStep, playlistConfig } from '../../core/playlists/runtime';
import { arenaOptions } from '../../core/render/roundRun';
import { TrainingController } from '../../core/render/trainingController';
import { useAppStore } from '../../core/storage/appStore';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { courses, type CourseId } from './courses';
import { clock, defaults, names, ParkourRun, resetKeys, slots } from './engine';

export function View() {
  const [config, set] = useState(() => playlistConfig('parkour-trainer', defaults));
  const keys = useAppStore(s => s.keybinds);
  const controller = useMemo(() => {
    const shortcuts = resetKeys(keys);
    return new TrainingController(read => new ParkourRun(config, read, shortcuts), arenaOptions, shortcuts);
  }, [config, keys]);
  const canvas = useTraining(controller);
  const { run } = controller;
  const { splitDelta, records } = run;
  const hotkeys = [keys.hotbar1, keys.hotbar2, keys.hotbar3, keys.hotbar4];
  const { difficulty, length, description, checkpoints } = run.course;
  const tone = { leicht: 'text-emerald-700', mittel: 'text-neutral-800', schwer: 'text-amber-700', extrem: 'text-red-700' };
  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">[13] Parkour-Trainer</h2>
    <fieldset disabled={controller.active || !!currentStep()} className="flex flex-wrap items-center gap-3 [&_select]:border [&_select]:p-1">
      <label className="min-w-0 max-w-full">Kurs <select className="max-w-full" value={config.course}
        onChange={e => set({ ...config, course: e.target.value as CourseId, practiceSegment: undefined })}>
        {Object.entries(courses).map(([id,c]) => <option key={id} value={id}>{c.title} · {c.difficulty} · {c.length}</option>)}
      </select></label>
      <label>Modus <select value={config.mode} onChange={e => set({ ...config, mode: e.target.value === 'timed' ? 'timed' : 'endless' })}>
        <option value="timed">Zeitlauf</option><option value="endless">Unendlich</option>
      </select></label>
      {config.mode === 'endless' && <label className="min-w-0 max-w-full">Übung <select className="max-w-full" value={run.practice ?? -1}
        onChange={e => set({ ...config, practiceSegment: Number(e.target.value) })}>
        <option value={-1}>Ganzer Kurs</option>
        {run.course.segments.map((s,i) => <option key={i} value={i}>{i+1} · {s.hint}</option>)}
      </select></label>}
      {run.practice === undefined && <label><input type="checkbox" checked={config.showPbGhost} onChange={e => set({ ...config, showPbGhost: e.target.checked })} /> PB-Ghost</label>}
    </fieldset>
    <div className="space-y-2 border border-neutral-300 bg-neutral-50 px-3 py-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <strong className={tone[difficulty]}>{difficulty[0].toUpperCase() + difficulty.slice(1)}</strong>
        <span className="capitalize">{length}</span>
        <span>{checkpoints.length} Checkpoints</span>
        <div className="ml-auto flex gap-x-3 text-xs text-neutral-600">
          <span><b>{formatInputCode(run.keys[0])}</b> Checkpoint</span>
          <span><b>{formatInputCode(run.keys[1])}</b> Neustart</span>
          <span><b>{formatInputCode(keys.useItem)}</b> Setzen</span>
        </div>
      </div>
      <p>{description}</p>
      <div className="flex gap-1" role="progressbar" aria-label="Kursfortschritt"
        aria-valuenow={run.done ? run.course.segments.length : run.checkpoint} aria-valuemax={run.course.segments.length}>
        {run.course.segments.map((s, i) => <span key={i} title={s.hint} className={'h-1.5 flex-1 ' +
          (run.done || i < run.checkpoint ? 'bg-emerald-600' : i === run.checkpoint ? 'bg-amber-400' : 'bg-neutral-300')} />)}
      </div>
    </div>
    <TrainingViewport controller={controller} canvas={canvas}>
      <strong>{clock(run.elapsed)} · {run.elapsed} T · PB {records.bestTicks === undefined ? '–' : clock(records.bestTicks)}</strong>
      <div>CP {run.checkpoint}/{checkpoints.length}
        {splitDelta !== undefined && <b className={splitDelta <= 0 ? 'text-green-700' : 'text-red-700'}>
          {' '}{splitDelta > 0 ? '+' : ''}{(splitDelta / 20).toFixed(2)}s</b>}
        {' · '}{run.falls} Stürze · {run.wins} Zieleinläufe</div>
      {!run.done && <div><b className={run.checkpoint === checkpoints.length ? 'text-emerald-700' : 'text-amber-700'}>
        {run.checkpoint === checkpoints.length ? 'Grünes Ziel' : 'Gelber CP ' + (run.checkpoint + 1)}
      </b> · {run.segment.hint} {run.stock.tnt ? fuseTime(run.sim.tntProfile.fuseTicks) : ''} {run.achieved && '✓'}</div>}
      <div className="flex gap-2">{slots.map((item, i) => run.stock[item] !== undefined &&
        <span key={item} className={run.item === item ? 'font-bold underline' : ''}>
          {formatInputCode(hotkeys[i])} {names[item]} ×{item === 'water_bucket' ? Number(run.sim.bucketFull) : run.stock[item]}
        </span>)}
        <TntTimer charges={run.sim.primedTnt} /></div>
      <div>{run.feedback}</div>
    </TrainingViewport>
    <p>CP-Bestzeiten {records.splits.map(clock).join(' · ') || '–'} · Letztes Ziel {run.lastTime === undefined ? '–' : clock(run.lastTime)}</p>
    {records.persistenceFailed && <p role="alert">Bestzeit konnte nur für diese Sitzung gespeichert werden.</p>}
  </section>;
}
