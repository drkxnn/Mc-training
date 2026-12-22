import { useMemo, useRef } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { useAppStore } from '../../core/storage/appStore';
import { useDrill, useModeConfig } from '../../core/ui/gameSession';
import { ItemIcon } from '../../core/ui/ItemIcons';
import type { Item } from '../../core/ui/hotbar';
import { seconds } from '../../ui/TrainingViewport';
import { getQuickbuyItem } from './configStore';
import { QuickbuyDrillEngine } from './engine';
import type { QuickbuyItemId } from './types';

const icons: Partial<Record<QuickbuyItemId, Item>> = {
  wood: 'blocks', 'iron-sword': 'sword', 'kb-stick': 'kb_stick',
  shears: 'shears', pickaxe: 'pickaxe', axe: 'axe', gapple: 'gapple', fireball: 'fireball',
  tnt: 'tnt', ladder: 'ladder', 'water-bucket': 'water_bucket', 'ender-pearl': 'ender_pearl', bow: 'bow',
};

const liquids: Partial<Record<QuickbuyItemId, string>> = {
  'speed-potion': '#64bceb', 'invis-potion': '#c495e9', 'jump-potion': '#82cd82',
};
const material: Partial<Record<QuickbuyItemId, string>> = {
  wool: '#f2f5f8', endstone: '#eae2ab', obsidian: '#655378', glass: '#a7e6ed',
};

function ShopItem({ item }: { item: QuickbuyItemId }) {
  const icon = icons[item];
  if (icon) return <ItemIcon item={icon} />;
  const liquid = liquids[item];
  return <svg viewBox="0 0 32 32" stroke="#2b3444" strokeWidth="1.7" fill="none" strokeLinejoin="round" aria-hidden="true">
    {liquid && <>
      <path d="M12 4h8v9a9 9 0 1 1-8 0Z" fill="#e2eff5" />
      <path d="M9 18h14a7.5 7.5 0 1 1-14 0Z" stroke="none" fill={liquid} />
      <path d="M11 3h10v4H11Z" fill="#bd774a" /><path d="m13 19-1 3" stroke="white" />
    </>}
    {material[item] && <>
      <path d="m3 9 13-6 13 6v14l-13 6-13-6Z" fill={material[item]} />
      <path d="m3 9 13 6v14L3 23Z" fill="#1b2b44" fillOpacity=".08" />
      <path d="m16 15 13-6v14l-13 6Z" fill="#1b2b44" fillOpacity=".22" />
    </>}
    {item.endsWith('-armor') && <>
      <path d="M4 5h8l4 4 4-4h8v11h-4v12H8V16H4Z" fill={item === 'chain-armor' ? '#738798' : '#c2d6e5'} />
      <path d="M8 9v5m16-5v5M9 24h14" />
      {item === 'chain-armor' && <path d="M11 13l9 9m-3-9 5 5m-10 4 9-9m-10 5 5-5" stroke="#bccad7" />}
    </>}
    {item === 'arrows' && <path d="m7 23 14-14-2-2 10-4-4 10-2-2-14 14v4H3v-6Z" fill="#c6d5e0" />}
    {item === 'bridge-egg' && <path d="M16 3C10 3 6 14 6 19a10 10 0 1 0 20 0C26 14 22 3 16 3Z" fill="#faeac0" />}
    {item === 'magic-milk' && <><path d="M4 9h24l-4 18H8Z" fill="#9bb9d1" />
      <ellipse cx="16" cy="9" rx="12" ry="4" fill="white" /></>}
    {item === 'stone-sword' && <path d="m4 26 6-6-4-4 2-2 4 3L24 4l5-1-1 6-13 12 4 4-3 2-4-4-6 6Z" fill="#9198a3" />}
  </svg>;
}

export function QuickbuyDrillView() {
  const config = useModeConfig('quickbuy-drill');
  const keys = useAppStore(s => s.keybinds);
  const grid = useRef<HTMLDivElement>(null);
  const engine = useMemo(() => new QuickbuyDrillEngine(config), [config]);
  const s = useDrill(engine, () => engine.bindGridElement(grid.current), () => engine.start(true));
  const order = s.activeOrder;

  return <section className="flat-game">
    <div className="flat-hud">
      <strong>{seconds(s.elapsedMs)}</strong>
      <span>{s.ordersCompleted}{s.ordersCount ? ' / ' + s.ordersCount : ''} Einkäufe</span>
      <span>{s.itemsBought} Items</span><span>{s.misclicks} Fehlkäufe</span>
    </div>
    <div className="shopping-task">
      <h2>{order?.title}</h2>
      <p className="subtle">{s.hotkeyAssign ? 'Feld anvisieren und Hotbar-Taste drücken' : 'Klicke die Items der Einkaufsliste an'}</p>
      <ol className="order-list">{order?.requirements.map(r =>
        <li key={r.itemId} data-done={r.completed === r.quantity}>
          {r.itemName} · {r.completed}/{r.quantity}
          {s.hotkeyAssign && <kbd>{formatInputCode(keys[`hotbar${r.targetHotbarSlot}`])}</kbd>}
        </li>)}</ol>
      <div className="shop-game" ref={grid} role="group" aria-label="Quickbuy">
        {s.grid.map((item, index) => {
          const info = getQuickbuyItem(item);
          return <div key={index} data-qb-slot={index} title={info && info.name + ' · ' + info.costLabel || undefined}>
            {config.showSlotCoordinates && <small>{1 + Math.floor(index / 7)} · {index % 7 + 1}</small>}
            {item && <ShopItem item={item} />}
            <b>{info?.shortLabel}</b>
          </div>;
        })}
      </div>
      <p className={'flat-feedback ' + (s.lastFeedback?.type ?? '')}>{s.lastFeedback?.message}</p>
    </div>
  </section>;
}
