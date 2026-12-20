import type { TickRecorder } from '../physics/mc189';
import { analyzeReplayAnnotations } from '../analytics/replayAnnotator';
import type { PlaylistRun } from '../playlists/model';
import type { ModuleId, SessionResult } from '../types';
import { useAppStore } from './appStore';
import { saveReplay } from './replayDb';

export interface ReplayDraft {
  moduleId: ModuleId;
  recorder: TickRecorder;
}

// Keep only the just-finished step reachable during its transition screen. No frames enter Zustand.
const transitions = new WeakMap<PlaylistRun, ReplayDraft>();
export const transitionDraft = (run: PlaylistRun) => transitions.get(run);

export function record3dSession(result: SessionResult, recorder: TickRecorder) {
  useAppStore.getState().addSession(result);
  const run = useAppStore.getState().playlistRun;
  if (run && run.phase !== 'active' && run.results.at(-1)?.id === result.id)
    transitions.set(run, { moduleId: result.moduleId, recorder });
}

export async function saveDraft({ recorder, moduleId }: ReplayDraft) {
  const full = recorder.captureFullRun();
  if (!full?.durationTicks) throw new Error('Keine abgeschlossenen Ticks zum Speichern.');
  const annotations = analyzeReplayAnnotations({ ...full, moduleId });
  const date = new Date();
  return saveReplay({
    ...full, moduleId, annotations, annotationCount: annotations.length,
    id: crypto.randomUUID(), createdAt: date.toISOString(), title: moduleId + ' · ' + date.toLocaleString('de-DE'),
    fov: useAppStore.getState().settings.fov,
  });
}
