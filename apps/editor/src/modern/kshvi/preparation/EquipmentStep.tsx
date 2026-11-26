import { useEffect, useState } from 'react';
import { knownQuantity, unknownQuantity } from '@def-ops/kshvi/browser';
import type { ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import { EQUIPMENT_CONDITIONS, type EquipmentCondition } from '../../../../../../packages/kshvi/src/forces/equipment';
import type {
  EquipmentEditorIssue,
  EquipmentEditorRow,
  EquipmentGroupPatch,
  EquipmentGroupPreview,
  EquipmentImportResult,
  EquipmentNullableField,
} from '../../../../../../packages/kshvi/src/forces/equipment-editor';
import { EquipmentCreateDialog } from './EquipmentCreateDialog';
import { proposeServiceableReconcile, type ServiceableReconcile } from './equipment-type-options';

export type EquipmentStepOperations = Readonly<{
  importTable(text: string): EquipmentImportResult;
  exportTable(rows: readonly EquipmentEditorRow[]): string;
  previewGroupChange(rows: readonly EquipmentEditorRow[], rowIds: readonly string[], patch: EquipmentGroupPatch): EquipmentGroupPreview;
  applyGroupChange(rows: readonly EquipmentEditorRow[], preview: EquipmentGroupPreview): readonly EquipmentEditorRow[];
  validateRows(rows: readonly EquipmentEditorRow[]): readonly EquipmentEditorIssue[];
}>;

function quantity(value: number | null, unit = 'шт.'): string {
  const result = value === null ? unknownQuantity(unit) : knownQuantity(value, unit);
  return result.status === 'UNKNOWN' ? 'UNKNOWN' : `${result.value} ${result.unit}`;
}

function sumKnown(rows: readonly EquipmentEditorRow[], select: (row: EquipmentEditorRow) => number | null): number | null {
  let sum = 0;
  for (const row of rows) {
    const value = select(row);
    if (value === null) return null;
    sum += value;
  }
  return sum;
}

function dimensions(row: EquipmentEditorRow): string {
  if (row.lengthM === null || row.widthM === null || row.heightM === null) return 'UNKNOWN';
  return `${row.lengthM} × ${row.widthM} × ${row.heightM} m`;
}

function groupNumber(value: string, field: string): number | null {
  if (!value.trim() || value.trim().toUpperCase() === 'UNKNOWN') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`Поле ${field} должно содержать неотрицательное число или UNKNOWN`);
  return parsed;
}

const groupFields: Readonly<Record<EquipmentNullableField, string>> = {
  authorized: 'Штат', actual: 'Факт', crewRequiredPerUnit: 'Экипаж на единицу', crewAssigned: 'Экипаж назначено',
  massTonnes: 'Масса, т', lengthM: 'Длина, м', widthM: 'Ширина, м', heightM: 'Высота, м',
  payloadTonnes: 'Грузоподъёмность, т', personnelCapacity: 'Вместимость личного состава',
};
const conditionLabels: Record<EquipmentCondition, string> = {
  SERVICEABLE: 'Исправно', DEGRADED: 'Ограниченно годна', UNDER_REPAIR: 'В ремонте',
  DAMAGED: 'Повреждено', DESTROYED: 'Утрачено', UNKNOWN: 'Неизвестно',
};

export function EquipmentStep({ initialRows, operations, onChange, onSave, forces = [] }: {
  initialRows: readonly EquipmentEditorRow[];
  operations: EquipmentStepOperations;
  onChange?: (rows: readonly EquipmentEditorRow[]) => void;
  onSave?: (rows: readonly EquipmentEditorRow[]) => void;
  forces?: readonly ScenarioForce[];
}) {
  const [rows, setRows] = useState<readonly EquipmentEditorRow[]>(initialRows);
  const [tableText, setTableText] = useState('');
  const [exportText, setExportText] = useState('');
  const [groupField, setGroupField] = useState<EquipmentNullableField>('authorized');
  const [groupValue, setGroupValue] = useState('');
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [adding, setAdding] = useState(false);
  const [preview, setPreview] = useState<EquipmentGroupPreview | null>(null);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reconcile, setReconcile] = useState<readonly ServiceableReconcile[] | null>(null);
  useEffect(() => setRows(initialRows), [initialRows]);
  const issues = operations.validateRows(rows);

  const updateRows = (next: readonly EquipmentEditorRow[]) => {
    setRows(next);
    onChange?.(next);
  };
  const importRows = () => {
    try {
      const result = operations.importTable(tableText);
      updateRows(result.rows);
      setSelectedIds([]);
      setPreview(null);
      setApplied(false);
      setExportText('');
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось импортировать таблицу');
    }
  };
  const buildPreview = () => {
    try {
      if (!selectedIds.length) throw new Error('Выберите хотя бы одну запись');
      const patch: EquipmentGroupPatch = { [groupField]: groupNumber(groupValue, groupField) };
      setPreview(operations.previewGroupChange(rows, selectedIds, patch));
      setApplied(false);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось построить предпросмотр');
    }
  };
  const applyPreview = () => {
    if (!preview) return;
    updateRows(operations.applyGroupChange(rows, preview));
    setApplied(true);
  };

  const updateQuantity = (id: string, field: 'actual' | EquipmentCondition, value: string) => {
    const quantity = value === '' ? null : Number(value);
    if (quantity !== null && (!Number.isSafeInteger(quantity) || quantity < 0)) return;
    updateRows(rows.map(row => row.id === id ? {
      ...row,
      ...(field === 'actual' ? { actual: quantity } : { stateCounts: { ...row.stateCounts, [field]: quantity } }),
    } : row));
  };

  const authorized = sumKnown(rows, row => row.authorized);
  const actual = sumKnown(rows, row => row.actual);
  const serviceable = sumKnown(rows, row => row.stateCounts.SERVICEABLE);

  return <section aria-label="Техническая оснащённость">
    <h2>Техническая оснащённость</h2>
    <p>Штат: {quantity(authorized)}</p>
    <p>Факт: {quantity(actual)}</p>
    <p>Исправно: {quantity(serviceable)}</p>
    <button type="button" onClick={() => setReconcile(rows.map(proposeServiceableReconcile))}>Показать сверку исправности</button>
    {reconcile && <div>
      <ul aria-label="Сверка исправности">{reconcile.map(item => {
        const title = rows.find(row => row.id === item.rowId)?.typeTitle ?? item.rowId;
        const text = item.reason === 'OK'
          ? `${title}: исправно ${item.current ?? 'неизвестно'} → ${item.proposed}`
          : item.reason === 'NEGATIVE'
            ? `${title}: сверка дала бы ${item.proposed}, применение запрещено`
            : `${title}: сверка невозможна, есть неизвестные количества`;
        return <li key={item.rowId}>{text}</li>;
      })}</ul>
      <button type="button" disabled={!reconcile.some(item => item.reason === 'OK')} onClick={() => {
        const proposals = rows.map(proposeServiceableReconcile);
        const next = rows.map(row => {
          const proposal = proposals.find(item => item.rowId === row.id);
          if (!proposal || proposal.reason !== 'OK' || proposal.proposed === null) return row;
          return { ...row, stateCounts: { ...row.stateCounts, SERVICEABLE: proposal.proposed } };
        });
        updateRows(next);
        setReconcile(next.map(proposeServiceableReconcile));
      }}>Применить сверку</button>
    </div>}
    <button type="button" onClick={() => {
      if (!forces.length) { setError('Сначала добавьте силу, которой принадлежит техника'); return; }
      setError(null); setAdding(true);
    }}>Добавить технику</button>
    {onSave && <button type="button" onClick={() => onSave(rows)}>Применить ведомость</button>}
    {adding && <EquipmentCreateDialog rows={rows} forces={forces} onClose={() => setAdding(false)} onCreate={row => {
      updateRows([...rows, row]); setSelectedIds([row.id]); setAdding(false); setError(null);
    }} />}

    {error && <p role="alert">{error}</p>}
    {issues.length > 0 && <ul aria-label="Ошибки ведомости" role="alert">
      {issues.map(issue => <li key={`${issue.rowId}-${issue.code}`}>{issue.message}</li>)}
    </ul>}

    {!rows.length && <p>Ведомость пуста. Добавьте технику через мастер или импортируйте таблицу в дополнительных инструментах.</p>}
    <div className="equipment-table-wrap"><table>
      <caption>Ведомость штат/факт/исправно</caption>
      <thead><tr><th><input type="checkbox" aria-label="Выбрать все записи" checked={rows.length > 0 && selectedIds.length === rows.length}
        onChange={event => setSelectedIds(event.target.checked ? rows.map(row => row.id) : [])} /></th>
        <th>Запись</th><th>Тип</th><th>Учёт</th><th>Штат</th><th>Факт</th>
        {EQUIPMENT_CONDITIONS.map(condition => <th key={condition}>{conditionLabels[condition]}</th>)}<th>Распределение</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td><input type="checkbox" aria-label={`Выбрать ${row.id}`} checked={selectedIds.includes(row.id)} onChange={event => {
          setSelectedIds(current => event.target.checked ? [...current, row.id] : current.filter(id => id !== row.id));
        }} /></td>
        <td>{row.id}</td>
        <td>{row.typeTitle}</td>
        <td>{row.accounting === 'AGGREGATE' ? 'Агрегированный учёт' : 'Поштучный учёт'}</td>
        <td>{quantity(row.authorized)}</td>
        <td><input aria-label={`Факт ${row.id}`} type="number" min="0" value={row.actual ?? ''} onChange={event => updateQuantity(row.id, 'actual', event.target.value)} /></td>
        {EQUIPMENT_CONDITIONS.map(condition => <td key={condition}><input aria-label={`${conditionLabels[condition]} ${row.id}`} type="number" min="0"
          value={row.stateCounts[condition] ?? ''} onChange={event => updateQuantity(row.id, condition, event.target.value)} /></td>)}
        <td>{row.actual === null ? 'UNKNOWN' : `${row.distribution.reduce((sum, entry) => sum + entry.quantity, 0)} / ${row.actual}`}</td>
      </tr>)}</tbody>
    </table></div>

    {rows.map(row => <details key={`details-${row.id}`}>
      <summary>Характеристики {row.id}</summary>
      <p>Масса: {quantity(row.massTonnes, 'tonne')}</p>
      <p>Габариты: {dimensions(row)}</p>
      <p>Ёмкость: {quantity(row.payloadTonnes, 'tonne')}; личный состав: {quantity(row.personnelCapacity, 'person')}</p>
      <p>Экипаж: {quantity(row.crewAssigned, 'person')}; требуется на единицу: {quantity(row.crewRequiredPerUnit, 'person')}</p>
      <p>Ресурсы: {row.operatingResources.length ? row.operatingResources.map(resource => `${resource.resourceId} ${resource.amountPerUnit} ${resource.unit}/ед.`).join(', ') : 'UNKNOWN'}</p>
      <p>Задачи: {row.allowedTasks.length ? row.allowedTasks.join(', ') : 'UNKNOWN'}</p>
      <p>Источник: {row.sourceId}; редакция {row.sourceRevision || 'UNKNOWN'}</p>
    </details>)}

    <details>
      <summary>Импорт и экспорт таблицы</summary>
      <label htmlFor="equipment-table">Таблица оснащённости</label>
      <textarea id="equipment-table" value={tableText} onChange={event => setTableText(event.target.value)} rows={5} />
      <button type="button" onClick={importRows}>Импортировать таблицу</button>
      <button type="button" onClick={() => setExportText(operations.exportTable(rows))}>Экспортировать таблицу</button>
      <label htmlFor="equipment-export">Результат экспорта</label>
      <textarea id="equipment-export" value={exportText} readOnly rows={5} />
    </details>

    <details open={selectedIds.length > 0}>
      <summary>Групповое изменение выбранных записей ({selectedIds.length})</summary>
      <label htmlFor="equipment-group-field">Параметр</label>
      <select id="equipment-group-field" value={groupField} onChange={event => setGroupField(event.target.value as EquipmentNullableField)}>
        {Object.entries(groupFields).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <label htmlFor="equipment-group-value">Значение; пусто — неизвестно</label>
      <input id="equipment-group-value" value={groupValue} onChange={event => setGroupValue(event.target.value)} />
      <button type="button" onClick={buildPreview}>Предпросмотр группового изменения</button>
      {preview && <div>
        <p role="status">{preview.status}</p>
        <p>UNKNOWN: {preview.unknown.join(', ') || 'нет'}</p>
        <ul>{preview.changes.map(change => <li key={`${change.rowId}-${change.field}`}>
          {`${change.rowId}.${change.field}: ${change.from ?? 'UNKNOWN'} → ${change.to ?? 'UNKNOWN'}`}
        </li>)}</ul>
        {!applied && <button type="button" onClick={applyPreview}>Применить групповое изменение</button>}
      </div>}
    </details>
  </section>;
}
