import type { TimingEvent } from '../types';

/** The session export keeps only the last N events. Endless drills count all
 * actions for scoring, but never need older event objects in memory. */
export class RecentTimingEvents {
  private readonly events: TimingEvent[] = [];
  private count = 0;

  constructor(private readonly capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError('Invalid event capacity');
  }

  get total() { return this.count; }

  push(event: TimingEvent) {
    this.events[this.count++ % this.capacity] = event;
  }

  snapshot() {
    const start = this.count % this.capacity;
    if (this.count <= this.capacity || !start) return this.events.slice();
    return this.events.slice(start).concat(this.events.slice(0, start));
  }

  clear() {
    this.count = this.events.length = 0;
  }
}
