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
  await t.test('spatial depth presets and range guides', async () => {
    assert.equal(store.getState().settings.spatialDepth, 'balanced');
    assert.equal(store.getState().settings.showRangeGuides, true);
    for (const spatialDepth of ['flat', 'strong', 'balanced'] as const) {
      const showRangeGuides = !store.getState().settings.showRangeGuides;
      store.getState().updateSettings({ spatialDepth, showRangeGuides });
      assert.equal(JSON.parse(saved).state.settings.spatialDepth, spatialDepth);
      assert.equal(JSON.parse(saved).state.settings.showRangeGuides, showRangeGuides);
      await store.persist.rehydrate();
      assert.equal(store.getState().settings.spatialDepth, spatialDepth);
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
