import { useState } from 'react';
import { SmartBotSkillSelect } from '../SmartBotSkillSelect';
import { BEDWARS_FIREBALL_PROFILE, VANILLA_FIREBALL_PROFILE, type Vec3 } from '../../core/physics/mc189';
import { behaviors, blocks, items, scores, timerStarts, type Bot, type Material,
  type DrillBlueprintV1, type Spawn, type Zone } from '../../core/scenarios/schema';
import { McHotbar } from '../../core/ui/McHotbar';
import { loadout } from '../../core/ui/hotbar';
import { scoring } from '../community/library';
import { palette } from './palette';
import type { BlueprintEditor, BotOptions, Marker } from './blueprintEditor';

const itemLabels = [
  'Leere Hand', 'Schwert', 'Blöcke', 'Bogen', 'Schneeball', 'Enderperle', 'Feuerball', 'Leiter',
  'Wassereimer', 'TNT', 'KB-Stick', 'Schere', 'Holzspitzhacke', 'Steinspitzhacke', 'Eisenspitzhacke',
  'Diamantspitzhacke', 'Holzaxt', 'Steinaxt', 'Eisenaxt', 'Diamantaxt',
];
const label = (item: typeof items[number]) => itemLabels[items.indexOf(item)];
const botNames: Record<Bot['type'], string> = {
  stationary: 'Stationär', approach: 'Anlauf', strafe: 'Strafing', trade: 'Schlagabtausch',
  bridge_runner: 'Brückenläufer', fireball_shooter: 'Feuerballwerfer', bridge_fighter: 'Brückenkampf',
};
const captions: Record<string, string> = {
  ...scoring, ...botNames,
  timed: 'Zeitlimit', target_count: 'Zielanzahl', endless: 'Unendlich', immediate: 'Sofort',
  first_block_placed: 'Erster Block', leave_spawn_zone: 'Startfeld verlassen', reset: 'Zurück zum Start',
  fail_attempt: 'Als Fehler werten', free: 'Frei', half: 'Halb', full: 'Voll',
};
const tabs = ['Blöcke', 'Marker', 'Hotbar', 'Regeln'] as const;
export type PanelTab = typeof tabs[number];

interface ModelProps { model: BlueprintEditor }
function Choice<T extends string>({ title, value, options, set }: {
  title: string; value: T; options: readonly T[]; set: (v: T) => void;
}) {
  return <label>{title}<select value={value} onChange={e => set(e.target.value as T)}>
    {options.map(o => <option key={o} value={o}>{captions[o] ?? o}</option>)}
  </select></label>;
}

function Num({ title, value, set, min = -256, max = 256, step = 1 }: {
  title: string; value: number; set: (n: number) => void; min?: number; max?: number; step?: number;
}) {
  const [editing, edit] = useState<string>();
  return <label>{title}<input type="number" step={step} min={min} max={max} value={editing ?? value}
    onBlur={() => edit(undefined)} onChange={e => {
      edit(e.target.value);
      if (e.target.validity.valid && Number.isFinite(e.target.valueAsNumber)) set(e.target.valueAsNumber);
    }} /></label>;
}

function XYZ({ point, set }: { point: Vec3; set: (v: Vec3) => void }) {
  return <div className="editor-fields triple">{(['x','y','z'] as const).map(axis =>
    <Num key={axis} title={axis.toUpperCase()} value={point[axis]} step={.01} set={v => set({ ...point, [axis]: v })} />)}</div>;
}

function Actor({ model, point, marker, set }: ModelProps & {
  point: Spawn; marker: 'player' | number; set: (v: Spawn) => void;
}) {
  return <>
    <div className="editor-actions">
      <button type="button" className="hub-btn small" onClick={() => model.beginMove(marker)}>Verschieben</button>
      <button type="button" className="hub-btn small" onClick={() => model.rotate(marker, -45)}>−45°</button>
      <button type="button" className="hub-btn small" onClick={() => model.rotate(marker, 45)}>+45°</button>
    </div>
    <details><summary>Position und Blickwinkel</summary>
      <XYZ point={point} set={p => set({ ...point, ...p })}/>
      <div className="editor-fields">
        <Num title="Yaw" min={-360} max={360} value={point.yaw} set={yaw => set({ ...point, yaw })}/>
        <Num title="Pitch" min={-90} max={90} value={point.pitch} set={pitch => set({ ...point, pitch })}/>
      </div>
    </details>
  </>;
}

function Bounds({ value, set }: { value: Zone; set: (z: Zone) => void }) {
  return <details><summary>Begrenzungen</summary>
    {(['min', 'max'] as const).map(k => <div key={k}>{k === 'min' ? 'Untergrenze' : 'Obergrenze'}
      <XYZ point={value[k]} set={p => set({ ...value, [k]: p })}/></div>)}
  </details>;
}

function BotSettings({ bot, set }: { bot: BotOptions; set: (p: Partial<BotOptions>) => void }) {
  const melee = !['stationary','fireball_shooter'].includes(bot.type);
  const smart = melee && (bot.smartBotAi ?? true);
  return <>
    <Choice title="Verhalten" value={bot.type} options={behaviors} set={type => set({ type })}/>
    {melee && <label><input type="checkbox" checked={smart}
      onChange={e => set({ smartBotAi: e.target.checked })}/> Smart-Bot-KI</label>}
    {smart && <SmartBotSkillSelect value={bot.smartBotSkill}
      onChange={smartBotSkill => set({ smartBotSkill })} />}
    {bot.type !== 'stationary' && <>
      <div className="editor-fields">
        <Num title="Tempo" min={0} max={1} step={.05} value={bot.speed} set={speed => set({ speed })}/>
        <Num title="Start nach (s)" min={0} max={3600} step={.05} value={bot.botStartDelaySec ?? 0}
          set={botStartDelaySec => set({ botStartDelaySec })}/>
      </div>
      {!smart && <label><input type="checkbox" checked={bot.baiting ?? false}
        onChange={e => set({ baiting: e.target.checked })}/> Antäuschen</label>}
    </>}
  </>;
}

function BlockPanel({ model }: ModelProps) {
  function pick(material: Material) {
    model.choose(model.tool === 'fill' || model.tool === 'line' ? model.tool : 'block', material);
  }
  const categories: [string, Material[]][] = [
    ['Blockregeln', blocks.slice(0,6)], ['BedWars', blocks.slice(6,13)], ['Umgebung', blocks.slice(13)],
  ];
  return <>
    {categories.map(([title, group]) =>
      <section key={title}>
        <h3>{title}</h3>
        <div className="block-choices" role="group" aria-label={title}>
          {group.map(block => <button key={block} type="button" title={block}
            aria-pressed={model.material === block} onClick={() => pick(block)}>
            <span style={{ backgroundColor: palette[block][0] }} />{palette[block][1]}</button>)}
        </div>
      </section>)}
    <section>
      <h3>Bauraster</h3>
      <Num title="Ebene (Y)" value={model.planeY} set={value => { model.planeY = value; model.refresh(); }} />
      <label><input type="checkbox" checked={model.planeOnly}
        onChange={e => { model.planeOnly = e.target.checked; model.refresh(); }} />Auf fester Ebene bauen</label>
      <p className="subtle">Dadurch kannst du die Höhe für den zweiten Eckpunkt wechseln und ganze Wände ziehen.</p>
    </section>
  </>;
}

function MarkerPanel({ model }: ModelProps) {
  const { world, entities, rules } = model.draft;
  const { bots, gridTargets: grid } = entities;
  const selected = model.selectedBot;
  const bot = bots[selected];
  const setGrid = (p: Partial<NonNullable<typeof grid>>) =>
    model.change({ entities: { ...entities, gridTargets: { ...grid!, ...p } } });
  function remove(marker: Marker) {
    const { gridTargets, ...withoutGrid } = entities;
    const { goalZone, ...withoutGoal } = rules;
    if (model.moving === marker) model.moving = undefined;
    if (marker === 'grid' && gridTargets) model.change({ entities: withoutGrid });
    else if (marker === 'goal' && goalZone) model.change({ rules: withoutGoal });
    else if (typeof marker === 'number') {
      model.selectedBot = -1;
      model.moving = undefined;
      model.change({ entities: { ...entities, bots: bots.filter((_, i) => i !== marker) } });
    }
  }
  return <>
    <section>
      <h3>Spielerstart · {Math.round(world.playerSpawn.yaw)}°</h3>
      <Actor model={model} marker="player" point={world.playerSpawn}
        set={playerSpawn => model.change({ world: { ...world, playerSpawn } })} />
    </section>
    <section>
      <h3>Bots · {bots.length}/12</h3>
      <label>Bot wählen<select value={bot ? selected : -1} onChange={e => {
        const i = Number(e.target.value);
        model.selectedBot = i;
        model.choose(i < 0 ? 'bot' : 'move');
      }}>
        <option value={-1}>Neuer Bot</option>
        {bots.map((b,i) => <option key={i} value={i}>Bot {i+1} · {botNames[b.type]}</option>)}
      </select></label>
      <BotSettings bot={bot ?? model.bot} set={patch => {
        if (bot) model.updateBot(selected, patch);
        else { model.bot = { ...model.bot, ...patch }; model.refresh(); }
      }} />
      {bot ? <>
        <Actor model={model} marker={selected} point={bot.spawn} set={spawn => model.updateBot(selected, { spawn })} />
        <button className="hub-btn small danger" onClick={() => remove(selected)}>Bot entfernen</button>
      </> : <button className="hub-btn small" disabled={bots.length >= 12} onClick={() => model.choose('bot')}>Bot platzieren</button>}
    </section>
    {(['goal', 'grid'] as const).map(key => {
      const area = key === 'goal' ? rules.goalZone : grid?.zone;
      return <section key={key}>
        <h3>{key === 'goal' ? 'Zielzone' : 'Zielboxen'}</h3>
        <div className="editor-actions">
          <button type="button" className="hub-btn small" onClick={() => model.choose(key)}>{area ? 'Neu ziehen' : 'Platzieren'}</button>
          {area && <>
            <button type="button" className="hub-btn small" onClick={() => model.beginMove(key)}>Verschieben</button>
            <button type="button" className="hub-btn small danger" onClick={() => remove(key)}>Entfernen</button>
          </>}
        </div>
        {area && <Bounds value={area} set={value => key === 'goal' ? model.change({ rules: { ...rules, goalZone: value } }) : setGrid({ zone: value })} />}
        {key === 'grid' && grid && <div className="editor-fields">
          <Num title="Größe" value={grid.size} min={.1} max={8} step={.1} set={size => setGrid({ size })}/>
          <Num title="Anzahl" value={grid.count} min={1} max={32} set={count => setGrid({ count })}/>
        </div>}
      </section>;
    })}
  </>;
}

function HotbarPanel({ model }: ModelProps) {
  const { loadout: inv, physics } = model.draft;
  const [slot, select] = useState(inv.startSlot);
  const bar = Array.from({ length: 9 }, (_, i) => inv.items[i] ?? 'hand');
  const set = (p: Partial<typeof inv>) => model.change({ loadout: { ...inv, ...p } });
  return <>
    <section>
      <h3>Hotbar · Startslot {inv.startSlot}</h3>
      <McHotbar inline {...loadout(bar, slot)} names={bar.map(label)} onSelect={select} />
      <label>Slot {slot}<select value={bar[slot - 1]} onChange={e => {
        bar[slot - 1] = e.target.value as typeof items[number];
        set({ items: bar });
      }}>{items.map(i => <option key={i} value={i}>{label(i)}</option>)}</select></label>
      <button className="hub-btn small" disabled={slot === inv.startSlot}
        onClick={() => set({ startSlot: slot, items: bar })}>Als Startslot festlegen</button>
    </section>
    <section>
      <h3>Ausrüstung</h3>
      <Choice title="Bogenspannung" value={inv.bowDrawRule ?? 'free'} options={['free','half','full'] as const}
        set={bowDrawRule => set({ bowDrawRule })}/>
      <Num title="Feuerball-Abklingzeit (Ticks)" min={0} max={1200} value={inv.fireballCooldown ?? physics?.fireballProfile?.cooldownTicks ?? 10}
        set={fireballCooldown => set({ fireballCooldown })}/>
      <div className="editor-fields">
        <Num title="Eile" min={0} max={2} value={inv.hasteLevel ?? 0} set={hasteLevel => set({ hasteLevel })}/>
        <Num title="Effizienz" min={0} max={5} value={inv.efficiencyLevel ?? 0} set={efficiencyLevel => set({ efficiencyLevel })}/>
      </div>
    </section>
  </>;
}

function RulesPanel({ model }: ModelProps) {
  const { world, loadout, rules, physics, description, tags } = model.draft;
  const set = (p: Partial<typeof rules>) => model.change({ rules: { ...rules, ...p } });
  const setPhysics = (patch: DrillBlueprintV1['physics']) => model.change({ physics: { ...physics, ...patch } });
  return <>
    <section>
      <h3>Lauf</h3>
      <Choice title="Laufziel" value={rules.mode} options={['endless','timed','target_count'] as const}
        set={mode => set({ mode, ...(mode === 'timed' && { durationSec: rules.durationSec ?? 60 }),
          ...(mode === 'target_count' && { targetCount: rules.targetCount ?? 1 }) })}/>
      {rules.mode === 'timed' && <Num title="Sekunden" value={rules.durationSec ?? 60} min={1} max={3600}
        set={durationSec => set({ durationSec })}/>}
      {rules.mode === 'target_count' && <Num title="Ziele" value={rules.targetCount ?? 1} min={1} max={10000}
        set={targetCount => set({ targetCount })}/>}
      <Choice title="Wertung" value={rules.scoreOn} options={scores} set={scoreOn => set({ scoreOn })}/>
      <Choice title="Timerstart" value={rules.timerStart ?? 'immediate'} options={timerStarts} set={timerStart => set({ timerStart })}/>
      <Choice title="Sturz" value={rules.onPlayerFall} options={['reset','fail_attempt'] as const}
        set={onPlayerFall => set({ onPlayerFall })}/>
      <label><input type="checkbox" checked={loadout.allowMovement ?? true}
        onChange={e => model.change({ loadout: { ...loadout, allowMovement: e.target.checked } })} />Bewegung erlauben</label>
    </section>
    <section>
      <h3>Beschreibung</h3>
      <label>Aufgabe<textarea rows={3} value={description} maxLength={1000} placeholder="Was soll man hier üben?"
        onBlur={model.endTextEdit} onChange={e => model.change({ description: e.target.value }, 'description')} /></label>
      <label>Tags<input placeholder="Parkour, Bridge" value={tags.join(',')} maxLength={800}
        onBlur={model.endTextEdit} onChange={e => model.change({ tags: e.target.value ? e.target.value.split(',') : [] }, 'tags')} /></label>
    </section>
    <section>
      <h3>Physik · {model.draft.engineVersion}</h3>
      <Num title="Fallgrenze (Y)" value={world.voidY} max={255} set={voidY => model.change({ world: { ...world, voidY } })}/>
      <label><input type="checkbox" checked={!!rules.startKnockback} onChange={e =>
        set({ startKnockback: e.target.checked ? { x: 0, y: .28, z: .32 } : undefined })} />Rückstoß beim Start</label>
      {rules.startKnockback && <XYZ point={rules.startKnockback} set={startKnockback => set({ startKnockback })}/>}
      <label>Ping (ms)<input type="number" min={0} max={150} placeholder="Global"
        value={physics?.simulatedPingMs ?? ''} onChange={e => setPhysics({ simulatedPingMs: e.target.value === '' ? undefined : e.target.valueAsNumber })}/></label>
      <label>Physikprofil<select value="" onChange={e => setPhysics({ profile: {},
        fireballProfile: { ...(e.target.value === 'vanilla' ? VANILLA_FIREBALL_PROFILE : BEDWARS_FIREBALL_PROFILE) } })}>
        <option value="" disabled>Profil anwenden …</option><option value="bedwars">BedWars</option><option value="vanilla">Vanilla 1.8.9</option>
      </select></label>
    </section>
  </>;
}

export function BuilderPanel({ model, tab, choose }: ModelProps & { tab: PanelTab; choose: (t: PanelTab) => void }) {
  return <aside aria-label="Werkzeuge und Einstellungen" className="builder-panel">
    <div className="panel-tabs">{tabs.map(t => <button key={t} type="button" aria-pressed={t === tab}
      onClick={() => choose(t)}>{t}</button>)}</div>
    <div className="panel-page" key={tab}>
      {tab === 'Blöcke' && <BlockPanel model={model} />}
      {tab === 'Marker' && <MarkerPanel model={model} />}
      {tab === 'Hotbar' && <HotbarPanel model={model} />}
      {tab === 'Regeln' && <RulesPanel model={model} />}
    </div>
  </aside>;
}
