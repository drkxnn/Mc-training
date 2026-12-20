import { useMemo, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { currentStep, playlistConfig } from '../../core/playlists/runtime';
import { arenaOptions } from '../../core/render/roundRun';
import { TrainingController } from '../../core/render/trainingController';
import { useAppStore } from '../../core/storage/appStore';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { CHECKPOINT, courses, WALL, type CourseId } from './courses';
import { clock, defaults, names, ParkourRun, resetKeys, slots } from './engine';

export function View() {
  const [config, set] = useState(() => playlistConfig('parkour-trainer', defaults));
  const keys = useAppStore(s => s.keybinds);
  const controller = useMemo(() => {
    const shortcuts = resetKeys(keys);
    return new TrainingController(read => new ParkourRun(config, read, shortcuts), {
      blockColor: (pos, b) => b === CHECKPOINT ? 0xf7cb49 : b === WALL ? 0x8999af : arenaOptions.blockColor(pos, b),
    }, shortcuts);
  }, [config, keys]);
  const canvas = useTraining(controller);
  const { run } = controller;
  const { splitDelta, records } = run;
  const hotkeys = [keys.hotbar1, keys.hotbar2, keys.hotbar3, keys.hotbar4];
  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">[13] Parkour-Trainer</h2>
    <fieldset disabled={controller.active || !!currentStep()} className="flex flex-wrap items-center gap-3 [&_select]:border [&_select]:p-1">
      <label>Kurs <select value={config.course} onChange={e => set({ ...config, course: e.target.value as CourseId, practiceSegment: undefined })}>
        {Object.entries(courses).map(([id,c]) => <option key={id} value={id}>{c.title}</option>)}
      </select></label>
      <label>Modus <select value={config.mode} onChange={e => set({ ...config, mode: e.target.value === 'timed' ? 'timed' : 'endless' })}>
        <option value="timed">Zeitlauf</option><option value="endless">Unendlich</option>
      </select></label>
      {config.mode === 'endless' && <label>Übung <select value={run.practice ?? -1}
        onChange={e => set({ ...config, practiceSegment: Number(e.target.value) })}>
        <option value={-1}>Ganzer Kurs</option>
        {run.course.segments.map((s,i) => <option key={i} value={i}>{i+1} · {s.hint}</option>)}
      </select></label>}
      {run.practice === undefined && <label><input type="checkbox" checked={config.showPbGhost} onChange={e => set({ ...config, showPbGhost: e.target.checked })} /> PB-Ghost</label>}
    </fieldset>
    <p>Gelbe Checkpoints der Reihe nach erreichen, dann ins grüne Ziel. {formatInputCode(run.keys[0])} zum Checkpoint · {formatInputCode(run.keys[1])} Neustart · {formatInputCode(keys.useItem)} setzen</p>
    <TrainingViewport controller={controller} canvas={canvas}>
      <strong>{clock(run.elapsed)} · {run.elapsed} T · PB {records.bestTicks === undefined ? '–' : clock(records.bestTicks)}</strong>
      <div>CP {run.checkpoint}/{run.course.segments.length-1}
        {splitDelta !== undefined && <b className={splitDelta <= 0 ? 'text-green-700' : 'text-red-700'}>
          {' '}{splitDelta > 0 ? '+' : ''}{(splitDelta / 20).toFixed(2)}s</b>}
        {' · '}{run.falls} Stürze · {run.wins} Zieleinläufe</div>
      {!run.done && <div>{run.segment.hint} {run.achieved && '✓'}</div>}
      <div className="flex gap-2">{slots.map((item, i) => run.stock[item] !== undefined &&
        <span key={item} className={run.item === item ? 'font-bold underline' : ''}>
          {formatInputCode(hotkeys[i])} {names[item]} ×{item === 'water_bucket' ? Number(run.sim.bucketFull) : run.stock[item]}
        </span>)}
        {run.sim.primedTnt.map(t => <span key={t.id}>Explosion in {t.fuse + 1} T</span>)}</div>
      <div>{run.feedback}</div>
    </TrainingViewport>
    <p>CP-Bestzeiten {records.splits.map(clock).join(' · ') || '–'} · Letztes Ziel {run.lastTime === undefined ? '–' : clock(run.lastTime)}</p>
    {records.persistenceFailed && <p role="alert">Bestzeit konnte nur für diese Sitzung gespeichert werden.</p>}
  </section>;
}
