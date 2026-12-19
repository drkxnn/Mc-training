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
    │   └── aim-tracking/         # Stub (status: 'planned', Phase 2)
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
