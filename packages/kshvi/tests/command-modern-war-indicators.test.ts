import { describe, expect, it } from 'vitest';
import { COMMAND_INDICATORS, advanceOperation, computeIndicators, projectSide, referenceCommandScenario } from '../src/command';
import { AT, constantRng, mwArea, mwDecision, mwNode, mwOperation, mwSection, mwUnit, mwZone, runSystem } from './helpers/modern-war-fixture';

const value = (state: ReturnType<typeof mwOperation>, id: string, side = 'red') =>
  computeIndicators(state, side).find(item => item.indicatorId === id)!;

it('каталог содержит 26 показателей современной войны с единицами в нужных группах', () => {
  const ids = [
    'sky-saturated-share',
    'sky-density-over-own',
    'drones-ready',
    'drones-lost',
    'detections-own',
    'air-raids-received',
    'ad-readiness',
    'ad-expended',
    'ad-intercepted',
    'ad-leaked',
    'ew-comms-area-km2',
    'ew-gnss-area-km2',
    'ew-units-affected',
    'ew-drones-lost',
    'mines-known',
    'mines-suspected',
    'mines-vehicle-losses',
    'crossings-lost',
    'routes-closed',
    'nodes-lost',
    'counter-battery-hits',
    'missiles-left',
    'sabotage-groups-known',
    'flooded-area-km2',
    'exclusion-area-km2',
    'contaminated-area-km2',
  ];
  for (const id of ids) expect(COMMAND_INDICATORS.find(item => item.id === id)?.unit.trim(), id).toBeTruthy();
  expect(COMMAND_INDICATORS.find(item => item.id === 'ad-readiness')!.group).toBe('ПВО');
});
it('небо над своими силами: доля под насыщенным и взвешенная плотность; нет сил — неизвестно', () => {
  const state = mwOperation(
    [
      mwUnit({ id: 'r1', sideId: 'red', position: [30, 50] }),
      mwUnit({ id: 'r2', sideId: 'red', position: [35, 50], personnel: { strength: 1000, authorized: 3000, killed: 0, wounded: 0 } }),
    ],
    { areas: [mwArea('a', 'blue', 'SATURATED', [30, 50])] },
  );
  expect(value(state, 'sky-saturated-share')).toMatchObject({ value: 75, unit: '%' });
  expect(value(state, 'sky-density-over-own')).toMatchObject({ value: 15, unit: 'ед./100 км²' });
  expect(value(mwOperation([]), 'sky-saturated-share').value).toBeNull();
});
it('ПВО без средств — «неизвестно», с пулом — доля; ракетный запас без пула — неизвестно', () => {
  expect(value(mwOperation([mwUnit({ id: 'r1', sideId: 'red' })]), 'ad-readiness').value).toBeNull();
  const state = mwOperation([mwUnit({ id: 'r1', sideId: 'red' })], {
    assets: { red: { AIR_DEFENSE: 2, MISSILE_LAUNCHER: 0 } },
  });
  expect(value(state, 'ad-readiness').value).toBe(100);
  expect(value(state, 'missiles-left').value).toBeNull();
});
it('зоны подавления считаются по видимым стороне зонам; мина противника, о которой сторона не знает, в показателях не участвует', () => {
  const state = mwOperation([mwUnit({ id: 'r1', sideId: 'red' })], {
    zones: [
      mwZone('c', 'EW_COMMS', [30, 50], 10, { sideId: 'blue', knownBySideIds: ['blue', 'red'] }),
      mwZone('m', 'MINEFIELD', [30, 50], 3, { sideId: 'blue', knownBySideIds: ['blue'], public: false }),
    ],
  });
  expect(value(state, 'ew-comms-area-km2').value).toBeGreaterThan(290);
  expect(value(state, 'ew-units-affected').value).toBe(1);
  expect(value(state, 'mines-known').value).toBe(0);
  expect(value(state, 'mines-known', 'blue').value).toBe(1);
  const hiddenEw = mwOperation([mwUnit({ id: 'r1', sideId: 'red', position: [30, 50] })], {
    zones: [mwZone('h', 'EW_COMMS', [30, 50], 10, { sideId: 'blue', public: false })],
  });
  expect(value(hiddenEw, 'ew-units-affected').value).toBe(0);
  expect(value(hiddenEw, 'ew-comms-area-km2').value).toBe(0);
});

describe('одно явление — карта, показатели и секции в одном шаге (разрушение плотины)', () => {
  it('после шага с DAM_BREACH в проекции стороны видны зона и закрытый маршрут, площадь затопления в показателях, секция над мостом погашена, один факт', () => {
    const s = mwOperation([mwUnit({ id: 'in', sideId: 'red', position: [30, 50], activeDecisionId: 'd1' })], {
      nodes: [mwNode('br', 'BRIDGE', [30.1, 50], 'red')],
      routes: [{ id: 'rt', points: [[29.8, 50], [30.2, 50]], markerId: null }],
    });
    const state = {
      ...s,
      scenario: {
        ...referenceCommandScenario(AT),
        majorEvents: [
          {
            id: 'dam',
            kind: 'DAM_BREACH' as const,
            title: 'Прорыв плотины',
            markerId: 'site',
            from: AT,
            to: '2030-01-02T06:00:00Z',
            probability: 1,
          },
        ],
      },
      modernWar: {
        ...s.modernWar,
        majorEvents: [{ id: 'dam', decided: false, fireAt: null, firedAt: null }],
        sites: { site: { center: [30, 50] as const, polygon: null } },
      },
      decisions: {
        d1: mwDecision({
          id: 'd1',
          sideId: 'red',
          unitIds: ['in'],
          status: 'EXECUTING',
          geometry: { kind: 'POINT', coordinates: [[30.1, 50]] },
        }),
      },
      sections: { red: [mwSection({ id: 's1', sideId: 'red', activeDecisionId: 'd1', decisionIds: ['d1'] })] },
    };
    const { state: after, facts } = runSystem(state, 'major-events', { rng: constantRng(0) });
    const projection = projectSide(after, 'red');
    expect(facts.filter(f => f.type === 'event')).toHaveLength(1);
    expect(projection.terrain.zones.some(z => z.kind === 'FLOOD')).toBe(true);
    expect(projection.terrain.closedRouteIds).toEqual(['rt']);
    expect(value(after, 'flooded-area-km2').value).toBeGreaterThan(3000);
    expect(value(after, 'crossings-lost').value).toBe(1);
    expect(projection.events.at(-1)).toMatchObject({ id: 'dam', kind: 'DAM_BREACH' });
    expect(projection.sections.find(section => section.id === 's1')?.status).toBe('DEAD');
    expect(projection.decisions.find(decision => decision.id === 'd1')?.status).toBe('FAILED');
  });
});