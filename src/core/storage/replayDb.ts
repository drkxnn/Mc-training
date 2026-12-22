import type { FullRun } from '../physics/mc189/replay';
import type { ReplayAnnotation } from '../analytics/replayAnnotator';
import type { ModuleId } from '../types';

export interface ReplayMeta {
  id: string;
  moduleId: ModuleId;
  title: string;
  createdAt: string;
  durationTicks: number;
  annotationCount: number;
  truncated: boolean;
}
export interface SavedReplay extends FullRun, ReplayMeta {
  annotations: ReplayAnnotation[];
  fov: number;
}

// Metadata lives separately so opening the library does not deserialize any frame buffers.
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('mc-trainer-replays', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('meta', { keyPath: 'id' });
      request.result.createObjectStore('runs');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction<T>(mode: IDBTransactionMode, work: (meta: IDBObjectStore, runs: IDBObjectStore) => () => T) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(['meta', 'runs'], mode);
      tx.onabort = () => reject(tx.error ?? new Error('Datenbankvorgang abgebrochen'));
      try {
        const result = work(tx.objectStore('meta'), tx.objectStore('runs'));
        tx.oncomplete = () => resolve(result());
      } catch (e) {
        tx.abort();
        reject(e);
      }
    });
  } finally { db.close(); }
}

export function saveReplay(replay: SavedReplay) {
  const { frames, initialBlocks, fixtures, annotations, fov, ...meta } = replay;
  return transaction('readwrite', (m, r) => {
    m.put({ ...meta, annotationCount: annotations.length });
    r.put({ frames, initialBlocks, annotations, fov, ...(fixtures && { fixtures }) }, meta.id);
    return () => meta.id;
  });
}

export function listReplayMetas(): Promise<ReplayMeta[]> {
  return transaction('readonly', m => {
    const req = m.getAll();
    return () => (req.result as ReplayMeta[]).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  });
}

export function getReplay(id: string): Promise<SavedReplay | undefined> {
  return transaction('readonly', (m, r) => {
    const meta = m.get(id);
    const data = r.get(id);
    return () => meta.result && data.result ? { ...meta.result, ...data.result } : undefined;
  });
}

export function renameReplay(id: string, title: string) {
  return transaction('readwrite', m => {
    const req = m.get(id);
    req.onsuccess = () => {
      if (req.result && title.trim()) m.put({ ...req.result, title: title.trim() });
    };
    return () => !!req.result && !!title.trim();
  });
}

export function deleteReplay(id: string) {
  return transaction('readwrite', (m, r) => {
    m.delete(id);
    r.delete(id);
    return () => undefined;
  });
}
