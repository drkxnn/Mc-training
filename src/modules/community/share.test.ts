import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateSync, inflateSync } from 'node:zlib';
import { examples } from '../../core/scenarios/examples';
import { MAX_JSON_LENGTH } from '../../core/scenarios/validator';
import { newBlueprint } from '../custom-scenarios/blueprintEditor';
import { communityFeed } from './feed';
import { asCopy, forImport } from './library';
import { decodeScenario, encodeScenario, MAX_TOKEN_LENGTH, parseImport, readSharedScenario, shareLink } from './share';

const zip = (value: string) => deflateSync(value).toString('base64url');

test('share links roundtrip Unicode, editor geometry and options as standard Deflate + unpadded Base64URL', async () => {
  const b = newBlueprint();
  b.name = 'Über die Brücke · 🎯';
  b.description = 'Drei Abschnitte: Links / rechts? <Ziel> + Bonus & Übung';
  b.world.blocks = [{ x: -1, y: 1, z: 2, block: 'ladder', facing: 'south' }];
  b.entities.bots = [{ type: 'trade', smartBotSkill: 'sweat', speed: .5, spawn: { ...b.world.playerSpawn, z: 4.5 } }];
  const token = await encodeScenario(b);
  assert.match(token, /^[a-zA-Z0-9_-]+$/);
  assert.deepEqual(JSON.parse(inflateSync(Buffer.from(token, 'base64url')).toString()), b);
  const url = new URL(await shareLink(b, 'https://example.test/Mc-training/?dev=1&other=secret#section'));
  assert.equal(url.pathname, '/Mc-training/');
  assert.equal(url.hash, '');
  assert.deepEqual([...url.searchParams.keys()], ['scenario']);
  for (const result of [await decodeScenario(token), await readSharedScenario(url.search),
    await parseImport(url.href), await parseImport(url.search), await parseImport(JSON.stringify(b))]) {
    assert.ok(result.ok, result.errors.join(' '));
    assert.deepEqual(result.value, b);
  }
});

test('bad links, oversized output, invalid text, unsupported engines and unsafe starts stay unplayable', async () => {
  const valid = await encodeScenario(examples[1]);
  const invalid = { ...examples[1], world: { ...examples[1].world, playerSpawn: { ...examples[1].world.playerSpawn, y: 4 } } };
  for (const token of ['', ' ', 'a', '!', 'z+-/', 'abc=', 'thisIsNotZipped', valid.slice(0, -4),
    zip('{'), zip('null'), zip('{"__proto__":{}}'), zip(JSON.stringify({ ...invalid, script: 'x' })),
    zip(JSON.stringify({ ...examples[0], engineVersion: '1.20' })), zip(JSON.stringify(invalid)),
    deflateSync(Buffer.from([0xff])).toString('base64url'), 'a'.repeat(MAX_TOKEN_LENGTH + 1),
    zip(' '.repeat(MAX_JSON_LENGTH + 1))]) assert.equal((await decodeScenario(token)).ok, false);
  await assert.rejects(encodeScenario(invalid));
  assert.equal((await readSharedScenario('?scenario=' + valid + '&scenario=' + valid)).ok, false);
  for (const text of ['javascript:1', 'data:text/plain,x', 'https://example.test/', '?scenario=', 'foo'])
    assert.equal((await parseImport(text)).ok, false);
});

test('malformed field names and large lists cannot flood the import dialog with errors', async () => {
  const b = newBlueprint();
  const invalid = { ...b, ['x'.repeat(5000)]: 2, world: { ...b.world, blocks: Array(16000).fill({}) } };
  const result = await decodeScenario(zip(JSON.stringify(invalid)));
  assert.equal(result.ok, false);
  assert.ok(result.errors.length > 0 && result.errors.length <= 20);
  assert.ok(result.errors.every(s => s.length < 400));
});

test('legacy v1 imports gain an engine version and never overwrite a local drill on ID collision', async () => {
  const original = examples[0];
  const legacy = { ...original, engineVersion: undefined };
  const decoded = await decodeScenario(zip(JSON.stringify(legacy)));
  assert.ok(decoded.ok);
  assert.equal(decoded.value.engineVersion, '1.8.9');
  assert.equal(forImport(original, []), original);
  const copy = forImport(original, [original]);
  assert.notEqual(copy.id, original.id);
  assert.notEqual(copy.world, original.world);
  assert.equal(asCopy({ ...original, name: 'x'.repeat(100) }).name.length, 100);
  assert.deepEqual(await communityFeed.listPublished(new AbortController().signal), []);
});
