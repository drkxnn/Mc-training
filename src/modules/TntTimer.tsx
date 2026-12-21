import { TICK_MS, type TntPose } from '../core/physics/mc189';

export function fuseTime(ticks: number) {
  return (ticks * TICK_MS / 1000).toFixed(ticks % 2 ? 2 : 1) + 's / ' + ticks + ' Ticks';
}

export function TntTimer({ charges }: { charges: readonly TntPose[] }) {
  return charges.map(t => <span key={t.id}>Explosion in {fuseTime(t.fuse)}</span>);
}
