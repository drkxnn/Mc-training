import { SmartBotSkillSelect } from '../SmartBotSkillSelect';
import { useState } from 'react';
import { BEDWARS_FIREBALL_PROFILE, VANILLA_FIREBALL_PROFILE, type Vec3 } from '../../core/physics/mc189';
import { behaviors, items, scores, timerStarts, type DrillBlueprintV1, type Spawn, type Zone } from '../../core/scenarios/schema';
import { McHotbar } from '../../core/ui/McHotbar';
import { loadout } from '../../core/ui/hotbar';
import type { BlueprintEditor, BotOptions } from './blueprintEditor';

const itemLabels = [
  'Leere Hand', 'Schwert', 'Blöcke', 'Bogen', 'Schneeball', 'Enderperle', 'Feuerball', 'Leiter',
  'Wassereimer', 'TNT', 'KB-Stick', 'Schere', 'Holzspitzhacke', 'Steinspitzhacke', 'Eisenspitzhacke',
  'Diamantspitzhacke', 'Holzaxt', 'Steinaxt', 'Eisenaxt', 'Diamantaxt',
];
const label = (item: typeof items[number]) => itemLabels[items.indexOf(item)];

function Choice<T extends string>({ title, value, options, set }: {
  title: string; value: T; options: readonly T[]; set: (v: T) => void;
}) {
  return <label>{title} <select value={value} onChange={e => set(e.target.value as T)}>
    {options.map(o => <option key={o}>{o}</option>)}
  </select></label>;
}

function Num({ title, value, set, min = -256, max = 256, step = 1 }: {
  title: string; value: number; set: (n: number) => void; min?: number; max?: number; step?: number;
}) {
  // Keep intermediate input such as a minus sign local until it is a valid number.
  const [editing, edit] = useState<string>();
  return <label>{title} <input className="w-16" type="number" step={step} min={min} max={max} value={editing ?? value}
    onBlur={() => edit(undefined)} onChange={e => {
      edit(e.target.value);
      if (Number.isFinite(e.target.valueAsNumber)) set(e.target.valueAsNumber);
    }} /></label>;
}

function XYZ({ point, set }: { point: Vec3; set: (v: Vec3) => void }) {
  return <div className="flex flex-wrap gap-1">{(['x','y','z'] as const).map(axis =>
    <Num key={axis} title={axis} value={point[axis]} step={.1} set={v => set({ ...point, [axis]: v })}/>)}</div>;
}

function Location({ point, set }: { point: Spawn; set: (v: Spawn) => void }) {
  return <>
    <XYZ point={point} set={p => set({ ...point, ...p })}/>
    <Num title="Yaw" min={-360} max={360} value={point.yaw} set={yaw => set({ ...point, yaw })}/>
    <Num title="Pitch" min={-90} max={90} value={point.pitch} set={pitch => set({ ...point, pitch })}/>
  </>;
}

function Bounds({ value, set }: { value: Zone; set: (z: Zone) => void }) {
  return <>{(['min', 'max'] as const).map(k => <div key={k}>{k}
    <XYZ point={value[k]} set={p => set({ ...value, [k]: p })}/></div>)}</>;
}

function Settings({ bot, set }: { bot: BotOptions; set: (p: Partial<BotOptions>) => void }) {
  const melee = !['stationary','fireball_shooter'].includes(bot.type);
  const smart = melee && (bot.smartBotAi ?? true);
  return <>
    <Choice title="Typ" value={bot.type} options={behaviors} set={type => set({ type })}/>
    <Num title="Tempo" min={0} max={1} step={.1} value={bot.speed} set={speed => set({ speed })}/>
    <Num title="Start nach (s)" min={0} max={3600} step={.05} value={bot.botStartDelaySec ?? 0}
      set={botStartDelaySec => set({ botStartDelaySec })}/>
    <label><input type="checkbox" checked={smart} disabled={!melee}
      onChange={e => set({ smartBotAi: e.target.checked })}/> Smart-Bot-KI</label>
    {smart && <SmartBotSkillSelect value={bot.smartBotSkill}
      onChange={smartBotSkill => set({ smartBotSkill })} />}
    <label><input type="checkbox" checked={bot.baiting ?? false}
      onChange={e => set({ baiting: e.target.checked })}/> Antäuschen</label>
  </>;
}

export function BuilderPanel({ model }: { model: BlueprintEditor }) {
  const b = model.draft;
  const { world, entities, loadout: inv, rules, physics } = b;
  const { bots, gridTargets: grid } = entities;
  const [slot, select] = useState(inv.startSlot);
  const bar = Array.from({ length: 9 }, (_, i) => inv.items[i] ?? 'hand');
  const setInv = (p: Partial<typeof inv>) => model.change({ loadout: { ...inv, ...p } });
  const setRules = (p: Partial<typeof rules>) => model.change({ rules: { ...rules, ...p } });
  const setGrid = (p: Partial<NonNullable<typeof grid>>) =>
    model.change({ entities: { ...entities, gridTargets: { ...grid!, ...p } } });
  const setBot = (i: number, patch: Partial<typeof bots[number]>) =>
    model.change({ entities: { ...entities, bots: bots.map((bot, j) => i === j ? { ...bot, ...patch } : bot) } });
  const setPhysics = (patch: DrillBlueprintV1['physics']) => model.change({ physics: { ...physics, ...patch } });
  const initialZone = { min: { x: 0, y: 1, z: 4 }, max: { x: 1, y: 2, z: 5 } };
  return <aside className="space-y-2 border border-neutral-300 bg-neutral-50 p-2 text-xs xl:max-h-[73vh] xl:overflow-auto
    [&_summary]:cursor-pointer [&_summary]:py-1 [&_summary]:font-semibold [&_details]:border-b [&_details]:border-neutral-300
    [&_details]:pb-2 [&_label]:my-1 [&_label]:mr-2 [&_label]:inline-block [&_input]:border [&_input]:bg-white [&_input]:p-1
    [&_textarea]:border [&_textarea]:p-1 [&_select]:border [&_select]:bg-white [&_select]:p-1">
    <details open><summary>Modul</summary>
      <label className="w-full">Name <input className="w-full" value={b.name} maxLength={100}
        onChange={e => model.change({ name: e.target.value })}/></label>
      <label className="w-full">Beschreibung <textarea rows={2} className="w-full bg-white" value={b.description}
        onChange={e => model.change({ description: e.target.value })}/></label>
      <label>Tags <input placeholder="Parkour, Bridge" value={b.tags.join(',')}
        onChange={e => model.change({ tags: e.target.value ? e.target.value.split(',') : [] })}/></label>
      <Num title="Void Y" value={world.voidY} max={255} set={voidY => model.change({ world: { ...world, voidY } })}/>
    </details>
    <details open><summary>Inventar · Startslot {inv.startSlot}</summary>
      <McHotbar inline {...loadout(bar, slot)} names={bar.map(label)} onSelect={select}/>
      <label>Slot {slot} <select value={bar[slot - 1]} onChange={e => {
        bar[slot - 1] = e.target.value as typeof items[number];
        setInv({ items: bar });
      }}>{items.map(i => <option key={i} value={i}>{label(i)}</option>)}</select></label>
      <button className="border p-1" onClick={() => setInv({ startSlot: slot, items: bar })}>Als Startslot</button>
      <label><input type="checkbox" checked={inv.allowMovement ?? true}
        onChange={e => setInv({ allowMovement: e.target.checked })}/> Bewegung</label>
      <Choice title="Bogen" value={inv.bowDrawRule ?? 'free'} options={['free','half','full'] as const}
        set={bowDrawRule => setInv({ bowDrawRule })}/>
      <Num title="Feuerball-Cooldown (Ticks)" min={0} max={1200} value={inv.fireballCooldown ?? physics?.fireballProfile?.cooldownTicks ?? 10}
        set={fireballCooldown => setInv({ fireballCooldown })}/>
      <Num title="Haste" min={0} max={2} value={inv.hasteLevel ?? 0} set={hasteLevel => setInv({ hasteLevel })}/>
      <Num title="Effizienz" min={0} max={5} value={inv.efficiencyLevel ?? 0} set={efficiencyLevel => setInv({ efficiencyLevel })}/>
    </details>
    <details open><summary>Regeln &amp; Physik</summary>
      <Choice title="Modus" value={rules.mode} options={['timed','target_count','endless'] as const}
        set={mode => setRules({ mode, ...(mode === 'timed' && { durationSec: rules.durationSec ?? 60 }),
          ...(mode === 'target_count' && { targetCount: rules.targetCount ?? 1 }) })}/>
      {rules.mode === 'timed' && <Num title="Sekunden" value={rules.durationSec ?? 60} min={1} max={3600}
        set={durationSec => setRules({ durationSec })}/>}
      {rules.mode === 'target_count' && <Num title="Ziele" value={rules.targetCount ?? 1} min={1} max={10000}
        set={targetCount => setRules({ targetCount })}/>}
      <Choice title="Wertung" value={rules.scoreOn} options={scores} set={scoreOn => setRules({ scoreOn })}/>
      <Choice title="Timerstart" value={rules.timerStart ?? 'immediate'} options={timerStarts} set={timerStart => setRules({ timerStart })}/>
      <Choice title="Sturz" value={rules.onPlayerFall} options={['reset','fail_attempt'] as const}
        set={onPlayerFall => setRules({ onPlayerFall })}/>
      <label><input type="checkbox" checked={!!rules.startKnockback} onChange={e =>
        setRules({ startKnockback: e.target.checked ? { x: 0, y: .28, z: .32 } : undefined })}/> Start-Knockback</label>
      {rules.startKnockback && <XYZ point={rules.startKnockback} set={startKnockback => setRules({ startKnockback })}/>}
      <label>Ping (ms) <input className="w-20" type="number" min={0} max={150} placeholder="Global"
        value={physics?.simulatedPingMs ?? ''} onChange={e => setPhysics({ simulatedPingMs: e.target.value === '' ? undefined : e.target.valueAsNumber })}/></label>
      <label>Physik-Preset <select value="" onChange={e => setPhysics({ profile: {},
        fireballProfile: { ...(e.target.value === 'vanilla' ? VANILLA_FIREBALL_PROFILE : BEDWARS_FIREBALL_PROFILE) } })}>
        <option value="" disabled>Übernehmen …</option><option value="bedwars">BedWars</option><option value="vanilla">Vanilla 1.8.9</option>
      </select></label>
    </details>
    <details open><summary>Spielerstart</summary>
      <Location point={world.playerSpawn} set={playerSpawn => model.change({ world: { ...world, playerSpawn } })}/>
    </details>
    <details open><summary>Bots ({bots.length}/12)</summary>
      <p>Für neue Bots</p>
      <Settings bot={model.bot} set={patch => { model.bot = { ...model.bot, ...patch }; model.refresh(); }}/>
      {bots.map((bot, i) => <fieldset className="my-2 border p-1" key={i}>
        <legend>Bot {i+1}</legend>
        <Settings bot={bot} set={patch => setBot(i, patch)}/>
        <Location point={bot.spawn} set={spawn => setBot(i, { spawn })}/>
        <button className="border p-1" onClick={() => model.change({ entities: { ...entities, bots: bots.filter((_, j) => j !== i) } })}>
          Bot entfernen</button>
      </fieldset>)}
    </details>
    <details open><summary>Zonen</summary>
      <label><input type="checkbox" checked={!!rules.goalZone}
        onChange={e => setRules({ goalZone: e.target.checked ? initialZone : undefined })}/> Zielzone</label>
      {rules.goalZone && <Bounds value={rules.goalZone} set={goalZone => setRules({ goalZone })}/>}
      <label><input type="checkbox" checked={!!grid} onChange={e => model.change({ entities: { ...entities,
        gridTargets: e.target.checked ? { zone: initialZone, size: 1, count: 1 } : undefined } })}/> Zielboxen</label>
      {grid && <>
        <Bounds value={grid.zone} set={zone => setGrid({ zone })}/>
        <Num title="Größe" value={grid.size} min={.1} max={8} step={.1} set={size => setGrid({ size })}/>
        <Num title="Anzahl" value={grid.count} min={1} max={32} set={count => setGrid({ count })}/>
      </>}
    </details>
  </aside>;
}
