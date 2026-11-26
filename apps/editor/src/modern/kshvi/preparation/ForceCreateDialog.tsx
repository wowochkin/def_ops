import { useState } from 'react';
import type { PreparationDraft, ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import { createForceFromPreset, FORCE_LEVEL_LABELS, FORCE_SERVICE_LABELS, nextForceTitle, type ForceLevel } from './force-presets';
import { MORALE_PRESETS, type MoralePresetId } from './morale-presets';

export function ForceCreateDialog({ draft, onCreate, onClose }: {
  draft: PreparationDraft;
  onCreate(force: ScenarioForce): void;
  onClose(): void;
}) {
  const [sideId, setSideId] = useState(draft.sides?.[0]?.id ?? '');
  const [level, setLevel] = useState<ForceLevel>('BRIGADE');
  const [service, setService] = useState('COMBINED_ARMS');
  const [title, setTitle] = useState(nextForceTitle(draft.forces, 'BRIGADE'));
  const [moralePreset, setMoralePreset] = useState<MoralePresetId | 'REPORT'>('STABLE');
  return <fieldset className="force-create-dialog" aria-label="Новая сила"><legend>Новая сила</legend>
    <label>Сторона<select value={sideId} onChange={event => setSideId(event.target.value)}>
      <option value="">Без стороны</option>
      {draft.sides?.map(side => <option key={side.id} value={side.id}>{side.name}</option>)}
    </select></label>
    <label>Организационный уровень<select value={level} onChange={event => {
      const next = event.target.value as ForceLevel;
      setLevel(next); setTitle(nextForceTitle(draft.forces, next));
    }}>{Object.entries(FORCE_LEVEL_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label>Род войск<select value={service} onChange={event => setService(event.target.value)}>
      {Object.entries(FORCE_SERVICE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>
    <label>Название подразделения<input value={title} onChange={event => setTitle(event.target.value)} /></label>
    <label>Исходное МПС<select value={moralePreset} onChange={event => setMoralePreset(event.target.value as MoralePresetId | 'REPORT')}>
      <option value="REPORT">Нет доклада</option>
      {Object.entries(MORALE_PRESETS).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
    </select></label>
    <div className="force-editor-actions">
      <button type="button" disabled={!title.trim()} onClick={() => onCreate(createForceFromPreset({
        at: draft.updatedAt, forces: draft.forces, sideId, level, service, title, moralePreset,
      }))}>Создать силу</button>
      <button type="button" onClick={onClose}>Отмена</button>
    </div>
  </fieldset>;
}
