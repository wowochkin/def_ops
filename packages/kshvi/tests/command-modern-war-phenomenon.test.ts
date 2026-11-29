import { describe, expect, it } from 'vitest';
import {
  advanceOperation,
  computeIndicators,
  destroyNode,
  destroyUnit,
  emitPhenomenon,
  infrastructureEffect,
  routeClosedEffect,
  terrainEffect,
  commsEffect,
} from '../src/command';
import { CATALOG_EFFECT_OPERATIONS, EVENT_EFFECT_TYPES } from '@def-ops/kshvi-events';
import { AT, mwDecision, mwNode, mwOperation, mwSection, mwUnit, testContext } from './helpers/modern-war-fixture';

const bridge = mwNode('br', 'BRIDGE', [30, 50.1], 'red');
const withDecision = () => {
  const base = mwOperation(
    [
      mwUnit({
        id: 'u1',
        sideId: 'red',
        speedKmh: 10,
        route: [
          [30, 50],
          [30, 51],
        ],
        activeDecisionId: 'd1',
      }),
      mwUnit({ id: 'e1', sideId: 'blue' }),
    ],
    {
      nodes: [bridge],
      routes: [{ id: 'rt', points: [[29.9, 50.1], [30.1, 50.1]], markerId: null }],
    },
  );
  return {
    ...base,
    decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['u1'], status: 'EXECUTING' }) },
    sections: { red: [mwSection({ id: 's1', sideId: 'red', activeDecisionId: 'd1', decisionIds: ['d1'] })] },
  };
};

describe('узлы и явления', () => {
  it('разрушение узла идемпотентно: счётчик один раз, повтор — тот же объект', () => {
    const first = destroyNode(withDecision(), 'br', 'ракетный удар', AT);
    expect(first.state.terrain.nodes[0]).toMatchObject({ status: 'DESTROYED', cause: 'ракетный удар', destroyedAt: AT });
    expect(first.closedRouteIds).toEqual(['rt']);
    expect(first.state.terrain.closedRouteIds).toEqual(['rt']);
    expect(first.state.modernWar.sides.red!.counters.nodesLost).toBe(1);
    expect(destroyNode(first.state, 'br', 'затопление', AT).state).toBe(first.state);
  });
  it('потеря единицы одним фактом: решение сорвано, секция погашена, единица на месте с нулевой численностью', () => {
    const { state: lost } = destroyUnit(withDecision(), 'u1');
    const ctx = testContext();
    const state = emitPhenomenon(lost, ctx, {
      id: 'sab-1',
      kind: 'SABOTAGE',
      at: AT,
      sideIds: ['red'],
      title: 'Диверсия',
      affectedUnitIds: ['u1'],
      major: true,
      indicatorIds: ['nodes-lost'],
      effects: [],
      details: {},
    });
    expect(ctx.facts.filter(f => f.type === 'event')).toHaveLength(1);
    expect(ctx.facts.find(f => f.type === 'event')!.payload).toMatchObject({
      eventId: 'sab-1',
      kind: 'SABOTAGE',
      major: true,
      affectedUnitIds: ['u1'],
    });
    expect(ctx.facts.map(f => f.type)).toEqual(expect.arrayContaining(['decision.failed', 'section.closed']));
    expect(state.decisions.d1!.status).toBe('FAILED');
    expect(state.sections.red!.find(section => section.id === 's1')!.status).toBe('DEAD');
    expect(state.units.u1).toMatchObject({ activeDecisionId: null, route: null, personnel: { strength: 0 } });
    expect(state.events.at(-1)).toMatchObject({ id: 'sab-1', kind: 'SABOTAGE', sideIds: ['red'] });
  });
  it('ход продолжается после потери единицы посреди решения; показатели без NaN; ракета и затопление по одному узлу — один раз', () => {
    const ctx = testContext();
    let state = destroyUnit(withDecision(), 'u1').state;
    state = emitPhenomenon(state, ctx, {
      id: 'sab-1',
      kind: 'SABOTAGE',
      at: AT,
      sideIds: ['red'],
      title: 'Диверсия',
      affectedUnitIds: ['u1'],
      major: true,
      indicatorIds: [],
      effects: [],
      details: {},
    });
    const next = advanceOperation(state, '2030-01-01T06:30:00Z');
    expect(next.units.u1!.position).toEqual([30, 50]);
    expect(next.decisions.d1!.status).toBe('FAILED');
    expect(next.sections.red!.find(section => section.id === 's1')!.status).toBe('DEAD');
    expect(computeIndicators(next, 'red').every(item => item.value === null || Number.isFinite(item.value))).toBe(true);
    const a = destroyNode(withDecision(), 'br', 'ракета', AT).state;
    const b = destroyNode(a, 'br', 'затопление', AT).state;
    expect(b.modernWar.sides.red!.counters.nodesLost).toBe(1);
  });
  it('следствия записаны эффектами закрытого набора каталога событий', () => {
    const effects = [
      infrastructureEffect('br', 'DESTROYED'),
      routeClosedEffect('rt'),
      terrainEffect('z', 'CLOSED'),
      commsEffect('z', 'UNAVAILABLE'),
    ];
    for (const effect of effects) {
      expect(EVENT_EFFECT_TYPES).toContain(effect.type);
      if (effect.type === 'catalog.effect') expect(CATALOG_EFFECT_OPERATIONS).toContain(effect.operation);
    }
  });
});