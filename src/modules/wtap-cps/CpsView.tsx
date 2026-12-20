import { playlistConfig } from '../../core/playlists/runtime';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatInputCode } from '../../core/input/inputManager';
import { useAppStore } from '../../core/storage/appStore';
import { useWtapCpsConfigStore } from './configStore';
import { WtapCpsEngine } from './cpsEngine';
import type {
  CpsDurationSec,
  WtapCpsSnapshot,
} from './types';

const CPS_DURATIONS: readonly CpsDurationSec[] = [5, 10, 15, 30, 0];

function TrendLineSvg({
  title,
  unit,
  values,
}: {
  title: string;
  unit: string;
  values: readonly number[];
}) {
  const width = 560;
  const height = 130;
  const padX = 34;
  const padY = 14;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  if (values.length < 2) {
    return (
      <div className="border border-neutral-300 p-3 text-xs text-neutral-500">
        {title}: Zu wenige Datenpunkte für Verlaufsdiagramm.
      </div>
    );
  }

  const rawMax = Math.max(...values, 10);
  const maxY = Math.ceil(rawMax * 1.15);

  const toX = (idx: number) =>
    padX + (idx / Math.max(1, values.length - 1)) * innerW;
  const toY = (val: number) => padY + innerH - (Math.min(maxY, Math.max(0, val)) / maxY) * innerH;

  const polyline = values.map((v, i) => `${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(' ');

  return (
    <div className="space-y-1 border border-neutral-300 p-3">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold">{title}</span>
        <span className="font-mono text-neutral-500">
          n={values.length} · max {Math.round(rawMax)} {unit}
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full bg-white" role="img" aria-label={title}>
        <line x1={padX} y1={padY} x2={padX} y2={padY + innerH} stroke="#a3a3a3" />
        <line
          x1={padX}
          y1={padY + innerH}
          x2={padX + innerW}
          y2={padY + innerH}
          stroke="#a3a3a3"
        />
        <text x={4} y={padY + 4} fontSize={9} fill="#525252" fontFamily="monospace">
          {maxY}
        </text>
        <text x={4} y={padY + innerH} fontSize={9} fill="#525252" fontFamily="monospace">
          0
        </text>
        <polyline fill="none" stroke="#171717" strokeWidth={1.75} points={polyline} />
        {values.length <= 45 &&
          values.map((v, i) => (
            <circle key={i} cx={toX(i)} cy={toY(v)} r={2.5} fill="#171717" />
          ))}
      </svg>
    </div>
  );
}

export function CpsView() {
  const config = playlistConfig('wtap-cps', useWtapCpsConfigStore((s) => s.config));
  const updateConfig = useWtapCpsConfigStore((s) => s.updateConfig);

  const keybinds = useAppStore((s) => s.keybinds);

  const engineRef = useRef<WtapCpsEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new WtapCpsEngine();
  }

  const [snapshot, setSnapshot] = useState<WtapCpsSnapshot>(() =>
    engineRef.current!.getSnapshot(),
  );

  useEffect(() => {
    const engine = engineRef.current!;
    const unsubscribe = engine.subscribe(setSnapshot);
    return () => {
      unsubscribe();
      engine.dispose();
    };
  }, []);

  const targetArenaRef = useCallback((el: HTMLDivElement | null) => {
    engineRef.current?.bindTargetElement(el);
  }, []);

  const attackKey = formatInputCode(keybinds.attack);
  const useKey = formatInputCode(keybinds.useItem);
  const cpsKeyLabel = config.cpsButton === 'attack' ? attackKey : useKey;

  const summary = snapshot.summary;

  return (
    <section className="space-y-5">
      {config.activeTab === 'cps-stability' && snapshot.phase === 'idle' && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3 border border-neutral-300 p-4">
              <h3 className="text-sm font-semibold">CPS-Test Dauer &amp; Maustaste</h3>
              <div className="space-y-1.5">
                <div className="text-xs font-semibold uppercase text-neutral-500">Dauer</div>
                <div className="flex flex-wrap gap-2">
                  {CPS_DURATIONS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={(e) => {
                        updateConfig({ cpsDurationSec: sec });
                        e.currentTarget.blur();
                      }}
                      className={`border px-3 py-1 text-xs ${
                        config.cpsDurationSec === sec
                          ? 'border-neutral-900 bg-neutral-900 text-white'
                          : 'border-neutral-400 hover:bg-neutral-100'
                      }`}
                    >
                      {sec === 0 ? 'Unendlich' : `${sec}s`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5 pt-2">
                <div className="text-xs font-semibold uppercase text-neutral-500">Maustaste</div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      updateConfig({ cpsButton: 'attack' });
                      e.currentTarget.blur();
                    }}
                    className={`flex-1 border px-3 py-1.5 text-xs ${
                      config.cpsButton === 'attack'
                        ? 'border-neutral-900 bg-neutral-900 text-white'
                        : 'border-neutral-400 hover:bg-neutral-100'
                    }`}
                  >
                    Attack / LMB ({attackKey})
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      updateConfig({ cpsButton: 'useItem' });
                      e.currentTarget.blur();
                    }}
                    className={`flex-1 border px-3 py-1.5 text-xs ${
                      config.cpsButton === 'useItem'
                        ? 'border-neutral-900 bg-neutral-900 text-white'
                        : 'border-neutral-400 hover:bg-neutral-100'
                    }`}
                  >
                    Use / RMB ({useKey})
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-3 border border-neutral-300 p-4">
              <h3 className="text-sm font-semibold">Ziel-Modus &amp; Cursor-Drift</h3>
              <div className="space-y-2">
                <label
                  className={`flex cursor-pointer items-start gap-2 border p-2.5 text-sm ${
                    !config.cpsMovingTarget
                      ? 'border-neutral-800 bg-neutral-100'
                      : 'border-neutral-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="cps-target"
                    checked={!config.cpsMovingTarget}
                    onChange={(e) => {
                      updateConfig({ cpsMovingTarget: false });
                      e.currentTarget.blur();
                    }}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium">Statisches Ziel</div>
                    <div className="text-xs text-neutral-600">
                      Misst CPS-Konstanz und Cursor-Drift vom ersten Klickpunkt (Jitter-/Butterfly-Kontrolle).
                    </div>
                  </div>
                </label>
                <label
                  className={`flex cursor-pointer items-start gap-2 border p-2.5 text-sm ${
                    config.cpsMovingTarget
                      ? 'border-neutral-800 bg-neutral-100'
                      : 'border-neutral-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="cps-target"
                    checked={config.cpsMovingTarget}
                    onChange={(e) => {
                      updateConfig({ cpsMovingTarget: true });
                      e.currentTarget.blur();
                    }}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium">Bewegtes Ziel (Tracking + CPS)</div>
                    <div className="text-xs text-neutral-600">
                      Ein Zielkreis bewegt sich konstant über das Feld – misst zusätzlich die Trefferquote im Ziel.
                    </div>
                  </div>
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-300 bg-neutral-50 p-4">
            <span className="text-xs text-neutral-700">
              Test startet beim ersten Klick ({cpsKeyLabel}) im Klickfeld. Abbruch:{' '}
              <strong>Esc</strong>.
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                engineRef.current?.prepareCpsTest();
              }}
              className="border border-neutral-900 bg-neutral-900 px-5 py-2 text-sm font-medium text-white hover:bg-neutral-800"
            >
              Klickfeld öffnen (Leertaste)
            </button>
          </div>
        </div>
      )}

      {config.activeTab === 'cps-stability' &&
        (snapshot.phase === 'ready' || snapshot.phase === 'running') && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs">
              <span>
                {snapshot.phase === 'ready'
                  ? `Bereit – erster Klick (${cpsKeyLabel}) im Feld startet ${snapshot.cpsEndless ? 'den Endlos-Lauf' : `den ${config.cpsDurationSec}s-Timer`}.`
                  : snapshot.cpsEndless
                    ? `Läuft (Unendlich) – Vergangene Zeit: ${(snapshot.cpsElapsedMs / 1000).toFixed(1)}s`
                    : `Läuft – Restzeit: ${(snapshot.cpsRemainingMs / 1000).toFixed(1)}s`}
              </span>
              <button
                type="button"
                onClick={() => engineRef.current?.finishEarly()}
                className="border border-neutral-900 bg-neutral-900 px-2.5 py-1 font-medium text-white hover:bg-neutral-800"
              >
                Beenden &amp; Auswerten (Esc)
              </button>
            </div>

            {/* Live KPIs */}
            <div className="grid gap-3 sm:grid-cols-5">
              <div className="border border-neutral-300 p-3">
                <div className="text-xs uppercase text-neutral-500">Aktuelle CPS</div>
                <div className="mt-1 font-mono text-xl font-semibold">{snapshot.currentCps}</div>
              </div>
              <div className="border border-neutral-300 p-3">
                <div className="text-xs uppercase text-neutral-500">Ø / Peak CPS</div>
                <div className="mt-1 font-mono text-lg font-semibold">
                  {snapshot.avgCps.toFixed(1)} / {snapshot.peakCps}
                </div>
              </div>
              <div className="border border-neutral-300 p-3">
                <div className="text-xs uppercase text-neutral-500">Stabilität</div>
                <div className="mt-1 font-mono text-xl font-semibold">
                  {snapshot.liveStabilityPercent.toFixed(1)} %
                </div>
              </div>
              <div className="border border-neutral-300 p-3">
                <div className="text-xs uppercase text-neutral-500">Ø / Max Drift</div>
                <div className="mt-1 font-mono text-base font-semibold">
                  {snapshot.liveAvgDriftPx.toFixed(1)} / {snapshot.liveMaxDriftPx.toFixed(1)} px
                </div>
              </div>
              <div className="border border-neutral-300 p-3">
                <div className="text-xs uppercase text-neutral-500">
                  {snapshot.cpsMovingTarget ? 'Ziel-Treffer' : 'Klicks gesamt'}
                </div>
                <div className="mt-1 font-mono text-xl font-semibold">
                  {snapshot.cpsMovingTarget
                    ? snapshot.liveTargetHitPercent === null
                      ? '–'
                      : `${snapshot.liveTargetHitPercent.toFixed(1)} %`
                    : snapshot.totalClicks}
                </div>
              </div>
            </div>

            {/* Click Arena (mousemove tracked via pure TS inside engine) */}
            <div
              ref={targetArenaRef}
              className="relative select-none border-2 border-neutral-800 bg-neutral-50"
              style={{ maxWidth: snapshot.arenaWidth }}
            >
              <svg
                viewBox={`0 0 ${snapshot.arenaWidth} ${snapshot.arenaHeight}`}
                className="block w-full cursor-crosshair"
              >
                {/* Static anchor or moving target */}
                {snapshot.cpsMovingTarget ? (
                  <circle
                    cx={snapshot.targetX}
                    cy={snapshot.targetY}
                    r={snapshot.targetRadius}
                    fill="#fef3c7"
                    stroke="#171717"
                    strokeWidth={2}
                  />
                ) : snapshot.anchorX !== null && snapshot.anchorY !== null ? (
                  <g>
                    <circle
                      cx={snapshot.anchorX}
                      cy={snapshot.anchorY}
                      r={snapshot.targetRadius}
                      fill="none"
                      stroke="#737373"
                      strokeDasharray="4 3"
                    />
                    <circle cx={snapshot.anchorX} cy={snapshot.anchorY} r={3} fill="#171717" />
                  </g>
                ) : (
                  <text
                    x={snapshot.arenaWidth / 2}
                    y={snapshot.arenaHeight / 2}
                    textAnchor="middle"
                    fontSize={14}
                    fill="#525252"
                  >
                    Hier mit {cpsKeyLabel} klicken zum Starten
                  </text>
                )}

                {/* Recent click dots */}
                {snapshot.recentClicks.map((click) => (
                  <circle
                    key={click.index}
                    cx={click.x}
                    cy={click.y}
                    r={2.5}
                    fill={
                      snapshot.cpsMovingTarget
                        ? click.insideTarget
                          ? '#15803d'
                          : '#dc2626'
                        : '#404040'
                    }
                    opacity={0.7}
                  />
                ))}
              </svg>
            </div>
          </div>
        )}

      {/* ================= FINISHED RESULT SCREEN ================= */}
      {snapshot.phase === 'finished' && summary && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border border-neutral-300 bg-neutral-50 p-4">
            <div>
              <h3 className="text-base font-semibold">
                Auswertung ({summary.sessionMode.toUpperCase()})
              </h3>
              <p className="text-xs text-neutral-600">
                {summary.savedSession
                  ? 'Session automatisch im Dashboard gespeichert.'
                  : 'Keine gewerteten Eingaben.'}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  engineRef.current?.prepareCpsTest();
                }}
                className="border border-neutral-900 bg-neutral-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-neutral-800"
              >
                Nochmal starten (Leertaste)
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.returnToSetup()}
                className="border border-neutral-400 bg-white px-4 py-1.5 text-xs hover:bg-neutral-100"
              >
                Zur Konfiguration
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="border border-neutral-300 p-3">
              <div className="text-xs uppercase text-neutral-500">Score</div>
              <div className="mt-1 font-mono text-xl font-semibold">{summary.score}</div>
            </div>
            <div className="border border-neutral-300 p-3">
              <div className="text-xs uppercase text-neutral-500">Ø / Peak CPS</div>
              <div className="mt-1 font-mono text-lg font-semibold">
                {summary.avgCps.toFixed(1)} / {summary.peakCps}
              </div>
            </div>
            <div className="border border-neutral-300 p-3">
              <div className="text-xs uppercase text-neutral-500">Stabilitäts-Score</div>
              <div className="mt-1 font-mono text-xl font-semibold">
                {summary.stabilityScorePercent.toFixed(1)} %
              </div>
            </div>
            <div className="border border-neutral-300 p-3">
              <div className="text-xs uppercase text-neutral-500">Intervall-StdAbw</div>
              <div className="mt-1 font-mono text-xl font-semibold">
                {summary.intervalStdDevMs === null
                  ? '–'
                  : `${summary.intervalStdDevMs.toFixed(1)} ms`}
              </div>
            </div>
            <div className="border border-neutral-300 p-3">
              <div className="text-xs uppercase text-neutral-500">Ø / Max Drift</div>
              <div className="mt-1 font-mono text-base font-semibold">
                {summary.avgDriftPx.toFixed(1)} / {summary.maxDriftPx.toFixed(1)} px
              </div>
            </div>
            <div className="border border-neutral-300 p-3">
              <div className="text-xs uppercase text-neutral-500">
                {summary.targetHitPercent !== null ? 'Ziel-Treffer' : 'Klicks'}
              </div>
              <div className="mt-1 font-mono text-xl font-semibold">
                {summary.targetHitPercent !== null
                  ? `${summary.targetHitPercent.toFixed(1)} %`
                  : summary.totalClicks}
              </div>
            </div>
          </div>

          <TrendLineSvg
            title="Klick-Intervalle über den Run (ms)"
            unit="ms"
            values={summary.clickSamples
              .map((s) => s.intervalMs)
              .filter((v): v is number => v !== null)}
          />
        </div>
      )}
    </section>
  );
}
