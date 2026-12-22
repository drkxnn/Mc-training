import { useState } from 'react';
import { DEFAULT_HOTBAR_SLOTS, SLOT_ROLE_OPTIONS } from '../../modules/hotkey-drill/configStore';
import type { HotbarSlotConfig } from '../../modules/hotkey-drill/types';
import { DEFAULT_QUICKBUY_GRID, QUICKBUY_ITEM_POOL } from '../../modules/quickbuy-drill/configStore';
import type { QuickbuyDrillConfig } from '../../modules/quickbuy-drill/types';
import { useAppStore } from '../storage/appStore';
import { Dialog } from './HubElements';
import type { ModePreview, TrainingId } from './modeCatalog';
import { configuredMode, modeKey, readField, validationMessage, type Preferences } from './modeConfig';
import { controlsFor, type Control } from './modeControls';

function Field({ control, config, update }: { control: Control; config: object; update: (v: unknown) => void }) {
  const { key, label, when } = control;
  if (when && !when.slice(1).some(v => readField(config, when[0]) === v)) return null;
  const value = readField(config, key);
  if (control.kind === 'toggle') return <label className="option-toggle">
    <input type="checkbox" checked={!!value} onChange={e => update(e.target.checked)} />{label}
  </label>;
  if (control.kind === 'range') return <label>
    <span>{label} <output>{Number(value).toLocaleString('de-DE', { maximumFractionDigits: 3 })}</output></span>
    <input type="range" min={control.min} max={control.max} step={control.step}
      value={Number(value)} onChange={e => update(e.target.valueAsNumber)} />
  </label>;
  return <label>{label}
    <select value={String(value)} onChange={e => update(control.choices[e.target.selectedIndex][0])}>
      {control.choices.map(([v, text]) => <option key={String(v)} value={String(v)}>{text}</option>)}
    </select>
  </label>;
}

function Loadout({ slots, set }: { slots: HotbarSlotConfig[]; set: (slots: readonly HotbarSlotConfig[]) => void }) {
  const patch = (index: number, value: Partial<HotbarSlotConfig>) =>
    set(slots.map((slot, i) => i === index ? { ...slot, ...value } : slot));
  return <details>
    <summary>Hotbar anpassen</summary>
    {slots.map((s, i) => <div className="loadout-slot" key={s.slot}>
      <label><input type="checkbox" checked={s.enabled} aria-label={'Slot ' + s.slot + ' aktiv'}
        onChange={e => patch(i, { enabled: e.target.checked })} /> {s.slot}</label>
      <input aria-label={'Slot ' + s.slot + ' Name'} maxLength={32} type="text"
        defaultValue={s.name} key={s.name} onBlur={e => {
          if (!e.target.value.trim()) e.target.value = s.name;
          if (e.target.value !== s.name) patch(i, { name: e.target.value });
        }} />
      <select aria-label={'Rolle ' + s.slot} value={s.role}
        onChange={e => patch(i, { role: SLOT_ROLE_OPTIONS[e.target.selectedIndex].role })}>
        {SLOT_ROLE_OPTIONS.map(o => <option key={o.role} value={o.role}>{o.label}</option>)}
      </select>
    </div>)}
    <button className="hub-btn small" type="button" onClick={() => set(DEFAULT_HOTBAR_SLOTS)}>Standardbelegung</button>
  </details>;
}

function ShopGrid({ grid, set }: { grid: QuickbuyDrillConfig['grid']; set: (grid: readonly unknown[]) => void }) {
  const [selected, select] = useState(0);
  return <details>
    <summary>Quickbuy-Raster bearbeiten</summary>
    <div className="shop-layout">
      {grid.map((id, i) => <button key={i} type="button" aria-pressed={i === selected} onClick={() => select(i)}>
        {QUICKBUY_ITEM_POOL.find(item => item.id === id)?.shortLabel ?? '–'}
      </button>)}
    </div>
    <label>Feld {selected + 1}
      <select value={grid[selected] ?? ''} onChange={e => set(grid.map((v, i) => i === selected ? e.target.value || null : v))}>
        <option value="">Leer</option>
        {QUICKBUY_ITEM_POOL.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    <button className="hub-btn small" type="button" onClick={() => set(DEFAULT_QUICKBUY_GRID)}>Standardraster</button>
  </details>;
}

export function ModuleSettingsModal({ id, mode, close, restart }: {
  id: TrainingId; mode: ModePreview; close: () => void; restart?: (draft: Preferences) => void;
}) {
  const key = modeKey(id, mode.id);
  const [draft, set] = useState<Preferences>(() => useAppStore.getState().modeOptions[key] ?? {});
  const config = configuredMode(id, mode.id, draft);
  const fields = controlsFor(id, mode.id);
  const error = validationMessage(id, mode.id, draft);
  const update = (k: string, value: unknown) => set(old => ({ ...old, [k]: value }));
  function render(field: Control) {
    return <Field key={field.key} control={field} config={config} update={v => update(field.key, v)} />;
  }
  function save() {
    if (error) return;
    useAppStore.getState().setModeOptions(key, draft);
    if (restart) restart(draft);
    else close();
  }
  return <Dialog title={mode.title} close={close} className="settings-dialog">
    <div className="dialog-body">
      <div className="option-grid">{fields.filter(f => !f.advanced).map(render)}</div>
      {fields.some(f => f.advanced) && <details>
        <summary>Weitere Optionen</summary>
        <div className="option-grid">{fields.filter(f => f.advanced).map(render)}</div>
      </details>}
      {'slots' in config && <Loadout slots={config.slots} set={value => update('slots', value)} />}
      {'grid' in config && <ShopGrid grid={config.grid} set={value => update('grid', value)} />}
      {error && <p role="alert" className="hub-error">{error}</p>}
      {restart && <p className="subtle">Geänderte Einstellungen gelten ab dem Neustart. Der laufende Versuch wird dabei verworfen.</p>}
    </div>
    <footer className="dialog-actions">
      <button type="button" className="hub-btn quiet" onClick={() => set({})}>Zurücksetzen</button>
      <button type="button" className="hub-btn" onClick={close}>Abbrechen</button>
      <button type="button" className="hub-btn primary" disabled={!!error} onClick={save}>
        {restart ? 'Übernehmen & neu starten' : 'Speichern'}
      </button>
    </footer>
  </Dialog>;
}
