import type { AttemptGoal } from '../core/render/roundRun';

export function Attempts({ value, change }: { value: AttemptGoal; change: (goal: AttemptGoal) => void }) {
  return <label>Versuche <select value={value}
    onChange={e => change(e.target.value === 'endless' ? 'endless' : e.target.value === '10' ? 10 : 20)}>
    <option>10</option><option>20</option><option value="endless">Unendlich</option>
  </select></label>;
}

export function Range({ label, min, max, step = 1, value, change }: {
  label: string; min: number; max: number; step?: number; value: number; change: (value: number) => void;
}) {
  return <label>{label} {value}
    <input className="block" type="range" min={min} max={max} step={step} value={value}
      onChange={e => change(e.target.valueAsNumber)} />
  </label>;
}
