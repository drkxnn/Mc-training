import { pathToFileURL } from 'node:url';
import type { SmartBotSkill } from '../src/core/physics/mc189/botAi';
import {
  BedwarsMatch, defenseCells, TEAMS, type ArenaId, type Team,
} from '../src/core/physics/mc189/bedwars';

const pairings: [SmartBotSkill, SmartBotSkill][] = [
  ['advanced', 'advanced'], ['pro', 'beginner'], ['sweat', 'casual'],
  ['pro', 'advanced'], ['advanced', 'casual'], ['casual', 'beginner'],
  ['sweat', 'advanced'], ['pro', 'sweat'],
];
const seeds = [42, 137, 971, 5039, 17041, 30197];
const metrics = ['shop', 'cover', 'bridge', 'diamond', 'bed'] as const;
type Milestones = Partial<Record<typeof metrics[number], number>>;
type Run = ReturnType<typeof runMatch>;
const round = (n: number) => Math.round(n * 100) / 100;

export function runMatch(blue: SmartBotSkill, red: SmartBotSkill, seed: number, arena: ArenaId,
  limit = 5400, trace = false) {
  const match = new BedwarsMatch({ skill: red, blueSkill: blue, seed, arena });
  const ai = { red: match.macro!, blue: match.blueMacro! };
  function track(team: Team) {
    const milestones: Milestones = {};
    const cells = defenseCells(match.map.bases[team]);
    const side = match.sides[team], actor = side.actor, bot = ai[team];
    const sample = { team, skill: bot.skill, navigating: 0, stuck: 0, voids: 0, milestones };
    const x = new Float64Array(40), y = new Float64Array(40), z = new Float64Array(40);
    let moving = 0, lastState = '', lastContact = -Infinity;
    match.onMatchEvent(event => {
      if (event.team !== team) return;
      if (event.type === 'death') {
        moving = 0;
        // Kill credit lasts 10 s. Attribute a fall to knockback only within 2 s
        // of a hit, so a later misstep on the same life isn't hidden.
        if (event.void && event.tick - lastContact > 40) sample.voids++;
      }
      if (trace) console.log(event);
    });
    function update() {
      const t = match.tickCount;
      if (!actor.alive) return;
      lastContact = side.lastHitTick;
      if (!milestones.shop && bot.stats.purchases) milestones.shop = t;
      if (!milestones.cover && side.bedAlive && bot.stats.defense >= cells.length &&
        cells.every(p => match.world.getBlock(p.x, p.y, p.z)?.solid)) milestones.cover = t;
      if (!milestones.bridge && actor.onGround && Math.abs(actor.posZ - .5) > 4.5 &&
        Math.abs(actor.posZ - .5) < Math.abs(match.map.bases[team].forge.z) - 6.5 &&
        match.world.isPlaced(Math.floor(actor.posX), Math.floor(actor.posY - .01), Math.floor(actor.posZ)))
        milestones.bridge = t;
      if (side.stats.collected.diamond) milestones.diamond ??= t;
      if (side.stats.bedBreakTick !== null) milestones.bed = side.stats.bedBreakTick;
      if (trace && (t % 100 === 0 || lastState !== bot.state)) {
        console.log(t, team, bot.state, [actor.posX, actor.posY, actor.posZ].map(round).join('/'),
          'HP', round(side.hp), 'wool', side.inventory.wool, 'goal', bot.nav.goal, 'next', bot.nav.path[0]);
        lastState = bot.state;
      }
      // Only score navigation ticks. Retain the last 40 positions across
      // mode switches so oscillating between bridging and combat is visible.
      const i = moving % 40;
      if (bot.nav.lastTick === t - 1) {
        sample.navigating++;
        if (moving >= 40 && Math.hypot(actor.posX - x[i], actor.posY - y[i], actor.posZ - z[i]) < .5) sample.stuck++;
      }
      x[i] = actor.posX; y[i] = actor.posY; z[i] = actor.posZ;
      moving++;
    }
    return { update, sample };
  }
  const trackers = TEAMS.map(track);
  for (let tick = 0; tick < limit && !match.winner; tick++) {
    match.stepTick();
    for (const tracker of trackers) tracker.update();
  }
  const winner = match.winner;
  const stats = winner && match.sides[winner].stats;
  return { seed, arena, winner, ticks: match.tickCount, final: !!stats && stats.bedBreakTick !== null && stats.finals > 0,
    samples: trackers.map(t => t.sample) };
}

function summarize(runs: Run[]) {
  const samples = runs.flatMap(r => r.samples);
  const average = (xs: number[]) => xs.length ? round(xs.reduce((a, b) => a + b, 0) / xs.length / 20) : null;
  const group = (s: Run['samples']) => {
    const navigating = s.reduce((a, b) => a + b.navigating, 0);
    const stuck = s.reduce((a, b) => a + b.stuck, 0);
    const voids = s.reduce((a, b) => a + b.voids, 0);
    const times = Object.fromEntries(metrics.map(key => {
      const times = s.flatMap(r => r.milestones[key] ?? []);
      return [key, [average(times), times.length]];
    }));
    return { n: s.length, voids, voidRate: round(voids / s.length), stuckPct: round(100 * stuck / (navigating || 1)), times };
  };
  return {
    n: runs.length, wins: runs.filter(r => r.winner).length, finals: runs.filter(r => r.final).length,
    total: group(samples),
    first: Object.fromEntries(metrics.map(key => {
      const t = runs.map(r => Math.min(...r.samples.map(s => s.milestones[key] ?? Infinity))).filter(Number.isFinite);
      return [key, [average(t), t.length]];
    })),
    skills: Object.fromEntries([...new Set(samples.map(r => r.skill))].map(k => [k, group(samples.filter(r => r.skill === k))])),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args[0] === 'trace') {
    const [, blue, red, seed, arena] = args;
    console.log(JSON.stringify(runMatch(blue as SmartBotSkill, red as SmartBotSkill, +seed, arena as ArenaId, 5400, true)));
  } else {
    const runs: Run[] = [];
    for (const [first, second] of pairings) {
      let wins = 0, losses = 0, draws = 0;
      for (const [i, seed] of seeds.entries()) {
        for (const swap of [false, true]) {
          const id = first === second && swap ? seed + 100000 : seed;
          const result = runMatch(swap ? second : first, swap ? first : second, id, i % 2 ? 'standard' : 'classic');
          runs.push(result);
          if (!result.winner) draws++;
          else if (result.winner === (swap ? 'red' : 'blue')) wins++;
          else losses++;
          if (args.includes('--details')) console.log(JSON.stringify(result));
        }
      }
      console.log(first, second, { wins, losses, draws });
    }
    console.log(JSON.stringify(summarize(runs)));
  }
}
