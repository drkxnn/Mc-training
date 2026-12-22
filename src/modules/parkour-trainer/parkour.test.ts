import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeReplayAnnotations } from '../../core/analytics/replayAnnotator';
import { LivingEntityState, WATER, type TickInput } from '../../core/physics/mc189';
import { buildCourse, courses, type Course, type Platform } from './courses';
import { clock, defaults, ParkourRun } from './engine';
import { CourseRecords } from './records';

function memory() {
  const values = new Map<string,string>();
  return { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string,v: string) => values.set(k,v) };
}

function land(run: ParkourRun, [x,y,z]: Platform) {
  Object.assign(run.sim.player, new LivingEntityState(x+0.5,y+1,z+0.5,true));
  run.advance(50);
}

test('all ten courses have ordered checkpoints, solid start and finish pads', () => {
  assert.equal(Object.keys(courses).length, 10);
  for (const course of Object.values(courses) as Course[]) {
    assert.ok(course.segments.length >= 4);
    assert.deepEqual(course.checkpoints, course.segments.slice(0, -1).map(s => s.target));
    const world = buildCourse(course);
    for (const [x,y,z] of [course.start, ...course.segments.map(s => s.target)])
      assert.ok(world.getBlock(x,y,z)?.solid);
  }
  assert.equal(clock(1207), '01:00.35');
});

test('classic speed can reach the first two checkpoints using real chained sprint jumps', () => {
  let tick = 0;
  const r = new ParkourRun(defaults, () => ({ sprint: true, moveForward: 1, jump: [15,27,39].includes(++tick) }));
  for (let i=0; i<53; i++) r.advance(50);
  assert.equal(r.checkpoint, 2);
  assert.deepEqual(r.splits, [12,36]);
  r.onInput({ kind: 'down', code: 'KeyC', action: null });
  assert.equal(r.checkpoint, 2);
  assert.equal(r.sim.player.posZ, 15.5);
  r.advance(50);
  assert.equal(r.elapsed, 40);
  r.onInput({ kind: 'down', code: 'KeyR', action: 'restartRun' });
  assert.equal(r.elapsed, 0);
  assert.equal(r.checkpoint, 0);
  assert.equal(r.restarts, 1);
});

test('clock ignores waiting, stops on goal tick and reloads independent PB splits and ghost', () => {
  const storage = memory();
  const records = new CourseRecords(defaults.course, storage);
  const r = new ParkourRun({ ...defaults, mode: 'timed' }, () => ({}), undefined, records);
  r.advance(500);
  assert.equal(r.running, false);
  land(r, [0,0,2,1,1]);
  assert.equal(r.elapsed, 0);
  for (const s of r.course.segments) {
    r.advance(500);
    land(r, s.target);
  }
  r.advance(500);
  assert.equal(r.elapsed, 44);
  assert.equal(r.done, true);
  assert.equal(r.result('').metrics.custom?.raceMs, 2200);
  const pb = new CourseRecords(defaults.course, storage);
  assert.equal(pb.bestTicks, 44);
  assert.equal(pb.pose(44)?.z, 36.5);
  assert.equal(pb.split(0, 15), 4);
  assert.equal(pb.split(0, 10), -1);
  assert.equal(new CourseRecords('neo-precision', storage).bestTicks, undefined);
  const markers = analyzeReplayAnnotations({ ...r.recorder.captureFullRun()!, moduleId: 'parkour-trainer' });
  assert.ok(markers.some(m => m.title === 'Checkpoint-Bestzeit'));
});

test('wall stock is finite, required and reset along with water and the fail clip world', () => {
  let keys: TickInput = { useClicks: 20 };
  const r = new ParkourRun({ ...defaults, course: 'wall-block-parkour' }, () => keys);
  const p = r.sim.player;
  p.posX = 0.5;
  p.posZ = 0.5;
  p.yaw = -25;
  p.pitch = 60;
  r.advance(50);
  assert.equal(r.stock.block, 9);
  assert.ok(r.sim.world.isPlaced(0,0,1));
  keys = {};
  r.sim.world.setBlock(0,1,2,WATER,true);
  r.onInput({ kind: 'down', code: 'KeyR', action: 'restartRun' });
  assert.equal(r.stock.block, 10);
  assert.equal(r.sim.world.getBlock(0,0,1), undefined);
  assert.equal(r.sim.world.getBlock(0,1,2), undefined);
  land(r, r.segment.target);
  assert.equal(r.checkpoint, 0);
  assert.ok(r.lastFailClip);
  const markers = analyzeReplayAnnotations({ ...r.recorder.captureFullRun()!, moduleId: 'parkour-trainer' });
  assert.ok(markers.some(m => m.title === 'Fall am Hindernis'));
});

test('gauntlet TNT segment crosses the void with a 50-tick fuse, loops and never writes a course PB', () => {
  let tick = 0;
  const r = new ParkourRun({ ...defaults, course: 'bedwars-gauntlet', mode: 'endless', practiceSegment: 2 },
    () => ({ useClicks: ++tick === 1 ? 1 : 0, sprint: true, moveForward: tick > 38 ? 1 : 0, jump: tick === 50 }));
  r.sim.player.pitch = 46;
  for (let i=0; i<73; i++) r.advance(50);
  assert.equal(r.wins, 1);
  assert.equal(r.done, false);
  assert.equal(r.records.bestTicks, undefined);
  assert.equal(r.stock.tnt, 1);
  assert.equal(r.result('').metrics.custom?.endless, true);
});

test('ladder climb really reaches first platform from spawn', () => {
  let tick = 0;
  const r = new ParkourRun({ ...defaults, course: 'ladder-water-parkour' }, () =>
    ({ sprint: true, moveForward: 1, jump: ++tick === 12 }));
  for (let i=0; i<55; i++) r.advance(50);
  assert.equal(r.checkpoint, 1);
  assert.equal(r.item, 'ladder');
});

test('ladder catch and water drop can each be completed with the course inventory', () => {
  for (const practiceSegment of [1,2]) {
    let tick = 0;
    const ladder = practiceSegment === 1;
    const r = new ParkourRun({ ...defaults, course: 'ladder-water-parkour', mode: 'endless', practiceSegment },
      () => ({ sprint: true, moveForward: tick < (ladder ? 14 : 17) ? 1 : 0,
        useClicks: (ladder ? tick === 16 : tick >= 35) ? 1 : 0 }));
    while (++tick < 60 && !r.attempts) {
      if (tick === 14) {
        r.sim.player.yaw = ladder ? -90 : 0;
        r.sim.player.pitch = ladder ? 70 : 90;
      }
      r.advance(50);
    }
    assert.equal(r.wins, 1);
  }
});
