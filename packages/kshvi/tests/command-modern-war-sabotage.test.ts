import { describe, expect, it } from 'vitest';
import { distanceKm } from '../src/command';
import { constantRng, mwDecision, mwNode, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const raid = (extraUnits: ReturnType<typeof mwUnit>[] = []) => {
  const s = mwOperation([mwUnit({ id: 'sf', sideId: 'red', service: 'SPECIAL', position: [30, 50] }), mwUnit({ id: 'l1', sideId: 'blue', service: 'LOGISTICS', position: [30, 50.05] }), ...extraUnits],
    { nodes: [mwNode('dp', 'DEPOT', [30, 50.05], 'blue')], assets: { red: { SPECIAL_FORCES: 2 } } });
  return { ...s, knowledge: { red: [{ id: 'contact:red:1', observerSideId: 'red', unitId: 'l1', position: [30, 50.05] as const, observedAt: s.clock.now, confidence: 0.9, source: 'DRONE' as const, isFalse: false }] },
    decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['sf'], actionTypeId: 'special-raid', status: 'EXECUTING', geometry: { kind: 'POINT', coordinates: [[30, 50.05]] } }) } };
};

describe('диверсионные группы', () => {
  it('группа выходит, идёт со скоростью 4 км/ч и до цели не доходит за один шаг', () => {
    const { state } = runSystem(raid(), 'sabotage', { rng: constantRng(0.999) });
    const group = state.modernWar!.sabotage[0]!;
    expect(group).toMatchObject({ status: 'INFILTRATING', sideId: 'red', target: { nodeId: 'dp' } });
    expect(state.modernWar!.sides.red!.pools.SPECIAL_FORCES.ready).toBe(1);
    expect(distanceKm(group.position, [30, 50])).toBeLessThanOrEqual(4 * (5 / 60) + 0.01);
  });
  it('дошедшая группа разрушает склад: узел потерян, запасы тыловой части упали, один факт', () => {
    const start = raid(); const arrived = { ...start, modernWar: { ...start.modernWar!, firedDecisionIds: ['d1'], sabotage: [{ id: 'g1', sideId: 'red', status: 'INFILTRATING' as const, position: [30, 50.049] as const, target: { nodeId: 'dp', unitId: null, point: [30, 50.05] as const }, sourceUnitId: 'sf', startedAt: start.clock.now }] } };
    const { state, facts } = runSystem(arrived, 'sabotage', { rng: constantRng(0) });
    expect(state.terrain.nodes![0]!.status).toBe('DESTROYED');
    expect(state.units.l1!.stocks.fuelKm).toBe(120);
    expect(state.modernWar!.sabotage[0]!.status).toBe('DONE');
    expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'SABOTAGE_GROUP')).toHaveLength(1);
  });
  it('охрана тыла обнаруживает группу: она нейтрализована, сторона цели знает о ней, счётчик растёт', () => {
    const start = raid([mwUnit({ id: 'g', sideId: 'blue', service: 'PROTECTION', position: [30, 50.02] })]);
    const moving = { ...start, modernWar: { ...start.modernWar!, firedDecisionIds: ['d1'], sabotage: [{ id: 'g1', sideId: 'red', status: 'INFILTRATING' as const, position: [30, 50.02] as const, target: { nodeId: 'dp', unitId: null, point: [30, 50.05] as const }, sourceUnitId: 'sf', startedAt: start.clock.now }] } };
    const { state } = runSystem(moving, 'sabotage', { rng: constantRng(0) });
    expect(state.modernWar!.sabotage[0]!.status).toBe('NEUTRALISED');
    expect(state.modernWar!.sides.blue!.counters.sabotageDetected).toBe(1);
    expect(state.knowledge.blue!.length).toBe(1);
    expect(state.knowledge.blue![0]!.unitId).toBe('sf');
  });
});