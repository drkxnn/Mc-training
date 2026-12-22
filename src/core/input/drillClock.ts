// Map both high-resolution input timestamps and timer callbacks onto the same
// active timeline. A pause must not count towards latency, CPS or order speed.
export class DrillClock {
  private pausedAt?: number;
  private excluded = 0;

  get paused() { return this.pausedAt !== undefined; }

  now(real = performance.now()) {
    return (this.pausedAt ?? real) - this.excluded;
  }

  pause(real = performance.now()) {
    this.pausedAt ??= real;
  }

  resume(real = performance.now()) {
    if (this.pausedAt === undefined) return;
    this.excluded += Math.max(0, real - this.pausedAt);
    this.pausedAt = undefined;
  }
}
