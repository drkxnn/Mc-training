import assert from 'node:assert/strict';
import test from 'node:test';
import type { InputListener } from '../../../input/inputManager';
import type { KeybindConfig } from '../../../types';
import {
  applyDamage, attackEntity, BED, BLOCKS, createFlatArena, createInputBridge, getMouseOver,
  isCriticalHit, LADDER, LivingEntityState, Mc189Simulation, MINING, stepLivingMovement,
  TNT, TOOLS, VANILLA_189_PROFILE, VoxelWorld, WATER, WATER_PHYSICS,
  type PhysicsEvent,
} from '..';

const f = Math.fround;

function close(actual: number, expected: number, tolerance = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected} (diff=${Math.abs(actual - expected)})`);
}

function collect(sim: Mc189Simulation) {
  const events: PhysicsEvent[] = [];
  sim.subscribe(event => events.push(event));
  return events;
}

function simulateKnockbackFlight(options: {
  grounded: boolean;
  sprinting: boolean;
  kbEnchant: number;
  initialMotionY?: number;
}) {
  const world = createFlatArena(32);
  const attacker = new LivingEntityState(0.5, 1, 0.5, true);
  attacker.yaw = attacker.prevYaw = 0; // looking along +Z
  attacker.knockbackEnchantLevel = options.kbEnchant;
  attacker.setSprinting(options.sprinting);
  attacker.serverSprintState = attacker.lastSprinting = options.sprinting;

  const startY = options.grounded ? 1 : 1.5;
  const target = new LivingEntityState(0.5, startY, 2.5, options.grounded);
  target.motionX = target.motionZ = 0;
  if (options.initialMotionY !== undefined) target.motionY = options.initialMotionY;
  else if (!options.grounded) target.motionY = 0;

  const res = attackEntity(attacker, target, world, VANILLA_189_PROFILE);
  assert.equal(res.type, 'attackHit');
  assert.ok(res.fullHit);

  const initialVz = target.motionZ;
  const initialVy = target.motionY;
  const startZ = target.posZ;
  let peakY = target.posY - 1;
  let airTicks = 0;

  // Analytic tick-by-tick reference for 1.8.9 LivingEntity.travel with zero input.
  let refZ = startZ;
  let refY = startY;
  let refVz = initialVz;
  let refVy = initialVy;
  let refGround = options.grounded;

  for (let tick = 1; tick <= 80; tick++) {
    stepLivingMovement(target, {}, world, VANILLA_189_PROFILE);

    if (Math.abs(refVz) < 0.005) refVz = 0;
    if (Math.abs(refVy) < 0.005) refVy = 0;
    const k = refGround ? f(f(0.6) * f(0.91)) : f(0.91);
    refZ += refVz;
    refY += refVy;
    if (refY <= 1 && refVy < 0) {
      refY = 1;
      refVy = 0;
      refGround = true;
    } else {
      refGround = false;
    }
    refVy = (refVy - 0.08) * f(0.98);
    refVz *= k;

    close(target.posZ, refZ, 1e-12);
    close(target.posY, refY, 1e-12);

    peakY = Math.max(peakY, target.posY - 1);
    if (!target.onGround) airTicks++;
    if (target.onGround && Math.abs(target.motionZ) < 0.005) break;
  }

  return {
    initialVz,
    initialVy,
    distanceZ: target.posZ - startZ,
    peakY,
    airTicks,
    kbLevel: res.knockbackLevel,
  };
}

test('extended constants JSON bindings expose verified MC 1.8.9 values', () => {
  assert.equal(MINING.blockHitDelayTicks, 5);
  assert.equal(MINING.effectiveToolDivisor, 30);
  assert.equal(MINING.ineffectiveToolDivisor, 100);
  assert.equal(BLOCKS.bedHardness, f(0.2));
  assert.equal(BLOCKS.obsidianHardness, 50);
  assert.equal(BLOCKS.woolHardness, f(0.8));
  assert.equal(TOOLS.diamondToolSpeed, 8);
  assert.equal(TOOLS.shearsWoolSpeed, 5);
  assert.equal(BED.height, f(0.5625));
  assert.equal(BED.footprintBlocks, 2);
  assert.equal(TNT.defaultFuseTicks, 80);
  assert.equal(TNT.explosionPower, 4);
  assert.equal(LADDER.hitboxThickness, f(0.125));
  assert.equal(WATER_PHYSICS.bucketRayTraceReach, 5);
  assert.equal(WATER_PHYSICS.horizontalDrag, f(0.8));
});

test('normal hit, sprint hit, KB I and KB II match exact 1.8.9 ground vs air trajectories', t => {
  const settledVy = -0.08 * f(0.98) / 2;
  const cases = [
    { name: 'normal-ground', grounded: true, sprinting: false, kbEnchant: 0, expLevel: 0, expVy: settledVy + f(0.4) },
    { name: 'normal-air', grounded: false, sprinting: false, kbEnchant: 0, expLevel: 0, expVy: f(0.4) },
    { name: 'normal-air-cap', grounded: false, sprinting: false, kbEnchant: 0, initialMotionY: 0.3, expLevel: 0, expVy: f(0.4) },
    { name: 'sprint-ground', grounded: true, sprinting: true, kbEnchant: 0, expLevel: 1, expVy: settledVy + f(0.4) + 0.1 },
    { name: 'sprint-air', grounded: false, sprinting: true, kbEnchant: 0, expLevel: 1, expVy: f(0.4) + 0.1 },
    { name: 'sprint-air-cap', grounded: false, sprinting: true, kbEnchant: 0, initialMotionY: 0.3, expLevel: 1, expVy: f(0.4) + 0.1 },
    { name: 'kb1-nosprint-ground', grounded: true, sprinting: false, kbEnchant: 1, expLevel: 1, expVy: settledVy + f(0.4) + 0.1 },
    { name: 'kb1-sprint-ground', grounded: true, sprinting: true, kbEnchant: 1, expLevel: 2, expVy: settledVy + f(0.4) + 0.1 },
    { name: 'kb2-nosprint-ground', grounded: true, sprinting: false, kbEnchant: 2, expLevel: 2, expVy: settledVy + f(0.4) + 0.1 },
    { name: 'kb2-sprint-ground', grounded: true, sprinting: true, kbEnchant: 2, expLevel: 3, expVy: settledVy + f(0.4) + 0.1 },
    { name: 'kb2-sprint-air', grounded: false, sprinting: true, kbEnchant: 2, expLevel: 3, expVy: f(0.4) + 0.1 },
  ];

  const results: Record<string, ReturnType<typeof simulateKnockbackFlight>> = {};
  for (const c of cases) {
    const r = simulateKnockbackFlight(c);
    results[c.name] = r;
    assert.equal(r.kbLevel, c.expLevel, c.name);
    close(r.initialVy, c.expVy, 1e-12);
    close(r.initialVz, f(0.4) + f(0.5) * c.expLevel, 1e-4);
    t.diagnostic(`${c.name}: i=${r.kbLevel}, initVz=${r.initialVz.toFixed(6)}, initVy=${r.initialVy.toFixed(6)}, distZ=${r.distanceZ.toFixed(4)}, peakY=${r.peakY.toFixed(4)}, airTicks=${r.airTicks}`);
  }

  assert.ok(results['normal-air'].distanceZ > results['normal-ground'].distanceZ);
  assert.ok(results['sprint-air'].distanceZ > results['sprint-ground'].distanceZ);
  assert.ok(results['sprint-ground'].peakY > results['normal-ground'].peakY);
  assert.ok(results['kb1-sprint-ground'].distanceZ > results['sprint-ground'].distanceZ);
  assert.ok(results['kb2-sprint-ground'].distanceZ > results['kb1-sprint-ground'].distanceZ);
  assert.ok(results['kb2-sprint-air'].distanceZ > results['kb2-sprint-ground'].distanceZ);
});

test('absolute KB rise from impact, including falling targets and the pre-bonus cap', () => {
  // Rounded reference peaks above the impact point, with the 0.005 cutoff.
  for (const [grounded, initialMotionY, normal, sprint] of [
    [true, undefined, 0.964792714389, 1.485084998870],
    [false, 0, 1.153107963509, 1.708833947362],
    [false, 0.3, 1.153107963509, 1.708833947362],
    [false, -0.24, 0.622686439376, 1.057028756644],
  ] as const) {
    for (const sprinting of [false, true]) {
      const flight = simulateKnockbackFlight({ grounded, initialMotionY, sprinting, kbEnchant: 0 });
      close(flight.peakY - (grounded ? 0 : 0.5), sprinting ? sprint : normal, 1e-10);
    }
  }
});

test('stronger damage during i-frames adds only the extra impulse and leaves both timers intact', () => {
  const a = new LivingEntityState(0, 1, 0), b = new LivingEntityState(0, 1, 2);
  b.motionX = 0.2;
  b.motionY = 0.4;
  b.motionZ = -0.25;
  b.hurtResistantTime = 11;
  b.hurtTime = 1;
  b.lastDamage = 2;
  a.setSprinting(true);
  a.serverSprintState = true;
  a.knockbackLevel = 1;
  a.attackDamage = 3;
  a.motionZ = 0.12;
  const world = new VoxelWorld();
  const result = attackEntity(a, b, world);
  assert.ok(result.type === 'attackHit' && !result.fullHit && result.sprintBonus);
  assert.equal(result.damage, 1);
  assert.equal(result.knockbackLevel, 2);
  assert.deepEqual([b.motionX, b.motionY, b.motionZ], [0.2, 0.5, 0.75]);
  assert.deepEqual([b.hurtResistantTime, b.hurtTime, b.lastDamage], [11, 1, 3]);
  assert.equal(a.motionZ, 0.12 * 0.6);
  assert.equal(a.isSprinting || a.serverSprintState, false);
  assert.deepEqual(attackEntity(a, b, world), { type: 'attackMiss', reason: 'INVULNERABLE' });
  assert.deepEqual([b.motionX, b.motionY, b.motionZ], [0.2, 0.5, 0.75]);
});

test('low-ground reach advantage matches exact geometry at dY = 1.0 and dY = 1.5', t => {
  const world = new VoxelWorld();

  for (const deltaY of [1.0, 1.5]) {
    const dyHigh = deltaY - 0.28; // eye(high) - (y_low + 1.9)
    const maxHighZ = 0.4 + Math.sqrt(3.0 * 3.0 - dyHigh * dyHigh);
    const maxLowZ = 3.4;

    // Test slightly inside the low-ground advantage band.
    const testZ = deltaY === 1.0 ? 3.36 : 3.25;
    assert.ok(testZ > maxHighZ && testZ < maxLowZ);

    const low = new LivingEntityState(0.5, 1.0, 0.5, true);
    const high = new LivingEntityState(0.5, 1.0 + deltaY, 0.5 + testZ, true);

    // Low aims straight horizontally (pitch 0) at high's expanded box.
    low.yaw = low.prevYaw = 0;
    low.pitch = low.prevPitch = 0;
    const lowHit = getMouseOver(world, low, [high], false, VANILLA_189_PROFILE);
    assert.equal(lowHit.type, 'ENTITY', `low should hit at dY=${deltaY}, dZ=${testZ}`);
    close(lowHit.distance, testZ - 0.4, 1e-4);

    // High aims directly at the nearest top corner of low's expanded box (y = 1.0 + 1.9, z = 0.5 + 0.4).
    high.yaw = high.prevYaw = 180;
    const aimDz = testZ - 0.4;
    const aimDy = (1.0 + deltaY + f(1.62)) - (1.0 + 1.9);
    high.pitch = high.prevPitch = Math.atan2(aimDy, aimDz) * 180 / Math.PI;
    const highHit = getMouseOver(world, high, [low], false, VANILLA_189_PROFILE);
    assert.equal(highHit.type, 'MISS', `high should miss at dY=${deltaY}, dZ=${testZ}`);

    // Dead entities must not be targeted.
    high.alive = false;
    assert.equal(getMouseOver(world, low, [high], false, VANILLA_189_PROFILE).type, 'MISS');

    t.diagnostic(`dY=${deltaY.toFixed(1)}: lowMaxZ=${maxLowZ.toFixed(4)}, highMaxZ=${maxHighZ.toFixed(4)}, advantage=${(maxLowZ - maxHighZ).toFixed(4)} blocks`);
  }
});

test('45-degree strafe moves faster than straight running (1.0 vs 0.98 damping)', t => {
  const arena = createFlatArena(64);
  const straight = new LivingEntityState(0.5, 1, 0.5, true);
  const strafe45 = new LivingEntityState(0.5, 1, 0.5, true);
  straight.yaw = straight.prevYaw = 0;
  strafe45.yaw = strafe45.prevYaw = 45;

  stepLivingMovement(straight, { moveForward: 1, sprint: true }, arena);
  stepLivingMovement(strafe45, { moveForward: 1, moveStrafe: 1, sprint: true }, arena);

  const straight1 = Math.hypot(straight.posX - 0.5, straight.posZ - 0.5);
  const strafe1 = Math.hypot(strafe45.posX - 0.5, strafe45.posZ - 0.5);
  close(strafe1 / straight1, 1 / f(0.98), 1e-5);

  for (let i = 1; i < 40; i++) {
    stepLivingMovement(straight, { moveForward: 1, sprint: true }, arena);
    stepLivingMovement(strafe45, { moveForward: 1, moveStrafe: 1, sprint: true }, arena);
  }
  const straightDist = Math.hypot(straight.posX - 0.5, straight.posZ - 0.5);
  const strafeDist = Math.hypot(strafe45.posX - 0.5, strafe45.posZ - 0.5);
  assert.ok(strafeDist > straightDist);
  close(strafeDist / straightDist, 1 / f(0.98), 1e-3);
  t.diagnostic(`1-tick ratio=${(strafe1 / straight1).toFixed(6)}, 40-tick straight=${straightDist.toFixed(4)}, 45deg=${strafeDist.toFixed(4)} (${((strafeDist / straightDist - 1) * 100).toFixed(2)}% faster)`);
});

test('jump reset on exact KB tick cuts horizontal KB and peak Y vs no jump and 1-tick early jump', t => {
  function runScenario(mode: 'no-jump' | 'exact' | 'early') {
    const world = createFlatArena(32);
    const player = new LivingEntityState(0.5, 1, 2.5, true);
    player.yaw = player.prevYaw = 180; // running toward attacker (-Z)
    const attacker = new LivingEntityState(0.5, 1, 0.5, true);
    attacker.yaw = attacker.prevYaw = 0; // knocking player toward +Z
    attacker.setSprinting(true);
    attacker.serverSprintState = attacker.lastSprinting = true;

    const sim = new Mc189Simulation({ world, player, entities: [attacker] });
    const events = collect(sim);

    // Build sprint momentum toward attacker.
    for (let i = 0; i < 2; i++) sim.stepTick({ moveForward: 1, sprint: true });

    // Early jump triggers 1 tick before incoming KB so onGround is false when KB arrives.
    if (mode === 'early') sim.stepTick({ moveForward: 1, sprint: true, jump: true });

    const kbStartZ = player.posZ;
    // Receive knockback right before the player movement pass of this tick (vanilla interactionManager.tick order).
    const hit = attackEntity(attacker, player, world, sim.profile);
    assert.equal(hit.type, 'attackHit');
    assert.ok(hit.fullHit);
    assert.equal(player.pendingKnockback, true);

    sim.stepTick({ moveForward: 1, sprint: true, jump: mode === 'exact' });
    let peakY = player.posY - 1;
    const afterFirstTickVz = player.motionZ;

    for (let i = 0; i < 30; i++) {
      sim.stepTick({ moveForward: 1, sprint: true });
      peakY = Math.max(peakY, player.posY - 1);
      if (player.onGround && player.motionZ < 0) break;
    }

    const kbDisplacement = Math.max(0, player.posZ - kbStartZ);
    const jumpResetEvents = events.filter(e => e.type === 'jumpResetTriggered');
    return { kbDisplacement, peakY, afterFirstTickVz, jumpResetCount: jumpResetEvents.length };
  }

  const noJump = runScenario('no-jump');
  const exact = runScenario('exact');
  const early = runScenario('early');

  assert.equal(exact.jumpResetCount, 1);
  assert.equal(noJump.jumpResetCount, 0);
  assert.equal(early.jumpResetCount, 0);

  close(exact.peakY, 1.249187078744681, 1e-6);
  assert.ok(exact.kbDisplacement < noJump.kbDisplacement, `exact=${exact.kbDisplacement} < noJump=${noJump.kbDisplacement}`);
  assert.ok(noJump.kbDisplacement < early.kbDisplacement, `noJump=${noJump.kbDisplacement} < early=${early.kbDisplacement}`);
  assert.ok(exact.peakY < noJump.peakY, `exactPeak=${exact.peakY} < noJumpPeak=${noJump.peakY}`);
  assert.ok(noJump.peakY < early.peakY, `noJumpPeak=${noJump.peakY} < earlyPeak=${early.peakY}`);

  t.diagnostic(`JumpReset exact: dz=${exact.kbDisplacement.toFixed(4)}, peakY=${exact.peakY.toFixed(6)}, vz1=${exact.afterFirstTickVz.toFixed(4)}`);
  t.diagnostic(`NoJump:          dz=${noJump.kbDisplacement.toFixed(4)}, peakY=${noJump.peakY.toFixed(6)}, vz1=${noJump.afterFirstTickVz.toFixed(4)}`);
  t.diagnostic(`EarlyJump (-1T): dz=${early.kbDisplacement.toFixed(4)}, peakY=${early.peakY.toFixed(6)}, vz1=${early.afterFirstTickVz.toFixed(4)}`);
});

test('multi-click KB-reduce stacks 0.6^n only with KB enchant, respects profile flags and tracks hitselect', t => {
  // 1. InputBridge counts true attack clicks within a tick.
  let listener: InputListener | undefined;
  const pressed = new Set<string>();
  const keybinds = { moveForward: 'KeyW', attack: 'Mouse0', useItem: 'Mouse2' } as KeybindConfig;
  const bridge = createInputBridge({
    isCodePressed: code => pressed.has(code),
    subscribe: fn => { listener = fn; return () => { listener = undefined; }; },
  }, () => ({ settings: { mcSensitivity: 100 }, keybinds }));
  for (const ts of [5, 18, 33]) {
    listener?.({
      kind: 'down', timestamp: ts, code: 'Mouse0', action: 'attack', repeat: false,
      device: 'mouse', deltaMs: null, epochMs: 0,
      modifiers: { ctrl: false, alt: false, shift: false, meta: false },
    });
  }
  const sampled = bridge.readInput();
  assert.equal(sampled.attackClicksThisTick, 3);
  assert.deepEqual(sampled.attackClicks, [5, 18, 33]);
  bridge.dispose();

  // 2. Without KB enchant: only 1st click slows down (0.6^1 = 0.6) because it clears isSprinting.
  const world = createFlatArena(16);
  const setupReduce = (kbEnchant: number, profileOverrides = {}) => {
    const player = new LivingEntityState(0.5, 1, 0.5, true);
    player.setSprinting(true);
    player.serverSprintState = player.lastSprinting = true;
    player.motionZ = 1.0;
    player.knockbackEnchantLevel = kbEnchant;
    const dummy = new LivingEntityState(0.5, 1, 2.5, true);
    const sim = new Mc189Simulation({ world, player, entities: [dummy], profile: profileOverrides });
    const events = collect(sim);
    return { sim, player, dummy, events };
  };

  const noKb = setupReduce(0);
  noKb.sim.stepTick({ attackClicksThisTick: 3 });
  assert.equal(noKb.sim.attackClicksThisTick, 3);
  const noKbSlows = noKb.events.filter(e => e.type === 'kbReduceSlowdownApplied');
  assert.equal(noKbSlows.length, 1);
  // Check exact factor before movement damping/drag by verifying event motionZ.
  close(noKbSlows[0].motionZ, 0.6, 1e-12);

  // 3. With KB-I: 3 clicks in the same tick stack 0.6^3 = 0.216 even during target hurtResistantTime.
  const kb1 = setupReduce(1);
  kb1.sim.stepTick({ attackClicks: [10, 20, 30] });
  const kb1Slows = kb1.events.filter(e => e.type === 'kbReduceSlowdownApplied');
  assert.equal(kb1Slows.length, 3);
  assert.equal(kb1Slows[0].duringTargetHurtTime, false);
  assert.equal(kb1Slows[1].duringTargetHurtTime, true);
  assert.equal(kb1Slows[2].duringTargetHurtTime, true);
  close(kb1Slows[2].motionZ, 0.6 ** 3, 1e-12);

  // 4. heldItem: 'kb_stick' grants effective KB I without mutating player.knockbackEnchantLevel.
  const stick = setupReduce(0);
  stick.sim.stepTick({ heldItem: 'kb_stick', attackClicksThisTick: 3 });
  assert.equal(stick.events.filter(e => e.type === 'kbReduceSlowdownApplied').length, 3);
  assert.equal(stick.player.knockbackEnchantLevel, 0);

  // 5. clientSideAttackSlowdownDuringHurtTime = false slows only once on fresh target.
  const serverOnly = setupReduce(1, { clientSideAttackSlowdownDuringHurtTime: false });
  serverOnly.sim.stepTick({ attackClicksThisTick: 3 });
  assert.equal(serverOnly.events.filter(e => e.type === 'kbReduceSlowdownApplied').length, 1);

  // 6. maxAttackClicksPerTick = 2 caps at 0.6^2 = 0.36.
  const capped = setupReduce(1, { maxAttackClicksPerTick: 2 });
  capped.sim.stepTick({ attackClicksThisTick: 4 });
  assert.equal(capped.sim.attackClicksThisTick, 2);
  const cappedSlows = capped.events.filter(e => e.type === 'kbReduceSlowdownApplied');
  assert.equal(cappedSlows.length, 2);
  close(cappedSlows[1].motionZ, 0.6 ** 2, 1e-12);

  // 7. Hitselect: taking hit 1 and countering inside hurtResistantTime > 10 emits hitSelectWindowHit and cuts own KB by 0.6.
  const hsPlayer = new LivingEntityState(0.5, 1, 0.5, true);
  hsPlayer.setSprinting(true);
  hsPlayer.serverSprintState = hsPlayer.lastSprinting = true;
  const hsEnemy = new LivingEntityState(0.5, 1, 2.5, true);
  hsEnemy.yaw = hsEnemy.prevYaw = 180;
  const hsSim = new Mc189Simulation({ world, player: hsPlayer, entities: [hsEnemy] });
  const hsEvents = collect(hsSim);
  // Enemy hits player first.
  assert.equal(attackEntity(hsEnemy, hsPlayer, world).type, 'attackHit');
  const kbBeforeCounter = hsPlayer.motionZ;
  assert.ok(kbBeforeCounter < 0 && hsPlayer.hurtResistantTime === 20);
  // Player counters inside the 10-tick immunity window.
  hsSim.stepTick({ attackClicksThisTick: 1 });
  const hsEvent = hsEvents.find(e => e.type === 'hitSelectWindowHit');
  assert.ok(hsEvent);
  const slowEvent = hsEvents.find(e => e.type === 'kbReduceSlowdownApplied');
  assert.ok(slowEvent);
  close(slowEvent.motionZ, kbBeforeCounter * 0.6, 1e-12);
  t.diagnostic(`KB-reduce: noKB=${noKbSlows[0].motionZ.toFixed(3)}, KB1x3=${kb1Slows[2].motionZ.toFixed(3)}, cap2=${cappedSlows[1].motionZ.toFixed(3)}, hitSelect=${slowEvent.motionZ.toFixed(4)} (from ${kbBeforeCounter.toFixed(4)})`);
});

test('sword blocking formula (f + 1)/2, slot-switch cancel and all 7 critical hit conditions', () => {
  // Sword blocking formula and bypassArmor handling.
  for (const raw of [1, 4, 7, 10]) {
    const blocker = new LivingEntityState(0.5, 1, 0.5, true);
    blocker.isBlocking = true;
    const hit = applyDamage(blocker, raw, VANILLA_189_PROFILE, false);
    assert.ok(hit && hit.swordBlocked);
    close(hit.rawDamage, f(raw), 1e-12);
    close(hit.damage, f(f(raw + 1) * f(0.5)), 1e-12);

    const bypass = new LivingEntityState(0.5, 1, 0.5, true);
    bypass.isBlocking = true;
    const bHit = applyDamage(bypass, raw, VANILLA_189_PROFILE, true);
    assert.ok(bHit && !bHit.swordBlocked);
    close(bHit.damage, f(raw), 1e-12);
  }

  // Damage override during hurtResistantTime > 10 reduces only the difference.
  const overridden = new LivingEntityState(0.5, 1, 0.5, true);
  overridden.isBlocking = true;
  const first = applyDamage(overridden, 4, VANILLA_189_PROFILE);
  assert.ok(first && first.fullHit && first.damage === 2.5);
  overridden.hurtResistantTime = 15;
  assert.equal(applyDamage(overridden, 4, VANILLA_189_PROFILE), null);
  const second = applyDamage(overridden, 6, VANILLA_189_PROFILE);
  assert.ok(second && !second.fullHit && second.rawDamage === 2 && second.damage === 1.5);

  // Block-hit telemetry, 0.2F slowdown, click discard while blocking, and slot-switch cancel.
  const world = createFlatArena(8);
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  const dummy = new LivingEntityState(0.5, 1, 2.5, true);
  const sim = new Mc189Simulation({ world, player, entities: [dummy] });
  const events = collect(sim);
  sim.stepTick({ heldItem: 'sword', attackClicks: 1, useClicks: 1, useHeld: true });
  assert.equal(player.isBlocking, true);
  assert.ok(events.some(e => e.type === 'blockHitApplied' && e.role === 'blockhit'));
  // Clicks while blocking are discarded.
  const hitsBefore = events.filter(e => e.type === 'attackHit').length;
  sim.stepTick({ heldItem: 'sword', attackClicks: 2, useHeld: true, moveForward: 1 });
  assert.equal(events.filter(e => e.type === 'attackHit').length, hitsBefore);
  // Switching away from sword cancels blocking immediately.
  sim.stepTick({ heldItem: 'block', useHeld: true });
  assert.equal(player.isBlocking, false);
  assert.equal(player.isUsingItem, false);

  // Critical hit conditions: all 7 conditions verified (sprint allowed in 1.8.9).
  const critActor = new LivingEntityState(0.5, 3, 0.5, false);
  critActor.fallDistance = 0.5;
  critActor.setSprinting(true);
  critActor.serverSprintState = true;
  assert.equal(isCriticalHit(critActor, world), true);

  critActor.onGround = true;
  assert.equal(isCriticalHit(critActor, world), false);
  critActor.onGround = false;

  critActor.fallDistance = 0;
  assert.equal(isCriticalHit(critActor, world), false);
  critActor.fallDistance = 0.5;

  critActor.isClimbing = true;
  assert.equal(isCriticalHit(critActor, world), false);
  critActor.isClimbing = false;

  critActor.inWater = true;
  assert.equal(isCriticalHit(critActor, world), false);
  critActor.inWater = false;

  critActor.blind = true;
  assert.equal(isCriticalHit(critActor, world), false);
  critActor.blind = false;

  critActor.riding = true;
  assert.equal(isCriticalHit(critActor, world), false);
  critActor.riding = false;

  // Water block directly in world also blocks crit even if inWater flag wasn't updated.
  const waterWorld = createFlatArena(8).setBlock(0, 3, 0, WATER);
  assert.equal(isCriticalHit(critActor, waterWorld), false);

  // Emit criticalHit event and verify 1.5F * base + enchant ordering.
  const cPlayer = new LivingEntityState(0.5, 3, 0.5, false);
  cPlayer.fallDistance = 0.5;
  cPlayer.attackDamage = 4;
  cPlayer.enchantmentDamage = 2;
  cPlayer.setSprinting(true);
  cPlayer.serverSprintState = cPlayer.lastSprinting = true;
  const cTarget = new LivingEntityState(0.5, 3, 2.5, false);
  const cSim = new Mc189Simulation({ world, player: cPlayer, entities: [cTarget] });
  const cEvents = collect(cSim);
  cSim.stepTick({ attackClicks: 1 });
  const critEvent = cEvents.find(e => e.type === 'criticalHit');
  assert.ok(critEvent && critEvent.damage === 8 && critEvent.sprinting === true);
});
