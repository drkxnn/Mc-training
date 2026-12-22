import { reportFor } from '../../core/analytics/runReport';
import { smartBotLabels, type SmartBotSkill } from '../../core/physics/mc189';
import { RESOURCES, RESOURCE_NAMES } from '../../core/physics/mc189/bedwars';
import type { SessionResult } from '../../core/types';
import { ResourceIcon } from './Hud';

export function MatchReport({ session }: { session: SessionResult }) {
  const { cards, extra } = reportFor(session);
  const stats = session.metrics.custom ?? {};
  return <section className="bw-report" data-outcome={stats.outcome}>
    <p className="subtle">{stats.arena === 'standard' ? 'Standard Arena' : 'Classic Rush'}
      {' · '}{stats.speed === 'slow' ? 'Slow Iron' : 'Fast Iron'}
      {' · Bot · '}{smartBotLabels[stats.smartBotSkill as SmartBotSkill]}</p>
    <dl className="result-metrics">
      {cards.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    <dl className="result-more">
      {extra.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    <table aria-label="Ressourcen">
      <thead><tr><th>Ressourcen</th><th>Gesammelt</th><th>Erbeutet</th><th>Ausgegeben</th></tr></thead>
      <tbody>{RESOURCES.map(resource => <tr key={resource}>
        <th scope="row"><ResourceIcon resource={resource} />{RESOURCE_NAMES[resource]}</th>
        <td>{stats['collected_' + resource]}</td><td>{stats['looted_' + resource]}</td>
        <td>{stats['spent_' + resource]}</td>
      </tr>)}</tbody>
    </table>
  </section>;
}
