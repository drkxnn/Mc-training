import { SmartBotSkillSelect } from '../SmartBotSkillSelect';
import { currentStep, playlistConfig } from '../../core/playlists/runtime';
import { useMemo, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { TrainingController } from '../../core/render/trainingController';
import { useAppStore } from '../../core/storage/appStore';
import { ms, TimingGraph, TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { defaults, vanilla, WALL, type CombatConfig, type Knockback } from './arena';
import { CombatRun } from './engine';

const sliders: [keyof Knockback, string, number, number][] = [
  ['knockbackHorizontal', 'Horizontal', 0, 1],
  ['knockbackVertical', 'Vertikal', 0, 0.4],
  ['knockbackExtraHorizontal', 'Sprint-Bonus', 0, 1],
  ['knockbackFriction', 'KB-Friction', 1, 4],
];

export function CombatView() {
  const [config, setConfig] = useState<CombatConfig>(() => playlistConfig('combat-duel', defaults));
  const keys = useAppStore(s => s.keybinds);
  const controller = useMemo(() => new TrainingController(read => new CombatRun(config, read), {
    blockColor: (_, b) => b === WALL ? 0x7ea9cc : 0xa8c0d4,
  }), [config]);
  const canvas = useTraining(controller);
  const { run, phase } = controller;
  const { sim, last } = run;
  const stats = phase === 'finished' ? run.stats : null;
  const tips = {
    'w-tap': formatInputCode(keys.moveForward) + ' nach dem Treffer kurz loslassen und erneut drücken.',
    's-tap': formatInputCode(keys.moveBack) + ' nach dem Treffer kurz antippen.',
    'block-hit': 'Nach dem Treffer kurz mit ' + formatInputCode(keys.useItem) + ' blocken.',
    free: 'Alle drei Reset-Techniken zählen.',
  };

  return <section className="space-y-3 text-sm">
    <fieldset disabled={controller.active || !!currentStep()} className="flex flex-wrap items-center gap-3 [&_select]:border [&_select]:p-1">
      <label><input type="checkbox" checked={config.smartBotAi}
        onChange={e => setConfig({ ...config, smartBotAi: e.target.checked })} /> Smart-Bot-KI</label>
      {config.smartBotAi && <SmartBotSkillSelect value={config.smartBotSkill}
        onChange={smartBotSkill => setConfig({ ...config, smartBotSkill })} />}
      <label>Bot <select value={config.bot} onChange={e => setConfig({ ...config, bot: e.target.value as CombatConfig['bot'] })}>
        <option value="approach">Direkter Anlauf</option><option value="strafe">Strafe</option><option value="trade">Trade</option>
      </select></label>
      <label>Fokus <select value={config.focus} onChange={e => setConfig({ ...config, focus: e.target.value as CombatConfig['focus'] })}>
        <option value="w-tap">W-Tap</option><option value="s-tap">S-Tap</option>
        <option value="block-hit">Block-Hit</option><option value="free">Frei</option>
      </select></label>
      <label>Ziel <select value={config.goal} onChange={e => setConfig({ ...config, goal: e.target.value as CombatConfig['goal'] })}>
        <option value="20s">20 s</option><option value="30s">30 s</option><option value="60s">60 s</option>
        <option value="20hits">20 Treffer</option><option value="40hits">40 Treffer</option>
        <option value="endless">Unendlich</option>
      </select></label>
      <label><input type="checkbox" checked={config.proximityCounterHit}
        onChange={e => setConfig({ ...config, proximityCounterHit: e.target.checked })} /> Zu-nah-Treffer</label>
      <label>Reichweite {config.proximityHitRange.toFixed(1)} Blöcke
        <input type="range" min="1.2" max="3" step="0.1" disabled={!config.proximityCounterHit}
          value={config.proximityHitRange} onChange={e => setConfig({ ...config, proximityHitRange: Number(e.target.value) })} />
      </label>
      <details className="basis-full">
        <summary className="cursor-pointer">Knockback · {config.profile === vanilla ? 'Vanilla 1.8.9' : 'Angepasst'}</summary>
        <div className="mt-2 flex flex-wrap gap-4">
          {sliders.map(([key, label, min, max]) => <label key={key}>{label} {config.profile[key].toFixed(2)}
            <input className="block" type="range" min={min} max={max} step="0.01" value={config.profile[key]}
              onChange={e => setConfig({ ...config, profile: { ...config.profile, [key]: Number(e.target.value) } })} />
          </label>)}
          <button className="border px-2" onClick={() => setConfig({ ...config, profile: vanilla })}>Vanilla 1.8.9 wiederherstellen</button>
        </div>
      </details>
    </fieldset>
    <p>Sprint mit {formatInputCode(keys.sprint)} · Angriff mit {formatInputCode(keys.attack)} · {tips[config.focus]}</p>
    <TrainingViewport controller={controller} canvas={canvas}>
      <strong>SPRINT-KB: {sim.player.serverSprintState ? 'BEREIT' : 'RESET NÖTIG'}</strong>
      <span> · Abstand {run.spacing.toFixed(2)} Blöcke</span>
      <div className={sim.player.hurtTime > 0 ? 'bg-red-100 font-bold text-red-900' : ''}>
        {run.incoming} Gegentreffer {config.proximityCounterHit &&
          <>· {run.spacingHits} Spacing-Hits · Mitte zu Mitte {run.proximity.toFixed(2)} Blöcke</>}
        {sim.player.hurtTime > 0 && ' · ' + run.lastFailReason}
      </div>
      <div>Dummy · Schutz <progress aria-label="Schutzzeit des Dummys" max={run.hurtWindow} value={run.hurtTicks} /> {run.hurtTicks} / {run.hurtWindow} Ticks</div>
      <div>{run.hits.length}{run.hitGoal && ' / ' + run.hitGoal} Treffer · Combo {run.combo} · Sprint-Serie {run.sprintChain}
        {run.durationMs
          ? ' · ' + ((run.durationMs - run.elapsed) / 1000).toFixed(1) + ' s übrig'
          : ' · ' + (run.elapsed / 1000).toFixed(1) + ' s'}</div>
      {last && <>
        <div>{last.kb} {last.critical && '· Crit'} · {last.distance.toFixed(2)} Blöcke · {last.technique ?? 'Kein Tap'}</div>
        <div>Reset-Delay {ms(last.resetDelayMs)} · Dauer {ms(last.releaseMs)} {last.sprintResetMs !== undefined && '· Reset bestätigt'}</div>
      </>}
      {run.elapsed < run.penaltyUntil && <strong className="text-red-800">10T Miss-Penalty · {sim.leftClickCounter} Ticks übrig</strong>}
    </TrainingViewport>
    {stats && <section className="space-y-2 border-t pt-2">
      <h3 className="font-semibold">Auswertung · Score {stats.score} · {run.hits.length} Treffer · {stats.critical} Crits</h3>
      <p>Sprint-KB-Quote {stats.sprintPercent.toFixed(1)} % · Trefferquote {stats.accuracy.toFixed(1)} % · {run.penalties} Miss-Penalties</p>
      <p>Ø Reset-Delay {ms(stats.avgDelayMs)} · Ø Release-Dauer {ms(stats.avgReleaseMs)} · Ø Distanz {stats.avgDistance?.toFixed(2) ?? '–'} Blöcke</p>
      <p>Längste Combo {run.bestCombo} · Längste Sprint-Serie {run.bestChain} · {run.incoming} Gegentreffer · {stats.focused} bestätigte Resets im Fokus</p>
      {config.proximityCounterHit && <p>{run.spacingHits} Spacing-Hits bei ≤ {config.proximityHitRange.toFixed(1)} Blöcken</p>}
      <TimingGraph label="Reset-Delays" samples={run.hits.map(h => h.resetDelayMs)} />
    </section>}
  </section>;
}
