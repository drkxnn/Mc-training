import { smartBotLabels } from '../../core/physics/mc189/botAi';
import { nextGeneratorEvent, type BedwarsMatch, type Fighter } from '../../core/physics/mc189/bedwars';
import type { ScoreboardData } from '../../core/ui/IngameScoreboard';

export function clockText(ticks: number, countdown = false) {
  const seconds = Math.max(0, countdown ? Math.ceil(ticks / 20) : Math.floor(ticks / 20));
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}

export function teamStatus(side: Fighter) {
  return side.bedAlive ? '✓' : side.actor.alive || side.respawnAt !== null ? '1' : '✗';
}

function upgradesText({ sharpness, protection, haste, trap, healPool }: Fighter['upgrades']) {
  const roman = ['', 'I', 'II', 'III', 'IV'];
  return [
    sharpness && 'Sharp I', protection > 0 && 'Prot ' + roman[protection],
    haste > 0 && 'Eile ' + roman[haste], trap && 'Trap', healPool && 'Heilbrunnen',
  ].filter(Boolean).join(' · ');
}

export function bedwarsScoreboard({ sides: { blue, red }, macro, tickCount }: BedwarsMatch): ScoreboardData {
  const event = nextGeneratorEvent(tickCount);
  const opponent = macro ? smartBotLabels[macro.skill] : 'Spieler';
  return {
    title: 'BED WARS 1v1',
    rows: [
      ['Spielzeit', clockText(tickCount), 'gold'],
      event ? [(event.resource === 'diamond' ? 'Dia ' : 'Smaragd ') + event.tier + ' in',
        clockText(event.tick - tickCount, true), event.resource === 'diamond' ? 'cyan' : 'green']
        : ['Generatoren', 'Stufe III', 'cyan'],
      ['B Blau', teamStatus(blue) + ' (DU)', 'blue'],
      ['R Rot', teamStatus(red) + ' (' + opponent + ')', 'red'],
      ['Kills', blue.stats.kills], ['Final Kills', blue.stats.finals],
      ['Betten zerstört', Number(blue.stats.bedBreakTick !== null)],
    ],
    footer: upgradesText(blue.upgrades),
  };
}
