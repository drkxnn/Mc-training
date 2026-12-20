export const distances = [16, 32, 48, 64] as const;
export interface BridgeConfig {
  mode: 'free-bridge' | 'target-race' | 'paced-bridge';
  axis: 'straight' | 'diagonal';
  distance: typeof distances[number];
  blocksPerSecond: number;
  showPbGhost?: boolean;
}

export interface BlockTiming {
  timeMs: number;
  blockIntervalMs?: number;
  blocksPerSecond?: number;
  sneakDurationMs?: number;
  edgeToPlaceMs?: number;
  placeToUnsneakMs?: number;
  beatDeltaMs?: number;
}
