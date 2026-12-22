import { fuseTime, TntTimer } from '../TntTimer';
import type { SmartBotSkill } from '../../core/physics/mc189';
import { SmartBotSkillSelect } from '../SmartBotSkillSelect';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { TrainingController } from '../../core/render/trainingController';
import { examples, promptText } from '../../core/scenarios/examples';
import type { DrillBlueprintV1 } from '../../core/scenarios/schema';
import { Builder } from './Builder';
import { BlueprintEditor, newBlueprint } from './blueprintEditor';
import { MAX_JSON_LENGTH, parseScenario, validateScenarioHeadless } from '../../core/scenarios/validator';
import { useAppStore } from '../../core/storage/appStore';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { ScenarioRunner } from './engine';
import { currentStep } from '../../core/playlists/runtime';

const button = 'border border-neutral-400 px-2.5 py-1 hover:bg-neutral-100 disabled:opacity-50';
const json = (b: DrillBlueprintV1) => JSON.stringify(b, null, 2);

function Play({ blueprint, back, testing }: { testing?: boolean; blueprint: DrillBlueprintV1; back?: () => void }) {
  const [skill, setSkill] = useState<SmartBotSkill>('advanced');
  const [smartBotAi, setSmart] = useState(true);
  const controller = useMemo(() => new TrainingController(read => new ScenarioRunner(blueprint, read, smartBotAi, skill),
    { showProjectileTrails: true }), [blueprint, smartBotAi, skill]);
  const canvas = useTraining(controller);
  useEffect(() => {
    if (!testing) return;
    let mounted = true;
    queueMicrotask(() => { if (mounted) controller.start(); });
    return () => { mounted = false; };
  }, [testing, controller]);
  const { run } = controller;
  const { rules } = blueprint;
  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">{blueprint.name}</h2>
    <p>{blueprint.description}</p>
    <label><input type="checkbox" checked={smartBotAi} disabled={controller.active}
      onChange={e => setSmart(e.target.checked)} /> Smart-Bot-KI für Nahkämpfer ohne eigene KI-Einstellung</label>
    {smartBotAi && <SmartBotSkillSelect value={skill} disabled={controller.active} onChange={setSkill} />}
    <TrainingViewport controller={controller} canvas={canvas}>
      {rules.scoreOn} · {run.wins} Treffer {rules.mode === 'target_count' && ' / ' + rules.targetCount}
      {' · '}{(run.elapsedTicks / 20).toFixed(1)} s {rules.mode === 'timed' ? ' / ' + rules.durationSec + ' s' : rules.mode === 'endless' && ' · Unendlich'}
      {!run.timing && <div>{rules.timerStart === 'first_block_placed' ? 'Setze den ersten Block' : 'Verlasse das Startfeld'}</div>}
      {blueprint.loadout.items.includes('tnt') && <div>TNT · {fuseTime(run.sim.tntProfile.fuseTicks)}{' '}
        <TntTimer charges={run.sim.primedTnt} /></div>}
      {run.sim.player.isDrawingBow && run.sim.player.bowChargeTicks + ' Ticks · '}{run.feedback}
    </TrainingViewport>
    {controller.phase === 'finished' && <div className="border border-neutral-300 p-3">
      <strong>Ergebnis</strong> · {run.wins} Treffer · {run.losses} Fehler · {run.rate.toFixed(1)} % · Beste Serie {run.bestStreak}
      {controller.saved && ' · Gespeichert'}
    </div>}
    {back && <button className={button} onClick={back}>{testing ? 'Zurück zum Builder' : 'Zurück zur Auswahl'}</button>}
  </section>;
}


const tabs = ['Meine Szenarien', '3D-Builder', 'KI-Prompt & JSON'] as const;
type Tab = typeof tabs[number];

export function View() {
  const scenarios = useAppStore(s => s.scenarios);
  const [tab, setTab] = useState<Tab>(tabs[0]);
  const [model, setModel] = useState(() => new BlueprintEditor(newBlueprint()));
  useSyncExternalStore(model.subscribe, model.snapshot);
  const [text, edit] = useState<string>();
  const [message, report] = useState('');
  const [fallback, show] = useState('');
  const [active, play] = useState<DrillBlueprintV1>();
  const step = currentStep('custom-scenarios');
  const scenario = useMemo(() => {
    const saved = scenarios.find(s => s.id === step?.subMode);
    return saved && { ...saved, rules: { ...saved.rules, mode: 'endless' as const } };
  }, [scenarios, step]);
  const check = useMemo(() => text === undefined ? undefined : parseScenario(text), [text]);
  if (step) return scenario ? <Play blueprint={scenario} /> : <p>Szenario fehlt.</p>;
  if (active) return <Play blueprint={active} testing={tab === tabs[1]} back={() => play(undefined)} />;
  const b = tab === tabs[2] ? check?.ok ? check.value : undefined : model.draft;
  function open(value: DrillBlueprintV1, target: Tab) {
    setModel(new BlueprintEditor(value));
    edit(target === tabs[2] ? json(value) : undefined);
    setTab(target);
    report('');
  }
  function navigate(target: Tab) {
    report('');
    if (target === tabs[1] && text !== undefined && text !== json(model.draft)) {
      if (!check?.ok) {
        setTab(tabs[2]);
        report('Bitte die JSON-Fehler beheben oder zum letzten Entwurf zurückkehren.');
        return;
      }
      model.replace(check.value);
      model.camera = undefined;
      model.corner = undefined;
    }
    if (target === tabs[1]) edit(undefined);
    if (target === tabs[2] && text === undefined) edit(json(model.draft));
    setTab(target);
  }
  function test(value: DrillBlueprintV1) {
    const r = validateScenarioHeadless(value);
    if (r.ok) { report(''); play(r.value); }
    else report(r.errors.join(' · '));
  }
  function save(value: DrillBlueprintV1) {
    try {
      useAppStore.getState().saveScenario(value);
      if (tab === tabs[2]) edit(json(value));
      report('Lokal gespeichert · In Warmup-Playlists verfügbar');
    } catch (e) { report('Speichern fehlgeschlagen – ' + String(e)); }
  }
  return <section className="space-y-3 text-sm">
    <h2 className="text-lg font-semibold">[11] Custom-Szenarien</h2>
    <nav aria-label="Szenarien" className="flex flex-wrap border-b border-neutral-400">
      {tabs.map(t => <button key={t} aria-current={tab === t ? 'page' : undefined}
        className="border-b-2 border-transparent px-3 py-2 hover:bg-neutral-100 aria-[current=page]:border-slate-800 aria-[current=page]:bg-slate-100 aria-[current=page]:font-semibold"
        onClick={() => navigate(t)}>{t}</button>)}
    </nav>
    {message && <p role="status" className="border-l-4 border-slate-500 bg-slate-50 p-2">{message}</p>}
    {tab === tabs[0] && <>
      <button className={button} onClick={() => open(newBlueprint(), tabs[1])}>Neues Szenario</button>
      {[scenarios, examples].map((list, i) => <section key={i} className="space-y-2">
        <h3 className="font-semibold">{i ? 'Beispiele' : 'Gespeichert'}</h3>
        {!list.length && <p>Noch keine gespeicherten Drills.</p>}
        {list.map(s => <article key={s.id} className="flex flex-wrap items-center gap-2 border-b border-neutral-300 py-2">
          <div className="mr-auto"><strong>{s.name}</strong><p className="text-xs">{s.description}</p></div>
          <button className={button} onClick={() => test(s)}>Spielen</button>
          <button className={button} onClick={() => open(s, tabs[1])}>Im 3D-Builder bearbeiten</button>
          <button className={button} onClick={() => open(s, tabs[2])}>Im JSON-Tab öffnen</button>
          {!i && <button className={button} onClick={() => {
            if (confirm(s.name + ' löschen?')) useAppStore.getState().deleteScenario(s.id);
          }}>Löschen</button>}
        </article>)}
      </section>)}
    </>}
    {tab === tabs[2] && <>
      <div className="flex flex-wrap items-center gap-2">
        <button className={button} onClick={async () => {
          try { await navigator.clipboard.writeText(promptText()); report('Prompt kopiert'); }
          catch { show(promptText()); report('Bitte den markierten Prompt kopieren.'); }
        }}>KI-Prompt kopieren</button>
        <label>JSON-Datei <input type="file" accept=".json,application/json" onChange={async e => {
          const file = e.target.files?.[0];
          if (!file) return;
          if (file.size > MAX_JSON_LENGTH * 4) return report('Datei zu groß');
          try { edit(await file.text()); report(''); } catch { report('Datei nicht lesbar'); }
        }} /></label>
      </div>
      {fallback && <textarea readOnly value={fallback} onFocus={e => e.target.select()} className="w-full border" />}
      <textarea aria-label="JSON einfügen" spellCheck={false} rows={16} className="block w-full border border-neutral-400 p-2 font-mono text-xs"
        value={text ?? ''} onChange={e => { edit(e.target.value); report(''); }} />
      <div aria-live="polite">{check?.ok ? 'Struktur und 40 Physik-Ticks geprüft' : <>
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap">{check?.errors.join('\n')}</pre>
        <button className={button} onClick={() => { edit(undefined); setTab(tabs[1]); report(''); }}>JSON verwerfen und zum Entwurf</button>
      </>}</div>
    </>}
    {tab !== tabs[0] && b && <div className="flex flex-wrap items-center gap-2">
      <button className={button} onClick={() => test(b)}>{tab === tabs[1] ? 'Sofort testen' : 'Spielen'}</button>
      <button className={button} onClick={() => save(b)}>{scenarios.some(s => s.id === b.id) ? 'Überschreiben' : 'Speichern'}</button>
      <button className={button} onClick={() => navigate(tab === tabs[1] ? tabs[2] : tabs[1])}>
        {tab === tabs[1] ? 'Im JSON-Tab öffnen' : 'Im 3D-Builder bearbeiten'}</button>
      {tab === tabs[2] && <>
        <button className={button} onClick={() => save({ ...b, id: crypto.randomUUID(), name: b.name.slice(0, 92) + ' Kopie' })}>Duplizieren</button>
        <a className={button} download={b.id + '.json'} href={'data:application/json;charset=utf-8,' + encodeURIComponent(json(b))}>Exportieren</a>
      </>}
    </div>}
    {tab === tabs[1] && <Builder model={model}/>}
  </section>;
}
