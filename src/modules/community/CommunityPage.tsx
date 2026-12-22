import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { DrillBlueprintV1 } from '../../core/scenarios/schema';
import { validateScenarioHeadless } from '../../core/scenarios/validator';
import { useAppStore } from '../../core/storage/appStore';
import { GameStage } from '../../core/ui/GameStage';
import { Dialog, Icon, PreviewRow } from '../../core/ui/HubElements';
import { PostRunSummaryModal } from '../../core/ui/PostRunSummaryModal';
import type { RunOutcome } from '../../core/ui/gameSession';
import { customScenariosModule } from '../custom-scenarios';
import { Play } from '../custom-scenarios/View';
import { BlueprintEditor, newBlueprint } from '../custom-scenarios/blueprintEditor';
import { communityFeed, type CommunityFeedProvider } from './feed';
import { ImportDialog } from './ImportDialog';
import { asCopy, downloadJson, forImport, scoring, tagsFor } from './library';
import { EditorArtwork, ScenarioArtwork } from './ScenarioArtwork';
import { readSharedScenario, shareLink } from './share';
import './community.css';

const Builder = lazy(async () => ({ default: (await import('../custom-scenarios/Builder')).Builder }));

type Drill = DrillBlueprintV1;
type Panel =
  | { kind: 'import'; error?: string }
  | { kind: 'reading' }
  | { kind: 'share'; link: string; drill: Drill }
  | { kind: 'delete' | 'offer'; drill: Drill }
  | { kind: 'editor'; model: BlueprintEditor }
  | { kind: 'play'; drill: Drill; shared?: boolean; outcome?: RunOutcome };

function row(drill: Drill) {
  return { title: drill.name, preview: <ScenarioArtwork drill={drill} />, tags: tagsFor(drill),
    description: drill.description.trim() || scoring[drill.rules.scoreOn] + ' · Eigener 3D-Drill' };
}

function Published({ provider, open }: { provider: CommunityFeedProvider; open: (drill: Drill) => void }) {
  const [drills, list] = useState<Drill[]>([]);
  const [error, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fail(false);
    list([]);
    void provider.listPublished(signal).then(items => {
      if (signal.aborted) return;
      const valid: Drill[] = [];
      for (const item of items) {
        const result = validateScenarioHeadless(item);
        if (result.ok) valid.push(result.value);
      }
      list(valid);
    }).catch(() => { if (!signal.aborted) fail(true); });
    return () => controller.abort();
  }, [provider]);
  return <section aria-labelledby="published-title">
    <h3 id="published-title" className="section-title">Community-Module (Veröffentlicht)</h3>
    {error ? <p role="alert" className="library-row">Der Community-Bereich ist gerade nicht erreichbar.</p>
      : !drills.length ? <div className="community-empty"><Icon name="group" size={22} />
        <p>Veröffentlichte Community-Module folgen mit dem Online-Hub. Bis dahin kannst du Drills oben über Share-Links oder JSON importieren.</p>
      </div> : <div className="mode-list">{drills.map(b =>
        <PreviewRow key={b.id} {...row(b)} start={() => open(b)} edit={() => open(b)} editLabel="Drill übernehmen" />)}</div>}
  </section>;
}

export function CommunityPage({ provider = communityFeed }: { provider?: CommunityFeedProvider }) {
  const own = useAppStore(s => s.scenarios);
  const playlists = useAppStore(s => s.playlists);
  const [panel, set] = useState<Panel>();
  const [message, notify] = useState('');
  const [sharing, preparing] = useState('');
  const status = useRef<HTMLParagraphElement>(null);

  function close() { set(undefined); }
  function edit(source: Drill) {
    notify('');
    set({ kind: 'editor', model: new BlueprintEditor(structuredClone(source)) });
  }
  function offer(source: Drill) {
    notify('');
    set({ kind: 'offer', drill: forImport(source, useAppStore.getState().scenarios) });
  }
  function play(drill: Drill, shared = false) {
    notify('');
    set({ kind: 'play', drill, shared });
  }
  function save(drill: Drill) {
    try {
      useAppStore.getState().saveScenario(drill);
      close();
      notify('„' + drill.name + '“ wurde unter Eigene Module gespeichert.');
    } catch {
      notify('Speichern fehlgeschlagen. Prüfe den freien Browserspeicher.');
    }
  }
  async function share(drill: Drill) {
    preparing(drill.id);
    notify('');
    try {
      const link = await shareLink(drill);
      try {
        await navigator.clipboard.writeText(link);
        notify('Share-Link für „' + drill.name + '“ kopiert.' + (link.length > 8000 ? ' Für lange Links ist JSON zuverlässiger.' : ''));
      } catch {
        set(current => current ?? { kind: 'share', link, drill });
      }
    } catch (e) { notify(e instanceof Error ? e.message : 'Der Link konnte nicht erstellt werden.'); }
    finally { preparing(''); }
  }

  useEffect(() => {
    const query = location.search;
    if (!new URLSearchParams(query).has('scenario')) return;
    let active = true;
    queueMicrotask(async () => {
      if (!active) return;
      set({ kind: 'reading' });
      const parsed = await readSharedScenario(query);
      if (!active) return;
      // Do not reopen an already handled import on the next visit to this tab.
      const here = new URL(location.href);
      here.searchParams.delete('scenario');
      try { history.replaceState(history.state, '', here); } catch { /* Embedded page without history access. */ }
      if (parsed.ok) offer(parsed.value);
      else set({ kind: 'import', error: parsed.errors.slice(0, 3).join(' · ') });
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (message && !panel) status.current?.scrollIntoView({ block: 'nearest' });
  }, [message, panel]);

  const affected = panel?.kind === 'delete' ? playlists.filter(p => p.steps.some(s =>
    s.moduleId === 'custom-scenarios' && s.subMode === panel.drill.id)).length : 0;

  return <section className="community-page">
    <header className="page-heading"><h2>Community</h2></header>
    <div className="editor-invite">
      <div className="invite-image"><EditorArtwork /></div>
      <div>
        <h3>3D-Drill-Editor</h3>
        <p>Baue deine Arena, setze Ziele und teste den Drill direkt im Spiel.</p>
        <div className="invite-actions">
          <button className="hub-btn primary" onClick={() => edit(newBlueprint())}><Icon name="add" />Editor öffnen</button>
          <button className="hub-btn" onClick={() => { notify(''); set({ kind: 'import' }); }}>
            <Icon name="upload" />JSON / Share-Link importieren
          </button>
        </div>
      </div>
    </div>

    <section aria-labelledby="own-title">
      <h3 id="own-title" className="section-title">Eigene Module</h3>
      {message && !panel && <p role="status" ref={status} className="community-status">{message}</p>}
      {!own.length ? <div className="community-empty">
        <Icon name="cube" size={22} /><p>Hier erscheinen deine lokal gespeicherten Drills.</p>
      </div> : <div className="mode-list">
        {own.map(b => <PreviewRow key={b.id} {...row(b)} start={() => play(b)}
          edit={() => edit(b)} editLabel="Bearbeiten" actions={<>
            <button type="button" className="icon-btn" title="Share-Link kopieren" aria-label={'Share-Link kopieren · ' + b.name}
              disabled={!!sharing} onClick={() => share(b)}><Icon name="link" /></button>
            <button type="button" className="icon-btn" title="Duplizieren" aria-label={'Duplizieren · ' + b.name}
              onClick={() => save(asCopy(b))}><Icon name="copy" /></button>
            <button type="button" className="icon-btn" title="Löschen" aria-label={'Löschen · ' + b.name}
              onClick={() => { notify(''); set({ kind: 'delete', drill: b }); }}><Icon name="trash" /></button>
          </>} />)}
      </div>}
    </section>
    <Published provider={provider} open={offer} />

    {panel?.kind === 'editor' && <Suspense fallback={<p role="status">Editor wird geladen …</p>}>
      <Builder model={panel.model} close={close} onSaved={b => {
        close();
        notify('„' + b.name + '“ wurde unter Eigene Module gespeichert.');
      }} />
    </Suspense>}
    {panel?.kind === 'reading' && <Dialog title="Drill prüfen" close={close} dismissible={false}>
      <p className="dialog-body" role="status">Prüfe die geteilte Arena …</p>
    </Dialog>}
    {panel?.kind === 'import' && <ImportDialog close={close} accept={offer} error={panel.error} />}
    {panel?.kind === 'share' && <Dialog title="Share-Link kopieren" className="import-dialog" close={close}>
      <div className="dialog-body">
        <p>Die Zwischenablage ist gesperrt. Markiere den Link und kopiere ihn mit Strg+C.</p>
        <textarea aria-label="Share-Link" readOnly rows={4} value={panel.link} onFocus={e => e.target.select()} />
      </div>
      <footer className="dialog-actions"><button className="hub-btn" onClick={() => downloadJson(panel.drill)}>JSON herunterladen</button>
        <button className="hub-btn primary" onClick={close}>Fertig</button></footer>
    </Dialog>}
    {panel?.kind === 'offer' && <Dialog title="Drill importieren" close={close}>
      <div className="dialog-body">
        <div className="offer-image"><ScenarioArtwork drill={panel.drill} /></div>
        <h3 className="section-title">{panel.drill.name}</h3>
        {panel.drill.description && <p>{panel.drill.description}</p>}
        <div className="mode-tags">{tagsFor(panel.drill).map(tag => <span key={tag}>{tag}</span>)}</div>
        <p className="subtle">Die Arena wurde mit Engine {panel.drill.engineVersion} geprüft. Du kannst direkt spielen oder eine lokale Kopie speichern.</p>
        {message && <p className="hub-error" role="alert">{message}</p>}
      </div>
      <footer className="dialog-actions">
        <button className="hub-btn quiet" onClick={() => edit(panel.drill)}>Bearbeiten</button>
        <button className="hub-btn" onClick={() => save(panel.drill)}>Unter Eigene Module speichern</button>
        <button className="hub-btn primary" onClick={() => play(panel.drill, true)}><Icon name="play" />Direkt spielen</button>
      </footer>
    </Dialog>}
    {panel?.kind === 'delete' && <Dialog title="Drill löschen?" close={close}>
      <div className="dialog-body">
        <p>„{panel.drill.name}“ wird von diesem Gerät entfernt. Bisherige Trainingsergebnisse bleiben erhalten.</p>
        {affected > 0 && <p className="hub-error">{affected === 1 ? 'Eine Playlist verwendet' : affected + ' Playlists verwenden'} diesen Drill. Ersetze anschließend die betroffenen Schritte.</p>}
      </div>
      <footer className="dialog-actions">
        <button className="hub-btn" onClick={close}>Abbrechen</button>
        <button className="hub-btn danger" onClick={() => {
          useAppStore.getState().deleteScenario(panel.drill.id);
          close();
          notify('„' + panel.drill.name + '“ wurde gelöscht.');
        }}>Endgültig löschen</button>
      </footer>
    </Dialog>}
    {panel?.kind === 'play' && (panel.outcome
      ? <PostRunSummaryModal moduleId={customScenariosModule.id} title={panel.drill.name} outcome={panel.outcome}
        back={panel.shared ? () => offer(panel.drill) : close} backLabel={panel.shared ? 'Zurück zum Import' : 'Zurück zu meinen Modulen'}
        retry={() => play(panel.drill, panel.shared)} />
      : <GameStage module={customScenariosModule} mode={{ id: panel.drill.id, title: panel.drill.name, description: panel.drill.description }}
        onExit={panel.shared ? () => offer(panel.drill) : close} onFinish={outcome => set({ ...panel, outcome })}>
        <Play blueprint={panel.drill} />
      </GameStage>)}
  </section>;
}
