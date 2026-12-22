import { isTrainingSession } from '../storage/sessionIdentity';
import type { SessionResult } from '../types';
import { analyzeWeaknesses } from './weaknessAnalyzer';

const number = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
// Each BedWars tick spans exactly 0.05 s. Preserve adjacent event times in the report.
function matchTime(ms: number) {
  const seconds = (ms % 60000 / 1000).toLocaleString('de-DE', {
    minimumIntegerDigits: ms >= 60000 ? 2 : 1, maximumFractionDigits: 2,
  });
  return ms >= 60000 ? Math.floor(ms / 60000) + ':' + seconds + ' min' : seconds + ' s';
}
export const duration = (ms: number) => ms >= 60_000
  ? Math.floor(ms / 60_000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0') + ' min'
  : number(ms / 1000) + ' s';

export function modeOf(s: SessionResult) {
  const c = s.metrics.custom ?? {};
  switch (s.moduleId) {
    case 'parkour-trainer': return c.course;
    case 'combat-duel': return c.focus;
    case 'bridge-fight': return c.bot;
    case 'aim-tracking': return c.profile;
    case 'custom-scenarios': return c.scenarioId;
    case 'quickbuy-drill': return c.orderMix;
    case 'block-extensions': return c.variant ?? (c.progressive ? 'progressive' : c.gapBlocks + 'b');
    default: return c.mode;
  }
}

function comparable(a: SessionResult, b: SessionResult) {
  const left = a.metrics.custom ?? {}, right = b.metrics.custom ?? {};
  return isTrainingSession(b) && a.moduleId === b.moduleId && a.id !== b.id && modeOf(a) === modeOf(b) &&
    !!left.endless === !!right.endless && !right.playlistStep && !left.playlistStep &&
    ['goal','mode','profile','durationSec','ordersCount','runLength','practiceSegment','axis','distance','runMode',
      'rounds','weapon','defense','smartBotSkill','smartBotAi','bot','height','gapBlocks','maxLevels',
      'gridVariant','targetSize','minDistance','maxDistance','width','blockLimit'].every(k => left[k] === right[k]);
}

// Endless runs vary in length. Compare accuracy (or best course time) instead
// of cumulative points, and only call a measured improvement a new record.
export function personalBest(result: SessionResult, history: readonly SessionResult[]) {
  const others = history.filter(s => comparable(result, s));
  const c = result.metrics.custom ?? {};
  if (typeof c.raceMs === 'number') {
    const times = others.map(s => s.metrics.custom?.raceMs).filter((v): v is number => typeof v === 'number');
    if (times.length && c.raceMs < Math.min(...times)) return 'Neue persönliche Bestzeit';
  } else if (others.length) {
    if (c.endless) {
      if (others.every(s => s.metrics.accuracyPercent < result.metrics.accuracyPercent)) return 'Neue Bestmarke für Genauigkeit';
    } else if (others.every(s => s.score < result.score)) return 'Neuer persönlicher Punkterekord';
  }
  return null;
}

type Metric = [string, string];
const successNames: Record<string, string> = {
  'bed-break': 'Betten', 'bridge-fight': 'Siege', 'parkour-trainer': 'Zieleinläufe',
  'bridge-rhythm': 'Blöcke', 'clutch-trainer': 'Saves', 'pearl-trainer': 'Landungen',
  'block-extensions': 'Saves', 'quickbuy-drill': 'Käufe', 'hotkey-drill': 'Richtig',
  'fireball-jump': 'Landungen', 'kb-reducing': 'Erfolge', 'custom-scenarios': 'Erfolge',
};
const deltaNames: Record<string, string> = {
  'combat-duel': 'Ø Reset', 'fireball-jump': 'Ø Sprung-Timing', 'bridge-rhythm': 'Ø Taktabweichung',
  'projectile-aim': 'Ø bis Treffer', 'pearl-trainer': 'Ø bis Wurf', 'kb-reducing': 'Ø Timing',
  'cps-drift': 'Streuung', 'quickbuy-drill': 'Ø pro Item',
};
const details: [string, string, string][] = [
  ['avgCps','Ø CPS',''], ['peakCps','Spitze',' CPS'], ['avgDriftPx','Ø Drift',' px'], ['maxDriftPx','Max. Drift',' px'],
  ['stabilityScorePercent','Konstanz',' %'], ['targetHitPercent','Im Ziel',' %'],
  ['spacingPercent','Spacing',' %'], ['combinedPercent','Ziel und Abstand',' %'], ['clickAccuracyPercent','Klicktreffer',' %'],
  ['sprintKbPercent','Sprint-KB',' %'], ['focusedResets','Resets im Fokus',''], ['incoming','Gegentreffer',''],
  ['avgBlocksPerSecond','Tempo',' Blöcke/s'], ['avgPlaceToUnsneakMs','Block bis Loslassen',' ms'],
  ['raceMs','Schnellste Zeit',' ms'], ['falls','Stürze',''], ['checkpoints','Checkpoint',''],
  ['placementCps','Platzierungs-CPS',''], ['avgFallDamage','Fallschaden',''], ['peakPlacementCps','Spitzen-CPS',''],
  ['blocksPerSave','Blöcke pro Save',''], ['avgDistance','Ø Weite',' Blöcke'], ['avgPeakHeight','Ø Höhe',' Blöcke'],
  ['voidKills','Void-Kills',''], ['deflectRatePercent','Abwehrquote',' %'], ['kills','Kills',''],
  ['cleanLandings','Direkt gelandet',''], ['sideWallHits','Seitenwand',''], ['blockClutchSaves','Mit Block gerettet',''],
  ['reductionPercent','KB-Reduktion',' %'], ['avgKnockback','Ø Rückstoß',' Blöcke'], ['perfectPercent','Perfekte Resets',' %'],
  ['avgBedMs','Ø bis Bett',' ms'], ['switchLossTicks','Wechselverlust',' Ticks'], ['airLossTicks','Abbau in der Luft',' Ticks'],
  ['ordersCompleted','Einkäufe',''], ['wrongHotbarMisclicks','Falscher Slot',''], ['combosCompleted','Combos',''],
  ['medianReactionMs','Medianreaktion',' ms'],
];

export function reportFor(s: SessionResult) {
  const m = s.metrics, c = m.custom ?? {};
  if (s.moduleId === 'bedwars') {
    const cards: Metric[] = [
      ['Ergebnis', c.outcome === 'win' ? 'Sieg' : c.outcome === 'loss' ? 'Niederlage' : 'Vorzeitig beendet'],
      ['Match-Dauer', matchTime(s.durationMs)], ['Kills / Tode', c.kills + ' / ' + c.deaths],
      ['Final Kill', c.finals ? 'Ja' : 'Nein'],
    ];
    const extra: Metric[] = [
      ['Bett-Break', typeof c.bedBreakMs === 'number' ? matchTime(c.bedBreakMs) : '–'],
      ['Eigenes Bett', typeof c.bedLostMs === 'number' ? 'Verloren nach ' + matchTime(c.bedLostMs) : 'Intakt'],
      ['Treffer', m.hits + ' / ' + m.totalAttempts],
      ['Treffergenauigkeit', m.totalAttempts ? number(m.accuracyPercent) + ' %' : '–'],
    ];
    return { cards, extra, tips: [] };
  }
  const cards: Metric[] = [
    ['Punkte', number(s.score)], ['Trainingszeit', duration(s.durationMs)],
    [s.moduleId === 'aim-tracking' ? 'Zeit am Ziel' : c.mode === 'cps-static' ? 'Konstanz' : 'Genauigkeit',
      number(m.accuracyPercent) + ' %'],
  ];
  if (s.moduleId === 'cps-drift' && typeof c.avgCps === 'number') cards.push(['Ø CPS', number(c.avgCps)]);
  else if (s.moduleId === 'aim-tracking' && typeof c.spacingPercent === 'number') cards.push(['Spacing', number(c.spacingPercent) + ' %']);
  else cards.push([successNames[s.moduleId] ?? 'Treffer', m.hits + ' / ' + m.totalAttempts]);
  const extra: Metric[] = [];
  if (m.avgDeltaMs !== null && Number.isFinite(m.avgDeltaMs)) {
    const label = c.avgTimingDeltaTicks !== undefined ? 'Ø Timing' : deltaNames[s.moduleId] ?? 'Ø Reaktion';
    extra.push([label, number(m.avgDeltaMs) + ' ms']);
  }
  if (m.bestStreak > 0 && !['aim-tracking','cps-drift'].includes(s.moduleId)) extra.push(['Beste Serie', number(m.bestStreak)]);
  for (const [key,label,unit] of details) {
    const value = c[key];
    if (typeof value === 'number' && !cards.some(([name]) => name === label))
      extra.push([label, number(value) + unit]);
  }

  const [weakness] = analyzeWeaknesses([s], [s.moduleId], 1).top;
  const tips: string[] = [];
  if (s.moduleId === 'cps-drift') {
    if (typeof c.avgDriftPx === 'number') tips.push('Deine Klicks lagen im Mittel ' + number(c.avgDriftPx) + ' px vom Ziel entfernt. ' +
      (c.avgDriftPx > 25 ? 'Verringere das Tempo und halte das Handgelenk ruhig.' : 'Versuche, diesen Abstand bei höherem Tempo zu halten.'));
  } else if (s.moduleId === 'aim-tracking' && typeof c.combinedPercent === 'number') {
    tips.push('Du hattest zugleich Ziel und Abstand während ' + number(c.combinedPercent) + ' % der Zeit unter Kontrolle.');
  } else if (m.bestStreak >= 2) {
    tips.push('Deine längste fehlerfreie Serie umfasste ' + m.bestStreak + ' Aktionen.');
  }
  if (weakness) tips.push(weakness.metric + ' · ' + weakness.detail);
  if (!tips.length) tips.push(m.misses ? 'Bei ' + m.misses + ' Fehlversuchen lohnt es sich, die nächste Runde langsamer zu beginnen und erst nach zwei Erfolgen zu beschleunigen.'
    : m.hits ? 'Alle ' + m.hits + ' gewerteten Aktionen sind gelungen. Versuche dieselbe Präzision bei höherem Tempo.'
    : 'Noch kein gewerteter Treffer. Starte mit einer einzelnen, kontrollierten Aktion.');
  return { cards, extra, tips };
}
