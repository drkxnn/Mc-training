import { BEDWARS_FIREBALL_PROFILE, VANILLA_189_PROFILE } from '../physics/mc189';
import { behaviors, blocks, items, scores, shapes, type DrillBlueprintV1 } from './schema';

const start = { x: 0.5, y: 1, z: 0.5, yaw: 0, pitch: 0 };
const bridge = { type: 'bridge', block: 'solid', min: { x: 0, y: 0, z: -2 }, max: { x: 0, y: 0, z: 24 } } as const;

export const examples: DrillBlueprintV1[] = [
  {
    schemaVersion: 1, id: 'deflect', name: 'Bridge unter Feuerball-Beschuss', tags: ['Bridge'],
    description: 'Schlage anfliegende Feuerbälle mit Linksklick zurück.',
    world: { voidY: -8, playerSpawn: start, primitives: [bridge] },
    loadout: { items: ['sword', 'blocks'], startSlot: 1 },
    entities: { bots: [{ type: 'fireball_shooter', speed: 0, spawn: { ...start, z: 16, yaw: 180 } }] },
    rules: { mode: 'timed', durationSec: 60, onPlayerFall: 'fail_attempt', scoreOn: 'fireball_deflect' },
  },
  {
    schemaVersion: 1, id: 'bow', name: 'Highground-Bogen', tags: ['Aim'],
    description: 'Triff die Zielboxen über der Brücke. Halte die rechte Maustaste mindestens zehn Ticks.',
    world: { voidY: -8, playerSpawn: { ...start, y: 5, pitch: 15 }, primitives: [bridge,
      { type: 'platform', block: 'solid', min: { x: -1, y: 4, z: -1 }, max: { x: 1, y: 4, z: 1 } }] },
    loadout: { items: ['bow'], startSlot: 1, bowDrawRule: 'half', allowMovement: false },
    entities: { bots: [], gridTargets: { size: 1, count: 3, zone: { min: { x: -2, y: 1, z: 14 }, max: { x: 3, y: 4, z: 15 } } } },
    rules: { mode: 'target_count', targetCount: 10, onPlayerFall: 'reset', scoreOn: 'target_box_hit' },
  },
  {
    schemaVersion: 1, id: 'clutch', name: 'Kanten-Clutch', tags: ['Clutch'],
    description: 'Erweitere die Plattform nach dem Rückstoß und bleibe vier Ticks auf dem Boden.',
    world: { voidY: -6, playerSpawn: { ...start, yaw: 180, pitch: 72 }, primitives: [
      { type: 'platform', block: 'solid', min: { x: -2, y: 0, z: -3 }, max: { x: 2, y: 0, z: 0 } }] },
    loadout: { items: ['blocks'], startSlot: 1 },
    entities: { bots: [] },
    rules: { mode: 'endless', startKnockback: { x: 0, y: 0.28, z: 0.32 }, onPlayerFall: 'fail_attempt', scoreOn: 'clutch_survive' },
  },
];

export function promptText() {
  const { simulatedPingMs, ...profile } = VANILLA_189_PROFILE;
  return [
    'Erstelle genau ein DrillBlueprintV1-JSON ohne Markdown oder Code. Nutze nur diese Felder (? optional).',
    'schemaVersion=1, id (1–80 A-Z a-z 0-9 _ -), name, description, tags:string[]. +Y oben, Block 1×1×1. V={x,y,z} ±256, Z={min:V,max:V}, Spawn={x,y,z,yaw,pitch} in Grad (0 nach +Z, Pitch ±90 positiv abwärts).',
    'world={voidY,playerSpawn:Spawn,primitives:[{type:' + shapes.join('|') + ',block:' + blocks.join('|') + ',min:V,max:V}]}. Ganzzahlig inklusiv, max. 16000 Blöcke. platform/bridge flach, wall 1 dick, block min=max. Spawn frei auf Boden.',
    'physics? alle Werte einzeln optional, Ping 0–150 ms: ' + JSON.stringify({ profile, simulatedPingMs, fireballProfile: BEDWARS_FIREBALL_PROFILE }),
    'loadout={items:[' + items.join('|') + '],startSlot (ab 1),allowMovement?:boolean,fireballCooldown?:Ticks,bowDrawRule?:free|half|full}',
    'entities={bots:[{type:' + behaviors.join('|') + ',spawn:Spawn,speed:0..1,baiting?:boolean}],gridTargets?:{zone:Z,size:0.1..8,count:1..32}}. Boxen müssen in die Zone passen.',
    'rules={mode:timed|target_count|endless,durationSec? (bei timed),targetCount? (bei target_count),startKnockback?:V,onPlayerFall:reset|fail_attempt,scoreOn:' + scores.join('|') + ',goalZone?:Z}. Wähle passende Items, Bots und Ziele (Perle braucht goalZone).',
    ...examples.slice(0, 2).map(b => JSON.stringify(b)),
  ].join('\n');
}
