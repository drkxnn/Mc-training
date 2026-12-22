import assert from 'node:assert/strict';
import test from 'node:test';

test('profile migration preserves valid records and the last durable copy under quota or access errors', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let full = false, denied = false;
  const session = {
    id: 'legacy', moduleId: 'wtap-cps', durationMs: 500, score: 2, startedAt: '', endedAt: '',
    metrics: { accuracyPercent: 50, misses: 1, hits: 1, bestStreak: 1, totalAttempts: 2,
      avgDeltaMs: 'invalid', custom: { mode: 'cps-static', nested: {} } },
    events: [null, 1, { id: 'wrong' }], notes: {},
  };
  let saved = JSON.stringify({ version: 0, state: {
    settings: { theme: 'dark', spatialDepth: 'flat', fov: 88 }, sessions: [session, null, {}, { ...session, score: null }],
    keybinds: { sprint: 'KeyR' }, rawInputSupported: 'active', scenarios: [null],
    playlists: [{ id: 'p', name: 'p', description: 'p', steps: [{ id: 's', label: 's', moduleId: { toString: null } }] }],
  } });
  const storage = {
    getItem: () => saved,
    setItem(_key: string, value: string) {
      if (full) throw new DOMException('Full', 'QuotaExceededError');
      saved = value;
    },
  };
  const view = { get localStorage() {
    if (denied) throw new DOMException('Unavailable', 'SecurityError');
    return storage;
  } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: view });
  t.mock.method(console, 'warn', () => {});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  const { useAppStore, parseBackupJson } = await import('../appStore');
  const state = useAppStore.getState();
  assert.ok(useAppStore.persist.hasHydrated());
  assert.equal(JSON.parse(saved).version, 1);
  assert.equal(state.settings.theme, 'dark');
  assert.equal(state.settings.graphicPreset, 'flat-toon');
  assert.equal(state.settings.showIngameScoreboard, true);
  assert.equal(state.keybinds.sprint, 'KeyR');
  assert.notEqual(state.keybinds.restartRun, 'KeyR');
  assert.equal(state.rawInputSupported, 'unknown');
  assert.equal(state.sessions.length, 1);
  assert.equal(state.sessions[0].moduleId, 'cps-drift');
  assert.equal(state.sessions[0].metrics.avgDeltaMs, null);
  assert.deepEqual(state.sessions[0].metrics.custom, { mode: 'cps-static' });
  assert.deepEqual(state.sessions[0].events, []);
  assert.equal(state.sessions[0].notes, undefined);
  assert.deepEqual(state.scenarios, []);
  assert.deepEqual(state.playlists, []);
  const durable = saved;
  full = true;
  state.updateSettings({ fov: 105 });
  assert.equal(saved, durable);
  assert.equal(JSON.parse(state.exportBackupJson()).settings.fov, 105);
  full = false;
  state.updateSettings({ theme: 'light' });
  assert.equal(JSON.parse(saved).state.settings.fov, 105);
  for (const data of ['{', 'null', '[]', '{"version":87,"state":{"settings":{"fov":77}}}']) {
    saved = data;
    await useAppStore.persist.rehydrate();
    assert.ok(useAppStore.persist.hasHydrated());
    state.updateSettings({ fov: 102 });
    assert.equal(saved, data);
    assert.equal(useAppStore.getState().settings.fov, 102);
  }
  denied = true;
  await useAppStore.persist.rehydrate();
  state.updateSettings({ fov: 98 });
  assert.equal(useAppStore.getState().settings.fov, 98);
  assert.equal(parseBackupJson('{"schemaVersion":{"toString":null}}').ok, false);
});
