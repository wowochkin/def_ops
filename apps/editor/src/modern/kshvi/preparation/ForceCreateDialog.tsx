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
  const [title, setTitle] = useState(nextForceTitle(draft.forces, 'BRIGADE', 'COMBINED_ARMS'));
  const [titleTouched, setTitleTouched] = useState(false);
  const [parentId, setParentId] = useState('');
  const [personnel, setPersonnel] = useState('');
  const [markerId, setMarkerId] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [moralePreset, setMoralePreset] = useState<MoralePresetId | 'REPORT'>('STABLE');
  const [error, setError] = useState('');
  const markers = draft.initialMap?.markers.filter(marker => marker.geometry) ?? [];
  const retitle = (nextLevel: ForceLevel, nextService: string) => {
    if (!titleTouched) setTitle(nextForceTitle(draft.forces, nextLevel, nextService));
  };

  function create() {
    const count = personnel.trim() === '' ? null : Number(personnel);
    if (count !== null && (!Number.isSafeInteger(count) || count < 0)) {
      setError('Личный состав должен быть неотрицательным целым или пустым');
      return;
    }
    onCreate(createForceFromPreset({
      at: draft.updatedAt, forces: draft.forces, sideId, level, service, title, moralePreset,
      parentId: parentId || null, personnel: count, markerId: markerId || undefined, taskTitle,
    }));
  }

  return <fieldset className="force-create-dialog" aria-label="Новая сила"><legend>Новая сила</legend>
    <label>Сторона<select value={sideId} onChange={event => setSideId(event.target.value)}>
      <option value="">Без стороны</option>
      {draft.sides?.map(side => <option key={side.id} value={side.id}>{side.name}</option>)}
    </select></label>
    <label>Организационный уровень<select value={level} onChange={event => {
      const next = event.target.value as ForceLevel;
      setLevel(next); retitle(next, service);
    }}>{Object.entries(FORCE_LEVEL_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label>Род войск<select value={service} onChange={event => { setService(event.target.value); retitle(level, event.target.value); }}>
      {Object.entries(FORCE_SERVICE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>
    <label>Название подразделения<input value={title} onChange={event => { setTitle(event.target.value); setTitleTouched(true); }} /></label>
    <label>Родительская инстанция<select value={parentId} onChange={event => setParentId(event.target.value)}>
      <option value="">Нет</option>
      {draft.forces.map(force => <option key={force.id} value={force.id}>{force.identity.type}</option>)}
    </select></label>
    <label>Личный состав<input type="number" min="0" value={personnel} onChange={event => setPersonnel(event.target.value)} /></label>
    <label>Позиция на карте<select value={markerId} onChange={event => setMarkerId(event.target.value)}>
      <option value="">Не выбрана</option>
      {markers.map(marker => <option key={marker.id} value={marker.id}>{marker.name ?? marker.id}</option>)}
    </select></label>
    <label>Боевая задача<input value={taskTitle} onChange={event => setTaskTitle(event.target.value)} /></label>
    <label>Исходное МПС<select value={moralePreset} onChange={event => setMoralePreset(event.target.value as MoralePresetId | 'REPORT')}>
      <option value="REPORT">Нет доклада</option>
      {Object.entries(MORALE_PRESETS).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
    </select></label>
    {error && <p role="alert">{error}</p>}
    <div className="force-editor-actions">
      <button type="button" disabled={!title.trim()} onClick={create}>Создать силу</button>
      <button type="button" onClick={onClose}>Отмена</button>
    </div>
  </fieldset>;
}
