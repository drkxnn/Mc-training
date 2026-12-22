import type { DrillBlueprintV1 } from '../../core/scenarios/schema';

export const scoring = {
  entity_hit: 'Gegner treffen', entity_void_kill: 'Gegner ins Void stoßen', target_box_hit: 'Zielbox treffen',
  pearl_land_zone: 'Mit Perle landen', fireball_deflect: 'Feuerball abwehren', clutch_survive: 'Sturz abfangen',
  goal_reached: 'Ziel erreichen', bed_break: 'Bett abbauen',
} satisfies Record<DrillBlueprintV1['rules']['scoreOn'], string>;

export function tagsFor({ rules, entities }: DrillBlueprintV1) {
  const count = entities.bots.length;
  return [rules.mode === 'endless' ? 'Unendlich' : rules.mode === 'timed' ? rules.durationSec + ' s' :
    rules.targetCount + (rules.targetCount === 1 ? ' Ziel' : ' Ziele'),
  scoring[rules.scoreOn], ...(count ? [count + (count === 1 ? ' Bot' : ' Bots')] : [])];
}

export function asCopy(source: DrillBlueprintV1): DrillBlueprintV1 {
  return { ...structuredClone(source), id: crypto.randomUUID(), name: source.name.slice(0, 94).trimEnd() + ' Kopie' };
}

export function forImport(source: DrillBlueprintV1, existing: readonly DrillBlueprintV1[]) {
  return existing.some(b => b.id === source.id) ? asCopy(source) : source;
}

export function downloadJson(drill: DrillBlueprintV1) {
  const file = new Blob([JSON.stringify(drill, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.download = drill.id + '.json';
  a.href = URL.createObjectURL(file);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
