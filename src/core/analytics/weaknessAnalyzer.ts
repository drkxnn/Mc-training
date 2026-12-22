import { isTrainingSession, sessionModuleId, splitLegacyId } from '../storage/sessionIdentity';
import type { ModuleId, SessionResult } from '../types';

interface Weakness {
  moduleId: ModuleId;
  metric: string;
  detail: string;
  severity: number;
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const mean = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : undefined;
const fmt = (n: number) => n.toFixed(1).replace('.', ',');
const pct = (n: number) => fmt(n) + ' %';
const custom = (s: SessionResult, key: string) => s.metrics.custom?.[key];
const values = (rows: SessionResult[], key: string) => rows.map(s => custom(s, key)).filter(finite);
const mode = (rows: SessionResult[], name: string) => rows.filter(s => custom(s, 'mode') === name);
const sum = (rows: SessionResult[], key: string) => values(rows, key).reduce((a, b) => a + b, 0);

// Rank by relative deviation from a training threshold. Show one actionable finding per module.
export function analyzeWeaknesses(sessions: readonly SessionResult[],
  moduleIds?: readonly ModuleId[], minimum = 3) {
  const training = sessions.filter(isTrainingSession);
  const ids = new Set(moduleIds?.map(id => splitLegacyId(id)) ?? training.map(sessionModuleId));
  const missing: { moduleId: ModuleId; count: number }[] = [];
  const top: Weakness[] = [];
  for (const moduleId of ids) {
    const rows = training.filter(s => sessionModuleId(s) === moduleId);
    if (rows.length < minimum) {
      missing.push({ moduleId, count: minimum - rows.length });
      continue;
    }
    const candidates: Weakness[] = [];
    function add(severity: number, metric: string, detail: string) {
      if (severity > 0) candidates.push({ moduleId, severity, metric, detail });
    }
    function low(rate: number | undefined, threshold: number, name: string, detail: string) {
      if (finite(rate)) add(1 - rate / threshold, name + ' · ' + pct(rate), detail);
    }
    function success(group: SessionResult[], name: string, detail: string, threshold = 60) {
      const total = group.reduce((a, s) => a + s.metrics.totalAttempts, 0);
      if (total > 0) low(group.reduce((a, s) => a + s.metrics.hits, 0) * 100 / total, threshold, name, detail);
    }
    switch (moduleId) {
      case 'bridge-rhythm': {
        const release = mean(values(rows, 'avgPlaceToUnsneakMs'));
        if (finite(release)) add(release / 80 - 1, 'Ø Place → Unsneak · ' + fmt(release) + ' ms',
          'Du bleibst nach dem Setzen länger als 80 ms geduckt. Löse Sneak früher.');
        const causes = new Map<string, number>();
        for (const s of rows) {
          const entries = Object.entries(s.metrics.custom ?? {}).filter(([k]) => k.startsWith('fall:'));
          // Legacy sessions record edge diagnoses, but ordinary placement errors are not necessarily falls.
          for (const [k,v] of entries.length ? entries : Object.entries(s.metrics.custom ?? {})
            .filter(([k]) => ['UNSNEAK_VOR_PLACE', 'NICHT_GESNEAKT_AN_KANTE'].includes(k))) {
            const key = k.replace(/^fall:/, '');
            if (finite(v)) causes.set(key, (causes.get(key) ?? 0) + v);
          }
        }
        const cause = [...causes].sort((a,b) => b[1] - a[1])[0];
        if (cause) add(cause[1] / rows.length / 2, cause[1] + '× ' + cause[0],
          'Häufigste aufgezeichnete Falldiagnose. Setze den Block vor dem Lösen von Sneak.');
        break;
      }
      case 'combat-duel': {
        const combat = rows.filter(s => custom(s, 'mode') === 'combat-3d' || finite(custom(s, 'sprintKbPercent')));
        const kb = combat.filter(s => (custom(s, 'knockbacks') ?? s.metrics.hits) !== 0);
        low(mean(values(kb, 'sprintKbPercent')), 70, 'Ø Sprint-KB', 'Unter 70 %. Setze den Sprint zwischen zwei Treffern zurück.');
        const penalty = mean(values(combat, 'penalties'));
        if (finite(penalty)) add(penalty / 2 - 1, 'Ø ' + fmt(penalty) + ' Miss-Penalties je Run',
          'Schläge ins Leere kosten 10 Ticks. Klicke erst bei sicherem Zielkontakt.');
        break;
      }
      case 'cps-drift': {
        low(mean(values(rows, 'stabilityScorePercent')), 70, 'Ø CPS-Stabilität', 'Übe gleichmäßige Klickintervalle.');
        break;
      }
      case 'aim-tracking': {
        const paired = rows.filter(s => finite(custom(s, 'spacingPercent')) && finite(custom(s, 'timeOnTargetPercent')));
        const aim = mean(values(paired, 'timeOnTargetPercent'));
        const spacing = mean(values(paired, 'spacingPercent'));
        if (finite(aim) && finite(spacing)) {
          if (spacing < aim) add(1 - spacing / 65, 'Ø Spacing ' + pct(spacing) + ' bei ' + pct(aim) + ' am Ziel',
            'Dein Fadenkreuz folgt besser als dein Abstand. Halte 2,5 bis 3,1 Blöcke.');
          else add(1 - aim / 65, 'Ø Time-on-Target ' + pct(aim) + ' bei ' + pct(spacing) + ' Spacing',
            'Führe das Fadenkreuz bei Richtungswechseln gleichmäßig nach.');
        }
        break;
      }
      case 'projectile-aim':
        low(mean(values(rows, 'deflectRatePercent')), 65, 'Ø Deflect-Quote', 'Trainiere den Schlag kurz vor dem Einschlag.');
        low(mean(values(rows, 'voidKnockoffRatePercent')), 50, 'Ø Void-Kills', 'Ziele seitlich auf den Läufer, um ihn von der Brücke zu stoßen.');
        success(mode(rows, 'grid-targets'), 'Grid-Treffer', 'Berücksichtige den Höhenverlust des Projektils.');
        break;
      case 'pearl-trainer': {
        const measured = rows.filter(s => finite(custom(s, 'sideWallHits')));
        const n = measured.reduce((a,s) => a + s.metrics.totalAttempts, 0);
        if (n) {
          const rate = 100 * sum(measured, 'sideWallHits') / n;
          add(rate / 20 - 1, 'Seitenwandtreffer · ' + pct(rate), 'Über 20 % treffen die Seite. Ziele höher über die Plattformkante.');
        }
        success(rows, 'Perlen-Landungen', 'Übe den flacheren Zielanflug auf große Plattformen.');
        break;
      }
      case 'block-extensions':
        success(rows, 'Block-Extensions', 'Springe erst an der Kante ab und ziele im Flug auf die blaue Seitenwand.');
        break;
      case 'clutch-trainer':
        success(mode(rows, 'water-mlg'), 'Water-MLG', 'Ziele senkrecht nach unten und setze das Wasser kurz vor der Landung.');
        success(mode(rows, 'ladder-clutch'), 'Ladder-Clutch', 'Ziele beim Fallen auf die Wand auf Fußhöhe.');
        success(mode(rows, 'double-hit'), 'Double-Hit-Rettungen', 'Plane nach dem zweiten Treffer einen weiteren Block ein.');
        success(rows.filter(s => !['water-mlg','ladder-clutch'].includes(String(custom(s,'mode')))),
          'Clutch-Rettungen', 'Setze die Verlängerung früher an der Seitenwand an.', 50);
        break;
      case 'fireball-jump': {
        success(mode(rows, 'tnt-jump'), 'TNT-Jump', 'Stimme den Anlauf auf die 2,5 Sekunden (50 Ticks) bis zur Explosion ab.');
        const samples = rows.flatMap(s => Array.isArray(s.events) ? s.events.map(e => e?.meta?.deltaMs).filter(finite) : []);
        const timing = mean((samples.length ? samples : rows.map(s => s.metrics.avgDeltaMs).filter(finite)).map(Math.abs));
        if (finite(timing)) add(timing / 100 - 1, (samples.length ? 'Ø |Sprung → Einschlag|' : 'Ø |Run-Delta|') + ' · ' + fmt(timing) + ' ms',
          'Absprung und Explosion liegen über zwei Ticks auseinander. Passe den Absprung an.');
        success(rows, 'Ziel erreicht', 'Stimme Blickwinkel und Absprung auf die Lücke ab.', 50);
        break;
      }
      case 'kb-reducing':
        low(mean(values(mode(rows, 'cps-reduce'), 'reductionPercent')), 35, 'KB-Reduktion', 'Halte den Bot im Fadenkreuz und klicke beim Impuls.');
        low(mean(values(mode(rows, 'jump-reset'), 'perfectPercent')), 45, 'Perfect Jump Reset', 'Springe genau beim Impuls.');
        success(mode(rows, 'hitselect'), 'Hitselect-Combos', 'Kontere im Sprint innerhalb der ersten zehn Ticks und setze nach.', 40);
        break;
      case 'parkour-trainer':
        success(rows, 'Parkour-Zieleinläufe', 'Übe den Abschnitt nach dem letzten Checkpoint mit der Rücksetztaste.', 50);
        if (sum(rows, 'wallFalls') > rows.length)
          add(sum(rows, 'wallFalls') / rows.length - 1, 'Stürze an der Wand', 'Setze die Verlängerung seitlich unter die Füße.');
        break;
      case 'bed-break':
        success(mode(rows, 'block-in-pressure'), 'Block-In', 'Schließe zuerst die Seiten und das Dach vor dem Rush.');
        if (sum(rows, 'switchLossTicks') > rows.length * 3)
          add(sum(rows, 'switchLossTicks') / (3 * rows.length) - 1, 'Werkzeugwechsel', 'Wechsle direkt nach dem Abbau statt mitten im Block.');
        if (sum(rows, 'airLossTicks') > rows.length * 2)
          add(sum(rows, 'airLossTicks') / (2 * rows.length) - 1, 'Abbau in der Luft', 'Bleibe beim Abbauen auf dem Boden.');
        success(rows, 'Bett zerstört', 'Übe die Werkzeugfolge für die gewählte Verteidigung.', 50);
        break;
      case 'bridge-fight':
        success(rows, 'Siege auf der Brücke', 'Übe seitlichen Knockback und sichere den Rückweg.', 50);
        low(mean(values(rows.filter(s => custom(s, 'knockbacks') !== 0), 'sprintKbPercent')), 70, 'Ø Sprint-KB', 'Setze den Sprint vor dem nächsten Schlag zurück.');
        break;
      case 'hotkey-drill': success(rows, 'Richtige Slots', 'Übe häufige Wechsel einzeln vor der nächsten Combo.', 90); break;
      case 'quickbuy-drill': success(rows, 'Kaufgenauigkeit', 'Übe die Positionen der Items im Raster.', 90); break;
      case 'custom-scenarios': success(rows, 'Szenario-Erfolge', 'Wiederhole die Zielaktion mit weniger Ablenkung.'); break;
    }
    if (candidates.length) top.push(candidates.sort((a,b) => b.severity - a.severity)[0]);
  }
  top.sort((a,b) => b.severity - a.severity || (a.moduleId < b.moduleId ? -1 : 1));
  return { top: top.slice(0, 3), missing };
}
