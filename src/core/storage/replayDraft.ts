import type { TickRecorder } from '../physics/mc189';
import { analyzeReplayAnnotations } from '../analytics/replayAnnotator';
import type { PlaylistRun } from '../playlists/model';
import type { ModuleId, SessionResult } from '../types';
import { useAppStore } from './appStore';
import { saveReplay, type SavedReplay } from './replayDb';

export interface ReplayDraft {
  moduleId: ModuleId;
  recorder: TickRecorder;
}

// Keep only the just-finished step reachable during its transition screen. No frames enter Zustand.
const transitions = new WeakMap<PlaylistRun, ReplayDraft>();
export const transitionDraft = (run: PlaylistRun) => transitions.get(run);

// Start the write at match end, even when a rematch skips the summary. Viewing and
// retrying a failed write share the same frozen draft and IndexedDB key.
const matches = new WeakMap<TickRecorder, { replay: SavedReplay; saved: Promise<boolean> }>();
export const matchRecording = (recorder?: TickRecorder) => recorder && matches.get(recorder);

export function record3dSession(result: SessionResult, recorder: TickRecorder) {
  // IndexedDB is independent of the smaller localStorage quota used by the session list.
  if (result.moduleId === 'bedwars' && recorder.hasFullRun) {
    const replay = prepareDraft({ moduleId: result.moduleId, recorder });
    const { arena, outcome } = result.metrics.custom ?? {};
    replay.title = (arena === 'standard' ? 'Standard Arena' : 'Classic Rush') + ' · ' +
      (outcome === 'win' ? 'Sieg' : outcome === 'loss' ? 'Niederlage' : 'Vorzeitig beendet');
    const saved = saveReplay(replay).then(() => true, () => false);
    matches.set(recorder, { replay, saved });
  }
  useAppStore.getState().addSession(result);
  const run = useAppStore.getState().playlistRun;
  if (run && run.phase !== 'active' && run.results.at(-1)?.id === result.id)
    transitions.set(run, { moduleId: result.moduleId, recorder });
  return matchRecording(recorder)?.saved;
}

export function prepareDraft({ recorder, moduleId }: ReplayDraft): SavedReplay {
  const match = matchRecording(recorder);
  if (match) return match.replay;
  const full = recorder.captureFullRun();
  if (!full?.durationTicks) throw new Error('Keine abgeschlossenen Ticks zum Speichern.');
  const annotations = analyzeReplayAnnotations({ ...full, moduleId });
  const date = new Date();
  return {
    ...full, moduleId, annotations, annotationCount: annotations.length,
    id: crypto.randomUUID(), createdAt: date.toISOString(), title: moduleId + ' · ' + date.toLocaleString('de-DE'),
    fov: useAppStore.getState().settings.fov,
  };
}

export async function saveDraft(draft: ReplayDraft) {
  const match = matchRecording(draft.recorder);
  if (match && await match.saved) return match.replay.id;
  return saveReplay(prepareDraft(draft));
}
