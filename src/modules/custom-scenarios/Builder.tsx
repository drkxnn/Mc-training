import { useEffect, useRef, useState } from 'react';
import { blocks, type Material } from '../../core/scenarios/schema';
import { tools, type BlueprintEditor, type Tool } from './blueprintEditor';
import { BuilderPanel } from './BuilderPanel';
import { bindEditor } from './editorScene';

const palette: Record<Material, [string, string]> = {
  buildable_all: ['#7ea9cc', 'Blau · Alles platzierbar'], no_place: ['#8e959e', 'Grau · Nichts platzierbar (Anti-Cheese)'],
  ladder_only: ['#e0b84c', 'Gelb · Nur Leitern'], water_only: ['#4cc2d6', 'Cyan · Nur Wasser'],
  goal: ['#3fa85b', 'Grün · Ziel-Block'], player_placed: ['#cfa36e', 'Sand · Spielerblock'],
  wool: ['#54a1dc', 'Wolle'], wood_planks: ['#bd874a', 'Holz'], endstone: ['#e7df96', 'Endstone'],
  obsidian: ['#312645', 'Obsidian'], blast_glass: ['#9adde0', 'Glas'], bed_foot: ['#d84040', 'Bett · Fuß'],
  bed_head: ['#fff1de', 'Bett · Kopf (+Z)'], ice: ['#9bd6ef', 'Eis'], packed_ice: ['#9bd6ef', 'Packeis'],
  slime: ['#80c977', 'Slime'], water: ['#32c5ed', 'Wasser'], ladder: ['#b27032', 'Leiter'], solid: ['#a8c0d4', 'Standard'],
};
const button = 'border border-neutral-400 bg-white px-2 py-1 hover:bg-neutral-100 disabled:opacity-40 aria-pressed:border-neutral-800 aria-pressed:bg-slate-200 aria-pressed:font-bold';

export function Builder({ model }: { model: BlueprintEditor }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState('');
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    try { return bindEditor(ref.current!, model, setStatus, setLocked); }
    catch (e) { setStatus('3D-Editor konnte nicht starten. WebGL 2 prüfen. ' + String(e)); }
  }, [model]);
  return <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_21rem]">
    <div className="min-w-0 space-y-2 text-xs">
      <div className="flex flex-wrap gap-1">
        {(Object.keys(tools) as Tool[]).map(t => <button key={t} className={button} aria-pressed={model.tool === t}
          onClick={() => model.choose(t)}>{tools[t]}</button>)}
        <button className={button} disabled={!model.canUndo} onClick={model.undo}>↶ Strg+Z</button>
        <button className={button} disabled={!model.canRedo} onClick={model.redo}>↷ Strg+Y</button>
      </div>
      <div data-scene={locked ? 'running' : undefined} className="builder-scene relative border border-neutral-400">
        <canvas aria-label="3D-Builder" tabIndex={0} ref={ref} className="block h-[47vh] min-h-72 w-full"/>
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute left-2 top-2 bg-white/90 p-2">
            <strong>{tools[model.tool]} · {model.tool === 'block' || model.tool === 'fill' ? palette[model.material][1] :
              model.tool === 'bot' ? model.bot.type : 'Rechtsklick'}</strong>
            <div>{status}</div>
            {model.notice && <div role="status">{model.notice}</div>}
          </div>
          <div className="crosshair absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-xl font-bold text-black [text-shadow:0_0_2px_white]">+</div>
        </div>
      </div>
      <p>WASD fliegen · Leertaste hoch · Shift runter · Maus drehen · Esc freigeben</p>
      <p>Links entfernen · Rechts setzen · Box-Fill und Zonen mit zwei Rechtsklicks markieren. Werkzeug erneut wählen zum Abbrechen.</p>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Blockpalette">
        {blocks.map(block => <button key={block} className={button + ' flex items-center gap-1'}
          aria-pressed={model.material === block && (model.tool === 'block' || model.tool === 'fill')}
          onClick={() => model.choose(model.tool === 'fill' ? 'fill' : 'block', block)}>
          <span className="inline-block size-4 border border-neutral-700" style={{ backgroundColor: palette[block][0] }}/>
          {palette[block][1]}</button>)}
      </div>
    </div>
    <BuilderPanel model={model}/>
  </div>;
}
