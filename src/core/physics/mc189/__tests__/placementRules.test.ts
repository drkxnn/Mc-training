import assert from 'node:assert/strict';
import test from 'node:test';
import { ladderBlock, LivingEntityState, Mc189Simulation, placeBlock, terrain, VoxelWorld, WATER, WOOL } from '..';

for (const surface of ['buildable_all', 'ladder_only', 'water_only', 'no_place'] as const) {
  test(surface + ' checks side, top and the independent bucket ray', () => {
    const anchor = { x: 0, y: 1, z: 2 };
    for (const face of ['NORTH', 'UP'] as const) for (const block of [WOOL, ladderBlock('north'), WATER]) {
      const w = new VoxelWorld().setBlock(0, 1, 2, terrain(surface));
      const result = placeBlock(w, { type: 'BLOCK', blockPos: anchor, distance: 2, face, hitVec: anchor }, [], block);
      const allowed = surface === 'buildable_all' || (surface === 'ladder_only' && block.kind === 'ladder')
        || (surface === 'water_only' && block === WATER);
      if (allowed && (block.kind !== 'ladder' || face === 'NORTH')) {
        assert.equal(result.type, 'blockPlaced');
        if (block === WOOL) {
          const { x, y, z } = result.blockPos;
          assert.equal(w.getSurface(x,y,z), 'player_placed');
          assert.equal(w.getBlock(x,y,z)?.kind, 'wool');
          assert.equal(placeBlock(w, { type: 'BLOCK', blockPos: result.blockPos, distance: 1, face, hitVec: anchor }, []).type, 'blockPlaced');
        }
      } else {
        assert.equal(result.type, 'blockPlaceFailed');
        if (surface !== 'buildable_all') assert.equal(result.reason, 'SURFACE_FORBIDDEN');
      }
    }
    const sim = new Mc189Simulation({ world: new VoxelWorld().setBlock(0,1,2,terrain(surface)),
      player: new LivingEntityState(0.5,0,0.5) });
    const failures: string[] = [];
    sim.subscribe(e => { if (e.type === 'blockPlaceFailed') failures.push(e.reason); });
    sim.stepTick({ heldItem: 'water_bucket', useClicks: 1 });
    const allowed = surface === 'buildable_all' || surface === 'water_only';
    assert.deepEqual(failures, allowed ? [] : ['SURFACE_FORBIDDEN']);
    assert.equal(sim.bucketFull, !allowed);
    assert.equal(!!sim.world.getBlock(0,1,1)?.water, allowed);
  });
}
