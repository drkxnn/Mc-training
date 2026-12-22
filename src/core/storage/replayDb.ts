import type { FullRun } from '../physics/mc189/replay';
import type { ReplayAnnotation } from '../analytics/replayAnnotator';
import type { ModuleId } from '../types';

// Recording and instant playback work without fetching the archive reader.
// Load validation on the first library read, never inside a live transaction.
const archiveReader = () => import('./replayValidation');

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
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB ist nicht verfügbar.'));
    const request = indexedDB.open('mc-trainer-replays', 1);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Ein anderer Tab blockiert die Replay-Datenbank.'));
    };
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('runs')) db.createObjectStore('runs');
    };
    request.onsuccess = () => {
      const db = request.result;
      // A blocked request cannot be cancelled. Close it if it succeeds later.
      if (blocked) return db.close();
      db.onversionchange = () => db.close();
      resolve(db);
    };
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
        tx.oncomplete = () => {
          // A read/validation exception here occurs after the Promise executor.
          try { resolve(result()); } catch (error) { reject(error); }
        };
      } catch (e) {
        try { tx.abort(); } catch { /* Already aborted by IndexedDB. */ }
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

export async function listReplayMetas(): Promise<ReplayMeta[]> {
  const [rows, { readReplayMeta }] = await Promise.all([
    transaction('readonly', m => {
      const req = m.getAll();
      return () => req.result as unknown[];
    }),
    archiveReader(),
  ]);
  return rows.map(readReplayMeta).filter((meta): meta is ReplayMeta => !!meta)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getReplay(id: string): Promise<SavedReplay | undefined> {
  const { readSavedReplay } = await archiveReader();
  return transaction('readonly', (m, r) => {
    const meta = m.get(id);
    const data = r.get(id);
    return () => {
      if (meta.result === undefined && data.result === undefined) return undefined;
      const replay = readSavedReplay(meta.result, data.result);
      if (!replay || replay.id !== id) throw new Error('Das Replay ist beschädigt oder unvollständig.');
      return replay;
    };
  });
}

export async function renameReplay(id: string, title: string) {
  const { readReplayMeta } = await archiveReader();
  return transaction('readwrite', m => {
    const req = m.get(id);
    let renamed = false;
    req.onsuccess = () => {
      const meta = readReplayMeta(req.result);
      if (!meta || meta.id !== id || !title.trim()) return;
      try {
        m.put({ ...meta, title: title.trim() });
        renamed = true;
      } catch { m.transaction.abort(); }
    };
    return () => renamed;
  });
}

export function deleteReplay(id: string) {
  return transaction('readwrite', (m, r) => {
    m.delete(id);
    r.delete(id);
    return () => undefined;
  });
}
