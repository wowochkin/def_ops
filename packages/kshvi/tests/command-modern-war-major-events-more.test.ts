import { expect, it } from 'vitest';
import { advanceOperation, ewCommsFloor, referenceCommandScenario } from '../src/command';
import { AT, constantRng, mwDecision, mwOperation, mwSection, mwUnit, runSystem } from './helpers/modern-war-fixture';

const event = (kind: string, id = 'ev') => ({ id, kind: kind as never, title: 'Событие', markerId: 'site', from: AT, to: '2030-01-02T06:00:00Z', probability: 1 });
const field = (kind: string, units = [mwUnit({ id: 'u1', sideId: 'red', position: [30, 50], activeDecisionId: 'd1' }), mwUnit({ id: 'u2', sideId: 'blue', position: [30.05, 50] })]) => {
  const s = mwOperation(units, { assets: { red: { AIR_DEFENSE: 2 } } });
  return { ...s, scenario: { ...referenceCommandScenario(AT), majorEvents: [event(kind)] },
    modernWar: { ...s.modernWar!, majorEvents: [{ id: 'ev', decided: false, fireAt: null, firedAt: null }], sites: { site: { center: [30, 50] as const, polygon: null } } },
    decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['u1'], status: 'EXECUTING' }) }, sections: { red: [mwSection({ id: 's1', sideId: 'red', activeDecisionId: 'd1', decisionIds: ['d1'] })] } };
};

it('диверсия уничтожает ближайшее подразделение посреди решения: решение сорвано, секция погашена, ход продолжается (Review Focus 1)', () => {
  const { state, facts } = runSystem(field('SABOTAGE'), 'major-events', { rng: constantRng(0) });
  expect(state.units.u1).toMatchObject({ personnel: { strength: 0 }, activeDecisionId: null });
  expect(state.decisions.d1!.status).toBe('FAILED');
  expect(state.sections.red![0]!.status).toBe('DEAD');
  expect(facts.filter(f => f.type === 'event')).toHaveLength(1);
  expect(facts.find(f => f.type === 'event')!.payload).toMatchObject({ kind: 'SABOTAGE', affectedUnitIds: ['u1'], major: true, indicatorIds: ['personnel.strength', 'personnel.killed'] });
  expect(() => advanceOperation(state, '2030-01-01T08:00:00Z')).not.toThrow();
}, 60_000);
it('диверсия без подходящей единицы записывается пусто и не падает', () => {
  const { facts } = runSystem(field('SABOTAGE', []), 'major-events', { rng: constantRng(0) });
  expect(facts.find(f => f.type === 'event')!.payload.affectedUnitIds).toEqual([]);
});
it('химическое предприятие: зона заражения, ход вполовину, потери в час; охрана службы защиты вдвое меньше', () => {
  const { state } = runSystem(field('CHEMICAL_PLANT'), 'major-events', { rng: constantRng(0) });
  expect(state.terrain.zones.find(z => z.kind === 'CONTAMINATION')).toMatchObject({ public: true });
  const hour = runSystem(state, 'major-events', { dtMinutes: 60, rng: constantRng(0.999) }).state;
  expect(hour.units.u2!.personnel.killed).toBe(30);                              // 3000 × 0,01
  const guarded = field('CHEMICAL_PLANT', [mwUnit({ id: 'u1', sideId: 'red', position: [30, 50], activeDecisionId: 'd1' }), mwUnit({ id: 'u2', sideId: 'blue', position: [30.05, 50] }), mwUnit({ id: 'pz', sideId: 'blue', service: 'PROTECTION', position: [30.06, 50] })]);
  const protectedHour = runSystem(runSystem(guarded, 'major-events', { rng: constantRng(0) }).state, 'major-events', { dtMinutes: 60, rng: constantRng(0.999) }).state;
  expect(protectedHour.units.u2!.personnel.killed).toBe(15);
});
it('обрушение энергосистемы: связь внутри зоны ухудшена, ПВО слабеет до 0,7 готовности', () => {
  const { state } = runSystem(field('GRID_COLLAPSE'), 'major-events', { rng: constantRng(0) });
  expect(state.terrain.zones.find(z => z.kind === 'BLACKOUT')).toBeDefined();
  expect(ewCommsFloor(state, state.units.u1!)).toBe('DEGRADED');
  const withAd = { ...state, units: { ...state.units, a1: mwUnit({ id: 'a1', sideId: 'red', service: 'AIR_DEFENSE', position: [30, 50] }) } };
  expect(runSystem(withAd, 'sky').state.sky.adZones!.find(z => z.unitId === 'a1')!.readiness).toBeCloseTo(0.7, 6);
});
it('прочее: зона ограничения без потерь, маршрут закрыт, подпись — из сценария', () => {
  const s = field('OTHER'); const withRoute = { ...s, terrain: { ...s.terrain, routes: [{ id: 'rt', points: [[29.9, 50], [30.1, 50]] as const, markerId: null }] } };
  const { state } = runSystem(withRoute, 'major-events', { rng: constantRng(0) });
  expect(state.terrain.zones.find(z => z.kind === 'RESTRICTED')).toMatchObject({ title: 'Событие' });
  expect(state.terrain.closedRouteIds).toEqual(['rt']);
  expect(state.units.u1!.personnel.strength).toBe(3000);
});