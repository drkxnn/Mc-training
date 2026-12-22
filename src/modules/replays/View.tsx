import { Crosshair } from '../../ui/Crosshair';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { getModuleById } from '../../core/registry/moduleRegistry';
import { deleteReplay, getReplay, listReplayMetas, renameReplay, type ReplayMeta, type SavedReplay } from '../../core/storage/replayDb';
import { ReplayPlayer, speeds, timeLabel } from './engine';
import { ModuleViewport } from '../../ui/ModuleViewport';
import { WalletStrip } from '../bedwars/Hud';

const button = 'hub-btn small';
const colors = { good: 'bg-green-600', mistake: 'bg-red-600', highlight: 'bg-blue-600' };
const labels = { good: 'Stark', mistake: 'Fehler', highlight: 'Highlights' };
const matchLabels = { bed: 'Betten', kill: 'Kills', death: 'Tode' };
const name = (id: string) => getModuleById(id)?.name ?? id;

export function Player({ replay, back, embedded = false }: { replay: SavedReplay; back: () => void; embedded?: boolean }) {
  const player = useMemo(() => new ReplayPlayer(replay), [replay]);
  const [, refresh] = useReducer(n => n + 1, 0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [filter, select] = useState('');
  useEffect(() => player.bind(canvas.current!, refresh), [player]);
  const { tick } = player;
  const { annotations, durationTicks } = replay;
  const frame = replay.frames[tick-1];
  const match = frame?.metrics?.bedwars;
  const bedwars = replay.moduleId === 'bedwars';
  const visible = annotations.filter(a => !filter || (bedwars ? a.matchEvent : a.category) === filter);
  return <section className="space-y-3 text-sm">
    <header className="flex flex-wrap items-center gap-3">
      <button className={button} onClick={back}>{embedded ? 'Zurück zur Auswertung' : 'Zurück zur Bibliothek'}</button>
      <h2 className="text-lg font-semibold">{replay.title}</h2>
      <p className="subtle">{name(replay.moduleId)} · {new Date(replay.createdAt).toLocaleString('de-DE')}{replay.truncated && ' · Letzte 5 Minuten'}</p>
    </header>
    <div className="replay-scene relative border border-neutral-400">
      <canvas ref={canvas} aria-label="3D-Replay" className={'block min-h-64 w-full ' + (embedded ? 'h-[40vh]' : 'h-[50vh]')} />
      <div className="pointer-events-none absolute left-2 top-2 rounded bg-white/90 p-2 text-xs text-neutral-900">
        Tick #{tick} {frame && <>· {frame.player.onGround ? 'Boden' : 'Luft'} {frame.player.isSneaking && '· Sneak'} {frame.player.isSprinting && '· Sprint'}
        <div>{frame.events.map(e => e.label).join(' · ')}</div></>}
      </div>
      {match && <div className="bw-glass pointer-events-none absolute bottom-2 left-2 text-xs text-white">
        <div className="mb-1">{Math.ceil(match.hp + match.absorption)} HP · Bett Blau {match.blueBed ? '✓' : '×'}
          {' · '}Bett Rot {match.redBed ? '✓' : '×'}</div>
        <WalletStrip wallet={match.resources} />
      </div>}
      <Crosshair />
    </div>
    {player.error && <p role="alert">{player.error}</p>}
    <div className="replay-controls flex flex-wrap items-center gap-2">
      <button className={button} onClick={player.toggle}>{player.playing ? 'Pause' : 'Play'} (Space)</button>
      <button className={button} disabled={!tick} onClick={() => player.seek(tick-1)}>← 1 Tick</button>
      <button className={button} disabled={tick === durationTicks} onClick={() => player.seek(tick+1)}>1 Tick →</button>
      <span className="font-mono">{timeLabel(tick)} / {timeLabel(durationTicks)} · Tick #{tick}</span>
      <label>Tempo <select className="border p-1" value={player.speed} onChange={e => { player.speed = Number(e.target.value); refresh(); }}>
        {speeds.map(speed => <option value={speed} key={speed}>{speed % 1 ? speed : speed.toFixed(1)}×</option>)}
      </select></label>
    </div>
    <div className="replay-timeline">
      <input type="range" min={0} max={durationTicks} step={1} value={tick} aria-label="Replay spulen" className="block w-full"
        onChange={e => player.seek(e.target.valueAsNumber)} />
      <div className="relative mx-2 h-4">
        {visible.map(a => <button key={a.id} aria-label={a.title + ' ' + timeLabel(a.tick)} title={a.title + ' · ' + timeLabel(a.tick)}
          className={'absolute h-3 -translate-x-1/2 ' + (a.matchEvent === 'bed' ? 'w-3 rotate-45 bg-amber-500' :
            (a.matchEvent ? 'w-3 rounded-full ' : 'w-1 ') + colors[a.category])} style={{ left: 100*a.tick/durationTicks + '%' }}
          onClick={() => player.seek(a.tick-20)} />)}
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="mr-auto font-semibold">{bedwars ? 'Match-Ereignisse' : 'Lernmomente'} · Sprung eine Sekunde vor das Ereignis</h3>
      {Object.entries({ '': 'Alle', ...(bedwars ? matchLabels : labels) }).map(([id,label]) => <button key={id} onClick={() => select(id)}
        aria-pressed={id === filter} className={button + (id === filter ? ' primary' : '')}>{label}</button>)}
    </div>
    {!visible.length && <p>Keine passenden Zeitstempel.</p>}
    <ol className="max-h-80 overflow-y-auto">{visible.map(a => <li key={a.id}>
      <button className="flex w-full flex-wrap items-center gap-2 border-b border-[var(--line)] py-2 text-left hover:bg-[var(--tint)]"
        onClick={() => player.seek(a.tick-20)}>
        <span className="font-mono">{timeLabel(a.tick)}</span>
        <span className={'px-1 text-xs ' + (a.matchEvent === 'bed' ? 'bg-amber-500 text-slate-950' : 'text-white ' + colors[a.category])}>
          {a.matchEvent ? matchLabels[a.matchEvent] : labels[a.category]}</span>
        <strong>{a.title}</strong>{a.detail}
      </button>
    </li>)}</ol>
  </section>;
}

export function Replays({ initialId }: { initialId?: string }) {
  const [metas, set] = useState<ReplayMeta[]>([]);
  const [id, open] = useState(initialId);
  const [replay, load] = useState<SavedReplay>();
  const [filter, select] = useState('');
  const [error, report] = useState('');
  const [revision, refresh] = useReducer(n => n + 1, 0);
  const [loading, pending] = useState(true);
  useEffect(() => {
    let active = true;
    async function read() {
      pending(true);
      report('');
      try {
        if (id) {
          const saved = await getReplay(id);
          if (!saved) throw new Error('Replay nicht gefunden.');
          if (active) load(saved);
        } else {
          const list = await listReplayMetas();
          if (active) set(list);
        }
      } catch (e) {
        if (active) report('Lesen aus IndexedDB fehlgeschlagen. ' + String(e));
      } finally { if (active) pending(false); }
    }
    void read();
    return () => { active = false; };
  }, [id, revision]);

  async function edit(m: ReplayMeta, remove: boolean) {
    try {
      if (remove) {
        if (!confirm(m.title + ' löschen?')) return;
        await deleteReplay(m.id);
        if (filter && !metas.some(other => other.moduleId === filter && other.id !== m.id)) select('');
      } else {
        const title = prompt('Titel des Replays', m.title)?.trim();
        if (!title) return;
        await renameReplay(m.id, title);
      }
      refresh();
    } catch (e) { report('Änderung fehlgeschlagen. ' + String(e)); }
  }
  function back() { open(undefined); load(undefined); }
  if (replay && id === replay.id) return <ModuleViewport><Player replay={replay} back={back} /></ModuleViewport>;
  return <section className="library-page space-y-3 text-sm">
    <header className="page-heading"><h2>Replays</h2></header>
    {error && <p role="alert">{error}</p>}
    {loading && <p>Lade Replays…</p>}
    {id ? <button className={button} onClick={back}>Zurück zur Bibliothek</button> : <>
      <label>Modul <select className="border p-1" value={filter} onChange={e => select(e.target.value)}>
        <option value="">Alle</option>
        {[...new Set(metas.map(m => m.moduleId))].map(mid => <option value={mid} key={mid}>{name(mid)}</option>)}
      </select></label>
      {!loading && metas.length === 0 && !error && <p className="library-row subtle">Speichere nach einem 3D-Training dein erstes Replay.</p>}
      {metas.filter(m => !filter || filter === m.moduleId).map(m => <article key={m.id} className="library-row space-y-2">
        <h3 className="font-semibold">{m.title}</h3>
        <p>{name(m.moduleId)} · {new Date(m.createdAt).toLocaleString('de-DE')} · {timeLabel(m.durationTicks)} · {m.annotationCount} Zeitstempel</p>
        <div className="flex flex-wrap gap-2">
          <button className={button} onClick={() => open(m.id)}>Öffnen</button>
          <button className={button} onClick={() => void edit(m,false)}>Umbenennen</button>
          <button className={button} onClick={() => void edit(m,true)}>Löschen</button>
        </div>
      </article>)}
    </>}
  </section>;
}
