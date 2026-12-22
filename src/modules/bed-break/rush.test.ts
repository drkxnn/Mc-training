import test from 'node:test';
import assert from 'node:assert/strict';
import { base, BedRun, trainingDefaults, defenses } from './engine';

for (const spawnMode of ['distance', 'high_island'] as const) {
  test(spawnMode + ' gates the run and bot, including zero delay and Smart AI', () => {
    for (const smartBotAi of [false, true]) for (const botDelaySec of [0, .5]) {
      let move = false;
      const run = new BedRun({ ...trainingDefaults, spawnMode, botDelaySec, smartBotAi, distance: 18,
        mode: 'block-in-pressure' }, () => ({ moveForward: Number(move), sprint: true }));
      const { player, entities: [bot], world } = run.sim;
      assert.equal(world.getCollidingBoundingBoxes(bot.boundingBox).length, 0);
      assert.equal(world.getCollidingBoundingBoxes(player.boundingBox).length, 0);
      const start = bot.posX;
      for (let i=0; i<10; i++) run.advance(500);
      assert.equal(run.elapsed, 0);
      assert.equal(run.progress.elapsedMs, 0);
      assert.equal(run.rushIn, botDelaySec*20);
      assert.equal(bot.posX, start);
      move = true;
      for (let i=0; i<25 && !run.started; i++) run.advance(50);
      move = false;
      assert.ok(run.started);
      assert.equal(run.elapsed, 0);
      if (spawnMode === 'high_island') assert.ok(!player.onGround);
      while (run.rushIn > 0) {
        assert.equal(bot.posX, start);
        run.advance(50);
      }
      assert.ok(bot.posX < start);
      for (let i=0; i<100 && !run.attempts; i++) run.advance(50);
      assert.equal(run.feedback, 'Bot-Treffer');
      assert.equal(run.started, false);
      assert.equal(run.result('').durationMs, Number(run.result('').events![0].meta!.ticks)*50);
      run.dispose();
    }
  });
}

test('the defender flanks a solid shell to reach the miner on the far side', () => {
  for (const defense of ['wool', 'wood', 'triple', 'butterfly', 'obsidian'] as const) {
    const run = new BedRun({ ...trainingDefaults, spawnMode: undefined, defense,
      mode: 'block-in-pressure', botDelaySec: 0 }, () => ({}));
    const { player, entities: [bot] } = run.sim;
    player.posZ = player.prevPosZ = 7.5;
    player.yaw = 180;
    let lateral = 0;
    while (run.ticks < 120 && !run.attempts) {
      run.advance(50);
      lateral = Math.max(lateral, Math.abs(bot.posX - .5));
    }
    assert.equal(run.feedback, 'Bot-Treffer');
    assert.ok(lateral > 1.5);
    run.dispose();
  }
});

test('seven physical defenses and a fresh random draw each attempt', () => {
  const cases = [
    ['wool','wool'], ['planks','wood_planks'], ['wood','wood_planks','wool'],
    ['endstone','endstone','wool'], ['triple','endstone','wood_planks','wool'],
    ['butterfly','endstone','wool'], ['obsidian','obsidian','wool'],
  ] as const;
  assert.equal(Object.keys(defenses).length, cases.length + 1);
  for (const [name, ...kinds] of cases) {
    const world = base(name);
    assert.equal(world.getBlock(0,1,3)?.kind, 'bed_foot');
    assert.equal(world.getBlock(1,1,3)?.kind, 'bed_head');
    kinds.forEach((kind,i) => {
      assert.equal(world.getBlock(0,1,2-i)?.kind, kind);
      assert.equal(world.getBlock(0,2+i,3)?.kind, kind);
    });
  }
  assert.equal(base('butterfly').getBlock(-1,2,3)?.kind, 'blast_glass');
  const random = Math.random;
  try {
    Math.random = () => 0;
    const run = new BedRun({ ...trainingDefaults, defense: 'random' }, () => ({}));
    assert.equal(run.defense, 'wool');
    Math.random = () => .9999;
    run.sim.player.posY = -6;
    run.advance(50);
    assert.equal(run.defense, 'obsidian');
    run.dispose();
  } finally { Math.random = random; }
});
