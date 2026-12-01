import { describe, expect, it } from 'vitest';
import {
  COMMAND_EVENT_KINDS, SCRIPTED_INCIDENT_KINDS, applyScriptedIncident, autonomousImpactOf, autonomousIncident,
} from '../src/command';
import { runStep } from './helpers/command-flow-fixture';
import { constantRng, mwNode, mwOperation, mwUnit, testContext } from './helpers/modern-war-fixture';

const field = () => mwOperation(
  [
    mwUnit({ id: 'b1', sideId: 'blue', position: [30, 50] }),
    mwUnit({ id: 'l1', sideId: 'blue', service: 'LOGISTICS', position: [30.2, 50] }),
    mwUnit({ id: 'r1', sideId: 'red', position: [29.2, 50] }),
  ],
  {
    nodes: [
      mwNode('br', 'BRIDGE', [30.05, 50], 'blue'),
      mwNode('cp', 'COMMAND_POST', [30.02, 50], 'blue', { unitId: 'b1' }),
      mwNode('depot', 'DEPOT', [30.3, 50], 'blue'),
      mwNode('cp-red', 'COMMAND_POST', [29.2, 50.1], 'red', { unitId: 'r1' }),
    ],
    routes: [
      { id: 'rt-blue', points: [[29.9, 50], [30.0, 50.01], [30.1, 50]], markerId: null },
      { id: 'rt-red', points: [[29.1, 50], [29.2, 50.01], [29.3, 50]], markerId: null },
    ],
  },
);
const incident = (kindId: string, eventId = 'e1') => autonomousIncident(field(), {
  eventId, sideId: 'blue', area: COMMAND_EVENT_KINDS.find(item => item.kindId === kindId)!.area,
  impact: autonomousImpactOf(`command-blue-${kindId}`)!, at: field().clock.now,
});

describe('автономные воздействия на местности', () => {
  it('в перечне событий есть все восемь видов воздействий и остались штабные события', () => {
    const kinds = new Set(COMMAND_EVENT_KINDS.map(item => item.incidentKind).filter(Boolean));
    expect([...kinds].sort()).toEqual([...SCRIPTED_INCIDENT_KINDS].sort());
    expect(COMMAND_EVENT_KINDS.filter(item => item.incidentKind === null).length).toBeGreaterThanOrEqual(14);
    expect(autonomousImpactOf('command-red-int-false-position')).toBeNull();
  });
  it('цель берётся из обстановки стороны, по которой наносится воздействие', () => {
    expect(incident('log-depot-hit')).toMatchObject({ incidentKind: 'MISSILE_STRIKE', point: [30.3, 50], hitSideIds: ['blue'], firedAt: null });
    expect([[30.02, 50], [30.3, 50]]).toContainEqual(incident('fir-strike-node')!.point);
    expect(incident('eng-bridge-damage')).toMatchObject({ incidentKind: 'BRIDGE_DEMOLITION', point: [30.05, 50] });
    expect(incident('log-road-closed')).toMatchObject({ incidentKind: 'MINING', blocksRoute: true, point: [30.0, 50.01] });
    expect(incident('dir-ambush')).toMatchObject({ incidentKind: 'SABOTAGE_AMBUSH', point: [30.2, 50] });
    expect(incident('ew-comms-jam')).toMatchObject({ incidentKind: 'EW_JAMMING', point: [30.02, 50] });
    expect(incident('drone-strike-raid')).toMatchObject({ incidentKind: 'DRONE_SWARM', point: [30, 50] });
    expect(incident('eng-smoke-cbrn')).toMatchObject({ incidentKind: 'SMOKE_CBRN' });
  });
  it('одинаковый ключ события даёт одинаковое воздействие, тяжесть — одна из трёх ступеней', () => {
    expect(incident('fir-counterbattery', 'e7')).toEqual(incident('fir-counterbattery', 'e7'));
    for (const id of ['a', 'b', 'c', 'd', 'e']) expect([0.4, 0.7, 1]).toContain(incident('eng-minefield', id)!.severity);
  });
  it('нет цели на карте или нет модели местности — событие остаётся штабным', () => {
    const bare = mwOperation([mwUnit({ id: 'b1', sideId: 'blue', position: [30, 50] })], {});
    const depot = autonomousImpactOf('command-blue-log-depot-hit')!;
    expect(autonomousIncident(bare, { eventId: 'e1', sideId: 'blue', area: 'LOGISTICS', impact: depot, at: bare.clock.now })).toBeNull();
    const { modernWar: _dropped, ...withoutWar } = field();
    expect(autonomousIncident(withoutWar as never, { eventId: 'e1', sideId: 'blue', area: 'LOGISTICS', impact: depot, at: bare.clock.now })).toBeNull();
  });
  it('тяжёлые воздействия не идут подряд: до истечения перерыва событие остаётся штабным', () => {
    const state = field();
    const first = incident('log-depot-hit')!;
    const fired = { ...state, modernWar: { ...state.modernWar!, scripted: [{ ...first, firedAt: first.at }] } };
    const depot = autonomousImpactOf('command-blue-log-depot-hit')!;
    const later = (hours: number) => new Date(Date.parse(first.at) + hours * 3_600_000).toISOString();
    expect(autonomousIncident(fired, { eventId: 'e2', sideId: 'blue', area: 'LOGISTICS', impact: depot, at: later(23) })).toBeNull();
    expect(autonomousIncident(fired, { eventId: 'e2', sideId: 'blue', area: 'LOGISTICS', impact: depot, at: later(24) })).not.toBeNull();
    expect(autonomousIncident(fired, { eventId: 'e2', sideId: 'red', area: 'FIRES', impact: autonomousImpactOf('command-red-fir-strike-node')!, at: later(1) })).not.toBeNull();
    expect(incident('eng-minefield')).toMatchObject({ autonomous: true, zoneMinutes: 1440 });
  });
  it('воздействие применяется тем же кодом, что вводная руководителя: маршрут закрыт, узел разрушен', () => {
    const state = field();
    const ctx = testContext(constantRng(0));
    const mined = applyScriptedIncident(state, ctx, incident('log-road-closed')!);
    expect(mined.terrain.closedRouteIds).toContain('rt-blue');
    expect(mined.terrain.closedRouteIds).not.toContain('rt-red');
    const struck = applyScriptedIncident(state, ctx, incident('log-depot-hit')!);
    expect(struck.terrain.nodes!.find(node => node.id === 'depot')!.status).toBe('DESTROYED');
  });
  it('планировщик проведения сам порождает воздействия, и они срабатывают в том же шаге', () => {
    let state = field();
    const fired: string[] = [];
    for (let step = 0; step < 36 && fired.length === 0; step += 1) {
      state = runStep(state, 'scheduler').state;
      state = runStep(state, 'major-events', 0).state;
      for (const item of state.modernWar!.scripted) if (item.autonomous && item.firedAt !== null) fired.push(item.id);
    }
    expect(fired.length).toBeGreaterThan(0);
    const event = state.events.find(item => item.id === fired[0])!;
    expect(event.changes).toEqual([]);
    expect(event.payload).toMatchObject({ incidentId: fired[0] });
    expect(event.mark!.position).toEqual(state.modernWar!.scripted.find(item => item.id === fired[0])!.point);
    expect(state.events.some(item => item.payload.kind === 'SCRIPTED_INCIDENT' || item.kind === 'SCRIPTED_INCIDENT')).toBe(true);
  }, 120_000);
});
