import { expect, it } from 'vitest';
import { newEquipmentRow, proposeServiceableReconcile } from '../src/modern/kshvi/preparation/equipment-type-options';
import type { EquipmentEditorRow } from '../../../packages/kshvi/src/forces/equipment-editor';

const base: EquipmentEditorRow = {
  id: 'old', forceId: 'force-1', accounting: 'AGGREGATE', typeId: 'truck', typeRevision: 1, typeSha256: 'a'.repeat(64),
  typeTitle: 'Автомобиль', movementClass: 'WHEELED', authorized: 4, actual: 4,
  stateCounts: { SERVICEABLE: 4, DEGRADED: 0, UNDER_REPAIR: 0, DAMAGED: 0, DESTROYED: 0, UNKNOWN: 0 },
  crewRequiredPerUnit: 2, crewAssigned: 2, massTonnes: 5, lengthM: null, widthM: null, heightM: null,
  payloadTonnes: 2, personnelCapacity: 4, operatingResources: [], allowedTasks: [], environmentLimits: [], distribution: [],
  sourceId: 'manual-equipment-entry', sourceRevision: 1, sourceSha256: 'b'.repeat(64),
};

it('повторно использует тип, но создаёт новую запись силы', () => {
  const row = newEquipmentRow({ rows: [base], forceId: 'force-2', typeId: 'truck', typeTitle: '', accounting: 'AGGREGATE',
    authorized: 2, actual: 2, stateCounts: base.stateCounts });
  expect(row).toMatchObject({ forceId: 'force-2', typeId: 'truck', typeTitle: 'Автомобиль', massTonnes: 5, authorized: 2 });
  expect(row.id).not.toBe(base.id);
  expect(row.distribution).toEqual([]);
});

it('предлагает исправность как факт минус прочие состояния и отвергает отрицательный результат', () => {
  const known = proposeServiceableReconcile({ ...base, actual: 4, stateCounts: { ...base.stateCounts, SERVICEABLE: 1, DEGRADED: 1 } });
  expect(known).toMatchObject({ proposed: 3, reason: 'OK' });
  const negative = proposeServiceableReconcile({ ...base, actual: 1, stateCounts: { ...base.stateCounts, SERVICEABLE: 0, DEGRADED: 3 } });
  expect(negative.reason).toBe('NEGATIVE');
  const unknown = proposeServiceableReconcile({ ...base, actual: null });
  expect(unknown).toMatchObject({ proposed: null, reason: 'UNKNOWN' });
});
