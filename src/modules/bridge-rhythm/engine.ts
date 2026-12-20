import { soundEngine } from '../../core/audio/soundEngine';
import {
  LivingEntityState, Mc189Simulation, SOLID_BLOCK, TICK_MS, VoxelWorld,
  type PhysicsEvent, type PlacementFailure, type TickInput,
} from '../../core/physics/mc189';
import { mean, type TrainingRun } from '../../core/render/trainingController';
import { useAppStore } from '../../core/storage/appStore';
import type { KeybindConfig, NormalizedInputEvent, SessionResult } from '../../core/types';
import type { BlockTiming, BridgeConfig } from './types';

export const START = Object.freeze({ ...SOLID_BLOCK });
export const GOAL = Object.freeze({ ...SOLID_BLOCK });

export function resetCode(keys: KeybindConfig) {
  const used = Object.values(keys);
  return [...'RFTYUIOPGHJKLZXCVBNMQWASDE'].map(k => 'Key' + k).find(k => !used.includes(k))!;
}

function arena(config: BridgeConfig, readInput: () => TickInput) {
  const world = new VoxelWorld().fillBox({ x: -2, y: 0, z: 0 }, { x: 2, y: 0, z: 4 }, START);
  const diagonal = config.axis === 'diagonal';
  if (config.mode === 'target-race') {
    // Measure the void along the travel axis, rounded to the nearest voxel.
    const gap = diagonal ? Math.round(config.distance / Math.SQRT2) : config.distance;
    const x = diagonal ? 3 + gap : -2;
    world.fillBox({ x, y: 0, z: -gap - 5 }, { x: x + 4, y: 0, z: -gap - 1 }, GOAL);
  }
  const player = new LivingEntityState(diagonal ? 2.5 : 0.5, 1, 0.5, true);
  player.yaw = player.prevYaw = diagonal ? 45 : 0;
  player.pitch = player.prevPitch = diagonal ? 78 : 81;
  return new Mc189Simulation({
    world, player, readInput,
    profile: { simulatedPingMs: useAppStore.getState().settings.simulatedPingMs },
  });
}

const failures: Record<PlacementFailure, string> = {
  NO_TARGET: 'KLICK_INS_LEERE (NO_TARGET)',
  INTERSECTS_ENTITY: 'BLOCK_KOLLIDIERT_MIT_SPIELER',
  COOLDOWN: 'RECHTSKLICK_COOLDOWN',
  OUT_OF_REACH: 'AUSSER_REICHWEITE',
  ALREADY_OCCUPIED: 'BEREITS_BELEGT',
};

export class BridgeRun implements TrainingRun {
  sim: Mc189Simulation;
  done = false;
  blocks: BlockTiming[] = [];
  errors: Record<string, number> = {};
  streak = 0;
  bestStreak = 0;
  elapsed = 0;
  falls = 0;
  lastFall = '';
  bannerUntil = 0;
  lastError = '';
  raceStart?: number;
  bestMs?: number;
  private unsubscribe: () => void;
  private edge?: number;
  private sneakStart?: number;
  private released?: number;
  private failure?: { reason: string; time: number };
  private falling?: string;
  private nextBeat = 0;
  private attemptOffset = 0;

  constructor(readonly config: BridgeConfig, private read: () => TickInput) {
    this.sim = arena(config, read);
    this.unsubscribe = this.sim.subscribe(this.onEvent);
    for (const session of useAppStore.getState().sessions) {
      const c = session.metrics.custom;
      if (session.moduleId === 'bridge-rhythm' && c?.mode === 'target-race'
        && c.axis === config.axis && c.distance === config.distance && typeof c.raceMs === 'number') {
        this.bestMs = Math.min(this.bestMs ?? Infinity, c.raceMs);
      }
    }
  }

  get last() { return this.streak ? this.blocks.at(-1) : undefined; }
  get raceMs() { return this.raceStart === undefined ? 0 : this.elapsed - this.raceStart; }
  get liveSpeed() {
    const interval = this.last?.blockIntervalMs;
    return interval ? 1000 / Math.max(interval, this.elapsed - this.last!.timeMs) : 0;
  }

  onInput(event: NormalizedInputEvent) {
    if (event.kind === 'down' && event.code === resetCode(useAppStore.getState().keybinds)) {
      this.read(); // Drop queued presses from the old attempt.
      this.reset();
    }
  }

  reset() {
    this.unsubscribe();
    this.attemptOffset = this.elapsed;
    this.streak = 0;
    this.edge = this.sneakStart = this.released = this.raceStart = undefined;
    this.failure = this.falling = undefined;
    this.lastError = '';
    this.sim = arena(this.config, this.read);
    this.unsubscribe = this.sim.subscribe(this.onEvent);
  }

  advance(deltaMs: number) {
    this.sim.advance(deltaMs);
    if (this.config.mode !== 'paced-bridge') return;
    const now = this.elapsed + this.sim.renderPartialTicks * TICK_MS;
    const period = 1000 / this.config.blocksPerSecond;
    if (now >= this.nextBeat) {
      soundEngine.playTick();
      this.nextBeat = (Math.floor(now / period) + 1) * period;
    }
  }

  private count(reason: string) {
    this.errors[reason] = (this.errors[reason] ?? 0) + 1;
  }

  private diagnose(time: number) {
    if (this.failure && time - this.failure.time <= 5 * TICK_MS) return this.failure.reason;
    if (this.released !== undefined && time - this.released <= 6 * TICK_MS) {
      this.count('UNSNEAK_VOR_PLACE');
      return 'UNSNEAK_VOR_PLACE (-' + (time - this.released) + ' ms)';
    }
    this.count('NICHT_GESNEAKT_AN_KANTE');
    return 'NICHT_GESNEAKT_AN_KANTE';
  }

  private place(time: number) {
    const interval = this.last && time - this.last.timeMs;
    const period = 1000 / this.config.blocksPerSecond;
    this.blocks.push({
      timeMs: time,
      blockIntervalMs: interval,
      blocksPerSecond: interval ? 1000 / interval : undefined,
      sneakDurationMs: this.sneakStart === undefined ? undefined : time - this.sneakStart,
      edgeToPlaceMs: this.edge === undefined ? undefined : time - this.edge,
      beatDeltaMs: this.config.mode === 'paced-bridge' ? time - Math.round(time / period) * period : undefined,
    });
    this.bestStreak = Math.max(this.bestStreak, ++this.streak);
    this.raceStart ??= time;
    this.edge = this.released = undefined;
    if (this.sneakStart !== undefined) this.sneakStart = time;
    this.failure = undefined;
    this.lastError = '';
  }

  private onEvent = (e: PhysicsEvent) => {
    const time = this.attemptOffset + e.timeMs;
    const { player, world } = this.sim;
    switch (e.type) {
      case 'sneakEdgeClamp':
        this.edge ??= time;
        break;
      case 'blockPlaced':
        this.place(time);
        break;
      case 'blockPlaceFailed': {
        if (this.falling) break;
        // Held RMB emits cooldown every tick. Only count a blocked edge attempt once.
        if (e.reason === 'COOLDOWN' && (this.edge === undefined || this.failure)) break;
        this.lastError = failures[e.reason];
        this.failure = { reason: this.lastError, time };
        this.count(this.lastError);
        break;
      }
      case 'playerFell':
        if (player.posY < 1) this.falling = this.diagnose(time);
        break;
      case 'tick': {
        this.elapsed = time;
        if (player.isSneaking) {
          this.sneakStart ??= time;
        } else if (this.sneakStart !== undefined) {
          const last = this.last;
          if (last && last.timeMs === this.sneakStart && last.placeToUnsneakMs === undefined) {
            last.placeToUnsneakMs = time - last.timeMs;
            last.sneakDurationMs = (last.sneakDurationMs ?? 0) + last.placeToUnsneakMs;
          } else {
            this.released = time;
          }
          this.sneakStart = this.edge = undefined;
        }
        if (player.posY < -4) {
          this.falls++;
          this.lastFall = this.falling ?? this.diagnose(time);
          this.bannerUntil = time + 1800;
          this.reset();
          break;
        }
        if (this.config.mode !== 'target-race') break;
        const under = world.getBlock(Math.floor(player.posX), 0, Math.floor(player.posZ));
        if (under !== START) this.raceStart ??= time;
        if (under === GOAL && player.onGround && player.posY === 1) {
          this.done = true;
          this.bestMs = Math.min(this.bestMs ?? Infinity, this.raceMs);
          this.unsubscribe();
        }
      }
    }
  };

  get averages() {
    const interval = mean(this.blocks.map(b => b.blockIntervalMs));
    return {
      speed: this.done && this.raceMs ? this.config.distance * 1000 / this.raceMs : interval ? 1000 / interval : 0,
      sneak: mean(this.blocks.map(b => b.sneakDurationMs)),
      release: mean(this.blocks.map(b => b.placeToUnsneakMs)),
    };
  }

  result(startedAt: string): SessionResult {
    const hits = this.blocks.length;
    const misses = Object.values(this.errors).reduce((a, b) => a + b, 0);
    const avg = this.averages;
    return {
      id: 'bridge-rhythm-' + Date.now(), moduleId: 'bridge-rhythm', startedAt,
      endedAt: new Date().toISOString(), durationMs: this.elapsed,
      score: this.done ? Math.round(avg.speed * 100) : this.bestStreak,
      metrics: {
        hits, misses, totalAttempts: hits + misses, bestStreak: this.bestStreak,
        accuracyPercent: 100 * hits / Math.max(1, hits + misses),
        avgDeltaMs: mean(this.blocks.map(b => b.beatDeltaMs === undefined ? undefined : Math.abs(b.beatDeltaMs))),
        custom: {
          ...this.config, falls: this.falls, avgBlocksPerSecond: avg.speed,
          ...(this.done && { raceMs: this.raceMs }), ...this.errors,
          ...(avg.sneak !== null && { avgSneakDurationMs: avg.sneak }),
          ...(avg.release !== null && { avgPlaceToUnsneakMs: avg.release }),
        },
      },
      events: this.blocks.slice(-200).map((b, i) => ({
        id: 'block-' + i, timestamp: b.timeMs, action: 'useItem', code: useAppStore.getState().keybinds.useItem,
        deltaMs: b.beatDeltaMs ?? 0, outcome: 'good', meta: { ...b },
      })),
    };
  }

  dispose() { this.unsubscribe(); }
}
