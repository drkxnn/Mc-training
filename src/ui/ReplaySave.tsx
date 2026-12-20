import { createContext, useContext, useState } from 'react';
import { saveDraft, type ReplayDraft } from '../core/storage/replayDraft';

export const OpenReplay = createContext<(id: string) => void>(() => {});

export function ReplaySave(result: ReplayDraft) {
  // Changing settings can rebuild the arena preview while this result is still visible.
  const [draft] = useState(result);
  const open = useContext(OpenReplay);
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, report] = useState('');
  return <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
    {id ? <>Gespeichert <button className="underline" onClick={() => open(id)}>Im Replay-Player öffnen</button></> :
      <button className="border border-neutral-400 px-3 py-1 hover:bg-neutral-100" disabled={busy} onClick={async () => {
        setBusy(true);
        report('');
        try { setId(await saveDraft(draft)); }
        catch (e) { report('Replay konnte nicht gespeichert werden. ' + String(e)); }
        finally { setBusy(false); }
      }}>{busy ? 'Speichert…' : 'Replay speichern'}</button>}
    {error || (draft.recorder.truncated && 'Letzte 5 Minuten')}
  </div>;
}
