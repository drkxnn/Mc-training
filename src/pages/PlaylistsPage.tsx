import { useState } from 'react';
import { getAllModules, getModuleById } from '../core/registry/moduleRegistry';
import { estimate, step, validStep, type PlaylistStep, type PlaylistRun, type WarmupPlaylist } from '../core/playlists/model';
import { useProgress } from '../core/playlists/runtime';
import { useAppStore } from '../core/storage/appStore';
import { transitionDraft } from '../core/storage/replayDraft';
import { ReplaySave } from '../ui/ReplaySave';
import { GameStage } from '../core/ui/GameStage';
import type { KnownModuleId } from '../core/types';
import { previewsFor } from '../core/ui/modeCatalog';
import { Icon } from '../core/ui/HubElements';

const button = 'hub-btn small';
const field = 'border border-neutral-400 p-1';
const targets: Partial<Record<KnownModuleId, string>> = {
  'bed-break': 'Betten',
  'block-extensions': 'Saves',
  'parkour-trainer': 'Zieleinläufe',
  'kb-reducing': 'Erfolge',
  'bridge-rhythm': 'Blöcke', 'quickbuy-drill': 'Items', 'pearl-trainer': 'Landungen',
  'clutch-trainer': 'Rettungen', 'fireball-jump': 'Landungen', 'bridge-fight': 'Siege',
  'projectile-aim': 'Treffer / Kills / Deflects', 'custom-scenarios': 'Erfolge',
};

function Progress({ item }: { item: PlaylistStep }) {
  const progress = useProgress();
  const { seconds, hits } = item === progress.step ? progress : { seconds: 0, hits: 0 };
  if (item.goalType === 'manual') return <span>Manuell · {seconds} s</span>;
  return <span>{item.goalType === 'durationSec' ? seconds : hits} / {item.goalValue}
    {' '}{item.goalType === 'durationSec' ? 's' : targets[item.moduleId] ?? 'Treffer'}</span>;
}

function Run({ run }: { run: PlaylistRun }) {
  const { stopPlaylist, skipStep, nextStep } = useAppStore.getState();
  const { playlist, index, results } = run;
  const item = playlist.steps[index];
  const mod = item && getModuleById(item.moduleId);
  const completed = results.filter(r => r !== null);
  const replay = transitionDraft(run);
  if (run.phase === 'active' && mod) return <GameStage playlist key={item.id} module={mod}
    mode={{ id: item.subMode, title: item.label, description: '' }}
    progress={<>{index + 1}/{playlist.steps.length} · <Progress item={item} /></>}
    onFinish={() => { if (useAppStore.getState().playlistRun?.phase === 'active') skipStep(); }}
    onExit={skipStep} />;

  const last = results[index - 1];
  return <section className="library-page space-y-4 text-sm">
    <header className="page-heading"><h2>{playlist.name}</h2></header>
    {run.phase === 'finished' ? <article className="library-row space-y-3">
      <h3>Gesamtauswertung</h3>
      <p>{completed.length} / {playlist.steps.length} abgeschlossen · {Math.round(completed.reduce((a, r) => a + r.durationMs, 0) / 1000)} s Trainingszeit</p>
      <ol>{playlist.steps.map((s, i) => {
        const r = results[i];
        return <li key={s.id} className="border-b border-neutral-300 py-2">{i + 1}. {s.label} · {r
          ? Math.round(r.durationMs / 1000) + ' s · ' + r.score + ' Pkt. · ' + r.metrics.accuracyPercent.toLocaleString('de-DE') + ' %'
          : 'Übersprungen'}</li>;
      })}</ol>
      <button className={button} onClick={stopPlaylist}>Zurück zu Playlists</button>
    </article> : <article className="library-row space-y-3">
      <p>{playlist.steps[index-1]?.label} · {last ? last.score + ' Pkt. · ' +
        last.metrics.accuracyPercent.toLocaleString('de-DE') + ' %' : 'Übersprungen'}</p>
      <h3>Schritt {index + 1}/{playlist.steps.length} · {item.label}</h3>
      <p>{getModuleById(item.moduleId)?.name} · <Progress item={item} /></p>
      <div className="flex gap-2">
        <button className="hub-btn small primary" onClick={nextStep}><Icon name="play" size={15} />Starten</button>
        <button className={button} onClick={stopPlaylist}>Playlist beenden</button>
      </div>
    </article>}
    {replay && <ReplaySave {...replay} />}
  </section>;
}

export function PlaylistsPage() {
  const run = useAppStore(s => s.playlistRun);
  const playlists = useAppStore(s => s.playlists);
  const scenarios = useAppStore(s => s.scenarios);
  const { savePlaylist, deletePlaylist, startPlaylist } = useAppStore.getState();
  const [draft, set] = useState<WarmupPlaylist>();
  if (run) return <Run run={run} />;
  const options = (id: KnownModuleId) => id === 'custom-scenarios'
    ? scenarios.map(s => ({ value: s.id, label: s.name })) : previewsFor(id).map(mode => ({ value: mode.id, label: mode.title }));
  function available(s: PlaylistStep) {
    return validStep(s) && options(s.moduleId).some(o => o.value === s.subMode);
  }
  if (!draft) return <section className="library-page space-y-3 text-sm">
    <header className="page-heading">
      <h2>Playlists</h2>
      <button className="hub-btn" onClick={() => set({ id: crypto.randomUUID(), name: 'Neue Playlist', description: '', steps: [] })}>
        <Icon name="add" />Neue Playlist
      </button>
    </header>
    {!playlists.length && <p className="library-row subtle">Erstelle eine Playlist, um mehrere Übungen als Warmup zu verbinden.</p>}
    {playlists.map(p => <article key={p.id} className="library-row space-y-2">
      <h3 className="font-semibold">{p.name}</h3>
      <p>{p.description}</p><p>{p.steps.length} Schritte · {estimate(p.steps)}</p>
      {!p.steps.every(available) && <p>Ein Szenario fehlt. Bitte ersetze den Schritt.</p>}
      <div className="flex flex-wrap gap-2">
        <button disabled={!p.steps.every(available)} className="hub-btn small primary" onClick={() => { useProgress.setState({ step: undefined }); startPlaylist(p); }}>Starten</button>
        <button className={button} onClick={() => set(p)}>Bearbeiten</button>
        <button className={button} onClick={() => savePlaylist({ ...p, id: crypto.randomUUID(), name: p.name + ' Kopie',
          steps: p.steps.map(s => ({ ...s, id: crypto.randomUUID() })) })}>Duplizieren</button>
        <button className={button} onClick={() => { if (confirm(p.name + ' löschen?')) deletePlaylist(p.id); }}>Löschen</button>
      </div>
    </article>)}
  </section>;
  const { steps } = draft;
  const change = (i: number, patch: Partial<PlaylistStep>) =>
    set({ ...draft, steps: steps.map((s, j) => i === j ? { ...s, ...patch } : s) });
  const move = (i: number, j: number) => {
    const next = steps.slice();
    next.splice(j, 0, ...next.splice(i, 1));
    set({ ...draft, steps: next });
  };
  return <section className="library-page space-y-3 text-sm">
    <header className="page-heading"><h2>Playlist bearbeiten</h2></header>
    <label className="block">Name <input className={field} value={draft.name} onChange={e => set({ ...draft, name: e.target.value })} /></label>
    <label className="block">Beschreibung <input className={field + ' w-1/2'} value={draft.description} onChange={e => set({ ...draft, description: e.target.value })} /></label>
    {steps.map((s, i) => <fieldset key={s.id} className="flex flex-wrap items-center gap-2 border border-neutral-300 p-3">
      <legend>Schritt {i+1}</legend>
      <label>Titel <input className={field} value={s.label} onChange={e => change(i, { label: e.target.value })} /></label>
      <label>Modul <select className={field} value={s.moduleId} onChange={e => {
        const moduleId = e.target.value as KnownModuleId;
        change(i, { moduleId, label: getModuleById(moduleId)!.name, subMode: options(moduleId)[0].value });
      }}>{getAllModules().map(m => <option key={m.id} disabled={m.id === 'custom-scenarios' && !scenarios.length} value={m.id}>{m.name}</option>)}</select></label>
      <label>Modus <select className={field} value={s.subMode} onChange={e => change(i, { subMode: e.target.value })}>
        {!options(s.moduleId).some(o => o.value === s.subMode) && <option value={s.subMode} disabled>Szenario fehlt</option>}
        {options(s.moduleId).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select></label>
      <label>Ziel <select className={field} value={s.goalType} onChange={e => change(i, { goalType: e.target.value as PlaylistStep['goalType'],
        goalValue: e.target.value === 'manual' ? 0 : e.target.value === 'durationSec' ? 120 : 15 })}>
        <option value="durationSec">Sekunden</option><option value="targetCount">{targets[s.moduleId] ?? 'Treffer'}</option><option value="manual">Manuell</option>
      </select></label>
      {s.goalType !== 'manual' && <input aria-label="Zielwert" className={field + ' w-20'} type="number" min={1}
        max={s.goalType === 'durationSec' ? 3600 : 10000} value={s.goalValue || ''} onChange={e => change(i, { goalValue: Number(e.target.value) })} />}
      <button className={button} disabled={!i} onClick={() => move(i, i-1)}>Hoch</button>
      <button className={button} disabled={i === steps.length-1} onClick={() => move(i, i+1)}>Runter</button>
      <button className={button} onClick={() => set({ ...draft, steps: steps.filter(t => t !== s) })}>Entfernen</button>
    </fieldset>)}
    <p>Gesamtdauer · {estimate(steps)}</p>
    <div className="flex flex-wrap gap-2">
      <button className={button} onClick={() => set({ ...draft, steps: [...steps, step('hotkey-drill', 'Hotkeys', 'single')] })}>Schritt hinzufügen</button>
      <button className={button} disabled={!draft.name.trim() || !steps.length || !steps.every(available)} onClick={() => { savePlaylist(draft); set(undefined); }}>Speichern</button>
      <button className={button} onClick={() => set(undefined)}>Abbrechen</button>
    </div>
  </section>;
}
