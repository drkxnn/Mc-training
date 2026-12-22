import { useMemo, useRef } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { useAppStore } from '../../core/storage/appStore';
import { useDrill, useModeConfig } from '../../core/ui/gameSession';
import { seconds } from '../../ui/TrainingViewport';
import { CpsEngine } from './engine';

export function CpsView() {
  const config = useModeConfig('cps-drift');
  const target = useRef<HTMLDivElement>(null);
  const key = useAppStore(s => s.keybinds[config.cpsButton]);
  const engine = useMemo(() => new CpsEngine(config), [config]);
  const s = useDrill(engine, () => engine.bindTargetElement(target.current), () => engine.prepareCpsTest());
  const x = s.cpsMovingTarget ? s.targetX : s.anchorX ?? s.arenaWidth / 2;
  const y = s.cpsMovingTarget ? s.targetY : s.anchorY ?? s.arenaHeight / 2;

  return <section className="flat-game">
    <div className="flat-hud">
      <strong>{seconds(s.cpsEndless ? s.cpsElapsedMs : s.cpsRemainingMs)}</strong>
      <span>{s.currentCps} CPS</span><span>Spitze {s.peakCps} CPS</span>
      <span>{s.liveStabilityPercent} % Konstanz</span><span>Ø {s.liveAvgDriftPx} px Drift</span>
    </div>
    <div className="cps-task">
      <p>{s.phase === 'ready' ? 'Erster Klick mit ' + formatInputCode(key) + ' startet die Messung'
        : s.cpsMovingTarget ? s.liveTargetHitPercent + ' % im Ziel' : s.totalClicks + ' Klicks'}</p>
      <div ref={target} className="cps-target" onContextMenu={e => e.preventDefault()}>
        <svg aria-label="Klickfeld" viewBox={'0 0 ' + s.arenaWidth + ' ' + s.arenaHeight}>
          <circle cx={x} cy={y} r={s.targetRadius} fill="var(--tint)" stroke="var(--accent)" strokeWidth="1.5" />
          <circle cx={x} cy={y} r="5" fill="var(--accent)" />
          {s.recentClicks.map(click => <circle key={click.index} cx={click.x} cy={click.y} r="1.7"
            fill={click.insideTarget ? '#16a480' : '#e66554'} opacity=".65" />)}
        </svg>
      </div>
    </div>
  </section>;
}
