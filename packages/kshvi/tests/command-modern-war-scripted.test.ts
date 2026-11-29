import { describe, expect, it } from 'vitest';
import { AT, constantRng, mwNode, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const field = (incidentKind: string, severity = 1, blocksRoute = false) => {
  const s = mwOperation(
    [
      mwUnit({ id: 'b1', sideId: 'blue', position: [30, 50] }),
      mwUnit({ id: 'l1', sideId: 'blue', service: 'LOGISTICS', position: [30.01, 50] }),
    ],
    {
      nodes: [
        mwNode('br', 'BRIDGE', [30.01, 50], 'blue'),
        mwNode('cp', 'COMMAND_POST', [30.02, 50], 'blue', { unitId: 'b1' }),
      ],
      routes: [{ id: 'rt', points: [[29.9, 50], [30.1, 50]], markerId: null }],
    },
  );
  return {
    ...s,
    modernWar: {
      ...s.modernWar!,
      scripted: [
        {
          id: 'sc',
          incidentKind: incidentKind as never,
          at: AT,
          point: [30, 50] as const,
          hitSideIds: ['blue'],
          severity,
          blocksRoute,
          firedAt: null,
        },
      ],
    },
  };
};
const run = (kind: string, severity = 1, blocksRoute = false) =>
  runSystem(field(kind, severity, blocksRoute), 'major-events', { rng: constantRng(0) });

describe('заготовленные тактические вводные', () => {
  it('каждая вводная срабатывает один раз и пишет одно явление с видом вводной', () => {
    const first = run('MINING');
    expect(first.facts.filter(f => f.type === 'event')).toHaveLength(1);
    expect(first.facts.find(f => f.type === 'event')!.payload).toMatchObject({
      kind: 'SCRIPTED_INCIDENT',
      details: { incidentKind: 'MINING' },
    });
    expect(runSystem(first.state, 'major-events', { rng: constantRng(0) }).facts.filter(f => f.type === 'event')).toEqual([]);
  });
  it.each([
    ['ARTILLERY_STRIKE', (s: ReturnType<typeof run>['state']) => expect(s.units.b1!.equipment.tank!.destroyed).toBe(20)],
    [
      'MINING',
      (s: ReturnType<typeof run>['state']) => {
        expect(s.terrain.zones[0]).toMatchObject({ kind: 'MINEFIELD' });
        expect(s.terrain.closedRouteIds).toEqual(['rt']);
      },
    ],
    ['DRONE_SWARM', (s: ReturnType<typeof run>['state']) => expect(s.sky.areas[0]).toMatchObject({ density: 'SATURATED' })],
    [
      'BRIDGE_DEMOLITION',
      (s: ReturnType<typeof run>['state']) => {
        expect(s.terrain.nodes!.find(n => n.id === 'br')!.status).toBe('DESTROYED');
        expect(s.terrain.closedRouteIds).toEqual(['rt']);
      },
    ],
    [
      'MISSILE_STRIKE',
      (s: ReturnType<typeof run>['state']) => expect(s.terrain.nodes!.find(n => n.id === 'cp')!.status).toBe('DESTROYED'),
    ],
    [
      'EW_JAMMING',
      (s: ReturnType<typeof run>['state']) =>
        expect(s.terrain.zones.map(z => z.kind).sort()).toEqual(['EW_COMMS', 'EW_GNSS']),
    ],
    ['SABOTAGE_AMBUSH', (s: ReturnType<typeof run>['state']) => expect(s.units.l1!.stocks.fuelKm).toBe(240)],
    ['SMOKE_CBRN', (s: ReturnType<typeof run>['state']) => expect(s.terrain.zones[0]).toMatchObject({ kind: 'CONTAMINATION' })],
  ] as const)('%s даёт свои последствия', (kind, check) => check(run(kind, 1, kind === 'MINING').state));
  it('тяжесть «Лёгкая» ослабляет урон; нет подходящей цели — явление без последствий и без падения', () => {
    expect(run('ARTILLERY_STRIKE', 0.4).state.units.b1!.equipment.tank!.destroyed).toBe(8);
    const none = runSystem(
      { ...field('BRIDGE_DEMOLITION'), terrain: { zones: [], nodes: [], routes: [], closedRouteIds: [] } },
      'major-events',
      { rng: constantRng(0) },
    );
    expect(none.facts.filter(f => f.type === 'event')).toHaveLength(1);
    expect(none.state.modernWar!.scripted[0]!.firedAt).not.toBeNull();
  });
});