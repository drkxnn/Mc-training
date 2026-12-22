import { useState } from 'react';
import { duration, personalBest, reportFor } from '../analytics/runReport';
import { useAppStore } from '../storage/appStore';
import type { SavedReplay } from '../storage/replayDb';
import { useReplayDraft } from '../../ui/ReplaySave';
import type { ModuleId } from '../types';
import { Player } from '../../modules/replays/View';
import { MatchReport } from '../../modules/bedwars/MatchReport';
import { Dialog, Icon } from './HubElements';
import type { RunOutcome } from './gameSession';

interface Props {
  title: string;
  moduleId: ModuleId;
  outcome: RunOutcome;
  retry: () => void;
  back: () => void;
  backLabel?: string;
}

export function PostRunSummaryModal({ moduleId, title, outcome, retry, back, backLabel }: Props) {
  const { session, recorder, error } = outcome;
  const recording = useReplayDraft(recorder && { moduleId, recorder });
  const [replay, watch] = useState<SavedReplay>();
  const history = useAppStore(s => s.sessions);
  const match = moduleId === 'bedwars' && session;
  const best = !match && session && personalBest(session, history);
  const result = !match && session && reportFor(session);
  if (replay) return <Dialog title="Replay" className="watch-dialog" close={() => watch(undefined)}>
    <div className="dialog-body"><Player embedded replay={replay} back={() => watch(undefined)} /></div>
  </Dialog>;
  return <Dialog title="Auswertung" close={back} className="result-dialog">
    <div className="dialog-body">
      <div className="result-title"><strong>{title}</strong>{best && <span className="success">{best}</span>}</div>
      {match ? <MatchReport session={match} /> : result ? <>
        <dl className="result-metrics">
          {result.cards.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        {result.extra.length > 0 && <dl className="result-more">
          {result.extra.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>}
        <section className="run-tips"><h3>Für den nächsten Lauf</h3>
          {result.tips.map(tip => <p key={tip}>{tip}</p>)}
        </section>
      </> : <p className="subtle">{duration(outcome.durationMs ?? 0)} · Noch kein gewerteter Versuch. Dieser Lauf zählt nicht zu deiner Statistik.</p>}
      {recorder?.hasFullRun && <div className="replay-buttons">
        <button type="button" className="hub-btn small" onClick={() => watch(recording.preview())}><Icon name="video" />Replay ansehen</button>
        <button type="button" className="hub-btn small" disabled={recording.busy || !!recording.id} onClick={recording.save}>
          <Icon name="save" />{recording.id ? 'Replay gespeichert' : recording.busy ? 'Speichert …' : 'Replay speichern'}
        </button>
        {recorder.truncated && <span className="subtle">Letzte fünf Minuten</span>}
      </div>}
      {recording.error && <p role="alert" className="hub-error">{recording.error}</p>}
      {error && <p role="alert" className="hub-error">{error}</p>}
    </div>
    <footer className="dialog-actions">
      <button className="hub-btn" onClick={back}><Icon name="back" />{backLabel ?? (match ? 'Zurück' : 'Zurück zur Modul-Übersicht')}</button>
      <button className="hub-btn primary" onClick={retry}><Icon name="restart" />Nochmal spielen</button>
    </footer>
  </Dialog>;
}
