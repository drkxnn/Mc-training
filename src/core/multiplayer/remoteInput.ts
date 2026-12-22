import { idleFrame } from './inputSources';
import { isPlayerInputFrame } from './protocol';
import type { PlayerInputFrame, PlayerInputSource } from './types';

/** Reorder a bounded sequence window. A late frame cannot repeat a purchase or click. */
export class RemotePlayerInputSource implements PlayerInputSource {
  private readonly queue = new Map<number, PlayerInputFrame>();
  private last: PlayerInputFrame;
  private gapTicks = 0;
  private consumed = 0;

  constructor(initialYaw = 180, initialPitch = 0) {
    this.last = idleFrame(0, initialYaw, initialPitch);
  }

  get lastInputTick() { return this.consumed; }
  get buffered() { return this.queue.size; }

  push(frame: PlayerInputFrame, hostTick: number) {
    if (!isPlayerInputFrame(frame) || frame.tick <= this.consumed || frame.tick > hostTick + 8 ||
        frame.tick < hostTick - 64 || this.queue.has(frame.tick) || this.queue.size >= 72) return false;
    this.queue.set(frame.tick, { ...frame, shopAction: frame.shopAction && { ...frame.shopAction } });
    return true;
  }

  read(tick: number) {
    let next = this.consumed + 1;
    if (!this.queue.has(next) && this.queue.size && ++this.gapTicks > 3) next = Math.min(...this.queue.keys());
    const frame = next <= tick && this.queue.get(next);
    if (frame) {
      this.queue.delete(next);
      this.consumed = next;
      this.gapTicks = 0;
      this.last = frame;
      return frame;
    }
    // Never replay held movement, clicks or transactions indefinitely on a stalled connection.
    return idleFrame(tick, this.last.yaw, this.last.pitch, this.last.selectedSlot);
  }
}
