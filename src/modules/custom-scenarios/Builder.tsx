import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { DrillBlueprintV1 } from '../../core/scenarios/schema';
import { MAX_JSON_LENGTH, parseScenario, validateScenarioHeadless } from '../../core/scenarios/validator';
import { useAppStore } from '../../core/storage/appStore';
import { GameStage } from '../../core/ui/GameStage';
import { Dialog, Icon } from '../../core/ui/HubElements';
import { downloadJson } from '../community/library';
import { customScenariosModule } from './index';
import { Play } from './View';
import { tools, type BlueprintEditor, type Tool } from './blueprintEditor';
import { BuilderPanel, type PanelTab } from './BuilderPanel';
import { bindEditor } from './editorScene';
import { palette } from './palette';
import './editor.css';

interface Props {
  model: BlueprintEditor;
  close: () => void;
  onSaved: (drill: DrillBlueprintV1) => void;
}

const blockTools: Tool[] = ['block', 'erase', 'line', 'fill'];
const markerTools: Tool[] = ['player', 'bot', 'goal', 'grid', 'move'];
const hints: Record<Tool, string> = {
  block: 'Auf eine Fläche oder das Raster klicken',
  erase: 'Markierten Block anklicken',
  line: 'Startpunkt der Linie wählen',
  fill: 'Erste Ecke der Box wählen',
  player: 'Standfläche wählen · Q / E zum Drehen',
  bot: 'Standfläche für den Bot wählen',
  goal: 'Erste Ecke der grünen Zielzone wählen',
  grid: 'Erste Ecke des Bereichs für Zielboxen wählen',
  move: 'Spieler, Bot oder Zone anklicken',
};

function help(model: BlueprintEditor) {
  if (model.corner) return 'Endpunkt wählen · Esc zum Abbrechen';
  if (model.moving !== undefined) {
    const actor = model.moving === 'player' || typeof model.moving === 'number';
    return (actor ? 'Neue Standfläche wählen · Q / E zum Drehen' : 'Neue Ecke wählen') + ' · Esc zum Abbrechen';
  }
  return hints[model.tool];
}

function SourceDialog({ model, close }: Pick<Props, 'model' | 'close'>) {
  const [json, edit] = useState(() => JSON.stringify(model.draft, null, 2));
  const [message, warn] = useState('');
  function read(download: boolean) {
    const checked = parseScenario(json);
    if (!checked.ok) return warn(checked.errors.slice(0, 4).join(' · '));
    // The local entry stays attached to its original ID, even after pasting JSON.
    const next = { ...checked.value, id: model.draft.id };
    if (download) { warn(''); return downloadJson(next); }
    model.choose(model.tool);
    model.camera = undefined;
    model.planeY = Math.floor(next.world.playerSpawn.y) - 1;
    model.replace(next);
    close();
  }
  return <Dialog title="Drill als JSON" className="import-dialog" close={close}>
    <div className="dialog-body">
      <p className="subtle">Die lokale ID bleibt beim Bearbeiten erhalten. Für einen neuen Drill kannst du die Datei in Community importieren.</p>
      <textarea aria-label="Drill-JSON" value={json} onChange={e => edit(e.target.value)}
        rows={14} spellCheck={false} maxLength={MAX_JSON_LENGTH} />
      {message && <p role="alert" className="hub-error">{message}</p>}
    </div>
    <footer className="dialog-actions">
      <button className="hub-btn" onClick={() => read(true)}><Icon name="save" />Herunterladen</button>
      <button className="hub-btn primary" onClick={() => read(false)}>Übernehmen</button>
    </footer>
  </Dialog>;
}

export function Builder({ model, close, onSaved }: Props) {
  useSyncExternalStore(model.subscribe, model.snapshot);
  const scene = useRef<HTMLCanvasElement>(null);
  const initial = useRef(model.draft);
  const [status, setStatus] = useState('');
  const [failed, setFailed] = useState(false);
  const [open, toggle] = useState(() => window.innerWidth > 840);
  const [tab, choose] = useState<PanelTab>('Blöcke');
  const [dialog, show] = useState<'json' | 'leave' | 'errors'>();
  const [errors, setErrors] = useState<string[]>([]);
  const [live, test] = useState<DrillBlueprintV1>();
  const suspended = !!live || !!dialog;
  const { draft, cameraMode, tool, material, notice } = model;
  const focus = () => scene.current?.focus({ preventScroll: true });

  useLayoutEffect(() => {
    const root = document.getElementById('root');
    const wasInert = root?.inert ?? false;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (root) root.inert = true;
    return () => {
      if (root) root.inert = wasInert;
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  // Keep the canvas, selection, panel scroll position and history mounted while
  // a separate training session runs against a snapshot of this draft.
  useLayoutEffect(() => {
    model.suspended = suspended;
    model.refresh(model.notice);
    if (!suspended) focus();
  }, [model, suspended]);

  useEffect(() => {
    const canvas = scene.current!;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    queueMicrotask(() => {
      if (disposed) return;
      try { cleanup = bindEditor(canvas, model, setStatus); }
      catch { setFailed(true); }
    });
    return () => { disposed = true; cleanup?.(); };
  }, [model]);

  function check(preview: boolean) {
    const result = validateScenarioHeadless(draft);
    if (!result.ok) {
      setErrors(result.errors.slice(0, 6));
      return show('errors');
    }
    if (preview) return test(structuredClone(result.value));
    try {
      useAppStore.getState().saveScenario(result.value);
      onSaved(result.value);
    } catch {
      setErrors(['Der Drill konnte nicht gespeichert werden. Prüfe den freien Browserspeicher.']);
      show('errors');
    }
  }
  function stop() { test(undefined); }
  function dismiss() { show(undefined); }
  function selectTool(next: Tool) {
    model.choose(next);
    choose(blockTools.includes(next) ? 'Blöcke' : 'Marker');
    focus();
  }
  function selectCamera(next: 'orbit' | 'fly') {
    model.cameraMode = next;
    model.refresh(model.notice);
    focus();
  }
  return createPortal(<>
    <div className="drill-editor" role="dialog" aria-modal="true" aria-label="3D-Drill-Editor" inert={!!live}>
      <header className="editor-header">
        <button className="icon-btn" aria-label="Editor schließen" title="Editor schließen"
          onClick={() => initial.current === draft ? close() : show('leave')}><Icon name="back" /></button>
        <input aria-label="Name des Drills" maxLength={100} value={draft.name} placeholder="Name des Drills"
          onBlur={model.endTextEdit} onChange={e => model.change({ name: e.target.value }, 'name')} />
        <span className="editor-engine">Engine {draft.engineVersion}</span>
        <div className="editor-history">
          <button className="icon-btn" aria-label="Rückgängig" title="Rückgängig (Strg+Z)"
            disabled={!model.canUndo} onClick={model.undo}><Icon name="undo" /></button>
          <button className="icon-btn" aria-label="Wiederholen" title="Wiederholen (Strg+Y)"
            disabled={!model.canRedo} onClick={model.redo}><Icon name="redo" /></button>
        </div>
        <div className="editor-commands">
          <button className="hub-btn quiet" onClick={() => show('json')}>JSON</button>
          <button className="hub-btn" onClick={() => check(false)}>Speichern</button>
          <button className="hub-btn primary" onClick={() => check(true)}><Icon name="play" />Live testen</button>
        </div>
      </header>
      <div className="editor-toolbar">
        <div className="editor-scroll">
          <div className="editor-group" role="group" aria-label="Kamera">
            <button aria-pressed={cameraMode === 'orbit'} onClick={() => selectCamera('orbit')}>Orbit</button>
            <button aria-pressed={cameraMode === 'fly'} onClick={() => selectCamera('fly')}>Fly-Cam</button>
            <button aria-label="Arena einpassen" title="Arena einpassen (F)"
              onClick={() => { model.camera = undefined; model.refresh(model.notice); focus(); }}><Icon name="focus" /></button>
          </div>
          {[blockTools, markerTools].map(group => <div key={group[0]} className="editor-group" role="group"
            aria-label={group === blockTools ? 'Bauen' : 'Marker platzieren'}>
            {group.map(t => <button key={t} aria-pressed={t === tool} onClick={() => selectTool(t)}>{tools[t]}</button>)}
          </div>)}
        </div>
        <button className="icon-btn" aria-expanded={open} aria-label={open ? 'Seitenpanel einklappen' : 'Seitenpanel öffnen'}
          title={open ? 'Seitenpanel einklappen' : 'Seitenpanel öffnen'} onClick={() => toggle(!open)}><Icon name="panel" size={20} /></button>
      </div>
      <div className="editor-workspace">
        <div className="builder-scene">
          <canvas ref={scene} tabIndex={0} aria-label="3D-Editor" />
          <div className="editor-help">
            <strong>{tools[tool]}{tool !== 'erase' && blockTools.includes(tool) && ' · ' + palette[material][1]}</strong>
            <span>{help(model)}</span>
            {status && <span className="editor-pos">{status}</span>}
            {notice && <span role="status">{notice}</span>}
            {failed && <span role="alert">Die 3D-Ansicht konnte nicht starten. Bitte prüfe WebGL 2.</span>}
          </div>
          <div className="camera-help">{cameraMode === 'orbit'
            ? 'Ziehen zum Drehen · Rechts ziehen zum Verschieben · Mausrad zum Zoomen'
            : 'WASD zum Fliegen · Leertaste hoch · Umschalt runter · Ziehen zum Drehen'}</div>
        </div>
        <div className="editor-sidebar" hidden={!open}>
          <BuilderPanel model={model} tab={tab} choose={choose} />
        </div>
      </div>
      {dialog === 'json' && <SourceDialog model={model} close={dismiss} />}
      {dialog === 'leave' && <Dialog title="Änderungen verwerfen?" close={dismiss}>
        <p className="dialog-body">Beim Schließen gehen deine ungespeicherten Änderungen verloren.</p>
        <footer className="dialog-actions">
          <button className="hub-btn danger" onClick={close}>Verwerfen</button>
          <button className="hub-btn primary" onClick={dismiss}>Weiter bearbeiten</button>
        </footer>
      </Dialog>}
      {dialog === 'errors' && <Dialog title="Entwurf prüfen" close={dismiss}>
        <div className="dialog-body" role="alert">{errors.map((error, i) => <p key={i}>{error}</p>)}</div>
        <footer className="dialog-actions"><button className="hub-btn primary" onClick={dismiss}>Zurück zum Entwurf</button></footer>
      </Dialog>}
    </div>
    {live && <GameStage module={customScenariosModule} preview onExit={stop} onFinish={stop}
      mode={{ id: live.id, title: live.name, description: live.description }}>
      <Play blueprint={live} />
    </GameStage>}
  </>, document.body);
}
