import { createEquipmentRowsFromTemplate, type EquipmentEditorRow } from '../../../../../../packages/kshvi/src/forces/equipment-editor';
import { hashCanonical } from '../../../../../../packages/kshvi/src/scenario/initial-map-hash';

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
