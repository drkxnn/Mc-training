import { useState } from 'react';
import { examples, promptText } from '../../core/scenarios/examples';
import type { DrillBlueprintV1 } from '../../core/scenarios/schema';
import { MAX_JSON_LENGTH } from '../../core/scenarios/validator';
import { Dialog, Icon } from '../../core/ui/HubElements';
import { parseImport } from './share';

interface Props {
  close: () => void;
  accept: (drill: DrillBlueprintV1) => void;
  error?: string;
}

export function ImportDialog({ close, accept, error = '' }: Props) {
  const [text, edit] = useState('');
  const [message, report] = useState(error);
  const [busy, checking] = useState(false);
  const [prompt, fallback] = useState('');
  async function check(source: string) {
    checking(true);
    report('');
    try {
      const result = await parseImport(source);
      if (result.ok) accept(result.value);
      else report(result.errors.slice(0, 3).join(' · '));
    } catch { report('Der Drill konnte nicht geprüft werden.'); }
    finally { checking(false); }
  }
  async function read(file: File) {
    if (file.size > MAX_JSON_LENGTH * 4) return report('Die JSON-Datei ist zu groß.');
    checking(true);
    try {
      const source = await file.text();
      if (source.length > MAX_JSON_LENGTH) return report('Die JSON-Datei ist zu groß.');
      edit(source);
      await check(source);
    } catch { report('Die Datei konnte nicht gelesen werden.'); }
    finally { checking(false); }
  }
  return <Dialog title="Drill importieren" className="import-dialog" close={close} dismissible={!busy}>
    <div className="dialog-body">
      <label>JSON oder Share-Link
        <textarea value={text} rows={6} disabled={busy} spellCheck={false} placeholder="JSON oder Link mit ?scenario=… einfügen"
          onChange={e => { edit(e.target.value); report(''); }} />
      </label>
      <label className="file-pick">JSON-Datei öffnen
        <input type="file" accept=".json,application/json" disabled={busy} onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void read(file);
        }} />
      </label>
      {message && <p role="alert" className="hub-error">{message}</p>}
      <details>
        <summary>Vorlagen und KI-Prompt</summary>
        <p className="subtle">Starte mit einer lokalen Vorlage oder kopiere die Beschreibung des JSON-Formats.</p>
        <div className="import-examples">{examples.map(drill => <button key={drill.id}
          className="hub-btn small" disabled={busy} onClick={() => check(JSON.stringify(drill))}>{drill.name}</button>)}
          <button type="button" className="hub-btn small" onClick={async () => {
            const source = promptText();
            try { await navigator.clipboard.writeText(source); report(''); fallback('kopiert'); }
            catch { fallback(source); }
          }}><Icon name="copy" size={16} />KI-Prompt kopieren</button>
        </div>
        {prompt === 'kopiert' ? <p role="status">KI-Prompt kopiert.</p> : prompt && <textarea aria-label="KI-Prompt"
          readOnly rows={4} value={prompt} onFocus={e => e.target.select()} />}
      </details>
    </div>
    <footer className="dialog-actions">
      <button className="hub-btn" disabled={busy} onClick={close}>Abbrechen</button>
      <button className="hub-btn primary" disabled={busy || !text.trim()} onClick={() => check(text)}>
        {busy ? 'Prüft …' : 'Drill prüfen'}
      </button>
    </footer>
  </Dialog>;
}
