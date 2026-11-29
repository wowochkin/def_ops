import { expect, it } from 'vitest';
import { projectSide } from '../src/command';
import { AT, mwArea, mwNode, mwOperation, mwUnit, mwZone } from './helpers/modern-war-fixture';

const contact = (id: string, isFalse: boolean) => ({ id, observerSideId: 'red', unitId: 'r1', position: [30, 50] as const, observedAt: AT, confidence: 0.5, source: 'REPORT' as const, isFalse });
const state = () => {
  const base = mwOperation([mwUnit({ id: 'r1', sideId: 'red' }), mwUnit({ id: 'b1', sideId: 'blue' })], {
    areas: [mwArea('a1', 'blue', 'SATURATED', [30, 50])],
    nodes: [mwNode('br', 'BRIDGE', [30, 50.1], 'red'), mwNode('cp', 'COMMAND_POST', [30.2, 50], 'blue')],
    zones: [mwZone('mine', 'MINEFIELD', [30, 50.1], 3, { sideId: 'blue', knownBySideIds: ['blue'], public: false }),
            mwZone('flood', 'FLOOD', [30, 50], 10, { public: true }), mwZone('bl', 'EW_COMMS', [30, 50], 20, { sideId: 'blue', knownBySideIds: ['blue', 'red'] })],
    routes: [{ id: 'rt', points: [[29.9, 50.1], [30.1, 50.1]], markerId: null }] });
  return { ...base, terrain: { ...base.terrain, closedRouteIds: ['rt'] },
    knowledge: { red: [contact('contact:red:1', true), contact('contact:red:2', false)], blue: [] } };
};

it('проекция красных не выдаёт isFalse ни в одном объекте и не различает ложную отметку по набору полей', () => {
  const projection = projectSide(state(), 'red');
  expect(JSON.stringify(projection)).not.toContain('isFalse');
  expect(projection.contacts.map(c => Object.keys(c).sort())[0]).toEqual(Object.keys(projection.contacts[1]!).sort());
  expect(projection.contacts.every(c => /^contact:red:\d+$/.test(c.id))).toBe(true);
});
it('чужая мина скрыта, маршрут над ней для красных открыт; владелец видит мину и закрытие', () => {
  const red = projectSide(state(), 'red').terrain;
  expect(red.zones.map(z => z.id).sort()).toEqual(['bl', 'flood']);
  expect(red.closedRouteIds).toEqual([]);
  expect(red.routes).toHaveLength(1);
  const blue = projectSide(state(), 'blue').terrain;
  expect(blue.zones.find(z => z.id === 'mine')).toMatchObject({ certainty: 'KNOWN', knownBySideIds: [] });
  expect(blue.closedRouteIds).toEqual(['rt']);
});
it('подозреваемая мина — с отметкой «подозрение»; узел противника скрыт, мост виден всем; чужая ПВО скрыта', () => {
  const base = state();
  const suspected = { ...base, terrain: { ...base.terrain, zones: base.terrain.zones.map(z => z.id === 'mine' ? { ...z, suspectedBySideIds: ['red'] } : z) } };
  expect(projectSide(suspected, 'red').terrain.zones.find(z => z.id === 'mine')!.certainty).toBe('SUSPECTED');
  expect((projectSide(base, 'red').terrain.nodes ?? []).map(n => n.id)).toEqual(['br']);
  const withAd = { ...base, sky: { ...base.sky, adZones: [{ id: 'ad:x', sideId: 'blue', unitId: 'x', center: [30, 50] as const, radiusKm: 40, readiness: 1 }] } };
  expect(projectSide(withAd, 'red').sky.adZones).toEqual([]);
  expect(projectSide(withAd, 'blue').sky.adZones).toHaveLength(1);
  const withPublicOwned = { ...base, terrain: { ...base.terrain, zones: [...base.terrain.zones, mwZone('pub-owned', 'RESTRICTED', [30.1, 50.2], 1, { public: true, sideId: 'blue' })] } };
  expect(projectSide(withPublicOwned, 'red').terrain.zones.find(z => z.id === 'pub-owned')).toMatchObject({ certainty: 'KNOWN' });
});