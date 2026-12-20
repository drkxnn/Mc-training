# Architektur: MC 1.8.9 & BedWars Timing Trainer

## 1. Zielsetzung & Phasenplan

Diese Web-App ist ein lokales Trainingswerkzeug für mechanische Minecraft-1.8.9- & BedWars-Fertigkeiten.

- **Phase 1 (Aktuell – Fundament & Core-Engine):**
  - Zentrale Input-Engine (Tastatur & Maus mit `performance.now()`-Zeitstempeln und Keybind-Auflösung)
  - Web-Audio-Synthesizer für latenzarme Cues (Metronom, Hit/Miss, Countdown)
  - Zustand-Store mit `localStorage`-Persistenz, Highscore-/Statistik-Aggregation sowie JSON-Export/Import/Reset
  - Modul-Registry, Modul-Vertrag (`ModuleContract`), Kopiervorlage (`_template`) und Modul-Stubs
  - Minimal-funktionale UI (Navigation, Dashboard, Settings, Live-Diagnostics) ohne finales visuelles Design
- **Phase 1.x (Trainingsmodule):**
  - `hotkey-drill` – Hotbar-Slot-Wechsel (1–9, Schwert/Blöcke/Spitzhacke/Gapples)
  - `bridge-rhythm` – Fast-Bridge / Ninja-Bridge Sneak- & Klick-Rhythmus
  - `wtap-cps` – W-Tap-Reset-Timing & CPS-Stabilität
  - `quickbuy-drill` – BedWars-Shop-Quickbuy-Sequenzen
- **Phase 2 (Erweiterung):**
  - `aim-tracking` – 3D-Aim- & Tracking-Training (Pointer Lock / Canvas / WebGL)

---

## 2. Verbindliche Architekturregeln

1. **Strikte Trennung von Logik und UI:**
   - Sämtliche Input-, Timing-, Audio-, Scoring- und Store-Logik lebt als **reines TypeScript** in `src/core/` bzw. in der jeweiligen `engine.ts` eines Moduls.
   - React-Komponenten (`*.tsx`) fungieren ausschließlich als dünne View-Schicht: sie abonnieren Zustand/Snapshots, reichen Benutzeraktionen an Core-/Engine-Methoden weiter und rendern schlichte UI-Elemente.
   - Kein `window.addEventListener`, kein `AudioContext`, kein `localStorage` und keine Scoring-Berechnung direkt in React-Komponenten.
2. **Kein finales UI-Design in Phase 1:**
   - Keine Themes, keine Design-Systeme, keine Custom-Fonts, keine UI-Component-Libraries, keine Animationen/Spielereien.
   - Nur klare, lesbare Standard-Elemente (einfache Tabellen, Buttons, Inputs, Basis-Layout mit Tailwind-Utility-Klassen), damit später ein komplett eigenes Design problemlos aufgesetzt werden kann.
3. **Präzises Timing:**
   - Für Intervalle, Reaktionszeiten und Rhythmus-Abweichungen wird ausschließlich `performance.now()` (monotone hochauflösende Uhr) genutzt.
   - `Date.now()` / ISO-Strings werden nur für persistente Session-Metadaten (`startedAt`, `endedAt`, Backup-Zeitstempel) verwendet.
4. **TypeScript `strict: true`:**
   - Keine impliziten `any`, saubere Contracts in `src/core/types/index.ts`.

---

## 3. Ordnerstruktur

```text
/
├── ARCHITECTURE.md
└── src/
    ├── core/
    │   ├── types/
    │   │   └── index.ts          # Zentrale Typen & Verträge (ModuleContract, SessionResult, etc.)
    │   ├── input/
    │   │   └── inputManager.ts   # Zentraler Keyboard- & Mouse-Listener + Rebind-Capture
    │   ├── audio/
    │   │   └── soundEngine.ts    # Web Audio API Synthesizer (latenzfreie Cues)
    │   ├── storage/
    │   │   └── appStore.ts       # Zustand Store + localStorage + JSON Export/Import/Reset
    │   └── registry/
    │       └── moduleRegistry.ts # Zentrale Registrierung aller Trainingsmodule
    ├── modules/
    │   ├── _template/            # Kopiervorlage (engine.ts + View.tsx) für neue Module
    │   ├── hotkey-drill/         # Stub (status: 'planned')
    │   ├── bridge-rhythm/        # Stub (status: 'planned')
    │   ├── wtap-cps/             # Stub (status: 'planned')
    │   ├── quickbuy-drill/       # Stub (status: 'planned')
    │   └── aim-tracking/         # 3D-Tracking mit mc189 und gemeinsamem Renderer
    ├── ui/
    │   ├── Shell.tsx             # Schlichte Navigation (Links: Seiten/Module, Rechts: Inhalt)
    │   └── DiagnosticsView.tsx   # Live-Test für Input-Engine, Keybinds & Audio
    ├── pages/
    │   ├── DashboardPage.tsx     # Modul-Liste + gespeicherte Stats/Highscores
    │   └── SettingsPage.tsx      # Keybind-Rebinding, Audio-Settings, JSON Backup/Reset
    ├── App.tsx
    └── main.tsx
```

---

## 4. Core-Komponenten im Überblick

### `src/core/types/index.ts`
Definiert alle gemeinsamen Schnittstellen:
- `ModuleContract` – Metadaten, Status, Phase und Einstiegskomponente eines Moduls
- `SessionResult` & `SessionMetrics` – Standardisiertes Ergebnisformat für abgeschlossene Trainingssessions
- `TimingEvent` – Einzelnes gemessenes Timing-Ereignis (Abweichung in ms, Aktion, Bewertung)
- `KeybindConfig` & `KeybindAction` – Zuordnung logischer Minecraft-Aktionen auf normalisierte Input-Codes (`KeyW`, `Digit1`, `Mouse0`, `ShiftLeft`, `WheelUp`, …)
- `AppSettings` – Audio-, Timing- und Eingabe-Einstellungen
- `AppBackupPayload` – Versioniertes JSON-Schema für Export/Import

### `src/core/input/inputManager.ts`
- Verwaltet genau einen Satz globaler Event-Listener (`keydown`, `keyup`, `mousedown`, `mouseup`, `wheel`, `contextmenu`, `blur`).
- Normalisiert Tastatur- (`event.code`) und Maus-Eingaben (`Mouse0`–`Mouse4`, `WheelUp`, `WheelDown`).
- Löst den aktuellen Keybind-Stand automatisch in eine `KeybindAction | null` auf.
- Pflegt die Menge aktuell gedrückter Codes (`getPressedCodes()`) und berechnet `deltaMs` seit dem vorherigen Event.
- Stellt einen dedizierten **Capture-Modus** (`captureNextInput()`) für das Keybind-Rebinding bereit (inkl. Abbruch mit `Escape`), ohne normale Listener zu stören.

### `src/core/audio/soundEngine.ts`
- Kapselt die `Web Audio API` (Oszillator + Gain-Envelope, keine externen Audio-Dateien nötig).
- Lazy-Initialisierung und automatisches `resume()` bei Benutzerinteraktion.
- Synthetisiert definierte Cues: `tick`, `accent`, `hit`, `miss`, `countdown`, `start`, `end`.
- Synchronisiert Lautstärke und Mute-Zustand mit dem `appStore`.

### `src/core/storage/appStore.ts`
- Zustand-Store mit `persist`-Middleware auf `localStorage` (Key: `mc-trainer:v1`).
- Verwaltet `settings`, `keybinds` und `sessions`.
- Enthält reine Hilfsfunktionen zur Statistik-/Highscore-Aggregation (`computeModuleStats`), Validierung & Import/Export von JSON-Backups (`exportBackupJson`, `importBackupJson`) sowie vollständigen Reset (`resetAllData`).

### `src/core/registry/moduleRegistry.ts`
- Einzige Wahrheitsquelle für alle verfügbaren Trainingsmodule.
- Stellt `getAllModules()`, `getModuleById(id)` und gruppierte Abfragen bereit.
- Navigation und Dashboard lesen Module ausschließlich aus dieser Registry.

---

## 5. Neues Trainingsmodul anlegen

1. Kopiere `src/modules/_template/` in einen neuen Ordner `src/modules/<modul-id>/`.
2. Implementiere die komplette Trainings-, Timing- und Scoring-Logik in `engine.ts` (reines TypeScript, nutzt `inputManager` und `soundEngine`, erzeugt ein `SessionResult`).
3. Verbinde `View.tsx` nur als dünne UI-Schicht mit der Engine-Instanz und speichere abgeschlossene Sessions über `useAppStore.getState().recordSession(result)`.
4. Registriere das Modul in `src/core/registry/moduleRegistry.ts` mit einem vollständigen `ModuleContract`.
5. Setze `status` von `'planned'` auf `'beta'` oder `'ready'`.

## Gemeinsamer 3D-Renderer (`src/core/render/mc189Renderer.ts`)

`new Mc189Renderer(canvas, options)` verwaltet WebGL, Größenänderungen und Pointer Lock. Ein Canvas-Klick oder `renderer.pointerLock.request()` startet die Sperre. Das Modul startet und pausiert seinen Frame-Loop über `onLockChange(locked)`. Escape, Fokusverlust und `pointerLock.release()` geben die Maus frei. Fehler meldet `onLockError`.

Pro Frame folgen `sim.advance(deltaMs)`, `bridge.applyLook(sim)` und `renderer.render(sim, settings.fov)`. Der Rückgabewert ist das interpolierte `MouseOver` für HUD und Tracking. Angriffe verwenden das Tick-Ziel der Simulation. `aim-tracking` misst den Abstand zur physischen Hitbox und speichert über `recordSession()`.

Der erste Frame und ein Weltwechsel rufen `syncWorld(world)` auf. Danach aktualisieren `VoxelWorld.setBlock` und `removeBlock` über ein Abonnement nur betroffene Mesh-Daten. `addBlockMesh(pos, block)` und `removeBlockMesh(pos)` ändern nur die Darstellung. `blockColor(pos, block)` ordnet z. B. Start, Ziel und gesetzten Blöcken eigene Farben zu. `showHitboxes` und `showExpanded` steuern beide Konturen. Beim Unmount den Loop stoppen, dann Bridge und Renderer mit `dispose()` freigeben. Tests laufen mit `npm run test:aim`.

## MC 1.8.9 Physics Engine (src/core/physics/mc189/)

Die Simulation verwendet die [Spezifikation](docs/mc189-physics/MC189_PHYSICS_SPEC.md) und liest die [Konstanten](docs/mc189-physics/mc189_constants.json) direkt ein. Spieler und Dummies durchlaufen dieselbe Bewegung. `stepTick(input)` simuliert genau 50 ms. `advance(deltaMs)` liest die Eingaben einmal pro fälligem Tick und führt höchstens zehn Ticks pro Frame aus. Serverwerte lassen sich mit `profile` einzeln überschreiben.

Beispiel für die `engine.ts` eines Moduls mit den bestehenden Imports `inputManager` und `useAppStore`. Das Modul verwaltet Pointer Lock und übergibt die Zeitdifferenz aus seinem Renderloop.

```ts
import {
  createFlatArena, createInputBridge, getInterpolatedEntity, LivingEntityState, Mc189Simulation,
} from '../../core/physics/mc189';

function createTraining(canvas: HTMLCanvasElement) {
  const bridge = createInputBridge(inputManager, useAppStore.getState, canvas);
  const sim = new Mc189Simulation({
    world: createFlatArena(12),
    player: new LivingEntityState(0.5, 1, 0.5, true),
    entities: [new LivingEntityState(0.5, 1, 3, true)],
    readInput: bridge.readInput,
  });
  return {
    sim,
    frame(deltaMs: number) {
      sim.advance(deltaMs);
      bridge.applyLook(sim);
      return [sim.player, ...sim.entities].map(e => getInterpolatedEntity(e, sim.renderPartialTicks));
    },
    dispose: bridge.dispose,
  };
}
```

- `aim-tracking` kann Position, Augenhöhe und `settings.fov * fovModifier` rendern. Für Three.js mit unveränderten Weltachsen und YXZ-Rotation gelten `pitchRad = -pitch * Math.PI / 180` und `yawRad = Math.PI - yaw * Math.PI / 180`. Die Simulation blickt bei 0° nach +Z.
- `bridge-rhythm` kann `createBridgePlatform(1, 1)` verwenden und über `sim.subscribe` die Ereignisse `sneakEdgeClamp`, `blockPlaced`, `blockPlaceFailed` und `playerFell` auswerten. `tick` und `timeMs` zählen ab Simulationsstart, `inputTimeMs` enthält bei Klicks den ursprünglichen Zeitstempel von `performance.now()`.
- `wtap-cps` kann mit `readInput: () => ({ ...bridge.readInput(), heldItem: 'sword' })` blocken und `sprintPacket`, `sprintReset`, `attackHit` und `knockbackApplied` vergleichen. Beim Beenden die von `subscribe` zurückgegebene Funktion und `dispose()` aufrufen.

### Blockabbau und Betten

Die [Erweiterung](docs/mc189-physics/MC189_EXTENDED_MECHANICS_SPEC.md) nutzt `mc189_extended_constants.json`. Mit `world.setBlock(x, y, z, WOOL)` lassen sich auch `WOOD_PLANKS`, `ENDSTONE`, `OBSIDIAN` und `BLAST_GLASS` setzen. Bisherige Arenablöcke ohne Härte bleiben geschützt. `world.setBed(x, y, z, 'east')` setzt den Fuß und daneben den Kopf. Entfernen einer Hälfte entfernt beide.

`new Mc189Simulation({ toolType: 'pickaxe_diamond', efficiencyLevel: 2, hasteLevel: 1 })` legt das Werkzeug fest. `stepTick({ attackHeld: true, heldItem: 'shears' })` überschreibt es für einen Tick. `sim.breaking.progress` enthält Ziel, `curBlockDamageMP` und Serverstufe 0 bis 9. Nach dem Abbau meldet `blockBroken` Werkzeug, Dauer und `isBed`. `sim.breaking.blockHitDelay` sperrt nach mehrtickigem Abbau die nächsten fünf Abbauversuche. Der Recorder speichert Fortschritt, Ereignis und beide Blockänderungen eines Betts.

### TNT und Explosionen

`sim.placeAndPrimeTnt()` oder `stepTick({ heldItem: 'tnt', useClicks: 1 })` zündet TNT an der anvisierten Fläche. `sim.primedTnt` enthält die aktiven Entities. Der Startwert 80 erreicht nach 80 Schritten null. Der Vergleich vor dem Dekrement löst die Explosion im 81. Aufruf aus. Ein Rechtsklick zählt schon im selben Tick als erster Schritt. `seed` bestimmt die Hop-Richtung.

`tntProfile: { selfDamage: 2, breakPlacedBlocks: true }` begrenzt den Eigenschaden und erlaubt die Zerstörung markierter Blöcke. Standardwerte sind `null` und `false`. Die Strahlen berücksichtigen Widerstände und stoppen an Schutzglas. Die zusätzlichen Strahlparameter folgen `Explosion.java` Z. 65 bis 104 der lokalen Referenz. Feuerbälle und TNT teilen `getBlockDensity` und `applyExplosion`. `tntPrimed` und `tntExploded` stehen zusammen mit den Posen im Replay. `jumpDeltaTicks` gibt die Ticks seit dem letzten ausgeführten Sprung an, ohne Sprung gilt `null`.

### Leitern, Wasser und Fallschaden

`stepTick({ heldItem: 'ladder', useClicks: 1 })` setzt die Leiter an die anvisierte senkrechte Vollblockseite. Für den Arenaaufbau dient `ladderBlock('north')`. Die Richtung bezeichnet die nach außen zeigende Seite. `isOnLadder(player, world)` prüft die Zelle am Fußmittelpunkt. Der Fallweg pro Tick ist auf 0,15 begrenzt, mit Sneak auf null. Gravitation und Drag folgen nach der Bewegung. Bei horizontaler Kollision setzt die Leiter vor der Gravitation die Steiggeschwindigkeit auf 0,2.

`sim.useWaterBucket()` oder `stepTick({ heldItem: 'water_bucket', useClicks: 1 })` setzt eine Quelle mit Reichweite 5. Der nächste Klick mit leerem Eimer ruft `sim.pickupWaterBucket()` auf. `sim.bucketFull` zeigt den Inhalt. `WATER` ist eine nicht solide Quelle. Die Bewegung berücksichtigt Schwimmen, Strömung zu tieferen Nachbarquellen, Reibung, Gravitation und den Ufer-Hop. Die Simulation modelliert Quellen ohne zeitliche Ausbreitung.

Die verkleinerte Prüfbox in §3.2 beginnt bei Fußhöhe + 0,401. Sie allein ergibt bei einer Quellzelle nur 0,599 Block Eintrittshöhe. Für schnelle Abstiege gilt die dort ausdrücklich genannte MLG-Grenze von 1,599. Erreicht der Spieler in diesem Schritt die Wasseroberfläche, wird auch die Zelle direkt unter der Prüfbox berücksichtigt. Oberhalb dieser Grenze bleibt ein Durchschlag möglich. Bei einem Fall aus 25 Blöcken landet der Spieler in Tick 28. Eine Quelle in Tick 27 oder vor der Bewegung in Tick 28 verhindert die 21 Schadenspunkte. Die Berechnung folgt `LivingEntity.handleFallDamage` der lokalen Referenz und verwendet die bis vor dem Landeschritt angesammelte Fallstrecke.

`ladderGrabbed`, `waterPlaced` und `mlgLanding` stehen in `sim.subscribe` und im Replay zur Verfügung. `mlgLanding` meldet die geometrische Fallhöhe, den tatsächlichen Fallschaden und `timingDeltaTicks` als Landetick minus Setztick (ohne gesetzte Quelle `null`). Beim Arenawechsel bindet `recorder.attach(nextSim)` die neue Welt ein. Der Renderer entfernt alte Leiter-, Wasser- und TNT-Meshes sowie die Abbauanzeige beim Weltwechsel.

### Projektile und Bogen

`sim.throwSnowball()`, `sim.throwEnderPearl()` und `sim.launchFireball()` verwenden standardmäßig den Spieler. Ein Dummy aus `sim.entities` kann als Werfer übergeben werden. `sim.startBowDraw()` hält den Bogen bis `sim.releaseBow()` gespannt. Vor Tick 3 liefert das Loslassen `null`, ab Tick 20 einen kritischen Pfeil. Alternativ steuern `heldItem`, `useClicks` und `useHeld` die Benutzung. Ein Linksklick kann einen anvisierten Feuerball zurückschlagen.

Die Simulation aktualisiert `sim.projectiles` nach der Bewegung aller lebenden Entities. `sim.subscribe` meldet `projectileSpawned`, `projectileHitBlock`, `projectileHitEntity`, `enderPearlTeleport`, `fireballDeflected` und `fireballExploded`. Der Strahl endet am Trefferpunkt `hitVec`. Teleport und Explosion verwenden gemäß [Projektil-Spezifikation](docs/mc189-physics/MC189_PROJECTILES_SPEC.md) die Projektilposition am Tickanfang. Der Renderer interpoliert die Flugbahn und zeichnet mit `showProjectileTrails: true` kurze Spuren.

`new Mc189Simulation({ disableRandomSpread: true, fireballProfile: BEDWARS_FIREBALL_PROFILE })` ermöglicht reproduzierbare Würfe. `seed` steuert den Zufallsgenerator für Streuung und Treffer. Über `profile` lassen sich `powerLevel`, `punchLevel` und `snowballPlayerKnockback` setzen. Dummies zählen standardmäßig als Nichtspieler. Für PvP-Ziele setzt das Modul `isPlayer = true`.

`VANILLA_FIREBALL_PROFILE` ist die Vorgabe. Ein direkter API-Aufruf erzeugt einen Feuerball aus dem Stand, die Vanilla-Feuerkugel als Item erlaubt keinen Wurf. Das BedWars-Preset aktiviert `throwFromItem` und startet auf Augenhöhe. Sein `FireballProfile` legt `launchSpeed`, `cooldownTicks`, `blastRadius`, `horizontalForce`, `verticalForce` und die Eigenschadensgrenze `selfDamage` fest (`null` für Vanilla-Schaden). `breakPlacedBlocks` entfernt nur Blöcke, die `placeBlock` gesetzt hat oder die über `world.setBlock(x, y, z, block, true)` markiert wurden. Die BedWars-Werte sind Trainingsparameter, da der Vanilla-Code keine Serverprofile enthält.

### Referenzmessungen und Annahmen (`npm run test:physics`)

- Ohne Streuung erreicht ein voll gespannter, horizontaler Pfeil 3 Blöcke/Tick. Im BedWars-Preset erreicht ein stehender Spieler bei 180° Yaw und 60° Pitch auf ebener Fläche 3,905005 Blöcke über der Starthöhe.

- §3.3 setzt vor Tick 6 die verbleibende Aufwärtsgeschwindigkeit 0,00301626 auf null. Die Sprunghöhe beträgt damit 1,249187 Blöcke. Die Vergleichsrechnung ohne diese Schwelle ergibt 1,252203. Die Landung erfolgt in Tick 12. Drei aufeinanderfolgende Sprint-Sprünge auf normalen Blöcken erreichen 3,62917, 4,15090 und 4,25184 Blöcke.
- §4.2 löst Y vor X und Z auf. Nach 60 Sneak-Ticks verlässt die Hitbox in Tick 61 den Block. In Tick 62 sinkt Y erstmals. `playerFell` meldet diesen Übergang vom Boden in den Fall.
- §6.6 erlaubt kritische Treffer im Sprint. Für den Zufallsvektor bei fast identischen X/Z-Positionen (§6.4) liefert ein reproduzierbarer Generator (xorshift32, Vorgabe `seed: 1`) die Zufallszahlen. Die Spezifikation gibt für `Math.random()` keinen Replay-Seed vor.
