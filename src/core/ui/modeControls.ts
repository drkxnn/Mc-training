import { smartBotLabels } from '../physics/mc189';
import { defenses, tiers } from '../../modules/bed-break/engine';
import { courses, type CourseId } from '../../modules/parkour-trainer/courses';
import type { TrainingId } from './modeCatalog';

type Value = string | boolean | number | null;
type Choice = [Value, string];
interface Base {
  key: string;
  label: string;
  when?: [string, ...Value[]];
  advanced?: boolean;
}
export type Control = Base & (
  | { kind: 'choice'; choices: Choice[] }
  | { kind: 'toggle' }
  | { kind: 'range'; min: number; max: number; step: number }
);

const pick = (key: string, label: string, choices: Choice[] | Record<string, string>, when?: Base['when']): Control =>
  ({ kind: 'choice', key, label, choices: Array.isArray(choices) ? choices : Object.entries(choices), when });
const toggle = (key: string, label: string, when?: Base['when']): Control => ({ kind: 'toggle', key, label, when });
const range = (key: string, label: string, min: number, max: number, step = 1, when?: Base['when']): Control =>
  ({ kind: 'range', key, label, min, max, step, when });
const advanced = (...controls: Control[]) => controls.map(c => ({ ...c, advanced: true }));
const series = (values: number[], unit: string): Choice[] => values.map(v => [v, v ? v + ' ' + unit : 'Unendlich']);
const attempts = pick('goal', 'Laufziel', [['endless', 'Unendlich'], [10, '10 Versuche'], [20, '20 Versuche']]);
const bots = [
  toggle('smartBotAi', 'Smart-Bot aktivieren'),
  pick('smartBotSkill', 'Bot-Stufe', smartBotLabels, ['smartBotAi', true]),
];
const width = pick('width', 'Brückenbreite', [[1, '1 Block'], [2, '2 Blöcke']]);
const fireball = (custom = false) => {
  const when: Base['when'] = custom ? ['fireballPreset', 'custom'] : undefined;
  return advanced(
    range('fireballProfile.launchSpeed', 'Flugtempo', .2, 2.5, .05, when),
    range('fireballProfile.blastRadius', 'Explosionsradius', 1, 8, .1, when),
    range('fireballProfile.horizontalForce', 'Horizontaler Schub', .2, 4, .05, when),
    range('fireballProfile.verticalForce', 'Vertikaler Schub', .2, 3, .05, when),
    ...(custom ? [range('fireballProfile.cooldownTicks', 'Abklingzeit in Ticks', 0, 60, 1, when),
      toggle('fireballProfile.breakPlacedBlocks', 'Gesetzte Blöcke zerstören', when)] : []),
  );
};

// The first control supplies the preview label. Keys are fixed here, never supplied by saved data.
export function controlsFor(id: TrainingId, mode: string): Control[] {
  switch (id) {
    case 'bedwars':
      return [
        pick('skill', 'Bot-Stufe', smartBotLabels),
        pick('speed', 'Generator-Speed', { fast: 'Fast Iron', slow: 'Slow Iron' }),
        pick('arena', 'Map-Variante', { classic: 'Classic Rush', standard: 'Standard Arena' }),
        toggle('defense', 'Mit Bett-Defense starten'),
        ...(mode === 'endless-duels' ? [toggle('autoRematch', 'Automatisches Rematch nach 6 Sekunden')] : []),
      ];
    case 'bridge-rhythm':
      return [
        ...(mode === 'target-race' ? [
          pick('raceEndless', 'Laufziel', [[true, 'Unendlich'], [false, 'Feste Distanz']]),
          pick('distance', 'Distanz', series([16,32,48,64], 'Blöcke'), ['raceEndless', false]),
          toggle('showPbGhost', 'Bestzeit-Geist', ['raceEndless', false]),
        ] : [pick('goal', 'Laufziel', { endless: 'Unendlich', '30s': '30 s', '60s': '60 s', '50blocks': '50 Blöcke' })]),
        pick('axis', 'Achse', { straight: 'Gerade', diagonal: 'Diagonal' }),
        ...(mode === 'paced-bridge' ? [range('blocksPerSecond', 'Blöcke pro Sekunde', 3, 6.5, .1)] : []),
      ];
    case 'combat-duel':
      return [
        pick('goal', 'Laufziel', { endless: 'Unendlich', '20s': '20 s', '30s': '30 s', '60s': '60 s',
          '20hits': '20 Treffer', '40hits': '40 Treffer' }),
        ...bots, pick('bot', 'Bewegungsmuster', { approach: 'Direkter Anlauf', strafe: 'Strafing', trade: 'Schlagabtausch' }),
        toggle('proximityCounterHit', 'Gegentreffer bei zu wenig Abstand'),
        range('proximityHitRange', 'Mindestabstand', 1.2, 3, .1, ['proximityCounterHit', true]),
        ...advanced(range('profile.knockbackHorizontal', 'Horizontaler Rückstoß', 0, 1, .01),
          range('profile.knockbackVertical', 'Vertikaler Rückstoß', 0, .4, .01),
          range('profile.knockbackExtraHorizontal', 'Sprint-Bonus', 0, 1, .01),
          range('profile.knockbackFriction', 'Reibung', 1, 4, .01)),
      ];
    case 'aim-tracking':
      return [pick('durationSec', 'Laufziel', series([0,20,30,60], 's')),
        toggle('clickTracking', 'Klicktreffer erfassen'), toggle('autoSprint', 'Automatisch sprinten'),
        toggle('enemyKnockback', 'Gegner zurückstoßen'), toggle('showHitboxes', 'Hitbox anzeigen'),
        toggle('showExpanded', 'Erweiterte Hitbox', ['showHitboxes', true])];
    case 'clutch-trainer':
      if (mode === 'water-mlg' || mode === 'ladder-clutch') return [attempts, range('height', 'Fallhöhe', 15, 40)];
      return [attempts, pick('direction', 'Richtung', { zufällig: 'Zufällig', links: 'Links', rechts: 'Rechts' }),
        ...(mode !== 'fireball-splash' ? [toggle('sprint', 'Sprint-Rückstoß')] : []),
        range('strength', 'Rückstoß', .5, 1.5, .1), range('length', 'Brückenlänge', 5, 25), range('height', 'Höhe', 4, 20)];
    case 'fireball-jump':
      return [attempts, ...(mode === 'tnt-jump' ? [range('tntGap', 'Lücke', 12, 24), range('tntHeight', 'Höhenunterschied', 0, 5)]
        : [mode === 'highground' ? range('height', 'Höhenunterschied', 3, 8) : range('gap', 'Lücke', 8, 18), ...fireball()]),
        toggle('progressive', 'Nach jedem Erfolg einen Block weiter'), toggle('requireSwitch', 'Hotbar-Wechsel erforderlich')];
    case 'bridge-fight':
      return [pick('mode', 'Laufziel', { endless: 'Unendlich', 'first-to-5': 'Bis 5 Siege', 'first-to-10': 'Bis 10 Siege', timed: '60 s' }),
        ...bots, width, range('length', 'Brückenlänge', 20, 36),
        toggle('limited', 'Blöcke pro Runde begrenzen'), range('blockLimit', 'Blöcke pro Runde', 1, 64, 1, ['limited', true])];
    case 'kb-reducing':
      return [
        ...(mode === 'stationary-infinity' ? [pick('goal', 'Laufziel', { endless: 'Unendlich' }),
          range('threshold', 'Grenze für Serien in Blöcken', .25, 4, .25)] :
          [attempts, ...bots, width, pick('rhythm', 'Rhythmus', { signal: 'Fest mit Signal', variable: 'Variabel ohne Signal' })]),
        ...(['cps-reduce','stationary-infinity'].includes(mode) ? [
          pick('hit', 'Treffer des Bots', { normal: 'Normal', sprint: 'Sprint', stick: 'KB-Stick I' })] : []),
        ...(mode === 'jump-reset' ? [] : [pick('weapon', 'Waffe', { sword: 'Schwert', kb_stick: 'KB-Stick I' }),
          pick('server', 'Klicks', { unlimited: 'Unbegrenzt', capped: '1 Klick pro Tick' })]),
      ];
    case 'parkour-trainer': {
      const segments = courses[mode as CourseId].segments;
      return [pick('mode', 'Laufziel', { endless: 'Unendlich', timed: 'Zeitlauf bis ins Ziel' }),
        pick('practiceSegment', 'Abschnitt', [[-1, 'Ganzer Kurs'],
          ...segments.map((s, i): Choice => [i, (i + 1) + ' · ' + s.hint])], ['mode', 'endless']),
        toggle('showPbGhost', 'Bestzeit-Geist anzeigen')];
    }
    case 'bed-break':
      return [attempts, pick('defense', 'Verteidigung', defenses),
        ...(mode === 'block-in-pressure' ? [...bots, range('botDelaySec', 'Bot-Start in Sekunden', 0, 15, .5)] : []),
        pick('spawnMode', 'Start', { distance: 'Brücke mit Abstand', high_island: 'Insel darüber' }),
        range('distance', 'Abstand', 10, 18, 1, ['spawnMode', 'distance']),
        range('height', 'Höhe', 6, 10, 1, ['spawnMode', 'high_island']),
        ...advanced(pick('pickaxe', 'Spitzhacke', tiers), pick('axe', 'Axt', tiers),
          range('efficiency', 'Effizienz', 0, 5), range('haste', 'Eile', 0, 2))];
    case 'block-extensions':
      return [attempts, range('gapBlocks', 'Startabstand', 5, 12),
        pick('blockLimit', 'Blöcke pro Sprung', [['unlimited','Unbegrenzt'], ...series([2,3,5], 'Blöcke')]),
        range('heightOffset', 'Höhenunterschied', -4, 3), range('lateralOffset', 'Seitlicher Versatz', 0, 4)];
    case 'cps-drift':
      return [pick('cpsDurationSec', 'Laufziel', series([0,5,10,15,30], 's')),
        pick('cpsButton', 'Klicktaste', { attack: 'Angreifen', useItem: 'Benutzen' })];
    case 'hotkey-drill':
      return [pick('runLength', 'Laufziel', { endless: 'Unendlich', 'time-30': '30 s', 'time-60': '60 s',
        'prompts-20': '20 Aufgaben', 'prompts-40': '40 Aufgaben', 'prompts-60': '60 Aufgaben' }),
        pick('errorMode', 'Nach einem Fehler', { 'must-correct': 'Erneut versuchen', advance: 'Weiter zur nächsten Aufgabe' }),
        toggle('weaknessFocus', 'Schwächere Slots häufiger üben'), toggle('sneakHoldRequired', 'Sneak gedrückt halten'),
        toggle('showSlotHint', 'Tastenhinweis einblenden')];
    case 'quickbuy-drill':
      return [pick('ordersCount', 'Laufziel', series([0,5,10,15], 'Einkäufe')),
        toggle('hotkeyAssign', 'Mit Hotbar-Taste zuweisen'), toggle('showSlotCoordinates', 'Rasterpositionen anzeigen')];
    case 'projectile-aim': return projectileOptions(mode);
    case 'pearl-trainer': return pearlOptions(mode);
  }
}

function projectileOptions(mode: string): Control[] {
  const deflect = mode === 'fireball-deflect';
  return [
    pick('goalType', 'Laufziel', { endless: 'Unendlich', duration: 'Zeitlimit', targets: 'Zielanzahl' }),
    pick('durationSec', 'Dauer', series([30,60], 's'), ['goalType','duration']),
    pick('targetGoal', 'Anzahl', series([15,30], 'Ziele'), ['goalType','targets']),
    ...(deflect ? [range('deflectIntervalMs', 'Intervall in ms', 1200, 3500, 50),
      toggle('deflectVariableInterval', 'Unregelmäßiger Abstand')] : [
      pick('weapon', 'Waffe', { bow: 'Bogen', snowball: 'Schneeball', fireball: 'Feuerball', mix: 'Wechsel über Hotbar' }),
      pick('bowDrawRule', 'Bogenspannung', { full: 'Voll', half: 'Halb', free: 'Frei' }, ['weapon','bow','mix']),
    ]),
    ...(mode === 'grid-targets' ? [
      pick('gridVariant', 'Raster', { 'single-flick': 'Einzelziel', gridshot: 'Mehrere Ziele' }),
      pick('gridTargetCount', 'Ziele', [[3,'3'],[4,'4']], ['gridVariant','gridshot']),
      range('targetSize', 'Zielgröße', .5, 1.5, .05),
      ...advanced(range('zoneWidth', 'Breite', 6, 24), range('zoneHeight', 'Höhe', 3, 12), range('zoneDepth', 'Tiefe', 0, 12)),
    ] : mode === 'bridge-runner' ? [
      pick('bridgeOrientation', 'Brückenverlauf', { lateral: 'Quer', straight: 'Gerade', diagonal: 'Diagonal', sloped: 'Ansteigend' }),
      pick('runnerPattern', 'Laufmuster', { walk: 'Gehen', sprint: 'Sprint', 'sprint-jump': 'Sprint-Jump', 'ninja-rhythm': 'Ninja-Rhythmus' }),
      toggle('runnerBaiting', 'Richtungswechsel antäuschen')] : []),
    toggle('allowMovement', 'Bewegung erlauben'), toggle('showProjectileTrails', 'Flugbahnen anzeigen'),
    toggle('showHitboxes', 'Hitboxen anzeigen'),
    ...advanced(range('minDistance', 'Mindestdistanz', 8, 45), range('maxDistance', 'Maximaldistanz', 8, 45),
      range('elevationOffset', 'Höhenversatz', -10, 15), toggle('disableRandomSpread', 'Streuung ausschalten'),
      pick('fireballPreset', 'Feuerball-Profil', { bedwars: 'BedWars', 'bedwars-high-kb': 'Hoher Rückstoß',
        'vanilla-throwable': 'Vanilla', custom: 'Benutzerdefiniert' }),
      toggle('fireballCooldownEnabled', 'Feuerball-Abklingzeit')),
    ...fireball(true),
  ];
}

function pearlOptions(mode: string): Control[] {
  const rounds = series([0,5,10,15,20,25,30], 'Versuche');
  const controls = mode === 'progressive-platforms' ? [
    pick('progressive.endless', 'Laufziel', [[true,'Unendlich'], [false,'Bis zum letzten Level']]),
    range('progressive.startLevel', 'Startlevel', 1, 12), range('progressive.maxLevels', 'Letztes Level', 3, 12),
    range('progressive.livesPerLevel', 'Leben je Level (0 = unbegrenzt)', 0, 10, 1, ['progressive.endless',false]),
    toggle('progressive.randomizeLateral', 'Seitlichen Versatz variieren'),
  ] : mode === 'void-clutch' ? [
    pick('voidClutch.rounds', 'Laufziel', rounds),
    pick('voidClutch.entryMode', 'Start', { 'knockback-bridge': 'Rückstoß auf der Brücke', freefall: 'Freier Fall' }),
    pick('voidClutch.targetStructure', 'Ziel', { island: 'Insel', bridge: 'Brücke' }),
    toggle('voidClutch.blockClutchEnabled', 'Mit Blöcken retten'),
    toggle('voidClutch.startFacingAway', 'Mit dem Rücken zum Ziel starten'),
    ...advanced(range('voidClutch.bridgeHeightOffset', 'Höhenunterschied', -10, 15),
      range('voidClutch.knockbackHorizontal', 'Horizontaler Rückstoß', .4, 1.1, .01, ['voidClutch.entryMode','knockback-bridge']),
      range('voidClutch.knockbackVertical', 'Vertikaler Rückstoß', .2, .55, .01, ['voidClutch.entryMode','knockback-bridge']),
      range('voidClutch.freefallDropOffset', 'Fallhöhe', 1, 7, 1, ['voidClutch.entryMode','freefall'])),
  ] : [
    pick('obstacleArc.rounds', 'Laufziel', rounds),
    pick('obstacleArc.obstacleType', 'Hindernis', { wall: 'Mauer', 'elevated-bridge': 'Hochbrücke' }),
    pick('obstacleArc.flickTimerSec', 'Wurfzeit', [[0,'Ohne Limit'], ...series([1.5,2.5,4], 's')]),
    toggle('obstacleArc.requireHotbarSwitch', 'Hotbar-Wechsel erforderlich'),
    ...advanced(range('obstacleArc.wallHeight', 'Hindernishöhe', 4, 12), range('obstacleArc.wallDistanceRatio', 'Position', .35, .65, .05),
      range('obstacleArc.targetDistance', 'Distanz', 16, 44), range('obstacleArc.targetElevation', 'Zielhöhe', -5, 5),
      pick('obstacleArc.targetSize', 'Plattformgröße', series([1,2,3,5], 'Blöcke'))),
  ];
  return [...controls, pick('runMode', 'Wertung', { score: 'Mit Punkten', practice: 'Übung' }),
    toggle('showArcPreview', 'Flugbahn vor dem Wurf anzeigen', ['runMode','practice']),
    toggle('showPostThrowTrail', 'Flugspur nach dem Wurf'), toggle('disableRandomSpread', 'Streuung ausschalten'),
    ...advanced(range('hotbar.swordSlot', 'Schwert-Slot', 1, 9), range('hotbar.pearlSlot', 'Perlen-Slot', 1, 9),
      range('hotbar.blocksSlot', 'Block-Slot', 1, 9))];
}

export function accepts(control: Control, value: unknown) {
  switch (control.kind) {
    case 'choice': return control.choices.some(([v]) => v === value);
    case 'toggle': return typeof value === 'boolean';
    case 'range': return typeof value === 'number' && value >= control.min && value <= control.max &&
      Math.abs((value - control.min) / control.step - Math.round((value - control.min) / control.step)) < .00001;
  }
}
