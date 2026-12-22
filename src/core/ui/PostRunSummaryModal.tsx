import { useState } from 'react';
import { duration, personalBest, reportFor } from '../analytics/runReport';
import { useAppStore } from '../storage/appStore';
import { prepareDraft } from '../storage/replayDraft';
import { saveReplay, type SavedReplay } from '../storage/replayDb';
import type { ModuleId } from '../types';
import { Player } from '../../modules/replays/View';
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
  const [replay, setReplay] = useState<SavedReplay>();
  const [watch, show] = useState(false);
  const [saved, mark] = useState<'ready' | 'saving' | 'saved'>('ready');
  const [message, notify] = useState('');
  const history = useAppStore(s => s.sessions);
  const best = session && personalBest(session, history);
  const result = session && reportFor(session);
  async function handleReplay(play: boolean) {
    if (!recorder) return;
    notify('');
    try {
      const current = replay ?? prepareDraft({ moduleId, recorder });
      if (!replay) setReplay(current);
      if (play) show(true);
      else {
        mark('saving');
        await saveReplay(current);
        mark('saved');
      }
    } catch (e) {
      mark('ready');
      notify(e instanceof Error ? e.message : 'Das Replay konnte nicht geladen werden.');
    }
  }
  if (watch && replay) return <Dialog title="Replay" className="watch-dialog" close={() => show(false)}>
    <div className="dialog-body"><Player embedded replay={replay} back={() => show(false)} /></div>
  </Dialog>;
  return <Dialog title="Auswertung" close={back} className="result-dialog">
    <div className="dialog-body">
      <div className="result-title"><strong>{title}</strong>{best && <span className="success">{best}</span>}</div>
      {result ? <>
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
        <button type="button" className="hub-btn small" onClick={() => handleReplay(true)}><Icon name="video" />Replay ansehen</button>
        <button type="button" className="hub-btn small" disabled={saved !== 'ready'} onClick={() => handleReplay(false)}>
          <Icon name="save" />{saved === 'saved' ? 'Replay gespeichert' : saved === 'saving' ? 'Speichert …' : 'Replay speichern'}
        </button>
        {recorder.truncated && <span className="subtle">Letzte fünf Minuten</span>}
      </div>}
      {(message || error) && <p role="alert" className="hub-error">{message || error}</p>}
    </div>
    <footer className="dialog-actions">
      <button className="hub-btn" onClick={back}><Icon name="back" />{backLabel ?? 'Zurück zur Modul-Übersicht'}</button>
      <button className="hub-btn primary" onClick={retry}><Icon name="restart" />Nochmal spielen</button>
    </footer>
  </Dialog>;
}
