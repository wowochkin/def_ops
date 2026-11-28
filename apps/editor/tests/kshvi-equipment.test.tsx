// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  exportEquipmentTable,
  importEquipmentTable,
  previewEquipmentGroupChange,
  applyEquipmentGroupChange,
  validateEquipmentEditorRows,
  type EquipmentEditorRow,
} from '../../../packages/kshvi/src/forces/equipment-editor';
import { EquipmentStep, type EquipmentStepOperations } from '../src/modern/kshvi/preparation/EquipmentStep';
import { createScenarioForce } from '../src/modern/kshvi/preparation/force-operations';

afterEach(cleanup);

const operations: EquipmentStepOperations = {
  importTable: importEquipmentTable,
  exportTable: exportEquipmentTable,
  previewGroupChange: previewEquipmentGroupChange,
  applyGroupChange: applyEquipmentGroupChange,
  validateRows: validateEquipmentEditorRows,
};

function counts(serviceable: number, degraded = 0) {
  return { SERVICEABLE: serviceable, DEGRADED: degraded, UNDER_REPAIR: 0, DAMAGED: 0, DESTROYED: 0, UNKNOWN: 0 };
}

function row(overrides: Partial<EquipmentEditorRow> = {}): EquipmentEditorRow {
  return {
    id: 'row-1', forceId: 'force-1', accounting: 'AGGREGATE',
    typeId: 'pontoon', typeRevision: 2, typeSha256: 'b'.repeat(64), typeTitle: 'Понтон учебный', movementClass: 'WHEELED',
    authorized: 2, actual: 2, stateCounts: counts(2), crewRequiredPerUnit: 2, crewAssigned: 4,
    massTonnes: 8, lengthM: 6, widthM: 3, heightM: 2, payloadTonnes: 2, personnelCapacity: 4,
    operatingResources: [{ resourceId: 'fuel', amountPerUnit: 0.1, unit: 'tonne' }],
    allowedTasks: ['CROSSING_BUILD', 'TRANSPORT'], environmentLimits: ['ROAD_WEIGHT_LIMIT'], distribution: [],
    sourceId: 'technical-catalogue', sourceRevision: 3, sourceSha256: 'a'.repeat(64),
    ...overrides,
  };
}

describe('шаг технической оснащённости', () => {
  it('показывает сверку штат/факт/исправно и необходимые характеристики', () => {
    render(<EquipmentStep initialRows={[row()]} operations={operations} />);
    expect(screen.getByRole('heading', { name: 'Техническая оснащённость' })).toBeTruthy();
    expect(screen.getByText('Штат: 2 шт.')).toBeTruthy();
    expect(screen.getByText('Факт: 2 шт.')).toBeTruthy();
    expect(screen.getByText('Исправно: 2 шт.')).toBeTruthy();
    expect(screen.getByText('Агрегированный учёт')).toBeTruthy();
    fireEvent.click(screen.getByText('Характеристики row-1'));
    expect(screen.getByText('Масса: 8 tonne')).toBeTruthy();
    expect(screen.getByText('Габариты: 6 × 3 × 2 m')).toBeTruthy();
    expect(screen.getByText('Ёмкость: 2 tonne; личный состав: 4 person')).toBeTruthy();
    expect(screen.getByText('Экипаж: 4 person; требуется на единицу: 2 person')).toBeTruthy();
    expect(screen.getByText('Ресурсы: fuel 0.1 tonne/ед.')).toBeTruthy();
    expect(screen.getByText('Задачи: CROSSING_BUILD, TRANSPORT')).toBeTruthy();
  });

  it('показывает групповой UNKNOWN только выбранного параметра и строк', () => {
    const onChange = vi.fn();
    render(<EquipmentStep initialRows={[row(), row({ id: 'row-2', actual: null, stateCounts: counts(0), crewAssigned: null })]} operations={operations} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Выбрать row-1'));
    fireEvent.change(screen.getByLabelText('Параметр'), { target: { value: 'massTonnes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Предпросмотр группового изменения' }));
    expect(screen.getByRole('status').textContent).toContain('REQUIRES_REVIEW');
    expect(screen.getByText('row-1.massTonnes: 8 → UNKNOWN')).toBeTruthy();
    expect(screen.queryByText('row-1.crewAssigned: 4 → UNKNOWN')).toBeNull();
    expect(screen.queryByText('row-2.massTonnes: 8 → UNKNOWN')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Применить групповое изменение' }));
    expect(onChange).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ id: 'row-1', massTonnes: null })]));
    expect(onChange).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ id: 'row-2', massTonnes: 8 })]));
    expect(screen.getByText('row-1.massTonnes: 8 → UNKNOWN')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Применить групповое изменение' })).toBeNull();
  });

  it('добавляет технику через мастер без CSV', () => {
    const force = createScenarioForce('2030-01-01T00:00:00Z', 'force-1');
    const onChange = vi.fn();
    render(<EquipmentStep initialRows={[]} forces={[force]} operations={operations} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Добавить технику' }));
    const dialog = screen.getByRole('group', { name: 'Добавить технику' });
    fireEvent.change(within(dialog).getByLabelText('Название нового типа'), { target: { value: 'Автомобиль учебный' } });
    fireEvent.change(within(dialog).getByLabelText('Штат'), { target: { value: '4' } });
    fireEvent.change(within(dialog).getByLabelText('Факт'), { target: { value: '4' } });
    fireEvent.change(within(dialog).getByLabelText('Исправно'), { target: { value: '4' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить технику' }));
    const rows = onChange.mock.calls.at(-1)?.[0] as readonly EquipmentEditorRow[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ forceId: 'force-1', typeTitle: 'Автомобиль учебный', authorized: 4, actual: 4,
      sourceId: 'manual-equipment-entry', sourceRevision: 1 });
    expect(rows[0]!.typeSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('импортирует и экспортирует таблицу с UNKNOWN без Node API', () => {
    const importedRow = row({ id: 'imported-row', actual: null, stateCounts: counts(0), massTonnes: null });
    const csv = exportEquipmentTable([importedRow]);
    render(<EquipmentStep initialRows={[]} operations={operations} />);
    fireEvent.click(screen.getByText('Импорт и экспорт таблицы'));
    fireEvent.change(screen.getByLabelText('Таблица оснащённости'), { target: { value: csv } });
    fireEvent.click(screen.getByRole('button', { name: 'Импортировать таблицу' }));
    expect(screen.getByText('imported-row')).toBeTruthy();
    expect(screen.getByText('Факт: UNKNOWN')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Экспортировать таблицу' }));
    expect((screen.getByLabelText('Результат экспорта') as HTMLTextAreaElement).value).toContain('imported-row');
    expect((screen.getByLabelText('Результат экспорта') as HTMLTextAreaElement).value).toContain('UNKNOWN');
  });

  it('показывает сверку исправности и не применяет отрицательный результат', () => {
    const onChange = vi.fn();
    const mismatch = row({ id: 'row-1', actual: 5, stateCounts: counts(1, 1) });
    const blocked = row({ id: 'row-2', typeTitle: 'Вторая', actual: 1, stateCounts: counts(0, 3) });
    render(<EquipmentStep initialRows={[mismatch, blocked]} operations={operations} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Показать сверку исправности' }));
    expect(screen.getByText('Понтон учебный: исправно 1 → 4')).toBeTruthy();
    expect(screen.getByText(/Вторая: сверка дала бы -2/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Применить сверку' }));
    const rows = onChange.mock.calls.at(-1)?.[0] as readonly EquipmentEditorRow[];
    expect(rows.find(item => item.id === 'row-1')?.stateCounts.SERVICEABLE).toBe(4);
    expect(rows.find(item => item.id === 'row-2')?.stateCounts).toMatchObject({ SERVICEABLE: 0, DEGRADED: 3 });
  });

  it('выводит ошибки контроля сумм и распределения', () => {
    render(<EquipmentStep initialRows={[row({ actual: 1, distribution: [{ targetId: 'child-a', quantity: 2 }] })]} operations={operations} />);
    expect(screen.getByText('Сумма состояний не равна фактическому количеству')).toBeTruthy();
    expect(screen.getByText('Распределение превышает фактическое количество')).toBeTruthy();
  });

  it('добавляет штатный образец ВВТ в один клик и принимает простую таблицу CSV из 5 колонок', () => {
    const force = createScenarioForce('2030-01-01T00:00:00Z', 'force-1');
    const onChange = vi.fn();
    render(<EquipmentStep initialRows={[]} forces={[force]} operations={operations} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Добавить технику' }));
    const dialog = screen.getByRole('group', { name: 'Добавить технику' });
    fireEvent.click(within(dialog).getByRole('button', { name: /Танк Т-72Б3/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить технику' }));
    const afterPreset = onChange.mock.calls.at(-1)?.[0] as readonly EquipmentEditorRow[];
    expect(afterPreset).toHaveLength(1);
    expect(afterPreset[0]).toMatchObject({
      typeTitle: 'Танк Т-72Б3',
      authorized: 10,
      actual: 10,
      massTonnes: 46.5,
      stateCounts: { SERVICEABLE: 10, DEGRADED: 0, UNDER_REPAIR: 0, DAMAGED: 0, DESTROYED: 0, UNKNOWN: 0 },
    });

    fireEvent.click(screen.getByText('Импорт и экспорт таблицы'));
    fireEvent.click(screen.getByRole('button', { name: 'Заполнить пример' }));
    fireEvent.click(screen.getByRole('button', { name: 'Импортировать таблицу' }));
    const imported = onChange.mock.calls.at(-1)?.[0] as readonly EquipmentEditorRow[];
    expect(imported.length).toBeGreaterThanOrEqual(3);
    expect(imported[0]?.typeSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('использует браузерный вход пакета и не импортирует Node API в компонент', () => {
    const source = readFileSync('apps/editor/src/modern/kshvi/preparation/EquipmentStep.tsx', 'utf8');
    expect(source).toContain("@def-ops/kshvi/browser");
    expect(source).not.toMatch(/from ['"]node:|require\(['"]node:/);
  });
});
