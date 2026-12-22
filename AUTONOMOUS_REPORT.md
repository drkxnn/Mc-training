# Autonomer Lauf · 22.12.2026

## Executive Summary fürs Handy

**Phasen 0–6 abgeschlossen. Alle 396 Tests bestanden.** TypeScript und Produktionsbuild jeweils Exit 0. Das Website-Design blieb unverändert. Sichtbare Änderungen betreffen das Spiel und eine Einstellungszeile.

| 96 BedWars-Spiele | Vorher | Endstand |
|---|---:|---:|
| Bettbruch + Final Kill | 21 | 96 |
| Zeitlimits | 4 | 0 |
| Stillstand | 25,54 % | 3,17 % |
| Void ohne frischen Treffer | 2 | 1 |
| Erster Kauf | 5,30 s | 4,05 s |
| Erster Bettbruch | 43,73 s | 34,90 s |

Ein vor dem Bettbruch begonnener Respawn läuft jetzt zu Ende. Zuvor endeten 71 Spiele schon beim Bettbruch während des Respawns. Das erklärt einen Teil des Sprungs bei den Final Kills. Die Bots gingen meist direkt zum Bett. Diamanten gab es in 2 von 96 Spielen, zuvor in 38. Pro gewann 11/12 gegen Advanced, Advanced 9/12 gegen Casual und Casual 8/12 gegen Beginner.

Im 32-Minuten-Test blieb die Zahl der WebGL-Puffer bei 33. Das gespeicherte Replay ließ sich mit allen 6.000 Ticks des Fünf-Minuten-Fensters öffnen. Die Bildrate im Testbrowser schwankte.

### Commits auf `master`

- `2c03a9d` · Ausgangsstand und lokaler Rücksetzpunkt.
- `2d35a06` · BedWars-Benchmark, Brücken, Konterkäufe, Deckung und Bettangriffe.
- `85a5c7c` · Smart-Bots, Blickwechsel, Kampf am Rand und Replay-Animationen.
- `e53a259` · Scoreboards, Generatorstufen, Schnellkauf, Kill-Feed und Banner.
- `01827b8` · Zwei Spieler über lokalen Loopback mit Vorhersage und bestätigten Blockänderungen. Online-Verbindungen und Lobby-UI sind noch offen.
- `0e404e0` · WebGL-Puffer, Neustarts, Mausbindung, Speicher und Replay-Kompatibilität.
- [Phase 6 · Abschlusscommit und Hash im Verlauf](https://github.com/drkxnn/Mc-training/commits/master/AUTONOMOUS_REPORT.md) · Endkontrolle und dieser Bericht.

### Fünf Minuten im Browser

1. **Classic Rush** starten. Rechts sollten Timer, Dia-Countdown und beide Betten erscheinen.
2. **Shop** mit `E` öffnen, ab vier Eisen über Wolle fahren und `6` drücken. 16 Wolle auf Platz 6 prüfen. `Esc` schließt den Shop.
3. **Parkour** starten, beim Laufen den Tab wechseln. Nach dem Fortsetzen sollte die Figur stehen. `R` setzt den Lauf zurück.
4. **Aim & Tracking** kurz spielen, auswerten, Replay speichern und in der Bibliothek öffnen. Mit der Leertaste starten, erneut pausieren und mit → einen Tick weiterschalten.
5. **Einstellungen** öffnen, „Ingame-Scoreboard anzeigen“ ausschalten und neu laden. Im Spiel bleiben die Werte links. Schalter wieder einschalten.

## Phase 0 · Ausgangslage · `2c03a9d`

- `master` bei `9316572`, lokaler Git-Tag `pre-autonomous-run` als Sicherung auf diesem Stand angelegt. Vor dem Lauf lagen 12 Projekt-Commits vor `origin/master`. Einzige unversionierte Datei war `task.md`, sie bleibt lokal.
- `npm run test:physics` bestanden (345 Node-Tests + 4 Vitest-Tests), `npx tsc --noEmit` und `npm run build` jeweils Exit 0. Der Build prüft zusätzlich die referenzierten TypeScript-Projekte mit `tsc -b`.
- Unter `src/core/physics/mc189/` liegen `simulation.ts` und `botAi.ts`. Im Unterordner `bedwars/` liegen `bedwarsMatch.ts`, `bedwarsMap.ts`, `bedwarsShop.ts`, `bedwarsBotAi.ts`, `bedwarsStrategy.ts`, `bedwarsNavigation.ts` und `bedwarsPath.ts`.
- Darstellung über `src/core/render/mc189Renderer.ts`, `src/ui/TrainingViewport.tsx`, `src/core/ui/GameStage.tsx` und `src/modules/bedwars/Hud.tsx`. Einstellungen in `src/core/storage/appStore.ts`. Kein Code geändert.

## Phase 1 · BedWars · `2d35a06`

Messung über `node --import tsx scripts/bedwarsBenchmark.ts` (optional `--details`). 96 Spiele mit je höchstens 5.400 Ticks bei 20 Hz. Acht Paarungen auf Classic und Standard, sechs Seeds mit Seitenwechsel, beim Spiegelduell sechs weitere Seeds. Vorher mit unveränderter Strategie, erweitert um den zweiten Controller. Die neun bisherigen Bot-Tests bestanden dabei unverändert.

- Vorher 92 Siege, 4 Zeitlimits. 21 Siege mit Bettbruch und gewertetem Final Kill. 71 Siege durch Bettbruch während eines laufenden Respawns.
- Stillstand misst aktive Navigation mit weniger als 0,5 Blöcken Ortsänderung in den letzten 40 Ticks desselben Lebens, auch bei zwischenzeitlichem Kampf. Als Näherung für selbst verursachte Stürze zählen Void-Tode ohne gegnerischen Treffer in den letzten 40 Ticks. Die reguläre Kill-Gutschrift läuft 200 Ticks.
- Vorher 25,54 % Stillstand und 2 solche Stürze in 192 Bot-Einsätzen. Auffällig waren Wechsel zwischen Navigation und Kampf an versetzten Brücken sowie Warten auf bis zu 28 Eisen.
- Mittlere Zeit in Sekunden zum ersten Ereignis pro Match, nur bei Eintritt. Vorher Kauf 5,30 (96), volle erste Schicht 10,14 (96), Brückenkontakt 11,15 (96), Diamant 36,44 (38), Bettbruch 43,73 (92).

A* nutzt einen Heap und prüft neue Nachbarspuren. Die KI bremst vor Lücken, schließt sie mit eigenen Blöcken, nutzt seitlichen Druck, baut für Höhenvorteile und schützt den Abbau in Richtung Spawn. Einkauf nach Deckung, Brückengefahr und Vorstößen. Goldapfel nur bei Abstand oder Deckung, Feuerball mit Vorhalt. Ein vor dem Bettbruch verdienter Respawn erfolgt noch einmal. Das beeinflusst die Final-Kill-Quote zusätzlich zur KI.

| Metrik | Vorher | Nachher |
|---|---:|---:|
| Bettbruch + Final Kill | 21/96 | 96/96 |
| Zeitlimits | 4 | 0 |
| Stillstand gesamt | 25,54 % | 3,13 % |
| Advanced / Sweat / Pro | 11,51 / 45,41 / 14,81 % | 2,29 / 3,94 / 3,91 % |
| Void ohne frischen Treffer (A / S / P) | 1 / 0 / 1 | 0 / 0 / 0 |
| Pro gegen Advanced | 6/12 | 12/12 |
| Advanced gegen Casual | 2/12 | 10/12 |
| Casual gegen Beginner | 8/12 | 8/12 |
| Pro gegen Beginner | 10/12 | 11/12 |
| Sweat gegen Casual | 2/12 | 10/12 |
| Sweat gegen Advanced | 7/12 | 9/12 |
| Pro gegen Sweat | 12/12 | 10/12 |
| Kauf / Deckung / Brücke (s) | 5,30 / 10,14 / 11,15 | 4,05 / 9,88 / 11,21 |
| Diamant / Bettbruch (s) | 36,44 / 43,73 | – / 34,36 |

Drei Runden mit 85, 96 und 96 Abschlüssen. In Runde 1 brachen Bots an versetzten Brücken ständig den Bau ab. Eine längere Kampfphase und ein ungestörter Bauzyklus beseitigten diese Schleife. Eine zu knappe A*-Suchgrenze am Mauer-Test wurde im ersten Versuch korrigiert.

In den 96 direkten Rush-Duellen der dritten Runde wurde kein Diamant geholt. Ein Abstecher im Respawn-Fenster blieb dort wirkungslos. Im separaten Standard-Test gegen einen ruhigen Gegner (Seed 42) erster Diamant bei 30,00 s, zwei eingesammelt und für Schutz I ausgegeben. Die Siegquoten gelten für die getesteten Seeds.

`npm run test:physics` 351 + 5 bestanden (Vitest 0,895 s), `npx tsc --noEmit` und `npm run build` jeweils Exit 0.

## Phase 2 · Smart-Bots und Replays · `85a5c7c`

- Kürzeste Yaw-Interpolation in Kamera und Hand, stabilere Kehrtwenden und Strafe-Wechsel, letzter Seitenschritt beim Combo-Ausstieg. BedWars nutzt seine eigene Navigation. Bot-Blick, Blockpose, Werkzeug und Treffer werden tickgenau gespeichert, auch wenn der Gegentreffer nach dem Recorder eintrifft.
- Sweat und Pro unterbrechen Sprints in Bridge-Fight mit einem geprüften, bezahlten Block und springen darauf. Ein Verteidiger umläuft die Bettdeckung. Aim-Tracking behält seine drei Bewegungsprofile mit kontrolliertem Richtungswechsel.
- Bewegtes Ziel, 24 Seeds × 180 Ticks je Stufe. Treffer vorher und nachher 105 / 134 / 148 / 174 / 186 (Beginner bis Pro). Keine Reichweite über 3,0. Auf 1-/2-Block-Brücken 48.000 Ticks ohne Sturz. Direkte Wechsel der seitlichen Bewegungsrichtung über 0,01 Blöcke/Tick von 666 auf 136, davon auf der breiteren Brücke 70 auf 93.
- Die BedWars-Kontrollmessung nach der Blick- und Kampfanpassung ergab ohne weitere Makro-Optimierung 96/96 Finals, 3,17 % Stillstand (A/S/P 2,30 / 3,87 / 4,03 %), ein Void ohne frischen Treffer in 192 Einsätzen. Pro gegen Advanced 11/12, Advanced gegen Casual 9/12, Casual gegen Beginner 8/12. Erster Bettbruch 34,90 s, Diamant 97,53 s in nur 2 Spielen.
- Ein Bremsabstandsfehler und ein fehlender Replay-Ereignisfall im Build jeweils im ersten Korrekturlauf behoben. `npm run test:physics` 357 + 5 bestanden, `npx tsc --noEmit` und `npm run build` jeweils Exit 0.

## Phase 3 · Scoreboards und BedWars-Shop · `e53a259`

- Ein gemeinsames Ingame-Panel für 13 Standardmodule und eigene 3D-Szenarien. Ein Schalter „Ingame-Scoreboard anzeigen“ (ab Werk aktiv). Bei Platzmangel oder deaktivierter Anzeige bleiben die bisherigen Angaben links. Zeitlupe hat Vorrang. W-Tap-Quote zählt bestätigte Sprint-Resets je Treffer, Parkour vergleicht den letzten Checkpoint mit der persönlichen Bestzeit dort.
- BedWars zeigt Restleben, Statistik, Upgrades und das nächste echte Event. Dia II nach 3, Smaragd II nach 6, Dia III nach 9, Smaragd III nach 12 Minuten. Stufen II und III produzieren mit Faktor 1,5 und 2. Alle vier Übergänge über 16.200 Ticks gegen die tatsächlichen Drops geprüft.
- Schnellkauf mit 12 Artikeln. Über dem Artikel oder mit Tastaturfokus kauft 1–9 auf den Zielplatz. Klick behält das Layout, Shift kauft auf Vorrat. Bett- und Fallenbanner, Void und Final Kill können zusammen angezeigt werden.
- Lokales Chromium mit isoliertem Profil. Position, freie Mitte und Hotbar in allen 13 Standardmodulen geprüft, Schalter nach Neuladen und Parkour ohne Scoreboard bestätigt. Bei 1366 × 768 nach Korrektur der Shop-Höhe 16 Wolle auf Platz 6 gekauft. Bei 375 × 660 blieb die Mitte frei. Im Headless-Browser brauchte die erste Mausbindung einen zweiten Klick. Prüfung in Phase 5.
- Ein React-Import im Render-Test und der Typ des nativen Tastaturereignisses jeweils im ersten Korrekturlauf behoben. `npm run test:physics` 363 + 5 bestanden, `npx tsc --noEmit` und `npm run build` jeweils Exit 0.

## Phase 4 · Multiplayer-Kern · `01827b8`

- Protokoll v1 unter `src/core/multiplayer/`. Geprüfte Nachrichten als kompakte Felder in fester Reihenfolge, Lobby-Codes und Parser für `?join=BW-XXXX`. BedWars, Duell und Bridge-Fight verwenden die bestehenden Karten und Physik. `BotInputSource` und `RemotePlayerInputSource` liefern `PlayerInputFrame`. Klicks und Abbau haben getrennte Zustände pro Mensch. Die Bot-Strategie entscheidet weiter nach Bewegung über den tatsächlichen Angriff. Die 96 Benchmark-Detailzeilen blieben identisch zu Phase 2.
- `HostSession` simuliert bei 20 Hz. Der Host prüft Treffer, Inventar und Käufe. Der Client bestätigt den letzten angewendeten Tick, wiederholt unbestätigte Bewegungen und interpoliert den Gegner über den kürzesten Winkel. Pro Zelle bleibt die letzte Änderung bis zur Bestätigung erhalten.
- Anschluss für Trystero oder Cloudflare über einen neuen Adapter für `MultiplayerTransport` mit `encodeMessage`/`decodeMessage`. Den Adapter nach Lobby-Beitritt an `HostSession` bzw. `ClientSession` übergeben und mit `start()` oder `advance(ms)` betreiben. Derzeit lokaler Loopback. Signalisierung, echter Serverbetrieb und Online-Oberfläche bleiben offen. Die Vorhersage betrifft Bewegung. Bei Paketverlust werden unbestätigte Weltänderungen erneut gesendet, einzelne verlorene Eingaben können nach dem Wartefenster entfallen.
- Test ab Spawn mit 60 ms pro Richtung, 10 ms Jitter, jedem siebten Snapshot verworfen. 4 Eisen ausgegeben, 14 Blöcke gesetzt, Bettbruch Tick 496, sechs Nahkampftreffer mit Rückstoß, Final Tick 593. Größter horizontaler Vorhersagefehler 0,3712 Blöcke. Beide Welten einschließlich beider Betthälften identisch. Auch bei 150 ms + 150 ms Jitter gleiche Endstände.
- 72.000 Ticks Leerlauf auf Standard bei 60 ms + 42 ms Jitter und jedem elften Snapshot verworfen. Endtick auf beiden Seiten 72.000, maximal sechs lokale und zwei eingehende Frames gepuffert, 4.925 veraltete Snapshots ignoriert. Keine Sendefehler, keine offenen Blockänderungen. Stichprobe alle 500 Ticks maximal 627 Byte.
- Im ersten Korrekturlauf jeweils ein Zustandszugriff und die vorzeichenbehafteten Projektil-IDs berichtigt. `npm run test:physics` 376 + 5 bestanden, darunter 13 Netzwerk-Tests. `npx tsc --noEmit` und `npm run build` jeweils Exit 0.

## Phase 5 · Langzeittest, Eingaben und Speicher · `0e404e0`

- Bei der Flugbahnanzeige wuchs die Zahl aktiver WebGL-Puffer in 241 Frames von 24 auf 264. 240 blieben nach dem Freigeben übrig. Mit wiederverwendeter Geometrie blieben 24 aktiv und danach 0. Die Blockdarstellung verwendet Matrizen und Farben mehrfach und lädt bei einem Kartenwechsel jedes Attribut in einem Stück hoch.
- 2.000 Perlenvorschauen aus zehn Blickwinkeln ergaben dieselben 197.800 Anzeigepunkte mit 10 statt 2.000 Berechnungen (912,61 → 6,46 ms). Nach 36.000 Klicks brauchten 300 CPS-Auswertungen 926,35 → 1,10 ms bei gleichen Kennzahlen. Lokale Einzelmessungen. Die Statistik wird fortgeschrieben. Ein Ringpuffer hält die letzten Ereignisse bis zur bisherigen Exportgrenze.
- Der Start wartet mit Vollbild, bis die Maus gebunden ist. Dadurch genügt auch bei abgelehnter Rohmaus-Eingabe der erste Klick. Im Produktionsbuild Wolle auf Platz 6 gekauft, Esc schließt den Shop, Fokusverlust pausiert. In einer Partie gegen einen ruhenden Spieler Bettbruch nach 23,3 s und Ende nach 28,45 s. Banner frei vom Scoreboard. Die automatische Aufnahme enthielt in Vorschau und Archiv alle 569 Ticks.
- In 13 Standardmodulen je drei Neustarts mit Projektil und gesetzten Treffer- und Klickzählern. 39-mal Tick 0 ohne Altzustand, alle 13 WebGL-Kontexte freigegeben. Auch die drei 2D-Drills setzten ihre Zähler zurück. Alle zehn Parkour-Kurse und drei geteilte Szenarien geladen und mit `R` neu gestartet. Ein fehlerhafter Link wurde abgefangen.
- Vier Parkour-Zeitlupen über Esc, Fokusverlust, Schaltfläche und simulierten Tabwechsel beendet. Keine ausstehenden Frames in der Pause, nach `R` kein alter Clip. Neun Archivwiedergaben hinterließen keine aktiven Kontexte, Frames oder Resize-Observer. Beim Neustart aus der Pause fehlte einmal eine Freigabemeldung nach 330 ms. Im Wiederholungstest bestätigte `isContextLost()` die Freigabe aller zehn Kontexte.
- Alte Profile werden migriert. Unlesbare oder neuere Speicherstände bleiben erhalten. Bei vollem oder gesperrtem Speicher bleiben Änderungen bis zum Schließen im Arbeitsspeicher und per JSON exportierbar. IndexedDB meldet blockierte und abgebrochene Vorgänge. Geprüft mit einem älteren 80-Tick-Replay ohne neue Felder, beschädigten Daten und 53 gültigen Aufnahmevarianten. Der Archivleser lädt erst beim Bibliothekszugriff. Hauptpaket 499,54 kB statt 503,31 kB vor dieser Aufteilung.
- Die 96 Detailergebnisse des BedWars-Benchmarks sind identisch mit der Kontrollmessung aus Phase 2.

**Dauertests im isolierten Chromium ohne sichtbares Fenster**

- 31 Minuten Aim & Tracking mit zehn Neustarts, Grafik- und Themewechseln. 33 WebGL-Puffer, ein Resize-Observer und ein Kontext in allen Minutenstichproben. Nach der ersten Runde durch die Grafikstile stiegen die Programme von 8 auf 12 und blieben dort. 9,3–15,2 FPS bei parallelen Tests. Nach Spiel und 6.000-Tick-Replay keine offenen Kontexte, Frames oder Resize-Observer.
- Zweiter Lauf von 32 Minuten im Produktionsbuild bei 1040 × 660 ohne Neustart und mit 2.163 Klicks. Die ersten 30 Minuten liefen ohne parallele Prüfungen. Nach der Speicherbereinigung 16,50 MiB JavaScript-Heap bei vollem Replay-Puffer in Minute 5 und 16,75 MiB in Minute 30. Im Mittel 16,30 FPS in Minute 1–5 und 15,39 FPS in Minute 26–30. Nach dem Öffnen und Schließen von Vorschau und Archiv blieben 10,14 MiB und null aktive WebGL-Kontexte. Die Bildrate auf echter Spielehardware bleibt offen.

`npm run test:physics` 391 + 5 bestanden, `npx tsc --noEmit` und `npm run build` jeweils Exit 0.

## Phase 6 · Abschlussprüfung

- Bei `0e404e0` stimmten `master` und `origin/master` überein. `git status -s` zeigte ausschließlich die lokale, unversionierte `task.md`. Backup-Tag bei `9316572`.
- `npm run test:physics` mit 391 Node-Tests und 5 Vitest-Tests bestanden. Vitest 0,814 s. `npx tsc --noEmit` und `npm run build` jeweils Exit 0.
- `git diff --stat pre-autonomous-run..HEAD` vor dem Berichtscommit ergab 115 Dateien. `git diff --check` ohne Befund. CSS nur für Spiel-HUD und BedWars-Shop. In den Einstellungen kam genau eine Zeile hinzu. Dashboard, Navigation, Modulvorschauen und Website-Themes blieben unverändert.
- Der letzte Commit ändert nur diesen Bericht. Sein Hash ist im oben verlinkten Dateiverlauf unter `docs: add final autonomous long-run summary report` abrufbar.
