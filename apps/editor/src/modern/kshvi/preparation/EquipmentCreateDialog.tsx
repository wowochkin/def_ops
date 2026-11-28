import { useState } from 'react';
import type { ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import { EQUIPMENT_CONDITIONS, type EquipmentCondition } from '../../../../../../packages/kshvi/src/forces/equipment';
import type { EquipmentEditorRow } from '../../../../../../packages/kshvi/src/forces/equipment-editor';
import {
  equipmentTypeOptions,
  newEquipmentRow,
  STANDARD_EQUIPMENT_PRESETS,
  type StandardEquipmentPreset,
} from './equipment-type-options';

const EXTRA_CONDITIONS: readonly EquipmentCondition[] = ['DEGRADED', 'UNDER_REPAIR', 'DAMAGED', 'DESTROYED', 'UNKNOWN'];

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
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [typeTitle, setTypeTitle] = useState('');
  const [accounting, setAccounting] = useState<'AGGREGATE' | 'INDIVIDUAL'>('AGGREGATE');
  const [authorized, setAuthorized] = useState('');
  const [actual, setActual] = useState('');
  const [actualTouched, setActualTouched] = useState(false);
  const [serviceableTouched, setServiceableTouched] = useState(false);
  const [stateCounts, setStateCounts] = useState<EquipmentEditorRow['stateCounts']>(() =>
    Object.fromEntries(EQUIPMENT_CONDITIONS.map(id => [id, null])) as EquipmentEditorRow['stateCounts'],
  );
  const [details, setDetails] = useState<Partial<EquipmentEditorRow>>({ movementClass: 'UNKNOWN' });
  const [error, setError] = useState('');
  const types = equipmentTypeOptions(rows);
  const categories = [...new Set(STANDARD_EQUIPMENT_PRESETS.map(p => p.category))];

  function applyPreset(preset: StandardEquipmentPreset) {
    setTypeId('NEW');
    setSelectedPresetId(preset.presetId);
    setTypeTitle(preset.title);
    const countStr = String(preset.defaultAuthorized);
    setAuthorized(countStr);
    if (!actualTouched) setActual(countStr);
    if (!serviceableTouched) {
      setStateCounts({
        SERVICEABLE: preset.defaultAuthorized,
        DEGRADED: 0,
        UNDER_REPAIR: 0,
        DAMAGED: 0,
        DESTROYED: 0,
        UNKNOWN: 0,
      });
    }
    setDetails({
      movementClass: preset.movementClass,
      massTonnes: preset.massTonnes,
      crewRequiredPerUnit: preset.crewRequiredPerUnit,
      crewAssigned: preset.defaultAuthorized * preset.crewRequiredPerUnit,
      payloadTonnes: preset.payloadTonnes,
      personnelCapacity: preset.personnelCapacity,
      lengthM: preset.lengthM,
      widthM: preset.widthM,
      heightM: preset.heightM,
    });
    setError('');
  }

  function handleAuthorizedChange(val: string) {
    setAuthorized(val);
    const parsed = numberOrNull(val);
    if (!actualTouched) {
      setActual(val);
      if (!serviceableTouched) {
        setStateCounts(current => ({
          ...current,
          SERVICEABLE: parsed,
          DEGRADED: parsed !== null ? (current.DEGRADED ?? 0) : current.DEGRADED,
          UNDER_REPAIR: parsed !== null ? (current.UNDER_REPAIR ?? 0) : current.UNDER_REPAIR,
          DAMAGED: parsed !== null ? (current.DAMAGED ?? 0) : current.DAMAGED,
          DESTROYED: parsed !== null ? (current.DESTROYED ?? 0) : current.DESTROYED,
          UNKNOWN: parsed !== null ? (current.UNKNOWN ?? 0) : current.UNKNOWN,
        }));
      }
    }
  }

  function handleActualChange(val: string) {
    setActualTouched(true);
    setActual(val);
    const parsed = numberOrNull(val);
    if (!serviceableTouched) {
      setStateCounts(current => ({
        ...current,
        SERVICEABLE: parsed,
        DEGRADED: parsed !== null ? (current.DEGRADED ?? 0) : current.DEGRADED,
        UNDER_REPAIR: parsed !== null ? (current.UNDER_REPAIR ?? 0) : current.UNDER_REPAIR,
        DAMAGED: parsed !== null ? (current.DAMAGED ?? 0) : current.DAMAGED,
        DESTROYED: parsed !== null ? (current.DESTROYED ?? 0) : current.DESTROYED,
        UNKNOWN: parsed !== null ? (current.UNKNOWN ?? 0) : current.UNKNOWN,
      }));
    }
  }

  function create() {
    try {
      const authorizedValue = numberOrNull(authorized);
      const actualValue = numberOrNull(actual);
      // Если фактическое и исправное заданы, незаполненные неисправные графы по умолчанию равны 0
      const resolvedStates: Record<EquipmentCondition, number | null> = { ...stateCounts };
      if (actualValue !== null && resolvedStates.SERVICEABLE !== null) {
        for (const cond of EXTRA_CONDITIONS) {
          if (resolvedStates[cond] === null) resolvedStates[cond] = 0;
        }
      }
      const quantities = [authorizedValue, actualValue, ...Object.values(resolvedStates)];
      if (quantities.some(value => value !== null && (!Number.isSafeInteger(value) || value < 0))) {
        throw new Error('Количество должно быть неотрицательным целым или неизвестным');
      }
      onCreate(newEquipmentRow({
        rows,
        forceId,
        typeId: typeId === 'NEW' ? (selectedPresetId ? `preset:${selectedPresetId}` : undefined) : typeId,
        typeTitle,
        accounting,
        authorized: authorizedValue,
        actual: actualValue,
        stateCounts: resolvedStates,
        characteristics: typeId === 'NEW' ? details : undefined,
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось добавить технику');
    }
  }

  return <fieldset className="equipment-create-dialog"><legend>Добавить технику</legend>
    <div className="preset-picker-bar">
      <span className="preset-picker-title">Быстрый выбор штатного образца ВВТ (подставляет ТТХ и численность):</span>
      <div className="preset-chip-list">
        {STANDARD_EQUIPMENT_PRESETS.slice(0, 10).map(preset => (
          <button
            type="button"
            key={preset.presetId}
            className={`preset-chip${selectedPresetId === preset.presetId ? ' is-active' : ''}`}
            onClick={() => applyPreset(preset)}
          >
            {preset.title} <small>({preset.defaultAuthorized})</small>
          </button>
        ))}
      </div>
    </div>

    <label>Сила<select value={forceId} onChange={event => setForceId(event.target.value)}>
      {forces.map(force => <option key={force.id} value={force.id}>{force.identity.type}</option>)}
    </select></label>

    <label>Тип техники<select value={selectedPresetId ? `PRESET:${selectedPresetId}` : typeId} onChange={event => {
      const val = event.target.value;
      if (val.startsWith('PRESET:')) {
        const preset = STANDARD_EQUIPMENT_PRESETS.find(p => p.presetId === val.slice(7));
        if (preset) applyPreset(preset);
      } else {
        setSelectedPresetId('');
        setTypeId(val);
      }
    }}>
      <option value="NEW">Свой образец (ввести вручную)</option>
      {categories.map(cat => (
        <optgroup key={cat} label={cat}>
          {STANDARD_EQUIPMENT_PRESETS.filter(p => p.category === cat).map(p => (
            <option key={p.presetId} value={`PRESET:${p.presetId}`}>{p.title} ({p.massTonnes} т, эк. {p.crewRequiredPerUnit})</option>
          ))}
        </optgroup>
      ))}
      {types.length > 0 && <optgroup label="Уже добавленные в сценарий">
        {types.map(type => <option key={type.typeId} value={type.typeId}>{type.title}</option>)}
      </optgroup>}
    </select></label>

    {typeId === 'NEW' && <label>Название нового типа<input value={typeTitle} placeholder="Например: Танк Т-72Б3 или БМП-3" onChange={event => {
      setTypeTitle(event.target.value);
      setSelectedPresetId('');
    }} /></label>}

    <label>Штат<input type="number" min="0" placeholder="По штату, ед." value={authorized} onChange={event => handleAuthorizedChange(event.target.value)} /></label>
    <label>Факт<input type="number" min="0" placeholder="В наличии, ед." value={actual} onChange={event => handleActualChange(event.target.value)} /></label>
    <label>{stateLabels.SERVICEABLE}<input type="number" min="0" placeholder="В строю, ед." value={stateCounts.SERVICEABLE ?? ''}
      onChange={event => {
        setServiceableTouched(true);
        setStateCounts(current => ({ ...current, SERVICEABLE: numberOrNull(event.target.value) }));
      }} /></label>

    <details className="equipment-advanced-details">
      <summary>Неисправности, вид учёта и характеристики образца (необязательно)</summary>
      <div className="force-details-grid">
        <label>Учёт<select value={accounting} onChange={event => setAccounting(event.target.value as 'AGGREGATE' | 'INDIVIDUAL')}>
          <option value="AGGREGATE">Агрегированный (общим числом)</option><option value="INDIVIDUAL">Поштучный (по бортовым номерам)</option>
        </select></label>
        {EXTRA_CONDITIONS.map(condition => <label key={condition}>{stateLabels[condition]}<input type="number" min="0" placeholder="0" value={stateCounts[condition] ?? ''}
          onChange={event => setStateCounts(current => ({ ...current, [condition]: numberOrNull(event.target.value) }))} /></label>)}
      </div>
      {typeId === 'NEW' && <details className="equipment-specs-subdetails"><summary>Характеристики нового типа (масса, габариты, экипаж)</summary>
        <div className="force-details-grid">
          <label>Класс движения<select value={details.movementClass ?? 'UNKNOWN'} onChange={event => setDetails(current => ({ ...current, movementClass: event.target.value }))}>
            <option value="UNKNOWN">Неизвестен</option><option value="WHEELED">Колёсная</option><option value="TRACKED">Гусеничная</option>
          </select></label>
          {characteristics.map(([field, label]) => <label key={field}>{label}<input type="number" min="0" step="any" value={details[field] ?? ''}
            onChange={event => setDetails(current => ({ ...current, [field]: numberOrNull(event.target.value) }))} /></label>)}
        </div>
      </details>}
    </details>

    {error && <p role="alert" className="kshvi-error">{error}</p>}
    <div className="force-editor-actions">
      <button type="button" className="kshvi-primary" disabled={!forceId || (typeId === 'NEW' && !typeTitle.trim())} onClick={create}>Добавить технику</button>
      <button type="button" onClick={onClose}>Отмена</button>
    </div>
  </fieldset>;
}
