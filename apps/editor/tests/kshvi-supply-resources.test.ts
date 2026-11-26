import { expect, it } from 'vitest';
import { emptySupplyPlan } from '../src/modern/kshvi/preparation/logistics-operations';
import { SUPPLY_RESOURCES } from '../src/modern/kshvi/preparation/supply-resources';

it('не подставляет скрытую транспортную ёмкость', () => {
  expect(emptySupplyPlan().transports).toEqual([]);
});

it('даёт русские номенклатуры и единицы без расходных норм', () => {
  expect(SUPPLY_RESOURCES.fuel).toEqual({ label: 'Топливо', unit: 'L' });
  expect(SUPPLY_RESOURCES.food).toEqual({ label: 'Продовольствие', unit: 'kg' });
});
