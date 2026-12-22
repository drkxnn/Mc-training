import assert from 'node:assert/strict';
import test from 'node:test';
import { BedwarsMatch, teamWool } from '../../physics/mc189/bedwars';
import { ladderBlock, VoxelWorld, type BlockState } from '../../physics/mc189/world';
import {
  BotInputSource, ClientSession, createMatch, decodeMessage, encodeMessage, generateLobbyCode, HostSession,
  idleFrame, isPlayerInputFrame, LoopbackTransport, MAX_PACKET_CHARS, parseJoinCode, PROTOCOL_VERSION,
  RemotePlayerInputSource, type LobbyConfig, type LobbyState, type LoopbackOptions, type PlayerInputFrame,
} from '..';
import { applyBlockDiffs, BlockJournal } from '../blocks';

const classic: LobbyConfig = { mode: 'bedwars-1v1', mapId: 'classic', seed: 42, generatorSpeed: 'fast' };
const duel: LobbyConfig = { ...classic, mode: 'combat-1v1', mapId: 'duel' };
const bridge: LobbyConfig = { ...classic, mode: 'bridge-fight-1v1', mapId: 'bridge',
  options: { width: 2, length: 16, blockLimit: 3 } };
type Input = (tick: number) => PlayerInputFrame;

async function connect(config: LobbyConfig, options: LoopbackOptions, blue?: Input, red?: Input) {
  const [a, b] = LoopbackTransport.pair({ ...options, manual: true });
  const code = await a.createLobby(config);
  const copy = await b.joinLobby(code);
  const host = new HostSession(config, a, blue);
  const client = new ClientSession(copy, b, red);
  function step() {
    client.advance(50);
    a.advance(50);
    host.advance(50);
  }
  return { host, client, a, b, step };
}

// A complete run from spawn. No teleportation, test-only money, world edits or damage injection.
function rush(tick: number) {
  const frame = idleFrame(tick, 0, 81.4, tick >= 43 ? 2 : 1);
  if (tick === 42) frame.shopAction = { id: 'wool' };
  if (tick >= 45 && tick < 50) frame.strafe = 1;
  if (tick >= 58 && tick < 81) frame.forward = -1;
  if (tick >= 81 && tick <= 483) {
    frame.sneak = frame.use = true;
    frame.forward = -1;
  }
  if (tick > 483) {
    frame.selectedSlot = 1;
    frame.yaw = 150;
    frame.pitch = 47;
    frame.attack = tick >= 490 && tick < 510;
  }
  if (tick >= 512) {
    frame.forward = tick < 529 || (tick >= 535 && tick <= 545) ? 1 : 0;
    frame.sprint = tick >= 535;
    frame.yaw = tick < 529 ? 163 : 180;
    frame.pitch = 6;
    frame.attack = tick >= 532 && tick % 3 === 1;
  }
  return frame;
}

function contents(world: VoxelWorld) {
  const cells = new Map<string, [BlockState, boolean]>();
  world.forEachBlock(({ x, y, z }, block) => cells.set([x, y, z].join(','), [block, world.isPlaced(x, y, z)]));
  return cells;
}

test('60 ms loopback + jitter + snapshot loss delivers a full BedWars purchase, bridge, bed, KB and final', async () => {
  const { host, client, a, step } = await connect(classic, { latencyMs: 60, jitterMs: 10,
    drop: (type, tick) => type === 'snapshot' && tick % 7 === 0 }, idleFrame, rush);
  const match = host.match;
  assert.ok(match instanceof BedwarsMatch);
  assert.ok(match.secondInput instanceof RemotePlayerInputSource);
  assert.equal(match.macro, undefined);
  const { red, blue } = match.sides;
  let hits = 0, impulse = 0, peakError = 0, cells = 0, removed = 0;
  match.subscribe(event => {
    if (event.type === 'attackHit') {
      assert.equal(event.actorId, red.actor.id);
      assert.equal(event.target, blue.actor);
      assert.ok(event.hitDistance <= 3);
      hits++;
    }
    if (event.type === 'knockbackApplied') impulse = Math.max(impulse, Math.abs(event.motionZ));
    if (event.type === 'blockPlaced') cells++;
  });
  const seen = new Set<string>();
  for (let t = 0; t < 640 && !match.winner; t++) {
    step();
    if (!client.latest) continue;
    const { blocks } = client.latest;
    for (const [x, y, z, material] of blocks) {
      const key = [x, y, z].join(',');
      if (!seen.has(key) && material === 0) removed++;
      seen.add(key);
    }
    assert.ok(blocks.length <= 2, 'terrain or old deltas were retransmitted');
    const local = client.prediction.actor;
    peakError = Math.max(peakError, Math.hypot(red.actor.posX - local.posX, red.actor.posZ - local.posZ));
  }
  a.advance(250);
  assert.equal(match.winner, 'red');
  assert.equal(host.failedSends, 0);
  assert.equal(host.rejectedInputs, 0);
  assert.equal(red.stats.spent.iron, 4);
  assert.equal(red.inventory.wool, 2);
  assert.equal(blue.inventory.wool, 0);
  assert.equal(cells, 14);
  assert.equal(removed, 2);
  assert.equal(seen.size, 16);
  assert.equal(blue.bedAlive, false);
  assert.equal(red.stats.bedBreakTick, 496);
  assert.equal(red.stats.finals, 1);
  assert.equal(hits, 6);
  assert.ok(impulse > .8);
  assert.ok(peakError < .4, 'peak horizontal prediction error ' + peakError);
  assert.deepEqual(client.latest, host.latest);
  assert.deepEqual(contents(client.world), contents(match.world));
  assert.equal(client.prediction.bufferedInputs, 0);
  assert.equal(host.changes.size, 0);
  assert.equal(a.getRttMs(), 120);
  a.leaveLobby();
});

test('out-of-order snapshots at 150 ms delay and 150 ms jitter cannot roll back a final or lose a diff', async () => {
  const { host, client, a, step } = await connect(classic, { latencyMs: 150, jitterMs: 150 }, idleFrame, rush);
  let previous = 0;
  for (let i = 0; i < 630; i++) {
    step();
    assert.ok((client.latest?.tick ?? 0) >= previous);
    previous = client.latest?.tick ?? 0;
  }
  a.advance(600);
  assert.equal(host.match.winner, 'red');
  assert.ok(client.rejectedSnapshots > 0);
  assert.deepEqual(client.latest, host.latest);
  assert.deepEqual(contents(client.world), contents(host.match.world));
  assert.equal(host.failedSends, 0);
  assert.equal(host.changes.size, 0);
  a.leaveLobby();
});

test('same frame source contract drives the duel and BedWars through identical actions and poses', () => {
  for (const config of [classic, duel, bridge]) {
    const remote = new RemotePlayerInputSource();
    const decide: Input = config === classic ? rush : t => ({
      ...idleFrame(t, 180, 5), forward: t < 12 ? 1 : 0, attack: t >= 9 && t % 3 === 0,
    });
    const programmed = createMatch(config, new BotInputSource(decide));
    const human = createMatch(config, remote);
    const builtin = createMatch(config);
    assert.ok(builtin.secondInput instanceof BotInputSource);
    builtin.stepFrame(idleFrame(1));
    assert.ok(isPlayerInputFrame(builtin.playerFrame(builtin.entities[0])));
    for (let tick = 1; tick <= (config === classic ? 592 : 32); tick++) {
      assert.equal(remote.push(decide(tick), tick - 1), true);
      human.stepFrame(idleFrame(tick));
      programmed.stepFrame(idleFrame(tick));
    }
    assert.deepEqual(contents(human.world), contents(programmed.world));
    assert.equal(human.player.damageTaken, programmed.player.damageTaken);
    assert.equal(human.entities[0].posZ, programmed.entities[0].posZ);
    if (config === classic) assert.equal(human.winner, 'red');
    if (config === duel) assert.ok(human.player.damageTaken > 0);
  }
});

test('both endpoints use the same shop, slot, block cost and use cooldown rules', async () => {
  const act = (yaw: number): Input => tick => ({
    ...idleFrame(tick, yaw, 40, 6),
    shopAction: tick === 42 ? { id: 'wool', slot: 6 } : undefined,
    use: tick === 44,
  });
  const { host, client, a, step } = await connect(classic, { latencyMs: 0 }, act(0), act(180));
  for (let i = 0; i < 44; i++) step();
  const snapshot = client.latest!;
  assert.equal(snapshot.blocks.length, 2);
  assert.equal(snapshot.baseTick, 43);
  for (const p of snapshot.players) {
    assert.equal(p.selectedSlot, 6);
    assert.equal(p.slots[5], 'wool');
    assert.equal(p.inventory.wool, 15);
    assert.equal(p.inventory.resources.iron, 0);
    assert.ok(p.swing > 0);
  }
  assert.deepEqual(client.world.getBlock(0, 1, -16), teamWool('blue'));
  assert.deepEqual(client.world.getBlock(0, 1, 16), teamWool('red'));
  step();
  assert.equal(client.latest!.blocks.length, 0);
  assert.notEqual(client.latest, host.latest);
  assert.deepEqual(client.latest, host.latest);
  a.leaveLobby();
});

test('ACKs only clear the covered write, including replacement, placement flags and ladder cascades', () => {
  const source = new VoxelWorld(), client = new VoxelWorld();
  const journal = new BlockJournal(source);
  source.setBlock(0, 1, 0, teamWool('blue'), true);
  const first = journal.capture(1);
  source.setBlock(0, 1, 0, teamWool('red'), true);
  source.setBlock(1, 1, 0, ladderBlock('east'), true);
  journal.acknowledge(1);
  journal.acknowledge(100);
  applyBlockDiffs(client, first);
  const latest = journal.capture(2);
  assert.equal(latest.length, 2);
  applyBlockDiffs(client, latest);
  assert.deepEqual(contents(client), contents(source));
  source.removeBlock(0, 1, 0);
  journal.acknowledge(2);
  const last = journal.capture(3);
  assert.equal(last.length, 2);
  applyBlockDiffs(client, last);
  assert.equal(contents(client).size, 0);
  journal.dispose();
  source.setBlock(0, 1, 0);
  assert.equal(journal.size, 0);
});

test('versioned codec clamps no illegal action into a legal one and never throws on malformed packets', async () => {
  assert.equal(PROTOCOL_VERSION, 1);
  const frame: PlayerInputFrame = { ...idleFrame(3, -179.9), attack: true, strafe: -1,
    selectedSlot: 9, shopAction: { id: 'wool', bulk: true, slot: 2 }, ackTick: 2 };
  const wire = encodeMessage({ type: 'input', frame });
  assert.ok(wire && wire.length < 100);
  assert.deepEqual(decodeMessage(wire), { type: 'input', frame });
  for (const bad of [false, null, {}, [], 1, undefined, ' ', 'null', '[]', '{}', '[[', 'x'.repeat(MAX_PACKET_CHARS + 1),
    '[1,99,[]]', '[2,1,[]]', '[1,1,{}]', '[1,1,[3,0,0,0,0,0,0,0,1,0,1,null,0,0]]',
    wire.replace(/^\[1,/, '[0,'), '[1,2,[1,0,0,[],[],[],null,null,[]]]']) assert.equal(decodeMessage(bad), null);
  for (const corrupt of [{ tick: -1 }, { tick: 2.5 }, { forward: Infinity }, { strafe: 1.01 }, { yaw: NaN }, { pitch: -91 },
    { use: 1 }, { attack: 'yes' }, { selectedSlot: 0 }, { selectedSlot: 10 }, { ackTick: -1 }, { hp: 100 },
    { shopAction: { id: 'toString' } }, { shopAction: { id: 'wool', cost: 0 } }, { shopAction: { id: 'tnt', slot: 10 } }]) {
    assert.equal(isPlayerInputFrame({ ...frame, ...corrupt }), false);
  }
  assert.equal(encodeMessage({ type: 'config', config: { ...classic, mapId: 'bridge' } }), null);
  const { host, a, b, step } = await connect(classic, {});
  step();
  const valid = host.latest!;
  const encoded = encodeMessage({ type: 'snapshot', snapshot: valid });
  assert.ok(encoded && encoded.length < 1200);
  assert.deepEqual(decodeMessage(encoded), { type: 'snapshot', snapshot: valid });
  for (const edit of [
    (s: typeof valid) => { s.players[0].position[1] = NaN; },
    (s: typeof valid) => { s.players[1].slots.push(null); },
    (s: typeof valid) => { s.players[1].inventory.wool = -9; },
    (s: typeof valid) => { s.generatorDrops[0][4] = 100; },
    (s: typeof valid) => { s.bedwars!.blue.upgrades.protection = 8; },
    (s: typeof valid) => { s.blocks = [[1, 1, 1, 88, 0, 0]]; },
    (s: typeof valid) => { s.baseTick = s.tick; },
  ]) {
    const snapshot = structuredClone(valid);
    edit(snapshot);
    assert.equal(encodeMessage({ type: 'snapshot', snapshot }), null);
  }
  const tuple = JSON.parse(encoded);
  tuple[2][3][1][5] = 200;
  assert.equal(b.receive(JSON.stringify(tuple)), false);
  assert.equal(a.receive(encoded), false);
  assert.equal(b.receive(wire), false);
  assert.equal(b.sendSnapshot(valid), false);
  assert.equal(a.sendInput(frame), false);
  assert.equal(a.receive('{malformed'), false);
  a.leaveLobby();
});

test('share codes, two-endpoint state changes, copying, disconnect, rejoin and removal of pending deliveries', async () => {
  const code = generateLobbyCode(() => 0);
  assert.equal(code, 'BW-AAAA');
  assert.match(generateLobbyCode(), /^BW-[A-Z0-9]{4}$/);
  assert.equal(parseJoinCode('?join=bw-ab23'), 'BW-AB23');
  assert.equal(parseJoinCode('https://localhost/Mc-training/?x=1&join=BW-Q234'), 'BW-Q234');
  for (const value of ['?', '?join=BW-X', '?join=BW-AB12&join=BW-AB12', '?join=BW-AAAA%0Dfoo', 'bad://host?join=BW-TEST'])
    assert.equal(parseJoinCode(value), null);
  for (const value of [-1, 151, NaN]) assert.throws(() => LoopbackTransport.pair({ latencyMs: value }), RangeError);
  const [a, b] = LoopbackTransport.pair({ latencyMs: 60, manual: true });
  const states: LobbyState[] = [];
  const off = a.onConnectionState(state => states.push(state));
  const created = await a.createLobby(bridge);
  await assert.rejects(b.joinLobby('bad'));
  const config = await b.joinLobby(created);
  assert.deepEqual(config, bridge);
  assert.notEqual(config.options, bridge.options);
  const delivered: number[] = [];
  const stop = a.onMessage(m => { if (m.type === 'input') delivered.push(m.frame.tick); });
  const frame = idleFrame(1);
  assert.ok(b.sendInput(frame));
  frame.tick = 2;
  b.advance(59);
  assert.equal(delivered.length, 0);
  b.advance(1);
  assert.deepEqual(delivered, [1]);
  assert.ok(b.sendInput(frame));
  b.leaveLobby();
  assert.equal(a.getRttMs(), 0);
  assert.equal(b.sendInput(frame), false);
  off();
  assert.deepEqual(states, ['idle', 'creating', 'waiting', 'ready', 'in_match', 'disconnected']);
  await b.joinLobby(await a.createLobby(duel));
  b.advance(100);
  assert.deepEqual(delivered, [1]);
  stop();
  b.sendInput(frame);
  b.advance(100);
  assert.deepEqual(delivered, [1]);
  a.leaveLobby();
});

test('the 20 TPS clock preserves partial ticks, replays unacknowledged movement and interpolates yaw across 180', async () => {
  const { host, client, a } = await connect(duel, {}, t => idleFrame(t, t === 1 ? 179 : -179),
    t => ({ ...idleFrame(t, 180), forward: 1 }));
  host.advance(49);
  assert.equal(host.match.tickCount, 0);
  assert.ok(host.partialTicks > .97);
  client.advance(50);
  host.advance(1);
  assert.equal(client.latest?.tick, 1);
  client.advance(100);
  assert.equal(client.prediction.bufferedInputs, 2);
  const predicted = client.prediction.actor.posZ;
  client.prediction.actor.posZ = 100; // Inject visual drift, never a world change.
  host.advance(50);
  assert.equal(client.prediction.bufferedInputs, 1);
  assert.equal(client.prediction.actor.posZ, predicted);
  assert.equal(Math.abs(client.prediction.sampleRemote(.5)!.yaw), 180);
  host.advance(50);
  assert.equal(client.prediction.bufferedInputs, 0);
  assert.equal(client.prediction.actor.posZ, host.match.entities[0].posZ);
  host.advance(850);
  assert.equal(host.match.tickCount, 20);
  a.leaveLobby();
  host.advance(500);
  assert.equal(host.match.tickCount, 20);
  assert.equal(host.changes.size, 0);
});

test('remote queue reorders, never repeats a purchase and drops stale or excessive input sequences', () => {
  const source = new RemotePlayerInputSource();
  const purchase: PlayerInputFrame = { ...idleFrame(2), shopAction: { id: 'wool' } };
  assert.ok(source.push(purchase, 1));
  assert.equal(source.push(purchase, 1), false);
  assert.ok(source.push(idleFrame(1), 1));
  purchase.shopAction!.id = 'tnt';
  assert.equal(source.read(1).tick, 1);
  assert.equal(source.read(2).shopAction?.id, 'wool');
  assert.equal(source.read(3).shopAction, undefined);
  assert.equal(source.push(idleFrame(2), 3), false);
  assert.equal(source.push(idleFrame(5000), 3), false);
  assert.ok(source.push(idleFrame(4), 4));
  for (let t = 4; t <= 8; t++) source.read(t);
  assert.equal(source.lastInputTick, 4);
  assert.equal(source.buffered, 0);
});

test('duel and bridge match snapshots use the same surviving input path, including real block limits', async () => {
  for (const config of [bridge, duel]) {
    const { host, client, step, a } = await connect(config, { latencyMs: 60 }, undefined, tick => ({
      ...idleFrame(tick, 180, config === bridge ? 42 : 4, config === bridge ? 2 : 1),
      forward: config === duel && tick < 12 ? 1 : 0,
      attack: config === duel && tick >= 8 && tick % 3 === 0, use: config === bridge && tick === 4,
    }));
    for (let t = 0; t < 32; t++) step();
    a.advance(300);
    assert.deepEqual(client.latest, host.latest);
    assert.equal(client.latest?.bedwars, null);
    if (config === bridge) {
      assert.equal(client.latest?.players[1].inventory.wool, 2);
      assert.equal(client.latest?.players[0].inventory.wool, 3);
      assert.deepEqual(contents(client.world), contents(host.match.world));
    } else assert.ok(client.latest!.players[0].hp < 20);
    a.leaveLobby();
  }
});

test('a remote bow shot is charged and debited by the host, with one shared projectile clock', async () => {
  const { host, client, step, a } = await connect(classic, {}, undefined, t => ({
    ...idleFrame(t, 180, -10, 6), use: t >= 1125 && t < 1145,
    shopAction: t === 1121 ? { id: 'bow', slot: 6 } : t === 1122 ? { id: 'arrows' } : undefined,
  }));
  for (let t = 1; t <= 1145; t++) step();
  const state = client.latest!;
  assert.equal(host.failedSends, 0);
  assert.equal(state.players[1].inventory.arrows, 5);
  assert.equal(state.players[0].inventory.arrows, 0);
  assert.equal(state.projectiles.length, 1);
  assert.equal(state.projectiles[0].id, -1);
  assert.equal(state.projectiles[0].type, 'arrow');
  assert.equal(state.projectiles[0].owner, 'red');
  assert.equal(host.match.projectiles[0].ticksExisted, 1);
  assert.equal(state.generatorDrops.filter(d => d[3] === 'emerald' && d[4] === 1).length, 2);
  a.leaveLobby();
});

test('positive TNT IDs and negative fireball IDs preserve ownership, animation and a single debit', async () => {
  for (const id of ['tnt', 'fireball'] as const) {
    const { host, client, step, a } = await connect(classic, {}, undefined, t => ({
      ...idleFrame(t, 180, id === 'tnt' ? 40 : -5, 8),
      shopAction: t === 402 ? { id, slot: 8 } : undefined,
      use: t === 403,
    }));
    for (let t = 0; t < 403; t++) step();
    assert.equal(host.failedSends, 0);
    const state = client.latest!;
    const p = state.projectiles[0];
    assert.equal(p.owner, 'red');
    assert.equal(p.type, id);
    assert.equal(p.id > 0, id === 'tnt');
    assert.equal(p.fuse, id === 'tnt' ? 49 : 0);
    assert.equal(state.players[1].inventory[id], 0);
    assert.ok(state.players[1].swing > 0);
    assert.equal(state.players[0].swing, 0);
    assert.deepEqual(client.latest, host.latest);
    a.leaveLobby();
  }
});

test('a lost final snapshot and a lost final acknowledgement both recover', async () => {
  let finalLost = false, ackLost = false;
  const { host, client, step, a } = await connect(duel, {
    drop(kind, tick) {
      if (kind === 'snapshot' && tick === 2 && !finalLost) { finalLost = true; return true; }
      if (kind === 'input' && tick === 4 && !ackLost) { ackLost = true; return true; }
      return false;
    },
  });
  step();
  host.match.entities[0].damageTaken = 20;
  step();
  assert.equal(host.latest?.winner, 'blue');
  assert.equal(client.latest?.winner, null);
  step();
  assert.equal(client.latest?.winner, 'blue');
  assert.ok(finalLost && ackLost);
  assert.equal(host.changes.baseTick, 1);
  step();
  assert.equal(host.changes.baseTick, 2);
  assert.equal(host.match.tickCount, 2);
  a.leaveLobby();
});
