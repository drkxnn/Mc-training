import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../../core/storage/appStore';
import type { ModuleViewProps } from '../../core/types';
import { TemplateEngine, type TemplateEngineSnapshot } from './engine';

export function TemplateModuleView({ module }: ModuleViewProps) {
  const engineRef = useRef<TemplateEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new TemplateEngine(module.id);
  }

  const [snapshot, setSnapshot] = useState<TemplateEngineSnapshot>(() =>
    engineRef.current!.getSnapshot(),
  );

  useEffect(() => {
    const engine = engineRef.current!;
    const unsubscribe = engine.subscribe(setSnapshot);
    return () => {
      unsubscribe();
      engine.dispose();
    };
  }, []);

  const handleStart = () => {
    engineRef.current?.start();
  };

  const handleStop = () => {
    const result = engineRef.current?.stop();
    if (result && result.metrics.totalAttempts > 0) {
      useAppStore.getState().recordSession(result);
    }
  };

  return (
    <section className="space-y-4">
      <header className="border-b border-neutral-300 pb-3">
        <h2 className="text-lg font-semibold">{module.name}</h2>
        <p className="text-sm text-neutral-600">{module.shortDescription}</p>
      </header>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleStart}
          disabled={snapshot.running}
          className="border border-neutral-400 px-3 py-1.5 text-sm disabled:opacity-50"
        >
          Start
        </button>
        <button
          type="button"
          onClick={handleStop}
          disabled={!snapshot.running}
          className="border border-neutral-400 px-3 py-1.5 text-sm disabled:opacity-50"
        >
          Stopp &amp; Speichern
        </button>
      </div>

      <table className="w-full max-w-md border-collapse border border-neutral-300 text-sm">
        <tbody>
          <tr className="border-b border-neutral-300">
            <th className="bg-neutral-100 px-3 py-1.5 text-left font-medium">Status</th>
            <td className="px-3 py-1.5">{snapshot.running ? 'Aktiv' : 'Bereit'}</td>
          </tr>
          <tr className="border-b border-neutral-300">
            <th className="bg-neutral-100 px-3 py-1.5 text-left font-medium">Treffer / Fehler</th>
            <td className="px-3 py-1.5">
              {snapshot.hits} / {snapshot.misses}
            </td>
          </tr>
          <tr className="border-b border-neutral-300">
            <th className="bg-neutral-100 px-3 py-1.5 text-left font-medium">Streak (Best)</th>
            <td className="px-3 py-1.5">
              {snapshot.streak} ({snapshot.bestStreak})
            </td>
          </tr>
          <tr>
            <th className="bg-neutral-100 px-3 py-1.5 text-left font-medium">Letzter Input</th>
            <td className="px-3 py-1.5 font-mono">{snapshot.lastInputLabel ?? '–'}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}
