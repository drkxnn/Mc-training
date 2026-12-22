import { useState } from 'react';
import { getModuleById } from '../../core/registry/moduleRegistry';
import { useAppStore } from '../../core/storage/appStore';
import type { SessionResult } from '../../core/types';
import { Dialog, Icon } from '../../core/ui/HubElements';
import { percent, timeLabel } from './model';

function dateLabel(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '–' : date.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
}

export function History({ recent }: { recent: SessionResult[] }) {
  const [pending, confirm] = useState<SessionResult | 'all'>();
  const close = () => confirm(undefined);
  function remove() {
    if (pending === 'all') useAppStore.getState().clearSessions();
    else if (pending) useAppStore.getState().deleteSession(pending.id);
    close();
  }
  if (!recent.length) return null;
  return <details className="training-history">
    <summary>Letzte Sessions</summary>
    <ol>{recent.map(session => {
      const title = getModuleById(session.moduleId)?.name ?? session.moduleId;
      return <li key={session.id}>
        <div><strong>{title}</strong>
          <p className="subtle">{dateLabel(session.endedAt)} · {timeLabel(session.durationMs)}
            {session.metrics.custom?.endless && ' · Unendlich'}</p>
        </div>
        <div className="history-scores">
          <span>{session.score.toLocaleString('de-DE')} Pkt.</span>
          <span>{percent(session.metrics.accuracyPercent)}</span>
          {session.metrics.avgDeltaMs !== null && <span>Ø {Math.round(session.metrics.avgDeltaMs)} ms</span>}
        </div>
        <button className="icon-btn" type="button" title="Session löschen" aria-label={'Session löschen · ' + title}
          onClick={() => confirm(session)}><Icon name="trash" /></button>
      </li>;
    })}</ol>
    <button className="hub-btn small quiet danger" type="button" onClick={() => confirm('all')}>Alle Sessions löschen</button>
    {pending && <Dialog title={pending === 'all' ? 'Alle Sessions löschen?' : 'Diese Session löschen?'} close={close}>
      <div className="dialog-body">
        <p>{pending === 'all' ? 'Das entfernt den gesamten gespeicherten Trainingsverlauf auf diesem Gerät.' :
          'Der Lauf vom ' + dateLabel(pending.endedAt) + ' wird aus dem Verlauf entfernt.'}</p>
        <p className="subtle">Gespeicherte Replays bleiben erhalten.</p>
      </div>
      <footer className="dialog-actions">
        <button type="button" className="hub-btn" onClick={close}>Abbrechen</button>
        <button type="button" className="hub-btn danger" onClick={remove}>Endgültig löschen</button>
      </footer>
    </Dialog>}
  </details>;
}
