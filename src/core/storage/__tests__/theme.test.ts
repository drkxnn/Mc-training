import assert from 'node:assert/strict';
import test from 'node:test';

test('old display settings get defaults and edits survive rehydration', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let saved = JSON.stringify({ version: 1, state: { settings: { fov: 85 } } });
  const localStorage = {
    getItem: () => saved,
    setItem: (_key: string, value: string) => { saved = value; },
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  const { useAppStore: store } = await import('../appStore');
  assert.equal(store.getState().settings.theme, 'light');
  await t.test('legacy profiles get camera defaults, live raw status and a persistent crosshair', async () => {
    const state = store.getState();
    assert.equal(state.settings.fovEffects, 100);
    assert.equal(state.settings.viewBobbing, true);
    assert.equal(state.settings.renderScale, 'balanced');
    assert.equal(state.settings.showFpsHud, false);
    assert.equal(state.settings.showIngameScoreboard, true);
    assert.equal(state.rawInputSupported, 'unknown');
    assert.equal(state.keybinds.restartRun, 'KeyR');
    const crosshair = { color: '#34d5a5', gap: 7, length: 10, thickness: 3, centerDot: true, outline: false };
    state.updateSettings({ viewBobbing: false, fovEffects: 42, renderScale: 'native', showFpsHud: true, showIngameScoreboard: false, crosshair });
    state.setKeybind('restartRun', 'KeyN');
    state.setRawInputSupported('active');
    assert.equal(store.getState().rawInputSupported, 'active');
    assert.equal(JSON.parse(saved).state.rawInputSupported, undefined);
    await store.persist.rehydrate();
    const loaded = store.getState().settings;
    assert.deepEqual(loaded.crosshair, crosshair);
    assert.equal(loaded.viewBobbing, false);
    assert.equal(loaded.fovEffects, 42);
    assert.equal(loaded.renderScale, 'native');
    assert.equal(loaded.showFpsHud, true);
    assert.equal(loaded.showIngameScoreboard, false);
    assert.equal(store.getState().keybinds.restartRun, 'KeyN');
  });
  await t.test('graphics, particles, outlines and range guides', async () => {
    assert.equal(store.getState().settings.graphicPreset, 'modern-clean');
    assert.equal(store.getState().settings.blockOutlineThickness, 1.2);
    assert.equal(store.getState().settings.showParticles, true);
    assert.equal(store.getState().settings.showRangeGuides, true);
    for (const graphicPreset of ['flat-toon', 'competitive', 'mc-classic', 'warm-stylized', 'modern-clean'] as const) {
      const showRangeGuides = !store.getState().settings.showRangeGuides;
      store.getState().updateSettings({ graphicPreset, showRangeGuides, showParticles: false, blockOutlineThickness: 2.4 });
      assert.equal(JSON.parse(saved).state.settings.graphicPreset, graphicPreset);
      assert.equal(JSON.parse(saved).state.settings.showRangeGuides, showRangeGuides);
      await store.persist.rehydrate();
      assert.equal(store.getState().settings.graphicPreset, graphicPreset);
      assert.equal(store.getState().settings.showParticles, false);
      assert.equal(store.getState().settings.blockOutlineThickness, 2.4);
      assert.equal(store.getState().settings.showRangeGuides, showRangeGuides);
    }
  });
  for (const theme of ['dark', 'light'] as const) {
    store.getState().updateSettings({ theme });
    assert.equal(JSON.parse(saved).state.settings.theme, theme);
    await store.persist.rehydrate();
    assert.equal(store.getState().settings.theme, theme);
    assert.equal(store.getState().settings.fov, 85);
  }
});

test('graphics migration drops the old field and preserves an explicit preset or zero outline', async () => {
  const { parseBackupJson } = await import('../appStore');
  for (const [spatialDepth, expected] of [['flat', 'flat-toon'], ['balanced', 'modern-clean'],
    ['strong', 'mc-classic'], ['invalid', 'modern-clean']]) {
    const parsed = parseBackupJson(JSON.stringify({ schemaVersion: 1, sessions: [], keybinds: {},
      settings: { spatialDepth, blockOutlineThickness: 8 } }));
    assert.ok(parsed.ok);
    assert.equal(parsed.payload.settings.graphicPreset, expected);
    assert.equal('spatialDepth' in parsed.payload.settings, false);
    assert.equal(parsed.payload.settings.blockOutlineThickness, 3);
    assert.equal(parsed.payload.settings.showParticles, true);
  }
  const parsed = parseBackupJson(JSON.stringify({ schemaVersion: 1, sessions: [], keybinds: {},
    settings: { spatialDepth: 'flat', graphicPreset: 'competitive', blockOutlineThickness: -1, showParticles: false } }));
  assert.ok(parsed.ok);
  assert.equal(parsed.payload.settings.graphicPreset, 'competitive');
  assert.equal(parsed.payload.settings.blockOutlineThickness, 0);
  assert.equal(parsed.payload.settings.showParticles, false);
});

test('import clamps malformed settings and preserves legacy R bindings', async () => {
  const { parseBackupJson } = await import('../appStore');
  const parsed = parseBackupJson(JSON.stringify({
    schemaVersion: 1, sessions: [], keybinds: { sprint: 'KeyR' },
    settings: { renderScale: 'bogus', viewBobbing: 0, fovEffects: -2, showFpsHud: 'yes',
      crosshair: { color: 'red', length: 25, thickness: 0, gap: -1, centerDot: true } },
  }));
  assert.ok(parsed.ok);
  const { settings, keybinds } = parsed.payload;
  assert.equal(keybinds.sprint, 'KeyR');
  assert.notEqual(keybinds.restartRun, 'KeyR');
  assert.equal(settings.renderScale, 'balanced');
  assert.equal(settings.fovEffects, 0);
  assert.equal(settings.viewBobbing, true);
  assert.equal(settings.showFpsHud, false);
  assert.equal(settings.showIngameScoreboard, true);
  assert.deepEqual(settings.crosshair, { color: '#ffffff', length: 16, thickness: 1, gap: 0, centerDot: true, outline: true });
});
