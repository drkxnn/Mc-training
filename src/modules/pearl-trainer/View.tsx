import { useMemo, useRef } from 'react';
import { useDrill, useModeConfig } from '../../core/ui/gameSession';
import { pearlBar } from '../../core/ui/hotbar';
import { GameCanvas, seconds } from '../../ui/TrainingViewport';
import { PearlTrainerEngine } from './engine';

export function PearlTrainerView() {
  const config = useModeConfig('pearl-trainer');
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useMemo(() => new PearlTrainerEngine(config), [config]);
  const s = useDrill(engine, () => engine.bindCanvas(canvas.current), () => engine.start());
  const target = s.switchRequiredPending ? config.hotbar.pearlSlot : s.clutchWindowActive ? config.hotbar.blocksSlot : null;

  return <GameCanvas canvas={canvas} hotbar={{ ...pearlBar(config.hotbar, s.activeSlot), target }}
    replay={s.replay} repeat={() => engine.restartFailReplay()} close={() => engine.stopFailReplay()}
    scoreboard={{ title: 'ENDERPERLE', rows: [
      ['Zeit', seconds(s.elapsedMs), 'cyan'],
      config.mode === 'progressive-platforms' ? ['Level', s.level + '/' + s.maxLevels]
        : ['Versuch', s.roundIndex + (s.totalRounds ? '/' + s.totalRounds : '')],
      ['Gerettet', s.successRatePercent + ' %'],
    ] }}
    summary={<strong>{seconds(s.elapsedMs)} · {config.mode === 'progressive-platforms'
      ? 'Level ' + s.level + '/' + s.maxLevels : 'Versuch ' + s.roundIndex + (s.totalRounds ? '/' + s.totalRounds : '')}
      {' · '}{s.successRatePercent} % gerettet</strong>}>
    <div>{s.targetDistanceBlocks.toFixed(1)} Blöcke · Ziel {s.platformSizeLabel}
      {s.levelLivesRemaining !== null && ' · ' + s.levelLivesRemaining + ' Leben'}</div>
    {s.switchRequiredPending && <div>Zur Perle wechseln</div>}
    {s.flickTimerRemainingMs !== null && !s.pearlInFlight && <div>Wurf in {seconds(s.flickTimerRemainingMs)}</div>}
    <div>{s.statusBanner || s.lastDiagnosis?.headline}</div>
  </GameCanvas>;
}
