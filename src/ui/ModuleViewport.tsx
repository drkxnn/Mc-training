import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

const Fullscreen = createContext({ active: false, toggle: () => {} });

export function FullscreenButton() {
  const { active, toggle } = useContext(Fullscreen);
  return <button type="button" aria-pressed={active} onClick={toggle}
    className="pointer-events-auto inline-flex items-center gap-1.5 border border-neutral-400 bg-white px-3 py-1 text-xs font-semibold text-neutral-900 hover:bg-neutral-100">
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2">
      <path d={active ? 'M7 2v5H2m11-5v5h5M7 18v-5H2m11 5v-5h5' : 'M2 7V2h5m6 0h5v5M2 13v5h5m6 0h5v-5'} />
    </svg>
    {active ? 'Vollbild beenden' : 'Vollbild'}
  </button>;
}

// Results live below the scene in each module. Keep them in the same fullscreen
// element and reveal them when the fixed game view returns to normal flow.
export function useScenePhase(phase: string, replay = false) {
  const { active } = useContext(Fullscreen);
  const scene = useRef<HTMLDivElement>(null);
  const mode = replay ? 'replay' : phase;
  useLayoutEffect(() => {
    const node = scene.current;
    if (!active && mode === 'paused') node?.scrollIntoView({ block: 'center' });
    if (active && node && mode === 'finished') {
      const viewport = node.closest('.module-viewport');
      if (viewport) viewport.scrollTop += node.getBoundingClientRect().bottom - viewport.clientHeight * .35;
    }
  }, [active, mode]);
  return { ref: scene, 'data-scene': mode === 'finished' ? undefined : mode };
}

export function ModuleViewport({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const node = root.current!;
    const changed = () => {
      setActive(document.fullscreenElement === node);
      setError('');
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);

  async function toggle() {
    const node = root.current;
    if (!node) return;
    try {
      if (document.fullscreenElement === node) await document.exitFullscreen();
      else await node.requestFullscreen();
    } catch {
      setError('Vollbild konnte nicht gewechselt werden. Prüfe die Browserberechtigungen.');
    }
  }

  return <Fullscreen.Provider value={{ active, toggle }}>
    <div className="module-viewport" ref={root}>
      <div className="module-toolbar mb-2 flex flex-wrap items-center justify-end gap-2">
        {error && <span role="alert" className="bg-white p-1 text-xs text-red-700">{error}</span>}
        <FullscreenButton />
      </div>
      <div className="module-body">{children}</div>
    </div>
  </Fullscreen.Provider>;
}
