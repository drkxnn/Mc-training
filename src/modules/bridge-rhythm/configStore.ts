import { migrateLimits } from '../../core/storage/endlessMigration';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { localPersistence } from '../../core/storage/localPersistence';
import {
  loadGhostTrackFromStorage, saveGhostTrackToStorage, type GhostTrack,
} from '../../core/physics/mc189';
import { distances, type BridgeConfig } from './types';

export const BRIDGE_PB_GHOSTS_KEY = 'mc-trainer:bridge-pb-ghosts:v1';

export const defaults: BridgeConfig = {
  mode: 'free-bridge', axis: 'straight', distance: 16, blocksPerSecond: 4,
  goal: 'endless', raceEndless: true, showPbGhost: true,
};

function getBrowserStorage() {
  try { return typeof window === 'undefined' ? null : window.localStorage; }
  catch { return null; }
}

export function bridgeGhostKey(axis: BridgeConfig['axis'], distance: BridgeConfig['distance']) {
  return `${axis}:${distance}`;
}

export function loadBridgePbGhost(axis: BridgeConfig['axis'], distance: BridgeConfig['distance']) {
  return loadGhostTrackFromStorage(getBrowserStorage(), BRIDGE_PB_GHOSTS_KEY, bridgeGhostKey(axis, distance));
}

export function saveBridgePbGhost(track: GhostTrack) {
  return saveGhostTrackToStorage(getBrowserStorage(), BRIDGE_PB_GHOSTS_KEY, track);
}

export const useBridgeConfig = create<{
  config: BridgeConfig;
  update: (patch: Partial<BridgeConfig>) => void;
}>()(persist(set => ({
  config: defaults,
  update: patch => set(s => ({ config: { ...s.config, ...patch } })),
}), {
  name: 'mc-trainer:bridge-rhythm:v2',
  ...localPersistence(1),
  migrate: raw => ({ config: { ...defaults, ...migrateLimits('bridge-rhythm', raw) } }),
  merge(raw, current) {
    const c = (raw as Partial<typeof current> | undefined)?.config;
    if (!c || !['free-bridge', 'target-race', 'paced-bridge'].includes(c.mode)
      || !['straight', 'diagonal'].includes(c.axis) || !distances.includes(c.distance)
      || !Number.isFinite(c.blocksPerSecond) || c.blocksPerSecond < 3 || c.blocksPerSecond > 6.5) return current;
    return {
      ...current,
      config: {
        ...c,
        goal: c.goal && ['endless', '30s', '60s', '50blocks'].includes(c.goal) ? c.goal : 'endless',
        raceEndless: typeof c.raceEndless === 'boolean' ? c.raceEndless : true,
        showPbGhost: typeof c.showPbGhost === 'boolean' ? c.showPbGhost : true,
      },
    };
  },
}));
