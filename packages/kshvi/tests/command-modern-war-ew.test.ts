import { describe, expect, it } from 'vitest';
import { ewCommsFloor, ensureModernWar, ghostPosition, distanceKm, modernSpeedFactor, projectSide } from '../src/command';
import { constantRng, mwArea, mwDecision, mwOperation, mwUnit, mwZone, runSystem } from './helpers/modern-war-fixture';

const jam = (kind: 'EW_COMMS' | 'EW_GNSS', intensity = 0.8) => mwZone(`z-${kind}`, kind, [30, 50], 25, { sideId: 'blue', intensity, knownBySideIds: ['blue'] });
const field = (zones: ReturnType<typeof jam>[], extra = {}) => mwOperation([mwUnit({ id: 'r1', sideId: 'red', position: [30, 50] }), mwUnit({ id: 'r2', sideId: 'red', position: [32, 50] })], { zones, ...extra });

describe('РЭБ', () => {
  it('связь под подавлением: интенсивность выше 0,7 — потеряна, ниже — ухудшена; вне зоны и без зон — связь есть', () => {
    const s = field([jam('EW_COMMS')]);
    expect([ewCommsFloor(s, s.units.r1!), ewCommsFloor(s, s.units.r2!)]).toEqual(['LOST', 'CONNECTED']);
    const weak = field([jam('EW_COMMS', 0.5)]);
    expect(ewCommsFloor(weak, weak.units.r1!)).toBe('DEGRADED');
  });
  it('уничтоженный КП роняет связь части на час', () => {
    const s = field([]);
    const down = ensureModernWar({ ...s, modernWar: { ...s.modernWar!, cpDownUntil: { r1: '2030-01-01T07:00:00Z' } } });
    expect(ewCommsFloor(down, down.units.r1!)).toBe('LOST');
  });
  it('приказ подавления: две зоны, система занята, зоны со сроком; жертвы узнают о подавлении', () => {
    const s = field([], { assets: { blue: { EW_SYSTEM: 2 } } });
    const order = {
      ...s,
      units: { ...s.units, w1: mwUnit({ id: 'w1', sideId: 'blue', service: 'EW', position: [30, 50] }) },
      decisions: {
        d1: mwDecision({
          id: 'd1',
          sideId: 'blue',
          unitIds: ['w1'],
          actionTypeId: 'ew-suppress',
          status: 'EXECUTING',
          geometry: { kind: 'POINT', coordinates: [[30, 50]] },
        }),
      },
    };
    const { state, facts } = runSystem(order, 'ew');
    expect(state.terrain.zones.map(z => z.kind).sort()).toEqual(['EW_COMMS', 'EW_GNSS']);
    expect(state.terrain.zones[0]!.until).toBe('2030-01-01T07:35:00.000Z');
    expect(state.terrain.zones[0]!.knownBySideIds).toEqual(expect.arrayContaining(['blue', 'red']));
    expect(state.modernWar!.sides.blue!.pools.EW_SYSTEM.ready).toBe(1);
    expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'EW_ZONE')).toHaveLength(1);
    expect(facts.find(f => f.type === 'event')!.payload.indicatorIds).toEqual(['ew-units-affected', 'ew-comms-area-km2', 'ew-gnss-area-km2']);
  });
  it('подавление по району ставит зоны в центр района, а не в первую вершину', () => {
    const s = field([], { assets: { blue: { EW_SYSTEM: 2 } } });
    const area = [[30.4, 50.1], [30.6, 50.1], [30.6, 49.9], [30.4, 49.9]];
    const order = {
      ...s,
      units: { ...s.units, w1: mwUnit({ id: 'w1', sideId: 'blue', service: 'EW', position: [30, 50] }) },
      decisions: { d1: mwDecision({ id: 'd1', sideId: 'blue', unitIds: ['w1'], actionTypeId: 'ew-suppress', status: 'EXECUTING', geometry: { kind: 'AREA', coordinates: area as never } }) },
    };
    const { state } = runSystem(order, 'ew');
    expect(state.terrain.zones.length).toBeGreaterThan(0);
    for (const zone of state.terrain.zones) {
      const ring = zone.polygon.slice(0, -1);
      const centre: [number, number] = [ring.reduce((sum, p) => sum + p[0], 0) / ring.length, ring.reduce((sum, p) => sum + p[1], 0) / ring.length];
      expect(distanceKm(centre, [30.5, 50])).toBeLessThan(0.5);
    }
  });
  it('двоение отметок: в зоне навигации у красных появляется ложная отметка своей части, вне зоны её нет; в проекции она неотличима и без isFalse (Review Focus 3)', () => {
    const { state } = runSystem(field([jam('EW_GNSS')]), 'ew');
    const ghost = state.knowledge.red!.find(c => c.unitId === 'r1')!;
    expect(ghost.isFalse).toBe(true);
    expect(distanceKm(ghost.position, [30, 50])).toBeCloseTo(4, 0);
    expect(state.knowledge.red!.some(c => c.unitId === 'r2')).toBe(false);
    const projection = projectSide(state, 'red');
    expect(JSON.stringify(projection)).not.toContain('isFalse');
    expect(projection.contacts.find(c => c.unitId === 'r1')!.id).toMatch(/^contact:red:\d+$/);
    const left = runSystem({ ...state, units: { ...state.units, r1: { ...state.units.r1!, position: [35, 50] } } }, 'ew').state;
    expect(left.knowledge.red!.some(c => c.unitId === 'r1')).toBe(false);
  });
  it('ghostPosition детерминирован и не выходит за допущение 4 км', () => {
    const unit = mwUnit({ id: 'r1', sideId: 'red' });
    expect(ghostPosition(unit, 3)).toEqual(ghostPosition(unit, 3));
    expect(distanceKm(ghostPosition(unit, 3), unit.position)).toBeCloseTo(4, 0);
  });
  it('подавление навигации замедляет ход на 0,85; беспилотники красных над зоной подавления теряются', () => {
    const s = field([jam('EW_GNSS')]);
    expect(
      modernSpeedFactor(
        { ...s, units: { ...s.units, r1: { ...s.units.r1!, route: [[30, 50], [30, 51]], speedKmh: 10 } } },
        { ...s.units.r1!, route: [[30, 50], [30, 51]], speedKmh: 10 },
      ),
    ).toBeCloseTo(0.85, 6);
    const drones = field([jam('EW_COMMS')], { areas: [mwArea('a', 'red', 'HIGH', [30, 50])], assets: { red: { RECON_DRONE: 40 } } });
    const { state } = runSystem(drones, 'ew', { dtMinutes: 60 });
    expect(state.modernWar!.sides.red!.pools.RECON_DRONE).toMatchObject({ ready: 34, lost: 6 });
    expect(state.modernWar!.sides.red!.counters.dronesLostEw).toBe(6);
  });
  it('радиоразведка раскрывает работающий КП бригады; режим тишины почти гасит вероятность', () => {
    const s = mwOperation([mwUnit({ id: 'r1', sideId: 'red' })], { assets: { blue: { EW_SYSTEM: 1 } } });
    const open = runSystem(s, 'ew', { rng: constantRng(0.15), dtMinutes: 60 }).state;
    expect(open.knowledge.blue!.find(c => c.unitId === 'r1')).toMatchObject({ source: 'RADIO', confidence: 0.7, isFalse: false });
    const silent = ensureModernWar({ ...s, modernWar: { ...s.modernWar!, concealedUntil: { r1: '2030-01-01T09:00:00Z' } } });
    expect(runSystem(silent, 'ew', { rng: constantRng(0.15), dtMinutes: 60 }).state.knowledge.blue ?? []).toEqual([]);
  });
});