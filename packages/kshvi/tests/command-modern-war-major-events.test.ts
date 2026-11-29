import { describe, expect, it } from 'vitest';
import { referenceCommandScenario, type CommandScenario } from '../src/command';
import { AT, constantRng, mwNode, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';
import { modernSpeedFactor } from '../src/command';

const dam: CommandScenario['majorEvents'][number] = { id: 'dam-1', kind: 'DAM_BREACH', title: 'Прорыв плотины', markerId: 'ref-dam', from: AT, to: '2030-01-02T06:00:00Z', probability: 0.5 };
const field = (event: CommandScenario['majorEvents'][number] = dam) => {
  const s = mwOperation(
    [
      mwUnit({ id: 'in', sideId: 'red', position: [30, 50] }),
      mwUnit({ id: 'out', sideId: 'red', position: [34, 50] }),
      mwUnit({ id: 'lg', sideId: 'blue', service: 'LOGISTICS', position: [30.01, 50] }),
    ],
    { nodes: [mwNode('br', 'BRIDGE', [30.1, 50], 'red'), mwNode('dp', 'DEPOT', [30.01, 50], 'blue')], routes: [{ id: 'rt', points: [[29.8, 50], [30.2, 50]], markerId: null }] },
  );
  return {
    ...s,
    scenario: { ...referenceCommandScenario(AT), majorEvents: [event] },
    modernWar: {
      ...s.modernWar!,
      majorEvents: [{ id: event.id, decided: false, fireAt: null, firedAt: null }],
      sites: { 'ref-dam': { center: [30, 50] as const, polygon: null } },
    },
  };
};

describe('расписание', () => {
  it('удачные броски: решение принято, срок внутри окна, событие исполняется в первом шаге со сроком', () => {
    const { state } = runSystem(field(), 'major-events', { rng: constantRng(0) });
    expect(state.modernWar!.majorEvents[0]).toMatchObject({ decided: true, fireAt: '2030-01-01T06:00:00.000Z' });
    expect(state.modernWar!.majorEvents[0]!.firedAt).not.toBeNull();
  });
  it('вероятность не выпала: решено, но не исполнено; повтор шага бросков не делает', () => {
    const first = runSystem(field(), 'major-events', { rng: constantRng(0.999) });
    expect(first.state.modernWar!.majorEvents[0]).toMatchObject({ decided: true, fireAt: null, firedAt: null });
    const again = runSystem(first.state, 'major-events', { rng: constantRng(0) });
    expect(again.state.modernWar!.majorEvents[0]!.firedAt).toBeNull();
    expect(again.facts.filter(f => f.type === 'event')).toEqual([]);
  });
  it('до окна ничего не происходит', () => {
    const early = field({ ...dam, from: '2030-01-01T12:00:00Z' });
    expect(runSystem(early, 'major-events', { rng: constantRng(0) }).state.modernWar!.majorEvents[0]!.decided).toBe(false);
  });
});
describe('DAM_BREACH', () => {
  it('одним фактом: поле затопления, мост и склад под водой, маршрут закрыт, потери внутри, снаружи целы, секции и МПС получают вход', () => {
    const { state, facts } = runSystem(field(), 'major-events', { rng: constantRng(0) });
    const events = facts.filter(f => f.type === 'event');
    expect(events).toHaveLength(1);
    expect(events[0]!.payload).toMatchObject({ eventId: 'dam-1', kind: 'DAM_BREACH', major: true, affectedUnitIds: expect.arrayContaining(['in', 'lg']) });
    expect(state.terrain.zones.find(z => z.kind === 'FLOOD')).toMatchObject({ public: true });
    expect(state.terrain.nodes!.map(n => n.status)).toEqual(['FLOODED', 'FLOODED']);
    expect(state.terrain.closedRouteIds).toEqual(['rt']);
    expect(state.units.in!.equipment.tank!.destroyed).toBe(35);
    expect(state.units.in!.personnel.killed).toBe(300);
    expect(state.units.out!.equipment.tank!.destroyed).toBe(0);
    expect(state.units.lg!.stocks.fuelKm).toBe(120);
    expect(state.events.at(-1)).toMatchObject({ id: 'dam-1', kind: 'DAM_BREACH' });
  });
  it('единица в зоне затопления стоит; после срока вода открывает свой маршрут, узел не INTACT держит свой', () => {
    const { state } = runSystem(field(), 'major-events', { rng: constantRng(0) });
    expect(modernSpeedFactor(state, { ...state.units.in!, route: [[30, 50], [30, 51]], speedKmh: 10 })).toBe(0);
    const later = {
      ...state,
      clock: { ...state.clock, now: '2030-01-03T07:00:00Z' },
      terrain: {
        ...state.terrain,
        routes: [...(state.terrain.routes ?? []), { id: 'far', points: [[29.5, 50.3], [30.5, 50.3]] as const, markerId: null }],
        closedRouteIds: [...(state.terrain.closedRouteIds ?? []), 'far'],
      },
    };
    const { state: after } = runSystem(later, 'major-events', { rng: constantRng(0.999) });
    expect(after.terrain.zones.filter(z => z.kind === 'FLOOD')).toEqual([]);
    expect(after.terrain.closedRouteIds).toEqual(['rt']);
  });
});
describe('NPP_ACCIDENT', () => {
  it('зона отчуждения, потери 2 % внутри, маршрут через зону закрыт, ход вполовину, потери в час при пребывании', () => {
    const event = { id: 'npp-1', kind: 'NPP_ACCIDENT' as const, title: 'Авария на станции', markerId: 'ref-dam', from: AT, to: '2030-01-02T06:00:00Z', probability: 1 };
    const { state } = runSystem(field(event), 'major-events', { rng: constantRng(0) });
    expect(state.terrain.zones.find(z => z.kind === 'EXCLUSION')).toBeDefined();
    expect(state.units.in!.personnel.killed).toBe(60);
    expect(state.units.out!.personnel.killed).toBe(0);
    expect(state.terrain.closedRouteIds).toEqual(['rt']);
    expect(modernSpeedFactor(state, { ...state.units.in!, route: [[30, 50], [30, 51]], speedKmh: 10 })).toBe(0.5);
    const hour = runSystem(state, 'major-events', { dtMinutes: 60, rng: constantRng(0.999) }).state;
    expect(hour.units.in!.personnel.killed).toBe(60 + Math.round(2940 * 0.005));
  });
});