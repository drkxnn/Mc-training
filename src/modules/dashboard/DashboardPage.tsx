import { useMemo } from 'react';
import { getModuleById } from '../../core/registry/moduleRegistry';
import { useAppStore } from '../../core/storage/appStore';
import { Icon } from '../../core/ui/HubElements';
import { ModeArtwork } from '../../core/ui/ModeArtwork';
import type { ModuleId } from '../../core/types';
import type { WarmupPlaylist } from '../../core/playlists/model';
import type { TrainingId } from '../../core/ui/modeCatalog';
import { bestLabel, overview, percent, timeLabel, warmupFor } from './model';
import { History } from './History';

const examples: Record<TrainingId, string> = {
  bedwars: 'classic-rush',
  'bridge-rhythm': 'paced-bridge', 'combat-duel': 'block-hit', 'aim-tracking': 'combo-circle',
  'projectile-aim': 'grid-targets', 'pearl-trainer': 'obstacle-arc', 'clutch-trainer': 'ladder-clutch',
  'fireball-jump': 'gap-jump', 'bridge-fight': 'blocker', 'kb-reducing': 'jump-reset',
  'parkour-trainer': 'vertical-tower', 'bed-break': 'speed-break', 'block-extensions': '9b',
  'hotkey-drill': 'combo', 'quickbuy-drill': 'mixed', 'cps-drift': 'cps-tracking',
};

interface Props {
  onOpenModule: (id: ModuleId) => void;
  onWarmup: (playlist: WarmupPlaylist) => void;
}

export function DashboardPage({ onOpenModule, onWarmup }: Props) {
  const sessions = useAppStore(s => s.sessions);
  const playlists = useAppStore(s => s.playlists);
  const drills = useAppStore(s => s.scenarios);
  const warmup = useMemo(() => warmupFor(playlists, drills), [playlists, drills]);
  const { groups, stats, recent, top } = useMemo(() => overview(sessions), [sessions]);
  const enoughData = groups.some(group => group.modules.some(m => m.stats.sessionsCount >= 3));

  return <section className="dashboard">
    <header>
      <h2 className="dashboard-title">Dashboard</h2>
      <div className="dashboard-summary">
        <dl>
          <div><dt>Sessions</dt><dd>{stats.totalSessions}</dd></div>
          <div><dt>Trainingszeit</dt><dd>{timeLabel(stats.totalDurationMs)}</dd></div>
          <div><dt>Ø Genauigkeit</dt><dd>{percent(stats.avgAccuracyPercent)}</dd></div>
        </dl>
        <button type="button" className="hub-btn primary" title={warmup.name} onClick={() => onWarmup(warmup)}>
          <Icon name="play" />Warmup starten
        </button>
      </div>
    </header>

    <section aria-labelledby="needs">
      <h3 id="needs" className="section-title">Trainingsbedarf</h3>
      {!top.length ? <div className="needs-empty">
        <Icon name="target" size={20} />
        <p>{enoughData ? 'Aktuell gibt es keine auffälligen Schwächen in deinen Läufen.' :
          'Nach drei Läufen im selben Modul siehst du hier gezielte Übungstipps.'}</p>
      </div> : <div className="needs-list">
        {top.map(w => {
          const label = getModuleById(w.moduleId)?.name;
          return <article className="need-card" key={w.moduleId}>
            <p className="eyebrow">{label}</p>
            <h4>{w.metric}</h4>
            <p className="subtle">{w.detail}</p>
            <button type="button" className="train-link" aria-label={'Jetzt trainieren · ' + label}
              onClick={() => onOpenModule(w.moduleId)}>Jetzt trainieren <Icon name="next" size={14} /></button>
          </article>;
        })}
      </div>}
    </section>

    {groups.map(group => <section key={group.dimension} aria-labelledby={'group-' + group.dimension}>
      <h3 className="section-title" id={'group-' + group.dimension}>{group.title}</h3>
      <div className="training-cards">
        {group.modules.map(({ module, stats }) =>
          <button type="button" key={module.id} className="training-card" aria-label={module.name}
            aria-describedby={'about-' + module.id} onClick={() => onOpenModule(module.id)}>
            <strong>{module.name}</strong>
            <span className="card-preview"><ModeArtwork id={module.id} mode={examples[module.id as TrainingId]} /></span>
            <span className="card-about" id={'about-' + module.id}>{module.shortDescription}</span>
            <span className="card-facts">
              <span>{stats.sessionsCount} {stats.sessionsCount === 1 ? 'Lauf' : 'Läufe'}</span>
              <span>Bestwert {bestLabel(stats)}</span>
              <Icon name="next" size={15} />
            </span>
          </button>)}
      </div>
    </section>)}
    <History recent={recent} />
  </section>;
}
