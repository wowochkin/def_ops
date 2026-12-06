import { describe, expect, it } from 'vitest';
import { buildWeaponCatalog, catalogEntry, type OperationState } from '../src/command';
import { fixtureHolding, fixtureOperation } from './helpers/command-operation-fixture';

function titled(forceId: string, typeId: string, title: string) {
  const holding = fixtureHolding(forceId, typeId, { SERVICEABLE: 1 });
  return { ...holding, equipmentType: { ...holding.equipmentType, title } };
}

describe('каталог образцов в состоянии операции', () => {
  it('createOperation кладёт каталог: typeId → название, класс, коэффициент', () => {
    const state = fixtureOperation();
    expect(state.weaponCatalog?.['tank']).toEqual({ title: 'tank', weaponClass: 'TANK', coefficient: 1.0 });
  });
  it('buildWeaponCatalog: UUID-ключ и русское название дают класс по названию', () => {
    const catalog = buildWeaponCatalog([titled('f1', '3f2b8c1e-5a7d-4e90-9b1c-0d2e4f6a8b10', 'Танк Т-72Б3')]);
    expect(catalog['3f2b8c1e-5a7d-4e90-9b1c-0d2e4f6a8b10']).toEqual({ title: 'Танк Т-72Б3', weaponClass: 'TANK', coefficient: 1.0 });
  });
  it('buildWeaponCatalog: одинаковый equipmentType.id — одна запись, первая', () => {
    const catalog = buildWeaponCatalog([titled('f1', 'uuid-1', 'Танк Т-72Б3'), titled('f2', 'uuid-1', 'БМП-2')]);
    expect(Object.keys(catalog)).toEqual(['uuid-1']);
    expect(catalog['uuid-1']?.title).toBe('Танк Т-72Б3');
  });
  it('без каталога запись строится по typeId и не падает', () => {
    const { weaponCatalog: _, ...old } = fixtureOperation();
    expect(catalogEntry(old as OperationState, 'tank').weaponClass).toBe('TANK');
    expect(catalogEntry(old as OperationState, 'ffff-unknown').weaponClass).toBe('OTHER');
  });
});
