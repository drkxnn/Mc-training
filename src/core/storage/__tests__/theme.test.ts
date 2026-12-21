import assert from 'node:assert/strict';
import test from 'node:test';

test('old settings default to light and theme changes survive rehydration', async t => {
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
  for (const theme of ['dark', 'light'] as const) {
    store.getState().updateSettings({ theme });
    assert.equal(JSON.parse(saved).state.settings.theme, theme);
    await store.persist.rehydrate();
    assert.equal(store.getState().settings.theme, theme);
    assert.equal(store.getState().settings.fov, 85);
  }
});
