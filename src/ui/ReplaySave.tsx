import { createContext, useContext, useEffect, useState } from 'react';
import { matchRecording, prepareDraft, type ReplayDraft } from '../core/storage/replayDraft';
import { saveReplay, type SavedReplay } from '../core/storage/replayDb';

export const OpenReplay = createContext<(id: string) => void>(() => {});

/** Ordinary runs prepare recordings on demand. A completed match can already be writing to IndexedDB. */
export function useReplayDraft(result?: ReplayDraft) {
  // Changing settings can rebuild the arena preview while this result is still visible.
  const [draft] = useState(result);
  const recording = matchRecording(draft?.recorder);
  const [replay, setReplay] = useState<SavedReplay | undefined>(recording?.replay);
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(!!recording);
  const [error, report] = useState('');
  useEffect(() => {
    if (!recording) return;
    let active = true;
    void recording.saved.then(ok => {
      if (!active) return;
      if (ok) setId(recording.replay.id);
      else report('Automatisches Speichern fehlgeschlagen. Prüfe den Browserspeicher und versuche es erneut.');
      setBusy(false);
    });
    return () => { active = false; };
  }, [recording]);
  function preview() {
    if (!draft || replay) return replay;
    try {
      const current = prepareDraft(draft);
      setReplay(current);
      return current;
    } catch (e) {
      report(e instanceof Error ? e.message : 'Das Replay konnte nicht geladen werden.');
    }
  }
  async function save() {
    if (!draft || busy || id) return;
    const current = preview();
    if (!current) return;
    setBusy(true);
    report('');
    try { setId(await saveReplay(current)); }
    catch (e) { report('Replay konnte nicht gespeichert werden. ' + String(e)); }
    finally { setBusy(false); }
  }
  return { preview, save, busy, error, id, truncated: draft?.recorder.truncated };
}

export function ReplaySave(result: ReplayDraft) {
  const open = useContext(OpenReplay);
  const { save, busy, error, id, truncated } = useReplayDraft(result);
  return <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
    {id ? <>Gespeichert <button className="underline" onClick={() => open(id)}>Im Replay-Player öffnen</button></> :
      <button className="border border-neutral-400 px-3 py-1 hover:bg-neutral-100" disabled={busy} onClick={save}>
        {busy ? 'Speichert…' : 'Replay speichern'}</button>}
    {error || (truncated && 'Letzte 5 Minuten')}
  </div>;
}
