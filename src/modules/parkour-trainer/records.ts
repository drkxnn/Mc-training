import {
  interpolateGhostPose, loadGhostTrackFromStorage, saveGhostTrackToStorage,
  type GhostFrame, type GhostTrack, type StorageLike, TICK_MS,
} from '../../core/physics/mc189';
import type { CourseId } from './courses';

function browserStorage() {
  try { return typeof window === 'undefined' ? undefined : window.localStorage; } catch { return undefined; }
}

// Keep a uniformly sampled path across checkpoint respawns. Decimate long attempts
// in place so even an open-ended practice session uses bounded memory.
export class CourseRecords {
  private key: string;
  private stride = 1;
  private path: GhostFrame[] = [];
  private ghost: GhostTrack | null;
  splits: number[] = [];
  persistenceFailed = false;

  constructor(private course: CourseId, private storage: StorageLike | undefined = browserStorage()) {
    // The expanded layouts have different paths, finish lines and split counts.
    // Preserve old records without comparing a shorter course to a new one.
    this.key = 'mc-trainer:parkour:v2:' + course;
    this.ghost = loadGhostTrackFromStorage(storage, this.key, course);
    try {
      const splits: unknown = JSON.parse(storage?.getItem(this.key + ':splits') ?? '[]');
      if (Array.isArray(splits) && splits.every(t => Number.isSafeInteger(t) && t > 0)) this.splits = splits;
    } catch { /* Corrupt split data must not prevent a new run. */ }
  }

  get bestTicks() { return this.ghost ? this.ghost.durationMs / TICK_MS : undefined; }

  split(index: number, ticks: number) {
    const old = this.splits[index];
    if (old === undefined || ticks < old) {
      this.splits[index] = ticks;
      try { this.storage?.setItem(this.key + ':splits', JSON.stringify(this.splits)); }
      catch { this.persistenceFailed = true; }
    }
    return old === undefined ? undefined : ticks - old;
  }

  restart() { this.path = []; this.stride = 1; }

  sample(tick: number, pose: GhostFrame) {
    if (tick % this.stride) return;
    this.path.push(pose);
    if (this.path.length > 2400) {
      this.path = this.path.filter((_, i) => i % 2 === 0);
      this.stride *= 2;
    }
  }

  finish(ticks: number, end: GhostFrame) {
    if (this.bestTicks !== undefined && ticks >= this.bestTicks) return false;
    const track: GhostTrack = { version: 1, durationMs: ticks * TICK_MS, key: this.course, frames: this.path };
    // Resample the whole run to the replay store's per-track budget, retaining both endpoints.
    const count = Math.min(ticks, 280);
    const frames = Array.from({ length: count }, (_, i) =>
      interpolateGhostPose(track, i * ticks / count / this.stride)!);
    this.ghost = { ...track, frames: [...frames, end] };
    this.persistenceFailed = !saveGhostTrackToStorage(this.storage, this.key, this.ghost);
    return true;
  }

  pose(ticks: number) {
    if (!this.ghost || !this.bestTicks || ticks > this.bestTicks) return null;
    return interpolateGhostPose(this.ghost, ticks / this.bestTicks * (this.ghost.frames.length - 1));
  }
}
