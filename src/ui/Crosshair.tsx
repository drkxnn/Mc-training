import { memo } from 'react';
import { DEFAULT_APP_SETTINGS, useAppStore } from '../core/storage/appStore';
import type { CrosshairSettings } from '../core/types';

export const Crosshair = memo(function Crosshair() {
  const { color, length, thickness, gap, centerDot, outline } = useAppStore(s => s.settings.crosshair);
  const half = thickness / 2;
  const radius = gap + length + 2;
  const arms = [
    [-gap - length, -half, length, thickness], [gap, -half, length, thickness],
    [-half, -gap - length, thickness, length], [-half, gap, thickness, length],
  ];
  if (centerDot) arms.push([-half, -half, thickness, thickness]);
  const layer = (pad: number) => arms.map(([x, y, w, h], i) =>
    <rect key={i} x={x - pad} y={y - pad} width={w + 2 * pad} height={h + 2 * pad} />);
  return <svg aria-hidden="true" className="crosshair pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
    width={radius * 2} height={radius * 2} viewBox={`${-radius} ${-radius} ${2 * radius} ${2 * radius}`}
    shapeRendering="crispEdges">
    {outline && <g fill="#090d12">{layer(1)}</g>}
    <g style={{ fill: color }}>{layer(0)}</g>
  </svg>;
});

const sliders = [
  ['length', 'Länge', 2, 16], ['thickness', 'Stärke', 1, 4], ['gap', 'Abstand zur Mitte', 0, 10],
] as const;

export function CrosshairEditor() {
  const value = useAppStore(s => s.settings.crosshair);
  const updateSettings = useAppStore(s => s.updateSettings);
  const edit = (patch: Partial<CrosshairSettings>) => updateSettings({ crosshair: { ...value, ...patch } });
  return <fieldset className="space-y-3 border-t border-neutral-300 pt-3 text-sm">
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-semibold">Fadenkreuz</h3>
      <button type="button" className="text-xs underline underline-offset-2"
        onClick={() => edit(DEFAULT_APP_SETTINGS.crosshair)}>Zurücksetzen</button>
    </div>
    <div className="grid grid-cols-2 overflow-hidden border border-neutral-300" aria-label="Vorschau auf hell und dunkel">
      {['#e3edf3', '#192633'].map(background =>
        <div key={background} className="relative h-24" style={{ background }}><Crosshair /></div>)}
    </div>
    <label className="flex items-center justify-between gap-2">Farbe
      <span className="flex items-center gap-2 font-mono text-xs uppercase">
        {value.color}
        <input aria-label="Fadenkreuzfarbe" type="color" className="h-7 w-12 cursor-pointer" value={value.color}
          onChange={e => edit({ color: e.target.value })} />
      </span>
    </label>
    {sliders.map(([key, label, min, max]) => <label key={key} className="block">
      <span className="flex items-center justify-between gap-2">{label}
        <span className="font-mono text-xs">{value[key]} px</span>
      </span>
      <input type="range" className="w-full" min={min} max={max} value={value[key]}
        onChange={e => edit({ [key]: Number(e.target.value) })} />
    </label>)}
    <div className="flex flex-wrap gap-4">
      <label className="flex items-center gap-2"><input type="checkbox" checked={value.centerDot}
        onChange={e => edit({ centerDot: e.target.checked })} />Mittelpunkt</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={value.outline}
        onChange={e => edit({ outline: e.target.checked })} />Kontur</label>
    </div>
  </fieldset>;
}
