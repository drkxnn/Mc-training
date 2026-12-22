import { useEffect, useState } from 'react';
import { soundEngine } from '../core/audio/soundEngine';
import { formatInputCode, inputManager } from '../core/input/inputManager';
import {
  getKeybindLabel,
  KEYBIND_DEFINITIONS,
  useAppStore,
} from '../core/storage/appStore';
import type {
  AudioCueType,
  InputCode,
  NormalizedInputEvent,
  SessionResult,
} from '../core/types';

const MAX_LOG_ENTRIES = 25;

const AUDIO_CUES: readonly { cue: AudioCueType; label: string }[] = [
  { cue: 'tick', label: 'Tick' },
  { cue: 'accent', label: 'Accent' },
  { cue: 'hit', label: 'Hit' },
  { cue: 'miss', label: 'Miss' },
  { cue: 'countdown', label: 'Countdown' },
  { cue: 'start', label: 'Start' },
  { cue: 'end', label: 'End' },
];

interface LogRow {
  seq: number;
  event: NormalizedInputEvent;
}

export function DiagnosticsView() {
  const keybinds = useAppStore((s) => s.keybinds);
  const audioSettings = useAppStore((s) => s.settings.audio);
  const recordSession = useAppStore((s) => s.recordSession);

  const [pressedCodes, setPressedCodes] = useState<readonly InputCode[]>(() =>
    inputManager.getPressedCodes(),
  );
  const [eventLog, setEventLog] = useState<LogRow[]>([]);
  const [trainingLock, setTrainingLock] = useState(false);
  const [audioState, setAudioState] = useState(() => soundEngine.getState());
  const [lastCueInfo, setLastCueInfo] = useState<string>('–');

  useEffect(() => {
    inputManager.start();
    let seq = 0;

    const unsubEvents = inputManager.subscribe((event) => {
      seq += 1;
      const entry: LogRow = { seq, event };
      setEventLog((prev) => [entry, ...prev].slice(0, MAX_LOG_ENTRIES));
    });

    const unsubPressed = inputManager.subscribePressedChange((codes) => {
      setPressedCodes(codes);
    });

    return () => {
      unsubEvents();
      unsubPressed();
      inputManager.setTrainingActive(false);
    };
  }, []);

  const handleToggleTrainingLock = (checked: boolean) => {
    setTrainingLock(checked);
    inputManager.setTrainingActive(checked);
  };

  const handleUnlockAudio = async () => {
    const ok = await soundEngine.unlock();
    setAudioState(soundEngine.getState());
    setLastCueInfo(ok ? 'AudioContext entsperrt (running)' : 'AudioContext konnte nicht entsperrt werden');
  };

  const handlePlayCue = (cue: AudioCueType) => {
    const played = soundEngine.play(cue);
    setAudioState(soundEngine.getState());
    setLastCueInfo(
      played
        ? `Cue "${cue}" abgespielt`
        : `Cue "${cue}" unterdrückt (Audio/Kategorie deaktiviert oder Lautstärke 0)`,
    );
  };

  const handleCreateDummySession = () => {
    const now = new Date().toISOString();
    const dummy: SessionResult = {
      id: `diag-${Date.now()}`,
      moduleId: 'hotkey-drill',
      diagnostic: true,
      startedAt: now,
      endedAt: now,
      durationMs: 15000,
      score: 1200,
      metrics: {
        accuracyPercent: 92.3,
        avgDeltaMs: 18.4,
        bestStreak: 9,
        totalAttempts: 13,
        hits: 12,
        misses: 1,
      },
      notes: 'Diagnostics Test-Session',
    };
    recordSession(dummy);
    setLastCueInfo('Test-Session für "hotkey-drill" im Store gespeichert.');
  };

  return (
    <section className="space-y-6">
      <header className="border-b border-neutral-300 pb-3">
        <h2 className="text-lg font-semibold">Diagnostics (Live-Test)</h2>
        <p className="text-sm text-neutral-600">
          Prüft Input-Engine (Keyboard &amp; Maus), Keybind-Auflösung, Web-Audio-Synthesizer und
          Store-Persistenz live.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3 border border-neutral-300 p-4">
          <h3 className="text-sm font-semibold">Input-Engine Status</h3>
          <div className="space-y-1 text-sm">
            <p>
              Listener aktiv:{' '}
              <strong className="font-mono">{inputManager.isStarted() ? 'ja' : 'nein'}</strong>
            </p>
            <label className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                checked={trainingLock}
                onChange={(e) => handleToggleTrainingLock(e.target.checked)}
              />
              <span>Trainingsmodus simulieren (Rechtsklick-Kontextmenü blockieren)</span>
            </label>
          </div>

          <div>
            <p className="text-xs font-medium uppercase text-neutral-500">Aktuell gedrückt</p>
            <div className="mt-1 flex min-h-8 flex-wrap gap-1.5 border border-neutral-200 bg-neutral-50 p-2 text-xs font-mono">
              {pressedCodes.length === 0 ? (
                <span className="text-neutral-500">Keine Taste / Maustaste aktiv</span>
              ) : (
                pressedCodes.map((code) => {
                  const action = inputManager.resolveAction(code);
                  return (
                    <span key={code} className="border border-neutral-400 bg-white px-2 py-0.5">
                      {formatInputCode(code)}
                      {action ? ` → ${action}` : ''}
                    </span>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="space-y-3 border border-neutral-300 p-4">
          <h3 className="text-sm font-semibold">Audio-Synthesizer Test</h3>
          <div className="text-sm">
            <p>
              AudioContext: <strong className="font-mono">{audioState}</strong> | Master:{' '}
              <strong>
                {audioSettings.enabled ? `${Math.round(audioSettings.masterVolume * 100)}%` : 'Aus'}
              </strong>
            </p>
            <p className="text-xs text-neutral-600">
              Metronom: {audioSettings.metronomeEnabled ? 'An' : 'Aus'} | Feedback:{' '}
              {audioSettings.feedbackEnabled ? 'An' : 'Aus'}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleUnlockAudio}
              className="border border-neutral-400 bg-neutral-100 px-2.5 py-1 text-xs font-medium"
            >
              Audio entsperren
            </button>
            {AUDIO_CUES.map(({ cue, label }) => (
              <button
                key={cue}
                type="button"
                onClick={() => handlePlayCue(cue)}
                className="border border-neutral-400 px-2.5 py-1 text-xs hover:bg-neutral-100"
              >
                {label}
              </button>
            ))}
          </div>

          <p className="text-xs text-neutral-600">Status: {lastCueInfo}</p>
        </div>
      </div>

      <div className="space-y-2 border border-neutral-300 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Aktive Keybinds (Live-Highlight)</h3>
          <span className="text-xs text-neutral-500">
            Drücke beliebige konfigurierte Tasten oder Maustasten
          </span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {KEYBIND_DEFINITIONS.map((def) => {
            const code = keybinds[def.action];
            const isActive = pressedCodes.includes(code);
            return (
              <div
                key={def.action}
                className={`flex items-center justify-between border px-2.5 py-1.5 text-xs ${
                  isActive
                    ? 'border-neutral-800 bg-neutral-200 font-semibold'
                    : 'border-neutral-200 bg-white'
                }`}
              >
                <span className="truncate">{def.label}</span>
                <span className="ml-2 shrink-0 font-mono">{formatInputCode(code)}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="space-y-2 border border-neutral-300 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            Live Event-Log (letzte {MAX_LOG_ENTRIES} Events)
          </h3>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleCreateDummySession}
              className="border border-neutral-400 px-2.5 py-1 text-xs hover:bg-neutral-100"
            >
              Test-Session speichern
            </button>
            <button
              type="button"
              onClick={() => setEventLog([])}
              className="border border-neutral-400 px-2.5 py-1 text-xs hover:bg-neutral-100"
            >
              Log leeren
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-neutral-300 text-xs">
            <thead>
              <tr className="bg-neutral-100 text-left">
                <th className="border border-neutral-300 px-2 py-1">#</th>
                <th className="border border-neutral-300 px-2 py-1">Zeit (ms)</th>
                <th className="border border-neutral-300 px-2 py-1">Delta (ms)</th>
                <th className="border border-neutral-300 px-2 py-1">Gerät</th>
                <th className="border border-neutral-300 px-2 py-1">Art</th>
                <th className="border border-neutral-300 px-2 py-1">Code</th>
                <th className="border border-neutral-300 px-2 py-1">Aktion</th>
                <th className="border border-neutral-300 px-2 py-1">Repeat</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {eventLog.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="border border-neutral-300 px-2 py-3 text-center font-sans text-neutral-500"
                  >
                    Noch keine Eingaben erfasst. Drücke Tasten, klicke oder scrolle.
                  </td>
                </tr>
              ) : (
                eventLog.map(({ seq, event }) => (
                  <tr key={seq} className="border-t border-neutral-200">
                    <td className="border border-neutral-300 px-2 py-1">{seq}</td>
                    <td className="border border-neutral-300 px-2 py-1">
                      {event.timestamp.toFixed(1)}
                    </td>
                    <td className="border border-neutral-300 px-2 py-1">
                      {event.deltaMs === null ? '–' : `${event.deltaMs.toFixed(2)}`}
                    </td>
                    <td className="border border-neutral-300 px-2 py-1">{event.device}</td>
                    <td className="border border-neutral-300 px-2 py-1">{event.kind}</td>
                    <td className="border border-neutral-300 px-2 py-1">
                      {event.code} ({formatInputCode(event.code)})
                    </td>
                    <td className="border border-neutral-300 px-2 py-1 font-sans">
                      {event.action ? getKeybindLabel(event.action) : '–'}
                    </td>
                    <td className="border border-neutral-300 px-2 py-1">
                      {event.repeat ? 'ja' : 'nein'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
