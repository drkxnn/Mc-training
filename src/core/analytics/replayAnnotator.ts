import type { FullRun } from '../physics/mc189/replay';
import type { ModuleId } from '../types';

export interface ReplayAnnotation {
  id: string;
  tick: number;
  timeSec: number;
  category: 'good' | 'mistake' | 'highlight';
  matchEvent?: 'bed' | 'kill' | 'death';
  title: string;
  detail: string;
}

export function analyzeReplayAnnotations(replay: Pick<FullRun, 'frames'> & { moduleId: ModuleId }): ReplayAnnotation[] {
  const { frames, moduleId } = replay;
  const markers: ReplayAnnotation[] = [];
  const previous = new Map<string, number>();
  const tracking: boolean[] = [];
  const placed: number[] = [];
  const bridge = moduleId === 'bridge-rhythm' || moduleId === 'clutch-trainer';
  const combat = moduleId === 'combat-duel' || moduleId === 'wtap-cps' || moduleId === 'bridge-fight';
  let hits = 0, misses = 0, baseKb = 0;
  let lastPlace: number | undefined;
  let poor = false, strong = false;
  for (const frame of frames) {
    const { tick, metrics: m } = frame;
    function mark(category: ReplayAnnotation['category'], title: string, detail: string, interval = 25,
      matchEvent?: ReplayAnnotation['matchEvent']) {
      if (tick - (previous.get(title) ?? -Infinity) < interval) return;
      previous.set(title, tick);
      markers.push({ id: tick + '-' + title, tick, timeSec: tick / 20, category, title, detail,
        ...(matchEvent && { matchEvent }) });
    }
    function hit() {
      misses = 0;
      if (++hits === 4) mark('good', combat ? 'Starke Combo' : 'Treffer-Serie', '4 Treffer in Folge');
    }
    if (frame.arenaReset) {
      previous.clear();
      hits = misses = baseKb = tracking.length = placed.length = 0;
      poor = strong = false;
      lastPlace = undefined;
    }
    if (moduleId === 'aim-tracking' && frame.isOnTarget !== undefined) {
      tracking.push(frame.isOnTarget);
      if (tracking.length > 40) tracking.shift();
      if (tracking.length === 40) {
        const rate = tracking.filter(Boolean).length * 2.5;
        const detail = rate + ' % On-Target in 2 s';
        if (!poor && rate < 40) mark('mistake', 'Schlechtes Aim-Fenster', detail);
        if (!strong && rate >= 85) mark('good', 'Starkes Tracking', detail);
        poor = rate < 40;
        strong = rate >= 85;
      }
    }
    while (placed.length && placed[0] <= tick - 40) placed.shift();
    for (const e of frame.events) {
      if (moduleId === 'bedwars') {
        if (e.kind === 'bedBreak') mark(e.own ? 'mistake' : 'highlight',
          e.own ? 'Blaues Bett zerstört' : 'Rotes Bett zerstört', e.own ? 'Du hast keinen Respawn mehr.' : 'Rot hat keinen Respawn mehr.', 0, 'bed');
        if (e.kind === 'kill' || e.kind === 'finalKill' || e.kind === 'death') {
          const action = e.kind === 'death' ? 'Tod' : e.kind === 'kill' ? 'Kill' : 'Final Kill';
          mark(e.own ? 'mistake' : e.kind === 'finalKill' ? 'highlight' : 'good', action + ' · ' +
            (e.kind === 'death' ? (e.own ? 'Blau' : 'Rot') : (e.own ? 'Rot' : 'Blau')),
            e.label + (e.reason === 'void' && e.kind === 'finalKill' ? ' · Void' : ''), 0, e.kind === 'death' ? 'death' : 'kill');
        }
      }
      if (e.landing?.type === 'mlgLanding' && moduleId === 'clutch-trainer') {
        const { inWater, timingDeltaTicks, fallDamage } = e.landing;
        if (inWater && timingDeltaTicks !== null && !fallDamage)
          mark('highlight', 'Water-MLG gelungen', timingDeltaTicks + ' T vor der Landung');
        else if (fallDamage) mark('mistake', 'Fallschaden', fallDamage + ' Schaden bei der Landung');
      }
      if (e.landing?.type === 'ladderGrabbed' && e.landing.fallHeight > 0 && moduleId === 'clutch-trainer')
        mark('good', 'Ladder-Clutch', 'Nach ' + e.landing.fallHeight.toFixed(1) + ' Blöcken abgefangen');
      if (e.tnt?.type === 'tntExploded') {
        const delta = e.tnt.jumpDeltaTicks;
        mark(delta === null || delta > 2 ? 'mistake' : 'highlight', 'TNT-Explosion',
          delta === null ? 'Kein Absprung' : 'Absprung ' + delta + ' T / ' + delta * 50 + ' ms vor Zündung');
      }
      if (e.kind === 'blockPlaced' && bridge) {
        placed.push(tick);
        lastPlace = frame.player.isSneaking ? tick : undefined;
        if (placed.length >= 9) mark('good', 'Hohe Block-Geschwindigkeit', (placed.length / 2).toFixed(1) + ' Blöcke/s über 2 s');
      }
      if (bridge && e.kind === 'unSneak' && lastPlace !== undefined) {
        const ms = (tick - lastPlace) * 50;
        if (ms > 110) mark('mistake', 'Spätes Lösen von Sneak', 'Place → Unsneak ' + ms + ' ms');
        lastPlace = undefined;
      }
      if (bridge && e.kind === 'blockPlaceFailed' && e.reason === 'NO_TARGET')
        mark('mistake', 'NO_TARGET', 'Beim Platzieren war keine Blockfläche anvisiert.');
      if (bridge && !m?.plannedDrop && e.kind === 'playerFell') mark('mistake', 'Kante verlassen', e.label);
      if (e.kind === 'attackHit') hit();
      if (e.kind === 'attackMiss' && e.reason !== 'COOLDOWN' && e.reason !== 'INVULNERABLE') {
        hits = 0;
        if (++misses === 3) mark('mistake', 'Fehlschlag-Serie', '3 Angriffe ohne Treffer');
        if (combat && e.penaltyTicks === 10) mark('mistake', '10T Miss-Penalty', 'Schlag ins Leere · 10 Ticks Sperre');
      }
      if (e.kind === 'sprintReset' || e.kind === 'playerHurt') baseKb = 0;
      if (e.kind === 'playerHurt') hits = 0;
      if (combat && e.kind === 'knockbackApplied') {
        baseKb = e.sprintBonus === false ? baseKb + 1 : 0;
        if (baseKb === 2) mark('mistake', 'Sprint-KB verpasst', '2× Base-KB ohne Sprint-Reset');
      }
      if (e.kind === 'fireballDeflected' && e.own) mark('highlight', 'Fireball-Deflect', 'Feuerball zurückgeschlagen');
    }
    if (moduleId === 'block-extensions' && m?.extension) {
      const { saved, gap, blocks, peakCps, reason } = m.extension;
      mark(saved ? 'highlight' : 'mistake', saved ? 'Clean Block-Extension' : reason,
        gap + 'b · ' + blocks + ' gesetzt · ' + peakCps + ' Peak-Placement-CPS', 1);
    }
    if (moduleId === 'kb-reducing' && m) {
      if (m.jumpResetDelta === 0) mark('highlight', 'Perfect Jump Reset', 'Absprung im Impuls-Tick');
      if (m.jumpResetDelta !== undefined && m.jumpResetDelta !== 0) {
        const n = Math.abs(m.jumpResetDelta);
        mark('mistake', 'Jump ' + n + (n === 1 ? ' Tick' : ' Ticks') + (m.jumpResetDelta < 0 ? ' zu früh' : ' zu spät'), 'Ziel ist Tick 0');
      }
      if (m.reductionPercent !== undefined && m.reductionPercent >= 50)
        mark('good', 'Starkes KB-Reduce', m.reductionPercent.toFixed(1) + ' % weniger Rückstoß');
      if (m.hitselect) mark('highlight', 'Hitselect gelungen', 'Konter im Immunitätsfenster mit Hit-Slowdown');
    }
    if (moduleId === 'parkour-trainer' && m) {
      if (m.checkpointBest) mark('good', 'Checkpoint-Bestzeit', 'Checkpoint ' + m.checkpointBest, 1);
      if (m.wallSplitTicks) mark('highlight', 'Schneller Wall-Block-Abschnitt', (m.wallSplitTicks / 20).toFixed(2) + ' s');
      if (m.parkourFall) mark('mistake', 'Fall am Hindernis', m.parkourFall);
    }
    if (moduleId === 'bed-break' && m) {
      if (m.miningAirborne) mark('mistake', 'Abbau in der Luft', 'Langsamerer Blockabbau ohne Bodenkontakt');
      if (m.blockIn) mark('good', 'Block-In geschlossen', 'Seiten und Dach gesichert');
      if (m.bedBreakTicks) mark('highlight', 'Bett zerstört', (m.bedBreakTicks / 20).toFixed(2) + ' s');
      if (m.rushHit) mark('mistake', 'Rush-Treffer', 'Der Gegner hat den Abbau unterbrochen');
      if (m.lostMiningTicks) mark('mistake', 'Werkzeugwechsel', m.lostMiningTicks + ' Ticks Fortschritt verloren');
    }
    if (m?.gridHit) hit();
    if (m?.fallCause) mark('mistake', 'Fall-Ursache', m.fallCause);
    if (m?.placeToUnsneakMs !== undefined && m.placeToUnsneakMs > 110)
      mark('mistake', 'Spätes Lösen von Sneak', 'Place → Unsneak ' + m.placeToUnsneakMs + ' ms');
    if (m?.clutchBlocks) mark('highlight', 'Starker Clutch-Save', m.clutchBlocks + ' Blöcke · 10 Ticks stabil');
    if (m?.spacingHit) mark('mistake', 'Spacing-Gegentreffer', 'In die Reichweite des Konters geraten');
    if (m?.splashKill) mark('highlight', 'Splash Void-Kill', 'Explosion hat den Läufer von der Brücke gestoßen');
    if (m?.jumpToImpactMs !== undefined && Math.abs(m.jumpToImpactMs) > 100)
      mark('mistake', 'Sprung und Einschlag versetzt', 'Jump → Impact ' + m.jumpToImpactMs + ' ms');
    if (m?.pearlOutcome) {
      const detail = m.deviation !== undefined ? 'Abweichung ' + m.deviation.toFixed(2) + ' Blöcke' : m.pearlOutcome;
      if (m.pearlOutcome === 'CLEAN_LANDING') mark('good', 'Clean Landing', detail);
      else if (m.pearlOutcome === 'CLUTCH_SUCCESS') mark('highlight', 'Pearl-Clutch', detail);
      else mark('mistake', m.pearlOutcome === 'SIDE_WALL_HIT' ? 'Side-Wall-Hit' : 'Fehlwurf', detail);
    }
  }
  return markers.sort((a,b) => a.tick - b.tick);
}
