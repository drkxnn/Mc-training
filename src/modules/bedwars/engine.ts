import type { TrainingRun } from '../../core/render/trainingController';
import { TICK_MS, TickRecorder, type RecordedEventKind, type SmartBotSkill, type TickInput } from '../../core/physics/mc189';
import { BedwarsMatch, RESOURCES, type ArenaId, type ForgeSpeed, type MatchEvent } from '../../core/physics/mc189/bedwars';
import type { SessionResult } from '../../core/types';
import { BedwarsControls, itemIcon, matchMessage } from './controls';

export interface BedwarsConfig {
  mode: 'classic-rush' | 'standard-arena' | 'endless-duels';
  skill: SmartBotSkill;
  speed: ForgeSpeed;
  arena: ArenaId;
  defense: boolean;
  autoRematch: boolean;
}

export const defaults: BedwarsConfig = {
  mode: 'classic-rush', skill: 'advanced', speed: 'fast', arena: 'classic', defense: false, autoRematch: false,
};

function eventKind(e: MatchEvent): RecordedEventKind {
  switch (e.type) {
    case 'bed': return 'bedBreak';
    case 'win': return 'matchEnd';
    case 'death': return !e.killer ? 'death' : e.final ? 'finalKill' : 'kill';
    default: return e.type;
  }
}

export class BedwarsRun extends BedwarsControls implements TrainingRun {
  readonly recorder: TickRecorder;
  private readonly stopEvents: () => void;
  private readonly stopTicks: () => void;

  constructor(readonly config: BedwarsConfig, readInput: () => TickInput) {
    const { arena, speed, defense, skill } = config;
    const sim = new BedwarsMatch({ arena, speed, defense, skill, readInput });
    super(sim);
    this.recorder = new TickRecorder({
      fullRun: 'match', rollingBuffer: false,
      fixtures: { bases: sim.map.bases, generators: sim.generators.map(g => ({ ...g })) },
    });
    this.stopEvents = sim.onMatchEvent(e => {
      this.recorder.recordEvent({
        tick: e.tick, kind: eventKind(e), label: matchMessage(e), own: e.team === 'blue',
        ...(e.type === 'death' && { reason: e.void ? 'void' : 'damage' }),
      });
    });
    // The match runs its rules first. Sample once per completed tick, before the recorder flushes it.
    this.stopTicks = sim.subscribe(e => {
      if (e.type !== 'tick') return;
      const blue = this.side;
      this.recorder.annotate({ bedwars: {
        generatorCounts: sim.generators.map(g => g.count),
        resources: { ...blue.inventory.resources }, hp: blue.hp, absorption: blue.absorption,
        blueBed: blue.bedAlive, redBed: sim.sides.red.bedAlive,
        held: blue.held ? itemIcon(blue, blue.held) : 'hand',
        swingTick: sim.swingTick, bowChargeTicks: sim.player.bowChargeTicks, breaking: sim.macro?.breaking.progress,
      } });
    });
    this.recorder.attach(sim);
  }

  get done() { return this.sim.winner !== null; }
  get autoRematch() { return this.config.mode === 'endless-duels' && this.config.autoRematch; }
  get progress() { return { elapsedMs: this.sim.tickCount * TICK_MS, hits: this.side.stats.hits }; }
  get hasValidAttempt() { return this.sim.tickCount > 0; }

  advance(deltaMs: number) {
    this.sim.advance(deltaMs);
    if (this.done) this.sim.renderPartialTicks = 1;
  }

  result(startedAt: string): SessionResult {
    const { winner, sides } = this.sim;
    const { mode, arena, speed, skill, defense } = this.config;
    const { hits, swings, kills, deaths, finals, bedBreakTick, collected, spent, looted } = this.side.stats;
    const lost = sides.red.stats.bedBreakTick;
    const custom: NonNullable<SessionResult['metrics']['custom']> = {
      mode, arena, speed, defense, smartBotSkill: skill, autoRematch: this.autoRematch,
      outcome: winner === 'blue' ? 'win' : winner === 'red' ? 'loss' : 'stopped',
      kills, deaths, finals,
      ...(bedBreakTick !== null && { bedBreakMs: bedBreakTick * TICK_MS }),
      ...(lost !== null && { bedLostMs: lost * TICK_MS }),
    };
    for (const resource of RESOURCES) {
      custom['collected_' + resource] = collected[resource];
      custom['spent_' + resource] = spent[resource];
      custom['looted_' + resource] = looted[resource];
    }
    return {
      id: 'bedwars-' + crypto.randomUUID(), moduleId: 'bedwars', startedAt,
      endedAt: new Date().toISOString(), durationMs: this.progress.elapsedMs,
      score: winner === 'blue' ? 100 : 0,
      metrics: { hits, misses: swings - hits, totalAttempts: swings, bestStreak: 0,
        accuracyPercent: swings ? 100 * hits / swings : 0, avgDeltaMs: null, custom },
    };
  }

  override dispose() {
    this.stopEvents();
    this.stopTicks();
    this.recorder.dispose();
    super.dispose();
  }
}
