import { useMemo, useRef } from 'react';
import { useDrill, useModeConfig } from '../../core/ui/gameSession';
import { GameCanvas, seconds } from '../../ui/TrainingViewport';
import { AimTrackingEngine } from './engine';

export function AimTrackingView() {
  const config = useModeConfig('aim-tracking');
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useMemo(() => new AimTrackingEngine(config), [config]);
  const s = useDrill(engine, () => {
    engine.bindCanvas(canvas.current);
    engine.setHitboxes(config.showHitboxes, config.showExpanded);
  }, () => engine.start());

  return <GameCanvas canvas={canvas} hotbar={{ active: 1, items: ['sword'] }}
    scoreboard={{ title: 'AIM TRACKING', rows: [
      ['Zeit', seconds(s.isEndless ? s.elapsedMs : s.remainingMs), 'cyan'], ['Am Ziel', s.liveTimeOnTargetPercent + ' %'],
      ['Spacing', s.liveSpacingPercent + ' %'], ['Beides', s.liveCombinedPercent + ' %'],
    ] }}
    summary={<>
      <strong>{seconds(s.isEndless ? s.elapsedMs : s.remainingMs)} · {s.liveTimeOnTargetPercent} % am Ziel</strong>
      <div>Spacing {s.liveSpacingPercent} % · Beides {s.liveCombinedPercent} %</div>
    </>}>
    <div>{s.distanceBlocks} Blöcke · {s.inOptimalSpacing ? 'Im Bereich' : s.distanceBlocks < 2.5 ? 'Abstand vergrößern' : 'Näher heran'}</div>
    {s.clickTracking && <div>{s.clickHits} Treffer · {s.hitCooldownReady ? 'Schlag bereit' : 'Schutzzeit'}</div>}
  </GameCanvas>;
}
