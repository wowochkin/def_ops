import { createEquipmentRowsFromTemplate, type EquipmentEditorRow } from '../../../../../../packages/kshvi/src/forces/equipment-editor';
import { hashCanonical } from '../../../../../../packages/kshvi/src/scenario/initial-map-hash';

const OTHER_CONDITIONS = ['DEGRADED', 'UNDER_REPAIR', 'DAMAGED', 'DESTROYED', 'UNKNOWN'] as const;

export type ServiceableReconcile = Readonly<{
  rowId: string;
  current: number | null;
  proposed: number | null;
  reason: 'OK' | 'UNKNOWN' | 'NEGATIVE';
}>;

export function proposeServiceableReconcile(row: EquipmentEditorRow): ServiceableReconcile {
  const others = OTHER_CONDITIONS.map(name => row.stateCounts[name]);
  const current = row.stateCounts.SERVICEABLE;
  if (row.actual === null || others.some(value => value === null)) {
    return { rowId: row.id, current, proposed: null, reason: 'UNKNOWN' };
  }
  const knownOthers = others.flatMap(value => value === null ? [] : [value]);
  const proposed = row.actual - knownOthers.reduce((sum, value) => sum + value, 0);
  return { rowId: row.id, current, proposed, reason: proposed < 0 ? 'NEGATIVE' : 'OK' };
}

export function equipmentTypeOptions(rows: readonly EquipmentEditorRow[]): readonly { typeId: string; title: string }[] {
  const types = new Map<string, string>();
  for (const row of rows) if (!types.has(row.typeId)) types.set(row.typeId, row.typeTitle);
  return [...types].map(([typeId, title]) => ({ typeId, title })).sort((a, b) => a.title.localeCompare(b.title, 'ru'));
}

export function newEquipmentRow(input: {
  rows: readonly EquipmentEditorRow[]; forceId: string; typeId?: string; typeTitle: string;
  accounting: 'AGGREGATE' | 'INDIVIDUAL'; authorized: number | null; actual: number | null;
  stateCounts: EquipmentEditorRow['stateCounts']; characteristics?: Partial<EquipmentEditorRow>;
}): EquipmentEditorRow {
  const existing = input.rows.find(row => row.typeId === input.typeId);
  if (existing) {
    return { ...existing, id: crypto.randomUUID(), forceId: input.forceId, accounting: input.accounting,
      authorized: input.authorized, actual: input.actual, stateCounts: { ...input.stateCounts }, distribution: [], items: undefined };
  }
  const typeId = crypto.randomUUID(), typeTitle = input.typeTitle.trim();
  if (!typeTitle) throw new Error('Укажите название типа техники');
  const characteristics = input.characteristics ?? {};
  const typeSha256 = hashCanonical({ typeId, typeRevision: 1, typeTitle, characteristics });
  const sourceSha256 = hashCanonical({ sourceId: 'manual-equipment-entry', typeId, typeRevision: 1, typeSha256 });
  const [row] = createEquipmentRowsFromTemplate([{ id: crypto.randomUUID(), forceId: input.forceId, typeId, typeRevision: 1,
    typeSha256, typeTitle, movementClass: characteristics.movementClass ?? 'UNKNOWN', accounting: input.accounting, authorized: input.authorized,
    sourceId: 'manual-equipment-entry', sourceRevision: 1, sourceSha256 }]);
  return { ...row, ...characteristics, actual: input.actual, stateCounts: { ...input.stateCounts } };
}
