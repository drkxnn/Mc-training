import { soundEngine } from '../../core/audio/soundEngine';
import type { NormalizedInputEvent } from '../../core/types';
import type { Hotbar, Item } from '../../core/ui/hotbar';
import {
  aimedVendor, buy, inReach, MATERIAL, offer, owns, type BedwarsMatch, type Equipment, type Fighter,
  type MatchEvent, type ProductId, type Vendor,
} from '../../core/physics/mc189/bedwars';

export const ITEM_ICONS: Record<Equipment, Item> = {
  sword: 'sword', stick: 'kb_stick', wool: 'wool', wood: 'blocks', ladder: 'ladder', endstone: 'endstone',
  bow: 'bow', fireball: 'fireball', tnt: 'tnt', pearl: 'ender_pearl', gapple: 'gapple',
  pickaxe: 'pickaxe', axe: 'axe', shears: 'shears',
};

export function itemName(side: Fighter, key: Equipment) {
  const { inventory: inv } = side;
  if (key === 'sword') return MATERIAL[inv.sword] + 'schwert' + (side.upgrades.sharpness ? ' · Schärfe I' : '');
  if (key === 'axe' || key === 'pickaxe') return MATERIAL[inv[key]] + (key === 'axe' ? 'axt' : 'spitzhacke');
  return offer(side, key).name;
}

export function itemIcon(side: Fighter, key: Equipment): Item {
  return key === 'sword' ? `${side.inventory.sword}_sword` : ITEM_ICONS[key];
}

export function matchBar(side: Fighter): Hotbar {
  const { inventory } = side;
  const items = side.slots.map(key => key && owns(inventory, key) ? key : null);
  return {
    active: side.activeSlot,
    items: items.map(key => key ? itemIcon(side, key) : 'hand'),
    counts: items.map(key => {
      if (!key) return 0;
      if (key === 'bow') return inventory.arrows || undefined;
      const count = inventory[key];
      return typeof count === 'number' ? count : undefined;
    }),
    names: items.map(key => key ? itemName(side, key) : 'Leer'),
  };
}

export function clockText(ticks: number) {
  const seconds = Math.floor(ticks / 20);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function matchMessage(event: MatchEvent) {
  const local = event.team === 'blue';
  switch (event.type) {
    case 'bed': return local ? 'Dein Bett wurde zerstört. Kein Respawn mehr!' : 'Rotes Bett zerstört!';
    case 'trap': return local ? 'Falle ausgelöst! Rot ist in deiner Basis.' : 'Falle! Du bist blind und verlangsamt.';
    case 'respawn': return local ? 'Du bist zurück.' : 'Rot ist zurück.';
    case 'win': return local ? 'Sieg' : 'Niederlage';
    case 'death': {
      const victim = local ? 'Blau' : 'Rot';
      const text = event.killer ? (local ? 'Rot besiegt dich' : 'Du besiegst Rot')
        : victim + (event.void ? ' fällt ins Void' : ' ist gestorben');
      return text + (event.final ? (event.killer ? ' · Final Kill' : ' · Ausgeschieden') : event.void && event.killer ? ' · Void' : '');
    }
  }
}

export class BedwarsControls {
  menu?: Vendor | 'inventory';
  readonly notices: { tick: number; text: string; danger: boolean }[] = [];
  private readonly off: () => void;
  private readonly offPhysics: () => void;

  constructor(readonly sim: BedwarsMatch) {
    this.off = sim.onMatchEvent(event => {
      const bad = event.type === 'trap' || (event.team === 'blue' && (event.type === 'bed' || event.type === 'death'));
      this.notices.push({ tick: sim.tickCount, text: matchMessage(event), danger: bad });
      if (this.notices.length > 3) this.notices.shift();
      if (event.type === 'bed' || event.type === 'trap') {
        soundEngine.play('countdown');
        soundEngine.play(bad ? 'miss' : 'start', { delaySec: .12 });
        soundEngine.play('countdown', { delaySec: .32 });
      } else if (event.type === 'death') soundEngine.play(bad ? 'miss' : 'hit');
    });
    this.offPhysics = sim.subscribe(e => {
      if (e.type === 'attackHit') soundEngine.play('hit', { volumeScale: .65 });
      if (e.type === 'tntExploded' || e.type === 'fireballExploded') soundEngine.play('miss');
    });
  }

  get side() { return this.sim.sides.blue; }
  get hotbar() { return matchBar(this.side); }
  get menuOpen() { return !!this.menu; }
  closeMenu() { this.menu = undefined; }

  onInput(event: Pick<NormalizedInputEvent, 'action' | 'kind' | 'code'>) {
    if (event.kind === 'up' || this.menu || !this.side.actor.alive) return;
    const { action, code } = event;
    if (action?.startsWith('hotbar')) {
      this.side.activeSlot = Number(action.slice(-1));
    } else if (action === 'useItem') {
      this.menu = aimedVendor(this.sim.map, this.side);
    } else if (action === 'inventory' || (!action && code === 'KeyE')) {
      this.menu = inReach(this.sim.map, this.side, 'shop') ? 'shop' :
        inReach(this.sim.map, this.side, 'upgrades') ? 'upgrades' : 'inventory';
    } else if (!action && code === 'KeyU' && inReach(this.sim.map, this.side, 'upgrades')) {
      this.menu = 'upgrades';
    } else if (!action && code === 'KeyI') {
      this.menu = 'inventory';
    } else if (event.kind === 'wheel') {
      this.side.activeSlot = 1 + (this.side.activeSlot + (code === 'WheelUp' ? 7 : 0)) % 9;
    }
  }

  purchase(id: ProductId, bulk: boolean, slot?: number) {
    const result = buy(this.sim.map, this.side, id, bulk, slot);
    soundEngine.play(result.ok ? 'hit' : 'miss', { volumeScale: .6 });
    return result;
  }

  dispose() {
    this.off();
    this.offPhysics();
  }
}
