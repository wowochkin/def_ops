import { describe, expect, it } from 'vitest';
import { catalogEntry, type OperationState } from '../src/command';
import { fixtureOperation } from './helpers/command-operation-fixture';

describe('каталог образцов в состоянии операции', () => {
  it('createOperation кладёт каталог: typeId → название, класс, коэффициент', () => {
    const state = fixtureOperation();
    expect(state.weaponCatalog?.['tank']).toEqual({ title: 'tank', weaponClass: 'TANK', coefficient: 1.0 });
  });
  it('без каталога запись строится по typeId и не падает', () => {
    const { weaponCatalog: _, ...old } = fixtureOperation();
    expect(catalogEntry(old as OperationState, 'tank').weaponClass).toBe('TANK');
    expect(catalogEntry(old as OperationState, 'ffff-unknown').weaponClass).toBe('OTHER');
  });
});
