import * as React from 'react';
import { formatInputCode } from '../input/inputManager';
import { useAppStore } from '../storage/appStore';
import type { KeybindAction } from '../types';
import { ItemIcon } from './ItemIcons';
import type { Hotbar } from './hotbar';

export function McHotbar({ items, active, target, counts, names, inline, onSelect }: Hotbar & {
  inline?: boolean; onSelect?: (slot: number) => void;
}): React.ReactElement {
  const keys = useAppStore(s => s.keybinds);
  return <div className={inline ? 'py-2' : 'absolute inset-x-0 bottom-2 pointer-events-none'}>
    <ol aria-label="Hotbar" className="mx-auto grid w-[92%] max-w-[28rem] grid-cols-9 border-2 border-[#3b434c] bg-[#3b434c] text-[#222a32] shadow-md dark:border-[#526378] dark:text-white">
      {Array.from({ length: 9 }, (_, i) => {
        const slot = i + 1, item = items[i] ?? 'hand', count = counts?.[i];
        const code = keys[('hotbar' + slot) as KeybindAction];
        const label = formatInputCode(code).replace(/^Mausrad (Hoch|Runter)$/, (_, d) => d === 'Hoch' ? '↑' : '↓')
          .replace('Maus ', 'M').split(' ')[0];
        const name = names?.[i] ?? (item === 'hand' ? 'Leer' : item);
        return <li key={slot} title={name} aria-current={active === slot}
          aria-label={slot + ' ' + name + (target === slot ? ' Ziel' : '')}
          className="relative flex aspect-square items-center justify-center border border-[#3b434c] bg-[#cfd9e2] font-mono text-[10px] font-bold leading-none dark:border-[#526378] dark:bg-[#1e2938]"
          style={{ boxShadow: active === slot ? 'inset 0 0 0 3px white, 0 0 0 2px #252c33' : undefined,
            outline: target === slot ? '4px solid #ff3838' : undefined, zIndex: target === slot ? 2 : active === slot ? 1 : 0 }}>
          {count !== 0 && <ItemIcon item={item}/>}
          {onSelect && <button type="button" className="absolute inset-0 z-10 cursor-pointer hover:ring-2 hover:ring-inset"
            aria-label={'Slot ' + slot + ' · ' + name} aria-pressed={active === slot} onClick={() => onSelect(slot)}/>}
          <span className="absolute left-1 top-1 max-w-[85%] truncate bg-[#cfd9e2]/90 dark:bg-[#1e2938]/90">{label}</span>
          {count !== undefined && count > 0 && <span className="absolute bottom-1 right-1 bg-[#283443] px-0.5 text-white">
            {Number.isFinite(count) ? count : '∞'}</span>}
        </li>;
      })}
    </ol>
  </div>;
}
