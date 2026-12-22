import * as React from 'react';
import { useAppStore } from '../storage/appStore';

type ScoreRow = readonly [label: string, value: string | number, color?: 'blue' | 'red' | 'cyan' | 'green' | 'gold'];
export interface ScoreboardData {
  title: string;
  subtitle?: string;
  rows: readonly (ScoreRow | false | undefined)[];
  footer?: string;
}

const room = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(min-width: 310px) and (min-height: 600px), (min-width: 960px) and (min-height: 390px)')
  : null;

function subscribe(onResize: () => void) {
  room?.addEventListener('change', onResize);
  return () => room?.removeEventListener('change', onResize);
}

// When the HUD cannot fit between the notices and the hotbar, restore the inline stats.
export function useIngameScoreboard() {
  const enabled = useAppStore(s => s.settings.showIngameScoreboard);
  const fits = React.useSyncExternalStore(subscribe, () => room?.matches ?? true, () => true);
  return enabled && fits;
}

export function IngameScoreboard({ title, subtitle, rows, footer }: ScoreboardData) {
  return <aside className="ingame-scoreboard pointer-events-none" aria-label={title}>
    <strong>{title}</strong>
    {subtitle && <div className="score-subtitle">{subtitle}</div>}
    <dl>{rows.map(row => row && <div key={row[0]} data-color={row[2]}>
      <dt>{row[0]}</dt><dd>{row[1]}</dd>
    </div>)}</dl>
    {footer && <div className="score-footer">{footer}</div>}
  </aside>;
}

export function splitText(ticks?: number) {
  if (ticks === undefined) return '–';
  return (ticks > 0 ? '+' : ticks < 0 ? '−' : '±') + (Math.abs(ticks) / 20).toFixed(2) + ' s';
}
