import { useMemo, useState } from 'react';
import { TrainingController } from '../../core/render/trainingController';
import { examples, promptText } from '../../core/scenarios/examples';
import type { DrillBlueprintV1 } from '../../core/scenarios/schema';
import { parseScenario } from '../../core/scenarios/validator';
import { useAppStore } from '../../core/storage/appStore';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { ScenarioRunner } from './engine';
import { currentStep } from '../../core/playlists/runtime';

const button = 'border border-neutral-400 px-2.5 py-1 hover:bg-neutral-100 disabled:opacity-50';
const json = (b: DrillBlueprintV1) => JSON.stringify(b, null, 2);

function Play({ blueprint, back }: { blueprint: DrillBlueprintV1; back?: () => void }) {
  const [smartBotAi, setSmart] = useState(false);
  const controller = useMemo(() => new TrainingController(read => new ScenarioRunner(blueprint, read, smartBotAi),
    { showProjectileTrails: true }), [blueprint, smartBotAi]);
  const canvas = useTraining(controller);
  const { run } = controller;
  const { rules } = blueprint;
  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">{blueprint.name}</h2>
    <p>{blueprint.description}</p>
    <label><input type="checkbox" checked={smartBotAi} disabled={controller.active}
      onChange={e => setSmart(e.target.checked)} /> Smart-Bot-KI für Nahkämpfer</label>
    <TrainingViewport controller={controller} canvas={canvas}>
      {rules.scoreOn} · {run.wins} Treffer {rules.mode === 'target_count' && ' / ' + rules.targetCount}
      {' · '}{(run.ticks / 20).toFixed(1)} s {rules.mode === 'timed' ? ' / ' + rules.durationSec + ' s' : rules.mode === 'endless' && ' · Unendlich'}
      <div>{blueprint.loadout.items.map((item, i) => <span key={item} className={run.slot === i + 1 ? 'font-bold' : ''}>{i+1} {item}　</span>)}</div>
      {run.sim.player.isDrawingBow && run.sim.player.bowChargeTicks + ' Ticks · '}{run.feedback}
    </TrainingViewport>
    {controller.phase === 'finished' && <div className="border border-neutral-300 p-3">
      <strong>Ergebnis</strong> · {run.wins} Treffer · {run.losses} Fehler · {run.rate.toFixed(1)} % · Beste Serie {run.bestStreak}
      {controller.saved && ' · Gespeichert'}
    </div>}
    {back && !controller.active && <button className={button} onClick={back}>Zurück zur Auswahl</button>}
  </section>;
}

export function View() {
  const scenarios = useAppStore(s => s.scenarios);
  const [text, edit] = useState(json(examples[0]));
  const [message, report] = useState('');
  const [fallback, show] = useState('');
  const [active, play] = useState<DrillBlueprintV1>();
  const check = useMemo(() => parseScenario(text), [text]);
  const step = currentStep('custom-scenarios');
  const scenario = useMemo(() => {
    const saved = scenarios.find(s => s.id === step?.subMode);
    return saved && { ...saved, rules: { ...saved.rules, mode: 'endless' as const } };
  }, [scenarios, step]);
  if (step) return scenario ? <Play blueprint={scenario} /> : <p>Szenario fehlt.</p>;
  const b = check.ok ? check.value : null;
  if (active) return <Play blueprint={active} back={() => play(undefined)} />;
  function save(value: DrillBlueprintV1) {
    try {
      useAppStore.getState().saveScenario(value);
      edit(json(value));
      report('Lokal gespeichert');
    } catch (e) { report('Speichern fehlgeschlagen – ' + String(e)); }
  }
  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">[11] Custom-Szenarien</h2>
    <button className={button} onClick={async () => {
      try { await navigator.clipboard.writeText(promptText()); report('Prompt kopiert'); }
      catch { show(promptText()); report('Bitte den markierten Prompt kopieren.'); }
    }}>KI-Prompt kopieren</button>
    {fallback && <textarea readOnly value={fallback} onFocus={e => e.target.select()} className="w-full border" />}
    {[examples, scenarios].map((list, i) => <div key={i} className="space-y-1">
      <h3 className="font-semibold">{i ? 'Gespeichert' : 'Beispiele'}</h3>
      {list.map(s => <div key={s.id} className="flex items-center gap-2">
        <button className={button} onClick={() => { const r = parseScenario(json(s)); if (r.ok) play(r.value); else report(r.errors.join(' ')); }}>Spielen</button>
        <button className={button} onClick={() => { edit(json(s)); report(''); }}>Bearbeiten</button>
        {i === 1 && <button className={button} onClick={() => {
          if (confirm(s.name + ' löschen?')) useAppStore.getState().deleteScenario(s.id);
        }}>Löschen</button>}
        {s.name}
      </div>)}
    </div>)}
    <label>JSON-Datei <input type="file" accept=".json,application/json" onChange={async e => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 400000) return report('Datei zu groß');
      try { edit(await file.text()); report(''); } catch { report('Datei nicht lesbar'); }
    }} /></label>
    <textarea aria-label="JSON einfügen" spellCheck={false} rows={12} className="block w-full border border-neutral-400 p-2 font-mono text-xs"
      value={text} onChange={e => { edit(e.target.value); report(''); }} />
    <div aria-live="polite">{b ? 'Struktur und 40 Physik-Ticks geprüft' : <pre className="whitespace-pre-wrap">{check.errors.join('\n')}</pre>}</div>
    {b && <div className="flex flex-wrap gap-2">
      <button className={button} onClick={() => play(b)}>Spielen</button>
      <button className={button} onClick={() => save(b)}>{scenarios.some(s => s.id === b.id) ? 'Überschreiben' : 'Speichern'}</button>
      <button className={button} onClick={() => save({ ...b, id: crypto.randomUUID(), name: b.name.slice(0, 92) + ' Kopie' })}>Duplizieren</button>
      <a className={button} download={b.id + '.json'} href={'data:application/json;charset=utf-8,' + encodeURIComponent(json(b))}>Exportieren</a>
    </div>}
    <p role="status">{message}</p>
  </section>;
}
