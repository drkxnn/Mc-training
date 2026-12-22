import { useMemo } from 'react';
import { useDrill, useModeConfig } from '../../core/ui/gameSession';
import { formatInputCode } from '../../core/input/inputManager';
import { useAppStore } from '../../core/storage/appStore';
import { McHotbar } from '../../core/ui/McHotbar';
import { seconds } from '../../ui/TrainingViewport';
import { HotkeyDrillEngine } from './engine';

export function HotkeyDrillView() {
  const config = useModeConfig('hotkey-drill');
  const keys = useAppStore(s => s.keybinds);
  const engine = useMemo(() => new HotkeyDrillEngine(config), [config]);
  const s = useDrill(engine, () => {}, () => engine.start(true));
  const prompt = s.activePrompt;

  return <section className="flat-game">
    <div className="flat-hud">
      <strong>{seconds(s.remainingMs ?? s.elapsedMs)}</strong>
      <span>{s.promptsCompleted}{s.targetPrompts ? ' / ' + s.targetPrompts : ''} Aufgaben</span>
      <span>{s.liveAccuracyPercent} % richtig</span><span>Serie {s.streak}</span>
    </div>
    <div className="hotkey-task">
      {prompt && <>
        <p className="subtle">{prompt.comboName ?? 'Wechsle zu'}</p>
        <h2>{prompt.label}</h2>
        {config.showSlotHint && <kbd>{formatInputCode(keys[prompt.expectedAction])}</kbd>}
        {s.sneakHoldRequired && <p className={s.isSneakHeld ? 'success' : 'hub-error'}>{formatInputCode(keys.sneak)} halten</p>}
        {prompt.comboSteps && <ol className="combo-steps">{prompt.comboSteps.map((step, index) =>
          <li key={index} aria-current={index === prompt.comboStepIndex}>{step.label}</li>)}</ol>}
        <div className="mt-7"><McHotbar inline active={s.currentSlot ?? 0}
          target={config.showSlotHint ? prompt.expectedSlot : null} names={config.slots.map(slot => slot.name)}
          items={config.slots.map(({ role, enabled }) => !enabled ? 'hand' : role === 'projectile' ? 'fireball'
            : role === 'utility' ? 'ender_pearl' : role === 'extra' ? 'hand' : role)} /></div>
      </>}
      <p className={'flat-feedback ' + (s.lastFeedback?.type ?? '')}>{s.lastFeedback?.message}</p>
    </div>
  </section>;
}
