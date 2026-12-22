import { useState, type KeyboardEvent } from 'react';
import { IngameScoreboard, useIngameScoreboard } from '../../core/ui/IngameScoreboard';
import { bedwarsScoreboard, clockText } from './scoreboard';
import { Crosshair } from '../../ui/Crosshair';
import { formatInputCode } from '../../core/input/inputManager';
import { useAppStore } from '../../core/storage/appStore';
import { Dialog } from '../../core/ui/HubElements';
import { McHotbar } from '../../core/ui/McHotbar';
import { ItemIcon } from '../../core/ui/ItemIcons';
import {
  ARMOR_POINTS, assignSlot, CATEGORIES, EAT_TICKS, EQUIPMENT, inReach, MATERIAL, offer, owns, PRODUCT_IDS,
  QUICK_BUY, RESOURCES, RESOURCE_NAMES, TEAMS, type Fighter, type Offer, type Resource, type Wallet,
} from '../../core/physics/mc189/bedwars';
import { ITEM_ICONS, itemIcon, itemName, quickBuySlot, type BedwarsControls } from './controls';

const colors = { iron: '#d3e2f0', gold: '#ffc34c', diamond: '#57dcfa', emerald: '#38de99' };
export function ResourceIcon({ resource }: { resource: Resource }) {
  const gem = resource === 'diamond' || resource === 'emerald';
  return <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill={colors[resource]}
    stroke="#233650" strokeLinejoin="round" strokeWidth="1.5">
    {gem ? <>
      <path d="M2 9 7 3h10l5 6-10 12Z" />
      <path opacity=".5" fill="white" d="M2 9h20M12 3 8 9l4 12 4-12Z" />
    </> : <>
      <path d="m1 14 4-6 10-4 5 2 3 7-13 7-9-3Z" />
      <path d="m5 8 6 2 9-4m-9 4-1 10" fill="none" /><path d="m11 10 9-4 3 7-13 7Z" stroke="none" fill="#171c34" opacity=".19" />
    </>}
  </svg>;
}

export function WalletStrip({ wallet, names = false }: { wallet: Wallet; names?: boolean }) {
  return <div className="bw-wallet">{RESOURCES.map(resource => <span key={resource}
    title={RESOURCE_NAMES[resource]} aria-label={wallet[resource] + ' ' + RESOURCE_NAMES[resource]}>
    <ResourceIcon resource={resource} /><b>{wallet[resource]}</b>{names && <small>{RESOURCE_NAMES[resource]}</small>}
  </span>)}</div>;
}

function Hearts({ side }: { side: Fighter }) {
  const extra = Math.ceil(side.absorption / 2);
  return <div className="bw-hp" aria-label={Math.ceil(side.hp) + ' HP und ' + Math.ceil(side.absorption) + ' Absorption'}>
    {Array.from({ length: 10 + extra }, (_, i) => {
      const ratio = Math.min(1, Math.max(0, i < 10 ? side.hp / 2 - i : side.absorption / 2 - i + 10));
      const shape = 'M1 3h2V1h4v2h2V1h4v2h2v5h-2v2h-2v2H9v2H7v-2H5v-2H3V8H1Z';
      return <svg viewBox="0 0 16 15" key={i} aria-hidden="true">
        <path d={shape} fill="#354356" />
        <path d={shape} style={{ clipPath: 'inset(0 ' + (1 - ratio) * 100 + '% 0 0)' }} fill={i < 10 ? '#ff5d65' : '#ffc746'} />
        <path d={shape} fill="none" stroke="#1b2032" strokeWidth="1.1" />
        {ratio > .25 && <path d="M3 4h3v2H3Z" fill="#fff" opacity=".8" />}
      </svg>;
    })}
  </div>;
}

function Gear({ side }: { side: Fighter }) {
  const { armor } = side.inventory;
  return <span className="bw-gear"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"
    fill={{ leather: '#d69666', iron: colors.iron, diamond: colors.diamond }[armor]} stroke="#233044" strokeWidth="1.6">
    <path d="M2 7 7 3q5 7 10 0l5 4-2 6-3-1v9H7v-9l-3 1Z" />
  </svg>{MATERIAL[armor]} · {ARMOR_POINTS[armor]}/20{side.upgrades.protection > 0 && ' +' + side.upgrades.protection}</span>;
}

function Bed({ side }: { side: Fighter }) {
  const active = side.bedAlive;
  return <span className="bw-bed" aria-label={(side.team === 'blue' ? 'Blau' : 'Rot') + (active ? ' mit Bett' : ' ohne Bett')}>
    <svg viewBox="0 0 32 22" width="27" height="18" aria-hidden="true" stroke="#112039" strokeLinejoin="round">
      <path fill={active ? side.team === 'blue' ? '#599eff' : '#ff6470' : '#758398'} d="M2 10h4V6h20l4 4v6H2Z" />
      <path fill="#f2f6ff" d="M4 10V5h9v5Z" /><path fill="#bf9266" d="M2 3h3v11h23v-3h2v9h-3v-3H5v3H2Z" />
      {!active && <path stroke="#fff" strokeWidth="2.5" d="m8 2 16 18m0-18L8 20" />}
    </svg>
    {side.team === 'blue' ? 'Blau' : 'Rot'}
  </span>;
}

export function BedwarsHud({ controls, close }: { controls: BedwarsControls; close: () => void }) {
  const { sim, side, hotbar } = controls, { tickCount: tick, map } = sim;
  const keys = useAppStore(s => s.keybinds);
  const showBoard = useIngameScoreboard();
  const localShop = inReach(map, side, 'shop'), upgrades = inReach(map, side, 'upgrades');
  const item = side.held;
  const help = item === 'gapple' ? 'Zum Essen gedrückt halten' : item === 'bow' ? side.inventory.arrows + ' Pfeile' : '';
  return <>
    <div className="bw-hud">
      {side.trapTicks > 0 && <div className="bw-blind" />}
      {showBoard ? <IngameScoreboard {...bedwarsScoreboard(sim)} /> : <div className="bw-board bw-glass">
        {TEAMS.map(team => <Bed key={team} side={sim.sides[team]} />)}
        <time>{clockText(tick)}</time>
      </div>}
      <div className="bw-stash bw-glass"><WalletStrip wallet={side.inventory.resources} /></div>
      <div className="bw-notices" role="status">{controls.notices.filter(n => tick - n.tick < 75)
        .map((n, i) => <span className="bw-glass" data-danger={n.danger} data-banner={n.banner}
          key={n.tick + '-' + i}>{n.text}</span>)}</div>
      {side.respawnAt !== null ? <div className="bw-spectator bw-glass">
        <small>Zuschauer</small><strong>Respawn in {Math.ceil((side.respawnAt - tick) / 20)} s</strong></div> : <>
        <Crosshair />
        <div className="bw-bottom">
          {(localShop || upgrades) && <div className="bw-hint bw-glass">
            {localShop && <span><kbd>{formatInputCode(keys.inventory)}</kbd> Item-Shop</span>}
            {upgrades && <span><kbd>U</kbd> Upgrades</span>}
            <span><kbd>I</kbd> Inventar</span>
          </div>}
          {side.trapTicks > 0 && <span className="bw-glass">Blindheit · Langsamkeit · {Math.ceil(side.trapTicks / 20)} s</span>}
          {!!item && <span className="bw-active">{itemName(side, item)}{help && ' · ' + help}</span>}
          {!!side.eatTicks && <progress aria-label="Essen" value={side.eatTicks} max={EAT_TICKS} />}
          <div className="bw-health bw-glass"><Hearts side={side} /><Gear side={side} /></div>
        </div>
        <McHotbar {...hotbar} />
      </>}
    </div>
    {controls.menu && <Shop controls={controls} close={close} />}
  </>;
}

function ProductIcon({ product: { id, item } }: { product: Offer }) {
  if (id === 'ironSword' || id === 'stoneSword' || id === 'sharpness')
    return <ItemIcon item={id === 'ironSword' ? 'iron_sword' : id === 'stoneSword' ? 'stone_sword' : 'sword'} />;
  if (item) return <ItemIcon item={ITEM_ICONS[item]} />;
  if (id === 'haste') return <ItemIcon item="pickaxe" />;
  return <svg viewBox="0 0 32 32" width="75%" aria-hidden="true" stroke="#233650" strokeLinejoin="round" strokeWidth="2">
    {id === 'arrows' ? <path fill="#eed4ad" d="m4 26 3-6 2 1L22 8l-1-2 7-2-2 8-2-2-13 13 1 2-6 3Z" />
      : id === 'healPool' ? <path fill="#53d5a5" d="M11 3h10v8h8v10h-8v8H11v-8H3V11h8Z" />
      : id === 'trap' ? <><path fill="#f7ad4c" d="M4 23q4-3 4-11a8 8 0 0 1 16 0q0 8 4 11Z" /><path d="M13 26h6" /></>
      : id === 'protection' ? <path fill="#779ee4" d="m4 7 12-4 12 4v11L16 29 4 18Z" />
      : <path fill={id === 'ironArmor' ? colors.iron : colors.diamond} d="M3 9 10 4q6 8 12 0l7 5-2 8-4-1v12H9V16l-4 1Z" />}
  </svg>;
}

const tabs = ['Schnellkauf', ...CATEGORIES, 'Team', 'Inventar'] as const;
type Tab = typeof tabs[number];

function Shop({ controls, close }: { controls: BedwarsControls; close: () => void }) {
  const { side, sim } = controls;
  const [tab, select] = useState<Tab>(controls.menu === 'shop' ? 'Schnellkauf' : controls.menu === 'upgrades' ? 'Team' : 'Inventar');
  const [target, setTarget] = useState<number>();
  const [message, feedback] = useState('');
  const canShop = inReach(sim.map, side, 'shop'), canUpgrade = inReach(sim.map, side, 'upgrades');
  const inventory = tab === 'Inventar';
  const quick = tab === 'Schnellkauf';
  const products = (quick ? QUICK_BUY : PRODUCT_IDS).map(id => offer(side, id))
    .filter(p => tab === 'Schnellkauf' || p.category === tab);
  const unavailable = !inventory && (tab === 'Team' ? !canUpgrade : !canShop);

  function purchase(product: Offer, bulk: boolean, slot = target) {
    const result = controls.purchase(product.id, bulk, slot);
    if (result.ok) {
      feedback((result.quantity > 1 ? result.quantity + ' × ' : '') + product.name + ' gekauft'
        + (slot && product.item ? ' · Platz ' + slot : ''));
      setTarget(undefined);
    } else feedback(result.reason === 'range' ? 'Händler außer Reichweite' : result.reason === 'maxed' ? 'Bereits ausgerüstet'
      : 'Es fehlen ' + product.missing + ' ' + RESOURCE_NAMES[product.currency]);
  }

  function onQuickBuy(event: KeyboardEvent<HTMLDivElement>) {
    if (!quick || !controls.menuOpen || unavailable) return;
    const slot = quickBuySlot(event.nativeEvent);
    if (!slot) return;
    const grid = event.currentTarget;
    const button = grid.querySelector<HTMLButtonElement>('[data-quick]:hover')
      ?? grid.querySelector<HTMLButtonElement>('[data-quick]:focus');
    if (!button || button.disabled) return;
    const product = products[Number(button.dataset.quick)];
    if (!product) return;
    event.preventDefault();
    event.stopPropagation();
    purchase(product, event.shiftKey, slot);
  }

  return <div onKeyDown={onQuickBuy}>
    <Dialog title={inventory ? 'Inventar' : tab === 'Team' ? 'Team-Upgrades' : 'Item-Shop'} close={close} className="bw-shop">
      <div className="dialog-body">
        <WalletStrip wallet={side.inventory.resources} names />
        <nav aria-label="Shop-Kategorien">{tabs.map(t => <button key={t} aria-pressed={t === tab}
          disabled={t === 'Team' ? !canUpgrade : t !== 'Inventar' && !canShop}
          onClick={() => { select(t); feedback(''); }}>{t}</button>)}</nav>
        <div className="bw-grid">
          {inventory ? EQUIPMENT.filter(k => owns(side.inventory, k)).map(k =>
            <button key={k} onClick={() => {
              const slot = target ?? side.activeSlot;
              assignSlot(side, k, slot);
              feedback(itemName(side, k) + ' auf Platz ' + slot);
              setTarget(undefined);
            }}>
              <span className="bw-picture"><ItemIcon item={itemIcon(side, k)} /></span>
              <strong>{itemName(side, k)}</strong>
              <small>{side.slots.includes(k) ? 'Platz ' + (side.slots.indexOf(k) + 1) : 'Im Inventar'}</small>
            </button>) : products.map((product, index) => <button key={product.id} data-quick={quick ? index : undefined}
            aria-label={product.name + ' · ' + product.price + ' ' + RESOURCE_NAMES[product.currency]}
            disabled={product.maxed || unavailable} data-short={product.missing > 0}
            onClick={e => purchase(product, e.shiftKey)}>
            <span className="bw-picture"><ProductIcon product={product} /></span>
            <strong>{(product.amount ?? 1) > 1 && product.amount + ' × '}{product.name}</strong>
            {product.detail && <small>{product.detail}</small>}
            <span className="bw-price">{product.maxed ? 'Erworben' : <>
              <ResourceIcon resource={product.currency} /> {product.price} {RESOURCE_NAMES[product.currency]}
            </>}</span>
          </button>)}
        </div>
        <div className="bw-belt">
          <div role="status">{!side.actor.alive ? 'Respawn läuft' : unavailable ? 'Händler außer Reichweite' : message ||
            (inventory ? 'Wähle zuerst einen Platz, dann einen Gegenstand.' : 'Shift + Klick kauft die größte mögliche Menge.')}</div>
          <McHotbar {...controls.hotbar} inline target={target} onSelect={slot => {
            setTarget(slot === target ? undefined : slot);
            feedback(slot === target ? '' : 'Nächstes Item auf Platz ' + slot);
          }} />
          <small>{quick ? 'Artikel anvisieren oder fokussieren und mit 1–9 auf den Platz kaufen.'
            : 'Hotbar-Platz anklicken, um Käufe dort abzulegen.'} Das Match läuft weiter.</small>
        </div>
      </div>
      <footer className="dialog-actions">
        <button className="hub-btn primary" type="button" onClick={close}>Weiterspielen · E / Esc</button>
      </footer>
    </Dialog>
  </div>;
}
