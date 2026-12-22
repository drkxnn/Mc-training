import { normalizeBotSkill, smartBotSkills, BEDWARS_FIREBALL_PROFILE, VANILLA_189_PROFILE, type Vec3 } from '../physics/mc189';
import { createArena } from './arena';
import { behaviors, blocks, items, scores, shapes, timerStarts, type DrillBlueprintV1, type Zone } from './schema';

export const MAX_BLOCKS = 16000;
export const MAX_JSON_LENGTH = 3_000_000;
// Bad imports can contain thousands of invalid cells. Keep feedback bounded,
// including untrusted field names that might otherwise fill an entire dialog.
const MAX_FIELD_ERRORS = 20;

type Check = (v: unknown, path: string, errors: string[]) => void;
export type Validation = { ok: true; value: DrillBlueprintV1; errors: [] } | { ok: false; errors: string[] };
const check = (test: (v: unknown) => boolean, message: string): Check => (v, p, errors) => {
  if (!test(v)) errors.push(p + ' ' + message);
};
const range = (min: number, max: number, integer = false) => check(
  v => typeof v === 'number' && v >= min && v <= max && (!integer || Number.isInteger(v)),
  'muss eine ' + (integer ? 'ganze Zahl' : 'Zahl') + ' sein (' + min + ' bis ' + max + ')');
const oneOf = (values: readonly unknown[]) => check(v => values.includes(v), 'erlaubt nur ' + values.join(' | '));
const label = check(v => typeof v === 'string' && !!v.trim() && v.length <= 100, 'erfordert 1–100 Zeichen');
const bool = oneOf([true, false]);
const optional = (rule: Check): Check => (v, p, errors) => { if (v !== undefined) rule(v, p, errors); };
const object = (fields: Record<string, Check>): Check => (v, p, errors) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    errors.push((p || '$') + ' muss ein Objekt sein');
    return;
  }
  const prefix = p ? p + '.' : '';
  for (const key of Object.keys(v)) {
    if (errors.length >= MAX_FIELD_ERRORS) return;
    if (!Object.hasOwn(fields, key)) errors.push(prefix + key.slice(0, 100) + ' ist kein zulässiges Feld');
  }
  for (const [key, rule] of Object.entries(fields)) {
    if (errors.length >= MAX_FIELD_ERRORS) return;
    rule((v as Record<string, unknown>)[key], prefix + key, errors);
  }
};
const list = (rule: Check, min: number, max: number): Check => (v, p, errors) => {
  if (!Array.isArray(v) || v.length < min || v.length > max) {
    errors.push(p + ' muss ein Array mit ' + min + '–' + max + ' Einträgen sein');
    return;
  }
  for (let i = 0; i < v.length && errors.length < MAX_FIELD_ERRORS; i++) rule(v[i], p + '[' + i + ']', errors);
};
const coords = (value: Check) => ({ x: value, y: value, z: value });
const point = object(coords(range(-256, 256)));
const cell = object(coords(range(-256, 256, true)));
const spawn = object({ ...coords(range(-256, 256)), yaw: range(-360, 360), pitch: range(-90, 90) });
const zone = object({ min: point, max: point });
const ticks = range(0, 1200, true);
const profile = (defaults: object) => object(Object.fromEntries(
  Object.entries(defaults).filter(([k]) => k !== 'simulatedPingMs').map(([k, v]) => {
    let rule = range(0, 4);
    if (typeof v === 'boolean') rule = bool;
    else if (['punchLevel', 'powerLevel', 'cooldownTicks', 'maxHurtResistantTime', 'missPenaltyTicks'].includes(k))
      rule = k.endsWith('Level') ? range(0, 10, true) : ticks;
    else if (k === 'maxAttackClicksPerTick') rule = range(0, 100, true);
    else if (k === 'knockbackFriction') rule = range(1, 10);
    else if (k === 'attackerHitSlowdown') rule = range(0, 1);
    else if (k === 'blastRadius' || k === 'entityReachSurvival') rule = range(0, 16);
    else if (k === 'selfDamage') rule = (v, p, errors) => { if (v !== null) range(0, 100)(v, p, errors); };
    return [k, optional(rule)];
  }),
));

const structure = object({
  schemaVersion: oneOf([1]),
  // Early v1 drills all used the same engine, without an explicit version.
  engineVersion: optional(oneOf(['1.8.9'])),
  id: check(v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(v), 'erfordert 1–80 Zeichen aus A-Z, a-z, 0-9, _ oder -'),
  name: label, description: check(v => typeof v === 'string' && v.length <= 1000, 'muss Text bis 1000 Zeichen sein'),
  tags: list(label, 0, 20),
  world: object({
    primitives: list(object({ type: oneOf(shapes), block: oneOf(blocks), min: cell, max: cell }), 0, 128),
    blocks: optional(list(object({ ...coords(range(-256, 256, true)), block: oneOf(blocks),
      facing: optional(oneOf(['north', 'south', 'west', 'east'])) }), 0, MAX_BLOCKS)),
    voidY: range(-256, 255), playerSpawn: spawn,
  }),
  physics: optional(object({
    profile: optional(profile(VANILLA_189_PROFILE)), fireballProfile: optional(profile(BEDWARS_FIREBALL_PROFILE)),
    simulatedPingMs: optional(range(0, 150)),
  })),
  loadout: object({
    items: list(oneOf(items), 1, 9), startSlot: range(1, 9, true), allowMovement: optional(bool),
    hasteLevel: optional(range(0, 2, true)), efficiencyLevel: optional(range(0, 5, true)),
    fireballCooldown: optional(ticks), bowDrawRule: optional(oneOf(['free', 'half', 'full'])),
  }),
  entities: object({
    bots: list(object({ type: oneOf(behaviors), spawn, speed: range(0, 1), baiting: optional(bool),
      smartBotAi: optional(bool), smartBotSkill: optional(oneOf([...smartBotSkills, 'medium', 'hard'])),
      botStartDelaySec: optional(range(0, 3600)) }), 0, 12),
    gridTargets: optional(object({ zone, size: range(0.1, 8), count: range(1, 32, true) })),
  }),
  rules: object({
    mode: oneOf(['timed', 'target_count', 'endless']), timerStart: optional(oneOf(timerStarts)),
    durationSec: optional(range(1, 3600, true)),
    targetCount: optional(range(1, 10000, true)), startKnockback: optional(object(coords(range(-4, 4)))),
    onPlayerFall: oneOf(['reset', 'fail_attempt']), scoreOn: oneOf(scores), goalZone: optional(zone),
  }),
});

export function validateBlueprint(raw: unknown): Validation {
  const errors: string[] = [];
  structure(raw, '', errors);
  if (errors.length) return { ok: false, errors };
  const b = raw as DrillBlueprintV1;
  const { rules, loadout, entities } = b;
  if (loadout.startSlot > loadout.items.length) errors.push('loadout.startSlot verweist auf einen leeren Slot');
  if (rules.timerStart === 'first_block_placed' && !loadout.items.some(i => i === 'blocks' || i === 'ladder'))
    errors.push('loadout.items benötigt blocks oder ladder für first_block_placed');
  if (rules.mode === 'timed' && !rules.durationSec) errors.push('rules.durationSec fehlt für timed');
  if (rules.mode === 'target_count' && !rules.targetCount) errors.push('rules.targetCount fehlt für target_count');
  const axes: (keyof Vec3)[] = ['x', 'y', 'z'];
  function ordered({ min, max }: Zone, path: string) {
    for (const axis of axes) if (max[axis] < min[axis]) errors.push(path + '.max.' + axis + ' liegt unter min.' + axis);
  }
  let volume = b.world.blocks?.length ?? 0;
  b.world.primitives.forEach((p, i) => {
    const path = 'world.primitives[' + i + ']';
    ordered(p, path);
    const [x, y, z] = axes.map(k => p.max[k] - p.min[k] + 1);
    volume += x * y * z;
    if ((p.type === 'block' && x * y * z !== 1) ||
        (['bridge', 'platform'].includes(p.type) && y !== 1) ||
        (p.type === 'wall' && x !== 1 && z !== 1)) errors.push(path + ' hat ungeeignete Maße für ' + p.type);
  });
  if (volume < 1 || volume > MAX_BLOCKS) errors.push('world.primitives und world.blocks müssen zusammen 1–16000 Blöcke erzeugen');
  const has = (block: string) => b.world.primitives.some(p => p.block === block) || b.world.blocks?.some(c => c.block === block);
  if (rules.scoreOn === 'goal_reached' && !rules.goalZone && !has('goal')) errors.push('goal_reached benötigt goal oder rules.goalZone');
  if (rules.scoreOn === 'bed_break' && !has('bed_head') && !has('bed_foot')) errors.push('bed_break benötigt ein Bett');
  if (rules.goalZone) ordered(rules.goalZone, 'rules.goalZone');
  const grid = entities.gridTargets;
  if (grid) {
    ordered(grid.zone, 'entities.gridTargets.zone');
    if (gridCapacity(grid) < grid.count) errors.push('entities.gridTargets.zone ist zu klein für size und count');
  }
  if (rules.scoreOn === 'target_box_hit') {
    if (!grid) errors.push('entities.gridTargets fehlt für target_box_hit');
    if (!loadout.items.some(i => i === 'bow' || i === 'snowball' || i === 'fireball'))
      errors.push('loadout.items benötigt bow, snowball oder fireball');
  }
  if (rules.scoreOn === 'pearl_land_zone') {
    if (!rules.goalZone) errors.push('rules.goalZone fehlt für pearl_land_zone');
    if (!loadout.items.includes('ender_pearl')) errors.push('loadout.items benötigt ender_pearl');
  }
  if (rules.scoreOn.startsWith('entity_') && !entities.bots.length) errors.push('entities.bots benötigt mindestens einen Bot');
  if (rules.scoreOn === 'fireball_deflect' && !entities.bots.some(bot => bot.type === 'fireball_shooter'))
    errors.push('entities.bots benötigt fireball_shooter');
  if (errors.length) return { ok: false, errors };
  // Keep absent options inheritable from the session and explicit opt-outs intact.
  // Always serialize migrated skills in canonical form, without mutating the import.
  const bots = entities.bots.map(bot => bot.smartBotSkill === undefined ? bot
    : { ...bot, smartBotSkill: normalizeBotSkill(bot.smartBotSkill) });
  return { ok: true, value: { ...b, engineVersion: '1.8.9', entities: { ...entities, bots } }, errors: [] };
}

type Grid = NonNullable<DrillBlueprintV1['entities']['gridTargets']>;
export function gridDimensions({ zone: { min, max }, size }: Grid) {
  return ([max.x - min.x, max.y - min.y, max.z - min.z]).map(d => Math.floor(d / size + 1e-9));
}
export function gridCapacity(grid: Grid) {
  return gridDimensions(grid).reduce((a, b) => a * b, 1);
}

export function validateScenarioHeadless(raw: unknown): Validation {
  const result = validateBlueprint(raw);
  if (!result.ok) return result;
  const b = result.value;
  const errors: string[] = [];
  try {
    const sim = createArena(b);
    const actors = [sim.player, ...sim.entities];
    const path = (i: number) => i ? 'entities.bots[' + (i - 1) + '].spawn' : 'world.playerSpawn';
    actors.forEach((e, i) => {
      if (sim.world.getCollidingBoundingBoxes(e.boundingBox).length) errors.push(path(i) + ' liegt in einem Block');
      if (e.posY <= b.world.voidY) errors.push(path(i) + '.y muss über world.voidY liegen');
    });
    // Separately verify support before the intentional clutch impulse.
    const resting = b.rules.startKnockback ? createArena(b, 0, false) : sim;
    for (let tick = 1; tick <= 40 && !errors.length; tick++) {
      sim.stepTick();
      if (resting !== sim) resting.stepTick();
      actors.forEach((e, i) => {
        if (![e.posX, e.posY, e.posZ].every(Number.isFinite)) errors.push(path(i) + ' erzeugt ungültige Koordinaten');
      });
      if (resting.player.posY <= b.world.voidY) errors.push('world.playerSpawn führt ins Void in Tick ' + tick);
    }
  } catch (e) {
    errors.push('world/physics ungültig – ' + String(e));
  }
  return errors.length ? { ok: false, errors } : result;
}

export function parseScenario(text: string): Validation {
  if (text.length > MAX_JSON_LENGTH) return { ok: false, errors: ['$ überschreitet ' + MAX_JSON_LENGTH + ' Zeichen'] };
  try { return validateScenarioHeadless(JSON.parse(text)); }
  catch (e) { return { ok: false, errors: ['$ ungültiges JSON – ' + String(e).slice(0, 250)] }; }
}
