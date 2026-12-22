import { useState } from 'react';
import { useAppStore } from '../storage/appStore';
import { isTrainingSession } from '../storage/sessionIdentity';
import { modeOf } from '../analytics/runReport';
import type { ModuleContract } from '../types';
import { GameStage } from './GameStage';
import { PreviewRow } from './HubElements';
import { ModeArtwork } from './ModeArtwork';
import { ModuleSettingsModal } from './ModuleSettingsModal';
import { PostRunSummaryModal } from './PostRunSummaryModal';
import { previewsFor, type ModePreview, type TrainingId } from './modeCatalog';
import { configuredMode, goalLabel, modeKey, validationMessage } from './modeConfig';
import type { RunOutcome } from './gameSession';

type Active = { mode: ModePreview } & (
  { page: 'settings' | 'play' } | { page: 'summary'; outcome: RunOutcome }
);

export function ModuleHubShell({ module }: { module: ModuleContract }) {
  const id = module.id as TrainingId;
  const options = useAppStore(s => s.modeOptions);
  const sessions = useAppStore(s => s.sessions);
  const [active, set] = useState<Active>();
  const back = () => set(undefined);
  const play = (mode: ModePreview) => {
    const error = validationMessage(id, mode.id, options[modeKey(id, mode.id)] ?? {});
    set({ page: error ? 'settings' : 'play', mode });
  };
  return <section className="module-hub">
    <header className="page-heading">
      <span className="eyebrow">{module.dimension === '3d' ? '3D-Training' : '2D- & Mechanik-Drills'}</span>
      <h2>{module.name}</h2>
      <p>Wähle eine Übung zum Starten. Mit dem Zahnrad passt du sie an. Esc pausiert den Lauf.</p>
    </header>
    <div className="mode-list">
      {previewsFor(id).map(mode => {
        const config = configuredMode(id, mode.id, options[modeKey(id, mode.id)]);
        const runs = sessions.filter(s => isTrainingSession(s) && s.moduleId === id && modeOf(s) === mode.id);
        const tags = [goalLabel(id, mode.id, config), ...(mode.tags ?? [])];
        if ('arena' in config) {
          tags.push(config.arena === 'classic' ? 'Classic Rush' : 'Standard Arena', config.speed === 'fast' ? 'Fast Iron' : 'Slow Iron');
          if (config.defense) tags.push('Mit Defense');
          if (config.autoRematch) tags.push('Auto-Rematch');
          const outcomes = runs.map(s => s.metrics.custom?.outcome).filter(v => v === 'win' || v === 'loss');
          if (outcomes.length) tags.push('Siege ' + outcomes.filter(v => v === 'win').length + ' / ' + outcomes.length);
        } else if (runs.length) {
          const best = Math.max(...runs.map(s => s.metrics.accuracyPercent));
          tags.push('Bestwert ' + best.toFixed(1).replace('.', ',') + ' %');
        }
        return <PreviewRow key={mode.id} title={mode.title} description={mode.description}
          preview={<ModeArtwork id={id} mode={mode.id} />}
          tags={tags}
          start={() => play(mode)} edit={() => set({ page: 'settings', mode })} />;
      })}
    </div>
    {active?.page === 'settings' && <ModuleSettingsModal id={id} mode={active.mode} close={back} />}
    {active?.page === 'play' && <GameStage module={module} mode={active.mode} onExit={back}
      onFinish={outcome => set({ page: 'summary', mode: active.mode, outcome })} />}
    {active?.page === 'summary' && <PostRunSummaryModal title={active.mode.title} moduleId={module.id}
      outcome={active.outcome} retry={() => play(active.mode)} back={back} />}
  </section>;
}
