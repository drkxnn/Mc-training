import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { distances, type BridgeConfig } from './types';

export const defaults: BridgeConfig = {
  mode: 'free-bridge', axis: 'straight', distance: 16, blocksPerSecond: 4,
};

export const useBridgeConfig = create<{
  config: BridgeConfig;
  update: (patch: Partial<BridgeConfig>) => void;
}>()(persist(set => ({
  config: defaults,
  update: patch => set(s => ({ config: { ...s.config, ...patch } })),
}), {
  name: 'mc-trainer:bridge-rhythm:v2',
  merge(raw, current) {
    const c = (raw as Partial<typeof current> | undefined)?.config;
    if (!c || !['free-bridge', 'target-race', 'paced-bridge'].includes(c.mode)
      || !['straight', 'diagonal'].includes(c.axis) || !distances.includes(c.distance)
      || !Number.isFinite(c.blocksPerSecond) || c.blocksPerSecond < 3 || c.blocksPerSecond > 6.5) return current;
    return { ...current, config: c };
  },
}));
