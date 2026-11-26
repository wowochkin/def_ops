import { useState } from 'react';
import type { ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import { EQUIPMENT_CONDITIONS, type EquipmentCondition } from '../../../../../../packages/kshvi/src/forces/equipment';
import type { EquipmentEditorRow } from '../../../../../../packages/kshvi/src/forces/equipment-editor';
import { equipmentTypeOptions, newEquipmentRow } from './equipment-type-options';

const stateLabels: Record<EquipmentCondition, string> = {
  SERVICEABLE: 'Исправно', DEGRADED: 'Ограниченно годна', UNDER_REPAIR: 'В ремонте',
  DAMAGED: 'Повреждено', DESTROYED: 'Утрачено', UNKNOWN: 'Неизвестно',
};
const characteristics = [
  ['massTonnes', 'Масса, т'], ['crewRequiredPerUnit', 'Экипаж на единицу'], ['crewAssigned', 'Экипаж назначено'],
  ['payloadTonnes', 'Грузоподъёмность, т'], ['personnelCapacity', 'Вместимость личного состава'],
  ['lengthM', 'Длина, м'], ['widthM', 'Ширина, м'], ['heightM', 'Высота, м'],
] as const;

function numberOrNull(value: string): number | null {
  return value === '' ? null : Number(value);
}

export function EquipmentCreateDialog({ rows, forces, onCreate, onClose }: {
  rows: readonly EquipmentEditorRow[];
  forces: readonly ScenarioForce[];
  onCreate(row: EquipmentEditorRow): void;
  onClose(): void;
}) {
  const [forceId, setForceId] = useState(forces[0]?.id ?? '');
  const [typeId, setTypeId] = useState('NEW');
  const [typeTitle, setTypeTitle] = useState('');
  const [accounting, setAccounting] = useState<'AGGREGATE' | 'INDIVIDUAL'>('AGGREGATE');
  const [authorized, setAuthorized] = useState('');
  const [actual, setActual] = useState('');
  const [stateCounts, setStateCounts] = useState<EquipmentEditorRow['stateCounts']>(() => Object.fromEntries(EQUIPMENT_CONDITIONS.map(id => [id, null])) as EquipmentEditorRow['stateCounts']);
  const [details, setDetails] = useState<Partial<EquipmentEditorRow>>({ movementClass: 'UNKNOWN' });
  const [error, setError] = useState('');
  const types = equipmentTypeOptions(rows);

  function create() {
    try {
      const authorizedValue = numberOrNull(authorized), actualValue = numberOrNull(actual);
      const quantities = [authorizedValue, actualValue, ...Object.values(stateCounts)];
      if (quantities.some(value => value !== null && (!Number.isSafeInteger(value) || value < 0))) {
        throw new Error('Количество должно быть неотрицательным целым или неизвестным');
      }
      onCreate(newEquipmentRow({ rows, forceId, typeId: typeId === 'NEW' ? undefined : typeId, typeTitle, accounting,
        authorized: authorizedValue, actual: actualValue, stateCounts, characteristics: typeId === 'NEW' ? details : undefined }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось добавить технику');
    }
  }

  return <fieldset className="equipment-create-dialog"><legend>Добавить технику</legend>
    <label>Сила<select value={forceId} onChange={event => setForceId(event.target.value)}>
      {forces.map(force => <option key={force.id} value={force.id}>{force.identity.type}</option>)}
    </select></label>
    <label>Тип техники<select value={typeId} onChange={event => setTypeId(event.target.value)}>
      <option value="NEW">Новый тип</option>
      {types.map(type => <option key={type.typeId} value={type.typeId}>{type.title}</option>)}
    </select></label>
    {typeId === 'NEW' && <label>Название нового типа<input value={typeTitle} onChange={event => setTypeTitle(event.target.value)} /></label>}
    <label>Учёт<select value={accounting} onChange={event => setAccounting(event.target.value as 'AGGREGATE' | 'INDIVIDUAL')}>
      <option value="AGGREGATE">Агрегированный</option><option value="INDIVIDUAL">Поштучный</option>
    </select></label>
    <label>Штат<input type="number" min="0" value={authorized} onChange={event => setAuthorized(event.target.value)} /></label>
    <label>Факт<input type="number" min="0" value={actual} onChange={event => setActual(event.target.value)} /></label>
    {EQUIPMENT_CONDITIONS.map(condition => <label key={condition}>{stateLabels[condition]}<input type="number" min="0" value={stateCounts[condition] ?? ''}
      onChange={event => setStateCounts(current => ({ ...current, [condition]: numberOrNull(event.target.value) }))} /></label>)}
    {typeId === 'NEW' && <details><summary>Характеристики нового типа</summary>
      <label>Класс движения<select value={details.movementClass ?? 'UNKNOWN'} onChange={event => setDetails(current => ({ ...current, movementClass: event.target.value }))}>
        <option value="UNKNOWN">Неизвестен</option><option value="WHEELED">Колёсная</option><option value="TRACKED">Гусеничная</option>
      </select></label>
      {characteristics.map(([field, label]) => <label key={field}>{label}<input type="number" min="0" step="any" value={details[field] ?? ''}
        onChange={event => setDetails(current => ({ ...current, [field]: numberOrNull(event.target.value) }))} /></label>)}
    </details>}
    {error && <p role="alert">{error}</p>}
    <button type="button" disabled={!forceId || (typeId === 'NEW' && !typeTitle.trim())} onClick={create}>Добавить технику</button>
    <button type="button" onClick={onClose}>Отмена</button>
  </fieldset>;
}
