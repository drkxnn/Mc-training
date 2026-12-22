import { modes } from '../playlists/model';
import type { KnownModuleId } from '../types';
import { courseInfo, type CourseId } from '../../modules/parkour-trainer/courseCatalog';

export type TrainingId = Exclude<KnownModuleId, 'custom-scenarios'>;
export interface ModePreview {
  id: string;
  title: string;
  description: string;
  tags?: readonly string[];
}

const labels: Record<string, readonly [string, string]> = {
  'classic-rush': ['Classic Rush 1v1', 'Kaufe Wolle, überbrücke den kurzen Weg nach Rot und brich das Bett vor dem ersten Gegenangriff.'],
  'standard-arena': ['Standard Arena 1v1', 'Sichere die Diamantinseln für Team-Upgrades. In der Mitte warten Smaragde für Rüstung und Perlen.'],
  'endless-duels': ['Rematch / Endless Duels', 'Spiele mit einem Klick die nächste Runde oder aktiviere die automatische Serie im Zahnrad-Menü.'],
  'free-bridge': ['Freies Bauen', 'Baue rückwärts über die Kante. Finde deinen Rhythmus für Sneak, Platzieren und Loslassen.'],
  'paced-bridge': ['Metronom', 'Setze im Takt und beobachte, wie früh oder spät der nächste Block kommt.'],
  'target-race': ['Zeitlauf', 'Starte mit dem ersten Block. Wähle eine feste Distanz für das Rennen gegen deinen Bestzeit-Geist.'],
  'w-tap': ['W-Tap', 'Löse nach jedem Treffer kurz die Vorwärtstaste und starte den Sprint erneut.'],
  's-tap': ['S-Tap', 'Tippe nach dem Treffer kurz rückwärts, um den Abstand zum Gegner zu halten.'],
  'block-hit': ['Block-Hit', 'Blocke nach einem Treffer mit dem Schwert und gehe wieder in den Sprint.'],
  free: ['Freies Duell', 'Kombiniere Strafing, Spacing und Sprint-Resets an der Grenze deiner Reichweite.'],
  'long-strafes': ['Lange Strafes', 'Folge ruhigen Seitwärtsbewegungen. Halte den Bot auf 2,5 bis 3,1 Blöcken Abstand.'],
  'fast-strafes': ['Schnelle Strafes', 'Führe das Fadenkreuz bei kurzen, schnellen Richtungswechseln nach.'],
  'combo-circle': ['Combo Circle', 'Bleib in Bewegung und halte den Gegner beim Umkreisen im Fadenkreuz.'],
  'grid-targets': ['Grid-Ziele', 'Wechsle schnell zwischen Zielscheiben und gleiche die Flugkurve von Pfeil oder Schneeball aus.'],
  'bridge-runner': ['Bridge-Runner', 'Halte vor und stoße den Läufer mit einem Treffer seitlich von der Brücke.'],
  'fireball-deflect': ['Fireball-Deflect', 'Schlage anfliegende Feuerbälle im richtigen Moment zum Gegner zurück.'],
  'progressive-platforms': ['Plattformen', 'Lande mit der Perle auf immer kleineren und weiter entfernten Inseln.'],
  'void-clutch': ['Void-Clutch', 'Wirf im Fallen eine Perle zur Insel. Rette Seitenwandtreffer mit einem Block.'],
  'obstacle-arc': ['Über die Mauer', 'Wechsle zur Perle und triff die Plattform hinter dem Hindernis.'],
  'single-hit': ['Einzeltreffer', 'Drehe dich nach dem Rückstoß zur Kante und fange dich mit bis zu drei Blöcken ab.'],
  'double-hit': ['Doppeltreffer', 'Plane nach dem ersten Rückstoß einen zweiten Treffer ein und halte deine Verlängerung.'],
  'fireball-splash': ['Feuerball', 'Fange dich nach einer Explosion mit einem Block an der Brückenseite ab.'],
  'ladder-clutch': ['Ladder-Clutch', 'Setze während des Falls eine Leiter auf Fußhöhe an die Wand.'],
  'water-mlg': ['Water-MLG', 'Ziele senkrecht nach unten und setze das Wasser unmittelbar vor der Landung.'],
  'gap-jump': ['Weitsprung', 'Wirf den Feuerball beim Absprung hinter deine Füße und überquere die Lücke.'],
  highground: ['Highground', 'Nutze den Explosionswinkel, um auf einer höheren Insel zu landen.'],
  'tnt-jump': ['TNT-Jump', 'Setze bis zu drei Ladungen und springe kurz vor der ersten Explosion ab.'],
  rush: ['Rush', 'Begegne dem Ansturm mit einem seitlichen Treffer oder erreiche die gegnerische Plattform.'],
  blocker: ['Blocker', 'Überwinde Hindernisse und sichere die nächste Position mit eigenen Blöcken.'],
  'trade-hold': ['Trade-Hold', 'Halte deine Position im Schlagabtausch und variiere den Trefferwinkel.'],
  'cps-reduce': ['CPS-Reduce', 'Triff den Gegner genau beim Impuls und bleib auf der Brücke.'],
  'jump-reset': ['Jump Reset', 'Springe genau beim Sprint-Treffer und vergleiche den Rückstoß.'],
  hitselect: ['Hitselect', 'Lass den Bot zuerst treffen. Kontere binnen zehn Ticks und setze drei Treffer nach.'],
  'stationary-infinity': ['Stationärer Bot', 'Halte deine Position gegen regelmäßige Treffer und miss die zurückgelegte Distanz.'],
  'speed-break': ['Speed-Break', 'Überquere die Startlinie, wechsle zum passenden Werkzeug und zerstöre das Bett.'],
  'block-in-pressure': ['Block-In unter Druck', 'Schütze dich mit Seitenwänden und einem Dach, bevor der Bot dich erreicht.'],
  '5b': ['5 Blöcke', 'Springe an der Kante ab und verlängere die Zielinsel im Flug um einen Block.'],
  '7b': ['7 Blöcke', 'Setze zwei Blöcke in schneller Folge und stabilisiere die Landung.'],
  '9b': ['9 Blöcke', 'Nutze die Seitenwand für eine dreifache Verlängerung bis zur Zielinsel.'],
  progressive: ['Steigende Distanz', 'Nach jedem Save wächst die Lücke um einen Block, bis zu zwölf Blöcke weit.'],
  single: ['Einzelwechsel', 'Wechsle so schnell wie möglich zum angezeigten Hotbar-Slot.'],
  combo: ['BedWars-Combos', 'Verbinde Slotwechsel, Platzieren und Angreifen zu kurzen Abfolgen.'],
  mixed: ['Gemischter Einkauf', 'Wechsle zwischen typischen Einkaufslisten und zufälligen Bestellungen.'],
  scenarios: ['BedWars-Einkäufe', 'Kaufe die Items für bekannte Spielsituationen in deinem Quickbuy-Raster.'],
  random: ['Zufällige Bestellungen', 'Finde wechselnde Items und Stückzahlen möglichst ohne Fehlkäufe.'],
  'cps-static': ['Ruhiges Ziel', 'Der erste Klick setzt den Bezugspunkt. Halte das Tempo und bewege die Maus möglichst wenig.'],
  'cps-tracking': ['Bewegtes Ziel', 'Folge dem Kreis mit der Maus und halte die Abstände zwischen den Klicks gleichmäßig.'],
};

export function previewsFor(id: TrainingId): ModePreview[] {
  return modes[id].map(mode => {
    if (id === 'parkour-trainer') {
      const course = courseInfo[mode as CourseId];
      return { id: mode, title: course.title, description: course.description,
        tags: ['Schwierigkeit ' + course.difficulty, 'Länge ' + course.length] };
    }
    const [title, description] = labels[mode];
    return { id: mode, title, description };
  });
}
