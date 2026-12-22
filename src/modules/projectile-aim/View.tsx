import { useMemo, useRef } from 'react';
import { useDrill, useModeConfig } from '../../core/ui/gameSession';
import { projectileBar } from '../../core/ui/hotbar';
import { GameCanvas, seconds } from '../../ui/TrainingViewport';
import { ProjectileAimEngine } from './engine';

export function ProjectileAimView() {
  const config = useModeConfig('projectile-aim');
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useMemo(() => new ProjectileAimEngine(config), [config]);
  const s = useDrill(engine, () => engine.bindCanvas(canvas.current), () => engine.start());
  return <GameCanvas canvas={canvas} hotbar={projectileBar(config.mode, config.weapon, s.activeWeapon)}>
    <strong>{seconds(s.remainingMs ?? s.elapsedMs)} · {s.progressCount}{s.progressGoal && ' / ' + s.progressGoal}
      {' '}{config.mode === 'fireball-deflect' ? 'abgewehrt' : config.mode === 'bridge-runner' ? 'Kills' : 'Treffer'}</strong>
    {config.mode === 'fireball-deflect'
      ? <div>{s.deflectRatePercent ?? '–'} % Abwehr · {s.returnHits} zurückgetroffen</div>
      : <>
        <div>{s.accuracyPercent} % Trefferquote · {s.targetDistanceBlocks.toFixed(1)} Blöcke</div>
        {s.bowDrawing && <div>Bogenspannung <progress max={1} value={s.bowChargeNormalized} /> {s.bowChargeTicks} T</div>}
        {s.fireballCooldownTicks > 0 && <div>Feuerball in {s.fireballCooldownTicks} T</div>}
      </>}
    <div>{s.underchargeNotice || s.lastFeedback}</div>
  </GameCanvas>;
}
