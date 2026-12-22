import { defaultSkill, smartBotLabels, smartBotSkills, type SmartBotSkill } from '../core/physics/mc189';

interface Props {
  value?: SmartBotSkill;
  disabled?: boolean;
  onChange: (skill: SmartBotSkill) => void;
}

export function SmartBotSkillSelect({ value = defaultSkill, disabled, onChange }: Props) {
  return <label>KI-Stufe <select value={value} disabled={disabled}
    onChange={e => onChange(e.target.value as SmartBotSkill)}>
    {smartBotSkills.map(skill => <option key={skill} value={skill}>{smartBotLabels[skill]}</option>)}
  </select></label>;
}
