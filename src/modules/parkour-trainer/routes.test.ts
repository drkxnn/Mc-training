import test from 'node:test';
import assert from 'node:assert/strict';
import { modes } from '../../core/playlists/model';
import { LivingEntityState, stepLivingMovement, type TickInput } from '../../core/physics/mc189';
import { courseIds } from './courseCatalog';
import { courses, courseSpawn, type CourseId } from './courses';
import { defaults, ParkourRun } from './engine';

// A constructive reachability check. Replay actual controls through the training
// engine, including placement rules, inventory, collisions and checkpoint gates.
// No position, velocity, contact, timer or world edits are allowed in the route.
type Controls = (run: ParkourRun, tick: number) => TickInput;
function look(run: ParkourRun, yaw: number, pitch = 18) {
  const { player } = run.sim;
  // At the reference sensitivity, one count turns the camera by 0.15 degrees.
  run.sim.look((yaw - player.yaw) / .15, (player.pitch - pitch) / .15, .5);
}

const jump = (yaw: number, ...takeoffs: number[]): Controls => (run, tick) => {
  look(run, yaw);
  return { moveForward: 1, sprint: true, jump: takeoffs.includes(tick) };
};

const neo = (before: number, takeoff: number, outside: number, inside: number, momentum?: number): Controls =>
  (run, tick) => {
    look(run, tick < takeoff ? before : tick === takeoff ? outside : inside);
    return { moveForward: 1, sprint: true, jump: tick === takeoff || tick === momentum };
  };

const wall: Controls = (run, tick) => {
  const { player, world } = run.sim;
  const start = run.checkpoint ? run.course.checkpoints[run.checkpoint - 1] : run.course.start;
  const [,y,z,,length] = start;
  const left = run.segment.terrain![0][0] > 0;
  const side = left ? 1 : -1;
  const wide = run.config.course === 'bedwars-gauntlet';
  const finish = run.segment.target[2];
  if (player.posZ >= finish - 2.2) {
    look(run, 0);
    return { moveForward: 1, sprint: true, jump: player.onGround && player.posZ < finish };
  }
  // Face the side wall while strafing along it. Each click must hit a real face.
  const distance = wide ? 2 - player.posX : 1 - side * player.posX;
  look(run, -90 * side, Math.atan2(player.eyeHeight + .5, distance) * 180 / Math.PI);
  const cell = world.getBlock(wide ? 1 : left ? 0 : -1, y, Math.floor(player.posZ));
  return { moveStrafe: -side, moveForward: tick <= (wide ? 5 : 1) ? 1 : 0,
    useClicks: player.posZ >= z + length && !cell ? 1 : 0 };
};

const extend: Controls = run => {
  const p = run.sim.player, yaw = run.segment.yaw ?? 0;
  const [x,,z,w,l] = run.course.checkpoints[run.checkpoint - 1];
  const edge = yaw === 0 ? p.posZ - (z + l) : yaw === 90 ? x - p.posX : p.posX - (x + w);
  const placed = 2 - (run.stock.block ?? 0);
  if (placed < 2) {
    const overhang = edge - placed;
    look(run, yaw + 180, Math.atan2(p.eyeHeight + .5, Math.max(.01, overhang)) * 180 / Math.PI);
    return { moveForward: -1, sneak: true, useClicks: overhang >= .1 ? 1 : 0 };
  }
  look(run, yaw);
  return { moveForward: 1, sprint: true, jump: edge > 1.82 && p.onGround };
};

const ladder: Controls = (run, tick) => {
  if (tick === 14) look(run, -90, 70);
  return { sprint: true, moveForward: tick < 14 ? 1 : 0, useClicks: tick === 16 ? 1 : 0 };
};
const water: Controls = (run, tick) => {
  if (tick === 14) look(run, 0, 90);
  return { sprint: true, moveForward: tick < 17 ? 1 : 0, useClicks: tick >= 35 ? 1 : 0 };
};
const blast: Controls = (run, tick) => {
  if (tick === 1) look(run, 0, 46);
  return { useClicks: tick === 1 ? 1 : 0, sprint: true, moveForward: tick > 38 ? 1 : 0, jump: tick === 50 };
};

const routes: Record<CourseId, Controls[]> = {
  'classic-speed': [jump(0, 16), jump(0, 14), jump(-10, 13, 26), jump(0, 8, 21)],
  'momentum-flow': [jump(0, 20), jump(0, 20), jump(-2, 16), jump(-8, 20), jump(0, 18), jump(0, 20)],
  'neo-precision': [neo(-16, 13, -7, 78), neo(-19.5, 11, -15, 40), jump(-41, 6), jump(-45, 5)],
  'headhitter-sprint': [jump(0, 1, 14), jump(0, 1, 14), jump(0, 1, 19), jump(0, 1, 19), jump(0, 1, 19)],
  'wall-block-parkour': [wall, wall, wall, wall, wall],
  'ladder-water-parkour': [jump(0, 12), ladder, water, jump(0, 25), jump(0, 12), jump(0, 11)],
  'bedwars-rush': [jump(0, 18), jump(0, 13), extend, jump(0, 16), jump(-8, 20), extend,
    jump(9, 16), jump(0, 16, 37), jump(0, 14)],
  'triple-neo-ice': [neo(-6.3, 28, -13.05, 30, 16), jump(0, 39), jump(-45, 7), jump(-90, 34),
    jump(-45, 7), jump(-4, 13, 34)],
  'vertical-tower': [jump(0, 12), extend, jump(180, 6), extend, jump(0, 9), jump(-90, 8), jump(180, 9)],
  'bedwars-gauntlet': [jump(-4, 14, 26), wall, blast, jump(0, 17), jump(0, 8), neo(-15.5, 13, -22, 46),
    jump(0, 14), ladder, water, jump(0, 20), extend, jump(0, 1, 15)],
};

test('all ten courses are selectable in playlists and have complete metadata', () => {
  assert.deepEqual(modes['parkour-trainer'], courseIds);
  assert.equal(new Set(Object.values(courses).map(c => c.title)).size, 10);
  assert.deepEqual(Object.values(courses).map(c => [c.difficulty, c.length].join('/')), [
    'leicht/kurz', 'mittel/mittel', 'schwer/kurz', 'mittel/mittel', 'mittel/mittel',
    'mittel/mittel', 'mittel/lang', 'extrem/mittel', 'schwer/mittel', 'extrem/lang',
  ]);
  for (const id of courseIds) {
    const c = courses[id];
    assert.ok(c.description.length > 40);
    assert.equal(routes[id].length, c.segments.length);
    assert.equal(c.checkpoints.length, c.segments.length - 1);
    assert.equal(new Set(c.checkpoints.map(p => p.join(','))).size, c.checkpoints.length);
  }
});

for (const id of courseIds) {
  test(courses[id].title + ' has a safe spawn and can reach every pad using normal 1.8.9 inputs', () => {
    let tick = 0;
    const run: ParkourRun = new ParkourRun({ ...defaults, course: id, mode: 'timed' },
      (): TickInput => routes[id][run.checkpoint](run, ++tick));
    const { course } = run;
    for (const [index, segment] of course.segments.entries()) {
      // Prove each gap from rest at the normal checkpoint, without carrying in
      // any accidental speed, previously placed supports or unused inventory.
      if (index) run.onInput({ kind: 'down', code: 'KeyC', action: null });
      const { sim } = run;
      const { player, world } = sim;
      const spawn = courseSpawn(course, index);
      assert.equal(run.checkpoint, index);
      assert.deepEqual([player.posX, player.posY, player.posZ, player.yaw], [spawn.x, spawn.y, spawn.z, spawn.yaw]);
      assert.equal(world.getCollidingBoundingBoxes(player.boundingBox).length, 0);
      assert.ok(world.getBlock(Math.floor(spawn.x), spawn.y - 1, Math.floor(spawn.z))?.solid);
      assert.ok(segment.hint.length > 0);
      const [x,y,z,w,l] = segment.target;
      for (let i = x; i < x + w; i++) for (let j = z; j < z + l; j++) {
        const floor = world.getBlock(i, y, j);
        assert.ok(floor?.solid);
        assert.equal(!!floor.goal, index === course.checkpoints.length);
      }
      tick = 0;
      while (!run.done && run.checkpoint === index && !run.falls && tick < 160) run.advance(50);
      assert.equal(run.falls, 0, segment.hint);
      assert.equal(run.sim, sim, 'no automatic respawn');
      assert.ok(run.done || run.checkpoint === index + 1, segment.hint);
      assert.ok(player.onGround && player.posY === y + 1 && player.posX >= x && player.posX < x + w &&
        player.posZ >= z && player.posZ < z + l, 'the player actually landed on the target');
    }
    assert.ok(run.done && run.wins === 1);
    assert.equal(run.splits.length, course.segments.length);
    assert.ok(run.splits.every((s, i) => s > (run.splits[i - 1] ?? 0)));
    run.dispose();
  });
}

// Walk to the next take-off without using checkpoint reset. Predict the stop
// position of a few discrete WASD nudges on a *copy*, then submit just one
// real input. This also covers carry-over from water, ice, ladders and TNT.
function lineUp(run: ParkourRun, attempt: number): TickInput | undefined {
  const { player, world } = run.sim;
  const { x, y, z, yaw } = courseSpawn(run.course, run.checkpoint);
  const distance = Math.hypot(player.posX - x, player.posZ - z);
  const speed = Math.hypot(player.motionX, player.motionZ);
  if (distance < .032 && speed < .004 && player.onGround && !player.inWater) {
    look(run, yaw);
    return;
  }
  const angle = -Math.atan2(x - player.posX, z - player.posZ) * 180 / Math.PI;
  if (player.inWater || distance > 1) {
    look(run, angle);
    return { moveForward: 1 };
  }
  let best = Infinity, choice: TickInput = {};
  function consider(direction: number, moveForward: number, sneak: boolean) {
    const preview = Object.assign(new LivingEntityState(0, 0, 0), player);
    const input = { yaw: direction, moveForward, sneak };
    stepLivingMovement(preview, input, world);
    for (let i = 0; i < 8; i++) {
      stepLivingMovement(preview, {}, world);
      if (!preview.onGround || Math.hypot(preview.motionX, preview.motionZ) < .004) break;
    }
    if (!preview.onGround || preview.posY !== y) return;
    const remaining = Math.hypot(preview.posX - x, preview.posZ - z);
    if (remaining < best) { best = remaining; choice = input; }
  }
  consider(angle, 0, false);
  for (const offset of [0,5,-5,15,-15,30,-30,45,-45,60,-60,90,-90,105,-105,135,-135,180]) {
    consider(angle + offset, 1, true);
    consider(angle + offset, 1, false);
  }
  // An oblique tap allows a correction smaller than one full forward step.
  if (best > .026 && choice.moveForward === 0 && speed < .006 && attempt < 55)
    choice = { yaw: angle + 60, moveForward: 1, sneak: true };
  look(run, choice.yaw ?? yaw);
  return { moveForward: choice.moveForward, sneak: choice.sneak };
}

for (const id of courseIds) {
  test(courses[id].title + ' plays start to finish without reset or respawn', () => {
    let input: TickInput = {};
    const run = new ParkourRun({ ...defaults, course: id, mode: 'timed' }, () => input);
    const original = run.sim;
    for (const [index, control] of routes[id].entries()) {
      if (index > 0) {
        for (let step = 0; step < 72; step++) {
          const nudge = lineUp(run, step);
          if (!nudge) break;
          input = nudge;
          run.advance(50);
        }
      }
      for (let t = 1; t <= 160 && !run.done && run.checkpoint === index && !run.falls; t++) {
        input = control(run, t);
        run.advance(50);
      }
      assert.equal(run.sim, original, 'unexpected reset in segment ' + (index + 1));
      assert.ok(run.done || run.checkpoint === index + 1, run.course.segments[index].hint);
    }
    assert.equal(run.falls + run.restarts, 0);
    assert.ok(run.done && run.wins === 1);
    run.dispose();
  });
}
