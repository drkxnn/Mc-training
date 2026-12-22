import { expect, test } from 'vitest';
import {
  attackEntity, createFlatArena, getMouseOver, LivingEntityState, Mc189Simulation,
  stepLivingMovement, type ProjectileState,
} from '..';
import golden from './mc189_golden_traces.json';

// Frozen output of scripts/mc189_oracle/Mc189Oracle.java. Never generated during tests.
const tolerance = 1e-8;
const axes = ['posX', 'posY', 'posZ', 'motionX', 'motionY', 'motionZ'] as const;
function compare(body: LivingEntityState | ProjectileState, row: (number | boolean)[], tick: number) {
  expect(row[0]).toBe(tick);
  for (const [i, key] of axes.entries()) {
    expect(Math.abs(body[key] - Number(row[i + 1])), `tick ${tick} ${key}: ${body[key]} vs ${row[i + 1]}`)
      .toBeLessThanOrEqual(tolerance);
  }
  if ('onGround' in body) expect(body.onGround, `tick ${tick} ground`).toBe(row[7]);
}

test('Java 1.8.9 / sprint, sprint jumps, collision and landing over 40 ticks', () => {
  const { yaw, jumpTicks, ticks } = golden.movement;
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  const sim = new Mc189Simulation({ player, world: createFlatArena(18) });
  expect(ticks).toHaveLength(40);
  ticks.forEach((row, i) => {
    sim.stepTick({ yaw, moveForward: 1, sprint: true, jump: jumpTicks.includes(i + 1) });
    compare(player, row, i + 1);
  });
});

test('Java 1.8.9 / ground and air, with and without sprint, impulse and peak Y', () => {
  const world = createFlatArena(20);
  expect(golden.knockback).toHaveLength(4);
  for (const { before, after, sprint, ticks, peakY } of golden.knockback) {
    const a = new LivingEntityState(1.5, 1, 0.5, true);
    a.yaw = Math.fround(31.7);
    a.setSprinting(sprint);
    a.serverSprintState = sprint;
    const b = new LivingEntityState(0.5, before[7] ? 1 : 2.25, 2.5, Boolean(before[7]));
    b.motionX = 0.12;
    b.motionZ = -0.08;
    if (!b.onGround) b.motionY = 0.21;
    compare(b, before, 0);
    expect(attackEntity(a, b, world).type).toBe('attackHit');
    compare(b, after, 0);
    let peak = b.posY;
    expect(ticks).toHaveLength(40);
    ticks.forEach((row, i) => {
      stepLivingMovement(b, {}, world);
      compare(b, row, i + 1);
      peak = Math.max(peak, b.posY);
    });
    expect(Math.abs(peak - peakY)).toBeLessThanOrEqual(tolerance);
  }
});

test('Java 1.8.9 / bow slowdown, release offset and all 40 flight ticks at 10T and 20T, 0° and -20°', () => {
  expect(golden.bow.map(b => [b.used, b.pitch])).toEqual([[20, 0], [20, -20], [10, 0], [10, -20]]);
  for (const { draw, used, pitch, spawn, ticks } of golden.bow) {
    const player = new LivingEntityState(0.5, 1, 0.5, true);
    const sim = new Mc189Simulation({ player, world: createFlatArena(4), disableRandomSpread: true });
    expect(draw).toHaveLength(used);
    draw.forEach((row, i) => {
      sim.stepTick({ yaw: -27.4, pitch, heldItem: 'bow', useHeld: true, moveForward: 1, sprint: true });
      compare(player, row, i + 1);
      expect(player.bowChargeTicks).toBe(i + 1);
      expect(player.isSprinting).toBe(false);
    });
    const arrow = sim.releaseBow()!;
    compare(arrow, spawn, 0);
    expect(ticks).toHaveLength(40);
    ticks.forEach((row, i) => {
      sim.stepTick();
      expect(arrow.ticksInAir).toBe(i + 1);
      compare(arrow, row, i + 1);
    });
  }
});

test('Java 1.8.9 / lateral border and survival reach at 2.99 and 3.01 across 40 target changes', () => {
  const p = new LivingEntityState(0, 1, 0, true);
  const world = createFlatArena(5);
  expect(golden.reach).toHaveLength(40);
  golden.reach.forEach(([tick, z, distance, accepted], i) => {
    expect(tick).toBe(i + 1);
    const target = new LivingEntityState(0.35, 1, Number(z), true);
    stepLivingMovement(p, {}, world);
    const ray = getMouseOver(world, p, [target], true);
    expect(ray.type).toBe('ENTITY');
    if (ray.type === 'ENTITY') expect(Math.abs(ray.distance - Number(distance))).toBeLessThanOrEqual(tolerance);
    expect(getMouseOver(world, p, [target]).type).toBe(accepted ? 'ENTITY' : 'MISS');
  });
});
