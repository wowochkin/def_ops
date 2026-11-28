import { useEffect, useRef, useState } from 'react';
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
import { saveFile, savedText } from '../../../voice/files';
import { EquipmentCreateDialog } from './EquipmentCreateDialog';
import {
  buildSampleEquipmentCsv,
  importFlexibleEquipmentTable,
  proposeServiceableReconcile,
  type ServiceableReconcile,
} from './equipment-type-options';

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
  const [notice, setNotice] = useState<string | null>(null);
  const [reconcile, setReconcile] = useState<readonly ServiceableReconcile[] | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => setRows(initialRows), [initialRows]);
  const issues = operations.validateRows(rows);

  const forceName = (forceId: string) => forces.find(f => f.id === forceId)?.identity.type ?? forceId;

  const updateRows = (next: readonly EquipmentEditorRow[]) => {
    setRows(next);
    onChange?.(next);
  };
  const importRows = () => {
    try {
      const result = importFlexibleEquipmentTable(tableText, forces, rows, operations.importTable);
      updateRows(result.rows);
      setSelectedIds([]);
      setPreview(null);
      setApplied(false);
      setExportText('');
      setError(null);
      setNotice(`Импортировано записей: ${result.rows.length}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось импортировать таблицу');
    }
  };
  const downloadCsv = async () => {
    const csv = rows.length
      ? operations.exportTable(rows)
      : (tableText.trim() || buildSampleEquipmentCsv(forces));
    setExportText(csv);
    const fileName = rows.length ? 'equipment-schedule.csv' : 'equipment-template.csv';
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const result = await saveFile(fileName, blob);
    if (result.ok) {
      setError(null);
      setNotice(savedText(result, 'Таблица CSV сохранена', 'Таблица CSV').screen);
    } else {
      setError(`Не удалось сохранить CSV: ${result.error}`);
    }
  };
  const buildPreview = () => {
    try {
      if (!selectedIds.length) throw new Error('Выберите хотя бы одну запись в таблице');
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
    <div className="forces-substep-header">
      <h2>Техническая оснащённость</h2>
      <p>Выберите типовые образцы ВВТ для каждого подразделения или загрузите готовую таблицу из Excel / CSV.</p>
    </div>
    <div className="equipment-summary-bar">
      <p>Штат: {quantity(authorized)}</p>
      <p>Факт: {quantity(actual)}</p>
      <p>Исправно: {quantity(serviceable)}</p>
    </div>
    <div className="equipment-toolbar">
      <button type="button" className="kshvi-primary" onClick={() => {
        if (!forces.length) { setError('Сначала добавьте силу на вкладке «Силы», которой принадлежит техника'); return; }
        setError(null); setAdding(true);
      }}>Добавить технику</button>
      <button type="button" onClick={() => setReconcile(rows.map(proposeServiceableReconcile))}>Показать сверку исправности</button>
      {selectedIds.length > 0 && <button type="button" className="kshvi-danger" onClick={() => {
        updateRows(rows.filter(r => !selectedIds.includes(r.id)));
        setSelectedIds([]);
      }}>Удалить выбранные ({selectedIds.length})</button>}
      {onSave && <button type="button" onClick={() => { onSave(rows); setNotice('Ведомость оснащённости применена к черновику'); }}>Применить ведомость</button>}
    </div>
    {notice && <p className="kshvi-notice">{notice}</p>}
    {reconcile && <div className="reconcile-card">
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
    {adding && <EquipmentCreateDialog rows={rows} forces={forces} onClose={() => setAdding(false)} onCreate={row => {
      updateRows([...rows, row]); setSelectedIds([row.id]); setAdding(false); setError(null); setNotice(`Добавлено: ${row.typeTitle}`);
    }} />}

    {error && <p role="alert" className="kshvi-error">{error}</p>}
    {issues.length > 0 && <ul aria-label="Ошибки ведомости" role="alert" className="kshvi-error">
      {issues.map(issue => <li key={`${issue.rowId}-${issue.code}`}>{issue.message}</li>)}
    </ul>}

    {!rows.length && <p>Ведомость пуста. Нажмите «Добавить технику» для выбора штатных образцов ВВТ в один клик или загрузите таблицу CSV ниже.</p>}
    <div className="equipment-table-wrap"><table>
      <caption>Ведомость штат/факт/исправно</caption>
      <thead><tr><th><input type="checkbox" aria-label="Выбрать все записи" checked={rows.length > 0 && selectedIds.length === rows.length}
        onChange={event => setSelectedIds(event.target.checked ? rows.map(row => row.id) : [])} /></th>
        <th>Запись</th><th>Подразделение</th><th>Тип</th><th>Учёт</th><th>Штат</th><th>Факт</th>
        {EQUIPMENT_CONDITIONS.map(condition => <th key={condition}>{conditionLabels[condition]}</th>)}<th>Распределение</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td><input type="checkbox" aria-label={`Выбрать ${row.id}`} checked={selectedIds.includes(row.id)} onChange={event => {
          setSelectedIds(current => event.target.checked ? [...current, row.id] : current.filter(id => id !== row.id));
        }} /></td>
        <td>{row.id}</td>
        <td>{forceName(row.forceId)}</td>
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
      <summary><span>Характеристики {row.id}</span> <small>· {row.typeTitle}</small></summary>
      <div className="equipment-specs-summary">
        <p>Масса: {quantity(row.massTonnes, 'tonne')}</p>
        <p>Габариты: {dimensions(row)}</p>
        <p>Ёмкость: {quantity(row.payloadTonnes, 'tonne')}; личный состав: {quantity(row.personnelCapacity, 'person')}</p>
        <p>Экипаж: {quantity(row.crewAssigned, 'person')}; требуется на единицу: {quantity(row.crewRequiredPerUnit, 'person')}</p>
        <p>Ресурсы: {row.operatingResources.length ? row.operatingResources.map(resource => `${resource.resourceId} ${resource.amountPerUnit} ${resource.unit}/ед.`).join(', ') : 'UNKNOWN'}</p>
        <p>Задачи: {row.allowedTasks.length ? row.allowedTasks.join(', ') : 'UNKNOWN'}</p>
        <p>Источник: {row.sourceId}; редакция {row.sourceRevision || 'UNKNOWN'}</p>
      </div>
    </details>)}

    <details>
      <summary>Импорт и экспорт таблицы</summary>
      <p className="force-hint-note">
        Вставьте строки из Excel / CSV (достаточно колонок <code>Подразделение;Образец;Штат;Факт;Исправно</code>) или загрузите файл <code>.csv</code>. Полный системный формат ведомости также поддерживается.
      </p>
      <div className="csv-io-grid">
        <div className="csv-io-pane">
          <div className="inline-action-row">
            <input ref={fileInputRef} type="file" accept=".csv,.tsv,.txt" hidden onChange={async event => {
              const file = event.target.files?.[0];
              if (!file) return;
              const content = await file.text();
              setTableText(content);
              event.target.value = '';
            }} />
            <button type="button" onClick={() => fileInputRef.current?.click()}>Загрузить CSV-файл…</button>
            <button type="button" onClick={() => setTableText(buildSampleEquipmentCsv(forces))}>Заполнить пример</button>
            <button type="button" className="kshvi-primary" disabled={!tableText.trim()} onClick={importRows}>Импортировать таблицу</button>
          </div>
          <label htmlFor="equipment-table">Таблица оснащённости</label>
          <textarea
            id="equipment-table"
            value={tableText}
            placeholder={'Подразделение;Образец;Штат;Факт;Исправно\n1-я бригада;Танк Т-72Б3;10;10;10'}
            onChange={event => setTableText(event.target.value)}
            rows={5}
          />
        </div>
        <div className="csv-io-pane">
          <div className="inline-action-row">
            <button type="button" onClick={() => setExportText(rows.length ? operations.exportTable(rows) : (tableText.trim() || buildSampleEquipmentCsv(forces)))}>Экспортировать таблицу</button>
            <button type="button" onClick={() => void downloadCsv()}>{rows.length ? 'Скачать CSV' : 'Скачать шаблон CSV'}</button>
          </div>
          <label htmlFor="equipment-export">Результат экспорта</label>
          <textarea id="equipment-export" value={exportText} placeholder="Нажмите «Экспортировать таблицу» или «Скачать CSV»" readOnly rows={5} />
        </div>
      </div>
    </details>

    <details open={selectedIds.length > 0}>
      <summary>Групповое изменение выбранных записей ({selectedIds.length})</summary>
      <div className="rehearsal-controls-row">
        <label htmlFor="equipment-group-field">Параметр
          <select id="equipment-group-field" value={groupField} onChange={event => setGroupField(event.target.value as EquipmentNullableField)}>
            {Object.entries(groupFields).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label htmlFor="equipment-group-value">Значение; пусто — неизвестно
          <input id="equipment-group-value" placeholder="Новое числовое значение" value={groupValue} onChange={event => setGroupValue(event.target.value)} />
        </label>
        <button type="button" onClick={buildPreview}>Предпросмотр группового изменения</button>
      </div>
      {preview && <div className="reconcile-card">
        <p role="status">{preview.status}</p>
        <p>UNKNOWN: {preview.unknown.join(', ') || 'нет'}</p>
        <ul>{preview.changes.map(change => <li key={`${change.rowId}-${change.field}`}>
          {`${change.rowId}.${change.field}: ${change.from ?? 'UNKNOWN'} → ${change.to ?? 'UNKNOWN'}`}
        </li>)}</ul>
        {!applied && <button type="button" className="kshvi-primary" onClick={applyPreview}>Применить групповое изменение</button>}
      </div>}
    </details>
  </section>;
}
