import { currentStep, playlistConfig } from '../../core/playlists/runtime';
import { useMemo } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { TrainingController } from '../../core/render/trainingController';
import { useAppStore } from '../../core/storage/appStore';
import { ms, TimingGraph, TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { useBridgeConfig } from './configStore';
import { BridgeRun, GOAL, resetCode, START } from './engine';
import { distances, type BridgeConfig, type BridgeGoal } from './types';

const seconds = (value?: number) => value === undefined ? '–' : (value / 1000).toFixed(2) + ' s';

export function BridgeRhythmView() {
  const { config: base, update } = useBridgeConfig();
  const config = useMemo(() => playlistConfig('bridge-rhythm', base), [base]);
  const keys = useAppStore(s => s.keybinds);
  const controller = useMemo(() => new TrainingController(read => new BridgeRun(config, read), {
    blockColor: (_, b) => b === GOAL ? 0x3fa85b : b === START ? 0xa8c0d4 : 0x7ea9cc,
  }, [resetCode(keys)]), [config]);
  const canvas = useTraining(controller);
  const { run, phase } = controller;
  const { player } = run.sim;
  const { last } = run;
  const race = config.mode === 'target-race';
  const paced = config.mode === 'paced-bridge';
  const avg = phase === 'finished' ? run.averages : null;

  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">3D Fast-Bridging</h2>
    <fieldset disabled={controller.active || !!currentStep()} className="flex flex-wrap items-center gap-3 [&_select]:border [&_select]:p-1">
      <label>Modus <select value={config.mode} onChange={e => update({ mode: e.target.value as BridgeConfig['mode'] })}>
        <option value="free-bridge">Freies Bauen</option>
        <option value="target-race">Zeitlauf</option>
        <option value="paced-bridge">Metronom</option>
      </select></label>
      <label>Achse <select value={config.axis} onChange={e => update({ axis: e.target.value as BridgeConfig['axis'] })}>
        <option value="straight">Gerade</option><option value="diagonal">Diagonal</option>
      </select></label>
      {race ? (
        <label>Distanz <select value={config.raceEndless ? 'endless' : String(config.distance)}
          onChange={e => e.target.value === 'endless'
            ? update({ raceEndless: true })
            : update({ raceEndless: false, distance: Number(e.target.value) as BridgeConfig['distance'] })}>
          {distances.map(d => <option key={d} value={d}>{d} Blöcke</option>)}
          <option value="endless">Unendlich</option>
        </select></label>
      ) : (
        <label>Ziel <select value={config.goal ?? 'endless'}
          onChange={e => update({ goal: e.target.value as BridgeGoal })}>
          <option value="endless">Unendlich</option>
          <option value="30s">30 s</option>
          <option value="60s">60 s</option>
          <option value="50blocks">50 Blöcke</option>
        </select></label>
      )}
      {race && !config.raceEndless && <label className="flex items-center gap-1.5">
        <input type="checkbox" checked={config.showPbGhost !== false}
          onChange={e => update({ showPbGhost: e.target.checked })} />
        PB-Ghost
      </label>}
      {paced && <label>Tempo <input type="range" min="3" max="6.5" step="0.1" value={config.blocksPerSecond}
        onChange={e => update({ blocksPerSecond: Number(e.target.value) })} /> {config.blocksPerSecond.toFixed(1)} Blöcke/s</label>}
    </fieldset>
    <p>Mit {formatInputCode(keys.sneak)} + {formatInputCode(keys.moveBack)} rückwärts zur Kante.
      {' '}Mit {formatInputCode(keys.useItem)} an die Seitenfläche bauen. {formatInputCode(resetCode(keys))} startet den Versuch neu.
      {race && ' Erreiche die grüne Plattform.'}</p>
    <TrainingViewport controller={controller} canvas={canvas}>
      <div>{run.streak} Blöcke · Beste Serie {run.bestStreak} · {run.liveSpeed.toFixed(2)} Blöcke/s</div>
      <div>Yaw {player.yaw.toFixed(2)}° · Pitch {player.pitch.toFixed(2)}° · Start {config.axis === 'straight' ? '0° / 81°' : '45° / 78°'}</div>
      <div>Sneak {ms(last?.sneakDurationMs)} · Kante → Block {ms(last?.edgeToPlaceMs)} · Block → Loslassen {ms(last?.placeToUnsneakMs)}</div>
      {run.raceStart === undefined && <strong>Bereit – ersten Block platzieren</strong>}
      <div>Zeit {seconds(race && !config.raceEndless ? run.raceMs : run.elapsed)}
        {race && !config.raceEndless && ` · Bestzeit ${seconds(run.bestMs)}`}</div>
      {paced && <div>Taktabweichung {(last?.beatDeltaMs ?? 0) > 0 && '+'}{ms(last?.beatDeltaMs)}</div>}
      {run.lastError && <div>{run.lastError}</div>}
      {run.lastFall && <div className={run.timeline < run.bannerUntil ? 'bg-red-100 p-1 font-bold' : ''}>
        Letzter Fall · {run.lastFall}
        {run.lastFailClip && ` · [${formatInputCode(controller.replayShortcut)}] Letzte 3s in 0.25×`}
      </div>}
    </TrainingViewport>
    {avg && <section className="space-y-2 border-t pt-2">
      <h3 className="font-semibold">{run.done ? 'Ziel erreicht' : 'Auswertung'} · {run.blocks.length} Blöcke · {run.falls} Stürze</h3>
      {race && <p>Zielzeit {run.done ? seconds(run.raceMs) : '–'} · Bestzeit {seconds(run.bestMs)}</p>}
      <p>Ø {avg.speed.toFixed(2)} Blöcke/s · Ø Sneak {ms(avg.sneak)} · Ø Block → Loslassen {ms(avg.release)} · Beste Serie {run.bestStreak}</p>
      <h4>Fehler nach Ursache</h4>
      {Object.keys(run.errors).length === 0 && <p>Keine Fehler</p>}
      {Object.entries(run.errors).map(([reason, count]) => <div key={reason}>{reason} × {count}</div>)}
      <TimingGraph label="Blockintervalle" samples={run.blocks.map(b => b.blockIntervalMs)} />
    </section>}
  </section>;
}
