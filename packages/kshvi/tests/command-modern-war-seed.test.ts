import { describe, expect, it } from 'vitest';
import { OPERATION_SYSTEMS, advanceOperation, ensureModernWar, referenceCommandScenario, seedModernWar } from '../src/command';
import { AT, mwOperation, mwUnit } from './helpers/modern-war-fixture';

const marker = (id: string, kind: string, geometry: unknown, extra: Record<string, unknown> = {}) =>
  ({ id, kind, name: id, geometry, sourceId: '', validFrom: AT, sideId: 'red', links: {}, symbol: { labels: {} }, passable: undefined, ...extra }) as never;
const bounds = [29, 49, 31, 51] as const;

describe('посев современной войны', () => {
  const base = () => mwOperation([mwUnit({ id: 'bat', sideId: 'red', service: 'ARTILLERY' }), mwUnit({ id: 'b2', sideId: 'blue' })]);
  it('район неба: Point — круг 30 км, Polygon — как есть, без знака — лист', () => {
    const scenario = { ...referenceCommandScenario(AT), skyAreas: [
      { id: 'a1', sideId: 'red', markerId: 'm1', density: 'HIGH' as const }, { id: 'a2', sideId: 'red', markerId: 'm2', density: 'LOW' as const },
      { id: 'a3', sideId: 'blue', markerId: null, density: 'SATURATED' as const }] };
    const poly = [[29.5, 49.5], [30.5, 49.5], [30.5, 50.5], [29.5, 50.5], [29.5, 49.5]];
    const state = seedModernWar({ ...base(), scenario }, { bounds, weather: null, markers: [
      marker('m1', 'AREA', { type: 'Point', coordinates: [30, 50] }), marker('m2', 'AREA', { type: 'Polygon', coordinates: [poly] })] });
    const [a1, a2, a3] = state.sky.areas;
    expect(a1!.polygon.length).toBeGreaterThanOrEqual(16);
    expect(a2!.polygon).toEqual(poly);
    expect(a3!.polygon[0]).toEqual([29, 49]);
    expect(a1).toMatchObject({ density: 'HIGH', baseDensity: 'HIGH', changedAt: AT });
  });
  it('узлы и вводные: мост, склад, КП из знаков; батарея из единицы; тактическая вводная — в заготовленные', () => {
    const state = seedModernWar(base(), { bounds, weather: null, markers: [
      marker('br', 'CROSSING', { type: 'Point', coordinates: [30, 50.1] }), marker('dp', 'LOGISTICS', { type: 'Point', coordinates: [30.1, 50] }),
      marker('cp', 'COMMAND_POST', { type: 'Point', coordinates: [30, 49.9] }, { links: { forceId: 'b2' } }),
      marker('rt', 'ROUTE', { type: 'LineString', coordinates: [[29, 50], [31, 50]] }),
      marker('ev', 'OBSTACLE', { type: 'Point', coordinates: [30.2, 50.2] }, { sourceId: 'tactical-event:MINING', passable: false, symbol: { labels: { severity: 'Тяжёлая' } } })] });
    expect(state.terrain.nodes.map(n => [n.kind, n.status])).toEqual(expect.arrayContaining([['BRIDGE', 'INTACT'], ['DEPOT', 'INTACT'], ['COMMAND_POST', 'INTACT'], ['BATTERY', 'INTACT']]));
    expect(state.terrain.nodes.find(n => n.kind === 'BATTERY')!.unitId).toBe('bat');
    expect(state.terrain.routes).toHaveLength(1);
    expect(state.modernWar.scripted[0]).toMatchObject({ incidentKind: 'MINING', severity: 1, blocksRoute: true, hitSideIds: ['blue'] });
    const withoutPoint = seedModernWar(base(), { bounds, weather: null, markers: [
      marker('no-geom', 'OBSTACLE', null, { sourceId: 'tactical-event:MINING' }),
    ] });
    expect(withoutPoint.modernWar.scripted.some(item => item.id === 'no-geom')).toBe(false);
  });
  it('пулы: ракетные установки × 4, ПВО × 8; ходовая сторона без ambient, компьютерная — с ambient', () => {
    const scenario = { ...referenceCommandScenario(AT), sides: [{ sideId: 'red', playable: true, agentBoldness: 'BOLD' as const }, { sideId: 'blue', playable: false, agentBoldness: 'BOLD' as const }],
      modernAssets: [{ id: 'x', sideId: 'red', kind: 'MISSILE_LAUNCHER' as const, quantity: 3 }, { id: 'x2', sideId: 'red', kind: 'MISSILE_LAUNCHER' as const, quantity: 1 }, { id: 'y', sideId: 'red', kind: 'AIR_DEFENSE' as const, quantity: 2 }] };
    const state = seedModernWar({ ...base(), scenario }, { bounds, weather: null, markers: [] });
    expect(state.modernWar.sides.red!.pools.MISSILE_LAUNCHER).toMatchObject({ total: 16, ready: 16, lost: 0, spent: 0 });
    expect(state.modernWar.sides.red!.pools.AIR_DEFENSE.total).toBe(16);
    expect([state.modernWar.sides.red!.ambient, state.modernWar.sides.blue!.ambient]).toEqual([0, 1]);
  });
});

describe('порядок систем и старые состояния', () => {
  it('семь систем стоят на местах договора', () => {
    const ids = OPERATION_SYSTEMS.map(system => system.id);
    const slice = ['major-events', 'sky', 'strikes', 'mines', 'ew', 'satellite', 'sabotage'];
    expect(ids.slice(ids.indexOf('major-events'), ids.indexOf('major-events') + 7)).toEqual(slice);
    expect(ids.indexOf('scheduler')).toBe(ids.indexOf('major-events') - 1);
    expect(ids.indexOf('decision-execution')).toBe(ids.indexOf('sabotage') + 1);
  });
  it('состояние без поля modernWar продолжает ход; полное состояние ensureModernWar не копирует', () => {
    const { modernWar: _gone, ...legacy } = mwOperation([mwUnit({ id: 'a', sideId: 'red' })]);
    expect(() => advanceOperation(legacy as never, '2030-01-01T07:00:00Z')).not.toThrow();
    const full = mwOperation([mwUnit({ id: 'a', sideId: 'red' })]);
    expect(ensureModernWar(full)).toBe(full);
    expect(ensureModernWar(legacy as never).modernWar.sides.red).toBeDefined();
  });
});