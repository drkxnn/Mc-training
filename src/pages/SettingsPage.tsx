import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { soundEngine } from '../core/audio/soundEngine';
import {
  formatInputCode,
  inputManager,
  type CaptureHandle,
} from '../core/input/inputManager';
import { pingDelayTicks } from '../core/physics/mc189';
import {
  findKeybindConflict,
  getKeybindLabel,
  KEYBIND_DEFINITIONS,
  useAppStore,
} from '../core/storage/appStore';
import type { KeybindAction, KeybindGroup } from '../core/types';
import { ThemeToggle } from '../ui/ThemeToggle';
import { CrosshairEditor } from '../ui/Crosshair';

const KEYBIND_GROUPS: readonly { group: KeybindGroup; title: string }[] = [
  { group: 'movement', title: 'Bewegung' },
  { group: 'combat', title: 'Kampf & Interaktion' },
  { group: 'hotbar', title: 'Hotbar (Slots 1–9)' },
];

export function SettingsPage() {
  const settings = useAppStore((s) => s.settings);
  const rawInput = useAppStore(s => s.rawInputSupported);
  const keybinds = useAppStore((s) => s.keybinds);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const updateAudioSettings = useAppStore((s) => s.updateAudioSettings);
  const setKeybind = useAppStore((s) => s.setKeybind);
  const resetKeybinds = useAppStore((s) => s.resetKeybinds);
  const exportBackupJson = useAppStore((s) => s.exportBackupJson);
  const importBackupJson = useAppStore((s) => s.importBackupJson);
  const resetAllData = useAppStore((s) => s.resetAllData);

  const captureRef = useRef<CaptureHandle | null>(null);
  const [capturingAction, setCapturingAction] = useState<KeybindAction | null>(null);
  const [rebindMessage, setRebindMessage] = useState<string | null>(null);

  const [backupText, setBackupText] = useState<string>('');
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);

  useEffect(() => {
    return () => {
      captureRef.current?.cancel();
      captureRef.current = null;
    };
  }, []);

  const handleStartRebind = async (action: KeybindAction) => {
    captureRef.current?.cancel();
    setCapturingAction(action);
    setRebindMessage(
      `Eingabe für "${getKeybindLabel(action)}" erwartet (Taste, Maustaste oder Mausrad drücken; Esc zum Abbrechen)…`,
    );

    const handle = inputManager.captureNextInput({
      allowWheel: true,
      cancelOnEscape: true,
    });
    captureRef.current = handle;

    const code = await handle.promise;
    if (captureRef.current === handle) {
      captureRef.current = null;
    }
    setCapturingAction((current) => (current === action ? null : current));

    if (!code) {
      setRebindMessage('Belegung abgebrochen.');
      return;
    }

    const conflict = findKeybindConflict(useAppStore.getState().keybinds, action, code);
    if (conflict === 'restartRun' || (action === 'restartRun' && (conflict || code === 'End'))) {
      setRebindMessage(`${formatInputCode(code)} ist bereits für ${conflict ? getKeybindLabel(conflict) : 'Beenden'} belegt. Wähle eine freie Taste.`);
      return;
    }
    setKeybind(action, code);
    if (conflict) {
      setRebindMessage(
        `"${getKeybindLabel(action)}" auf ${formatInputCode(code)} gesetzt. Hinweis: Konflikt mit "${getKeybindLabel(conflict)}".`,
      );
    } else {
      setRebindMessage(
        `"${getKeybindLabel(action)}" auf ${formatInputCode(code)} (${code}) gesetzt.`,
      );
    }
  };

  const handleCancelRebind = () => {
    captureRef.current?.cancel();
    captureRef.current = null;
    setCapturingAction(null);
    setRebindMessage('Belegung abgebrochen.');
  };

  const handleExportDownload = () => {
    const json = exportBackupJson();
    setBackupText(json);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mc-trainer-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setBackupStatus('Backup als JSON-Datei heruntergeladen und im Textfeld angezeigt.');
  };

  const handleLoadBackupIntoTextarea = () => {
    const json = exportBackupJson();
    setBackupText(json);
    setBackupStatus('Aktueller Stand als JSON im Textfeld erzeugt.');
  };

  const handleImportFromText = () => {
    const result = importBackupJson(backupText);
    if (result.ok) {
      setBackupStatus(
        `Backup erfolgreich importiert (${result.importedSessions} Sessions übernommen).`,
      );
    } else {
      setBackupStatus(`Import fehlgeschlagen: ${result.error}`);
    }
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setBackupText(content);
      const result = importBackupJson(content);
      if (result.ok) {
        setBackupStatus(
          `Datei "${file.name}" importiert (${result.importedSessions} Sessions übernommen).`,
        );
      } else {
        setBackupStatus(`Import fehlgeschlagen: ${result.error}`);
      }
    } catch {
      setBackupStatus('Datei konnte nicht gelesen werden.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmReset = () => {
    resetAllData();
    setConfirmReset(false);
    setBackupText('');
    setBackupStatus('Alle lokalen Einstellungen, Keybinds und Sessions wurden zurückgesetzt.');
  };

  return (
    <section className="space-y-6">
      <header className="border-b border-neutral-300 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Einstellungen</h2>
          <ThemeToggle />
        </div>
        <p className="text-sm text-neutral-600">
          Keybind-Rebinding, Audio-/Timing-Konfiguration sowie JSON-Backup &amp; Reset.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 border border-neutral-300 p-4">
          <h3 className="text-sm font-semibold">Audio (Web Audio Synthesizer)</h3>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.audio.enabled}
              onChange={(e) => updateAudioSettings({ enabled: e.target.checked })}
            />
            <span>Audio global aktivieren</span>
          </label>

          <div className="space-y-1 text-sm">
            <div className="flex items-center justify-between">
              <label htmlFor="master-volume">Master-Lautstärke</label>
              <span className="font-mono text-xs">
                {Math.round(settings.audio.masterVolume * 100)} %
              </span>
            </div>
            <input
              id="master-volume"
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.audio.masterVolume * 100)}
              onChange={(e) =>
                updateAudioSettings({ masterVolume: Number(e.target.value) / 100 })
              }
              className="w-full"
            />
          </div>

          <label className="flex items-center gap-2">
            <input type="checkbox" checked={settings.autoBrowserFullscreen}
              onChange={e => updateSettings({ autoBrowserFullscreen: e.target.checked })} />
            Beim Start eines Drills automatisch Browser-Vollbild verwenden
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.audio.metronomeEnabled}
              onChange={(e) => updateAudioSettings({ metronomeEnabled: e.target.checked })}
            />
            <span>Metronom-Cues (Tick / Accent)</span>
          </label>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.audio.feedbackEnabled}
              onChange={(e) => updateAudioSettings({ feedbackEnabled: e.target.checked })}
            />
            <span>Feedback-Cues (Hit / Miss / Countdown)</span>
          </label>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                void soundEngine.unlock();
                soundEngine.play('hit');
              }}
              className="border border-neutral-400 px-3 py-1 text-xs hover:bg-neutral-100"
            >
              Test-Ton abspielen
            </button>
          </div>
          <CrosshairEditor />
        </div>

        <div className="space-y-3 border border-neutral-300 p-4">
          <h3 className="text-sm font-semibold">Input &amp; Timing</h3>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>Raw Input</span>
            <span className="rounded border border-neutral-300 px-2 py-1 text-xs">
              {{ active: 'Aktiv', fallback: 'Browser-Fallback', unknown: 'Noch nicht getestet' }[rawInput]}
            </span>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.ignoreKeyRepeat}
              onChange={(e) => updateSettings({ ignoreKeyRepeat: e.target.checked })}
            />
            <span>Tastatur-Auto-Repeat (gedrückt halten) ignorieren</span>
          </label>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.preventContextMenuDuringTraining}
              onChange={(e) =>
                updateSettings({ preventContextMenuDuringTraining: e.target.checked })
              }
            />
            <span>Rechtsklick-Kontextmenü während aktiver Sessions blockieren</span>
          </label>

          <div className="flex items-center gap-3 pt-1 text-sm">
            <label htmlFor="default-bpm">Standard-BPM (Metronom):</label>
            <input
              id="default-bpm"
              type="number"
              min={30}
              max={300}
              value={settings.defaultBpm}
              onChange={(e) => updateSettings({ defaultBpm: Number(e.target.value) })}
              className="w-24 border border-neutral-400 px-2 py-1 font-mono text-sm"
            />
          </div>

          <div className="space-y-1 pt-1 text-sm">
            <div className="flex items-center justify-between">
              <label htmlFor="mc-sensitivity">Minecraft Sensitivity (3D Aim):</label>
              <span className="font-mono text-xs">{settings.mcSensitivity} %</span>
            </div>
            <input
              id="mc-sensitivity"
              type="range"
              min={0}
              max={200}
              step={1}
              value={settings.mcSensitivity}
              onChange={(e) => updateSettings({ mcSensitivity: Number(e.target.value) })}
              className="w-full"
            />
          </div>

          <div className="space-y-1 text-sm">
            <div className="flex items-center justify-between">
              <label htmlFor="mc-fov">Minecraft FOV (3D Aim):</label>
              <span className="font-mono text-xs">{settings.fov}°</span>
            </div>
            <input
              id="mc-fov"
              type="range"
              min={70}
              max={110}
              step={1}
              value={settings.fov}
              onChange={(e) => updateSettings({ fov: Number(e.target.value) })}
              className="w-full"
            />
          </div>

          <h3 className="border-t border-neutral-300 pt-3 text-sm font-semibold">Kamera &amp; Grafik</h3>
          <label className="block text-sm">
            <span className="flex justify-between gap-2">FOV-Effekte beim Sprinten und Spannen
              <span className="font-mono text-xs">{settings.fovEffects} %</span>
            </span>
            <input type="range" min={0} max={100} className="w-full" value={settings.fovEffects}
              onChange={e => updateSettings({ fovEffects: Number(e.target.value) })} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.viewBobbing}
              onChange={e => updateSettings({ viewBobbing: e.target.checked })} />
            Kamerawippen beim Laufen
          </label>
          <label className="block space-y-1 text-sm">Renderauflösung
            <select className="block w-full border border-neutral-400 p-1" value={settings.renderScale}
              onChange={e => updateSettings({ renderScale: e.target.value as typeof settings.renderScale })}>
              <option value="performance">Leistung · 1×</option>
              <option value="balanced">Ausgewogen · bis 1,5×</option>
              <option value="native">Nativ · volle Pixeldichte</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.showFpsHud}
              onChange={e => updateSettings({ showFpsHud: e.target.checked })} />
            FPS und Frame-Zeit anzeigen
          </label>
          <div className="space-y-1 text-sm">
            <label htmlFor="graphic-preset" className="block">Grafikstil</label>
            <select id="graphic-preset" className="w-full border border-neutral-400 p-1"
              value={settings.graphicPreset} onChange={e => updateSettings({
                graphicPreset: e.target.value as typeof settings.graphicPreset,
              })}>
              <option value="mc-classic">Classic MC 1.8.9</option>
              <option value="modern-clean">Modern Clean</option>
              <option value="flat-toon">Flat-Toon</option>
              <option value="competitive">Competitive High-Contrast</option>
              <option value="warm-stylized">Warm Stylized</option>
            </select>
            <div className="flex items-center justify-between pt-2">
              <label htmlFor="block-outline">Blockkanten und Auswahlrahmen</label>
              <output htmlFor="block-outline" className="font-mono text-xs">
                {settings.blockOutlineThickness ? settings.blockOutlineThickness.toFixed(1).replace('.', ',') : 'Aus'}
              </output>
            </div>
            <input id="block-outline" className="w-full" type="range" min={0} max={3} step={.1}
              value={settings.blockOutlineThickness}
              onChange={e => updateSettings({ blockOutlineThickness: Number(e.target.value) })} />
            <label className="flex items-center gap-2 pt-1">
              <input type="checkbox" checked={settings.showParticles}
                onChange={e => updateSettings({ showParticles: e.target.checked })} />
              Partikel bei Treffern, Blockabbau und Explosionen
            </label>
          </div>
          <div className="space-y-1 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={settings.showRangeGuides}
                onChange={e => updateSettings({ showRangeGuides: e.target.checked })} />
              Distanzmarkierungen im Projektiltraining
            </label>
            <p className="text-xs text-neutral-600">Linien alle 10 Blöcke helfen, Entfernung und Pfeilflug einzuschätzen.</p>
          </div>

          {(() => {
            const pingTicks = pingDelayTicks(settings.simulatedPingMs);
            return (
              <div className="space-y-1.5 border-t border-neutral-200 pt-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="mc-simulated-ping">Simulierter Ping (3D-Module):</label>
                  <span className="font-mono text-xs">
                    {settings.simulatedPingMs} ms (One-Way: {pingTicks.oneWayTicks}T · RTT:{' '}
                    {pingTicks.rttTicks}T)
                  </span>
                </div>
                <input
                  id="mc-simulated-ping"
                  type="range"
                  min={0}
                  max={150}
                  step={1}
                  value={settings.simulatedPingMs}
                  onChange={(e) => updateSettings({ simulatedPingMs: Number(e.target.value) })}
                  className="w-full"
                />
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      [0, '0 ms Lokal'],
                      [30, '30 ms EU'],
                      [110, '110 ms Hypixel EU'],
                    ] as const
                  ).map(([ms, label]) => (
                    <button
                      key={ms}
                      type="button"
                      onClick={() => updateSettings({ simulatedPingMs: ms })}
                      className={`border px-2 py-0.5 text-xs ${
                        settings.simulatedPingMs === ms
                          ? 'border-neutral-900 bg-neutral-900 text-white'
                          : 'border-neutral-400 bg-white hover:bg-neutral-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-neutral-600">
                  20 TPS (50 ms/Tick): One-Way = round((Ping / 2) / 50) Ticks (empfangenes KB),
                  RTT = round(Ping / 50) Ticks (Server-Echo: eigener Hit &amp; Projektil-Spawn).
                </p>
              </div>
            );
          })()}
        </div>
      </div>

      <div className="space-y-3 border border-neutral-300 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Minecraft-Keybinds</h3>
            <p className="text-xs text-neutral-600">
              Klicke auf &quot;Neu belegen&quot; und drücke eine Taste, Maustaste oder das Mausrad.
            </p>
          </div>
          <div className="flex gap-2">
            {capturingAction && (
              <button
                type="button"
                onClick={handleCancelRebind}
                className="border border-neutral-500 bg-neutral-100 px-2.5 py-1 text-xs"
              >
                Capture abbrechen
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                resetKeybinds();
                setRebindMessage('Alle Keybinds auf Standardwerte zurückgesetzt.');
              }}
              className="border border-neutral-400 px-2.5 py-1 text-xs hover:bg-neutral-100"
            >
              Standard wiederherstellen
            </button>
          </div>
        </div>

        {rebindMessage && (
          <p className="border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs">
            {rebindMessage}
          </p>
        )}

        <div className="space-y-4">
          {KEYBIND_GROUPS.map(({ group, title }) => {
            const items = KEYBIND_DEFINITIONS.filter((def) => def.group === group);
            return (
              <div key={group} className="space-y-1">
                <h4 className="text-xs font-semibold uppercase text-neutral-500">{title}</h4>
                <table className="w-full border-collapse border border-neutral-300 text-xs">
                  <thead>
                    <tr className="bg-neutral-100 text-left">
                      <th className="border border-neutral-300 px-2.5 py-1.5">Aktion</th>
                      <th className="border border-neutral-300 px-2.5 py-1.5">Belegung</th>
                      <th className="border border-neutral-300 px-2.5 py-1.5">Roh-Code</th>
                      <th className="border border-neutral-300 px-2.5 py-1.5">Status</th>
                      <th className="border border-neutral-300 px-2.5 py-1.5">Ändern</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((def) => {
                      const code = keybinds[def.action];
                      const conflict = findKeybindConflict(keybinds, def.action, code);
                      const isCapturing = capturingAction === def.action;

                      return (
                        <tr key={def.action} className="border-t border-neutral-200">
                          <td className="border border-neutral-300 px-2.5 py-1.5">{def.label}</td>
                          <td className="border border-neutral-300 px-2.5 py-1.5 font-mono font-medium">
                            {isCapturing ? '… warte auf Eingabe …' : formatInputCode(code)}
                          </td>
                          <td className="border border-neutral-300 px-2.5 py-1.5 font-mono text-neutral-600">
                            {code}
                          </td>
                          <td className="border border-neutral-300 px-2.5 py-1.5">
                            {conflict ? (
                              <span className="font-medium text-red-700">
                                Konflikt: {getKeybindLabel(conflict)}
                              </span>
                            ) : (
                              <span className="text-neutral-500">OK</span>
                            )}
                          </td>
                          <td className="border border-neutral-300 px-2.5 py-1.5">
                            <button
                              type="button"
                              onClick={() => void handleStartRebind(def.action)}
                              disabled={isCapturing}
                              className="border border-neutral-400 px-2 py-0.5 hover:bg-neutral-100 disabled:opacity-50"
                            >
                              {isCapturing ? 'Aktiv…' : 'Neu belegen'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      </div>

      <div className="space-y-3 border border-neutral-300 p-4">
        <h3 className="text-sm font-semibold">JSON Backup &amp; Reset</h3>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportDownload}
            className="border border-neutral-400 px-3 py-1.5 text-xs hover:bg-neutral-100"
          >
            JSON herunterladen
          </button>
          <button
            type="button"
            onClick={handleLoadBackupIntoTextarea}
            className="border border-neutral-400 px-3 py-1.5 text-xs hover:bg-neutral-100"
          >
            JSON im Textfeld anzeigen
          </button>
          <label className="cursor-pointer border border-neutral-400 px-3 py-1.5 text-xs hover:bg-neutral-100">
            JSON-Datei importieren
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="backup-json" className="block text-xs font-medium text-neutral-600">
            Backup-JSON (zum Prüfen, Kopieren oder Einfügen für Import)
          </label>
          <textarea
            id="backup-json"
            rows={6}
            value={backupText}
            onChange={(e) => setBackupText(e.target.value)}
            placeholder='{"schemaVersion": 1, ...}'
            className="w-full border border-neutral-300 p-2 font-mono text-xs"
          />
          <button
            type="button"
            onClick={handleImportFromText}
            disabled={backupText.trim().length === 0}
            className="border border-neutral-400 px-3 py-1 text-xs hover:bg-neutral-100 disabled:opacity-50"
          >
            Aus Textfeld importieren
          </button>
        </div>

        {backupStatus && (
          <p className="border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs">
            {backupStatus}
          </p>
        )}

        <div className="border-t border-neutral-300 pt-3">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="border border-red-700 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50"
            >
              Alle lokalen Daten zurücksetzen
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-red-700">
                Wirklich alle Einstellungen, Keybinds und Sessions unwiderruflich löschen?
              </span>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="border border-red-700 bg-red-700 px-3 py-1 text-white"
              >
                Ja, alles zurücksetzen
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="border border-neutral-400 px-3 py-1"
              >
                Abbrechen
              </button>
            </div>
          )}
        </div>
      </div>
      <section className="space-y-2 border-t border-neutral-300 pt-4 text-sm">
        <h3 className="font-semibold">Erweitert / Entwickler</h3>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={settings.developerMode}
            onChange={e => updateSettings({ developerMode: e.target.checked })} />
          Entwicklermodus aktivieren
        </label>
        <p className="text-xs text-neutral-600">Zeigt die Live-Diagnose für Eingaben und Audio. Test-Sessions zählen nicht zum Training.</p>
      </section>
    </section>
  );
}
