import { describe, expect, it } from 'vitest';
import type { CommandUnit, Contact, OperationState, StrikeArrow } from '@def-ops/kshvi/command';
import { agentOperation, withContacts } from '../../../packages/kshvi/tests/helpers/command-agents-fixture';
import { AT, testUnit } from '../../../packages/kshvi/tests/helpers/command-morale-fixture';
import { computeVariants, type PoolEvent } from '../src/command/planning/variant-pool';

const NORTH = 'ref-dir-red-north';
const EAST = 'ref-dir-red-east';
const KM_LON = 111.195 * Math.cos((50 * Math.PI) / 180);
const lonAt = (km: number): number => 30 + km / KM_LON;
const TANKS = { tank: { ready: 10, damaged: 0, destroyed: 0 } };
const ground = (id: string, position: [number, number]): CommandUnit =>
  testUnit({ id, sideId: 'red', directionId: NORTH, position, equipment: TANKS });
const gun = (id: string, position: [number, number]): CommandUnit =>
  testUnit({ id, sideId: 'red', directionId: EAST, position, service: 'ARTILLERY', stocks: { fuelKm: 300, ammoSalvos: 30 } });
const enemy = (id: string, km: number, lat: number): CommandUnit =>
  testUnit({ id, sideId: 'blue', directionId: 'ref-dir-blue-main', position: [lonAt(km), lat], equipment: TANKS });
const seen = (unit: CommandUnit): Contact => ({
  id: `c-${unit.id}`, observerSideId: 'red', unitId: unit.id, position: unit.position, observedAt: AT,
  confidence: 0.9, source: 'RECON', isFalse: false,
});

const ENEMIES = [enemy('b-5', 5, 50), enemy('b-9', 9, 50.01), enemy('b-14', 14, 49.99)];
const UNITS = [ground('r-s1', [30, 50]), ground('r-s2', [30, 50.01]), gun('r-a1', [lonAt(-6), 50]), gun('r-a2', [lonAt(-6), 50.005]), ...ENEMIES];

function base(): OperationState {
  const state = withContacts(agentOperation({ units: UNITS, mode: 'TEAM_VS_COMPUTER', playerSideId: 'blue' }), 'red', ENEMIES.map(seen));
  return { ...state, clock: { ...state.clock, now: AT } };
}

const A1: StrikeArrow = { id: 'v1', label: '1', points: [[30, 50], [30.5, 50]] };
const A2: StrikeArrow = { id: 'v2', label: '2', points: [[30, 50], [30.4, 50.05]] };
const BROKEN = { id: 'bad', label: 'сломанная', points: null } as unknown as StrikeArrow;

describe('пул расчёта вариантов в потоках', () => {
  it('считает два варианта параллельно и сообщает о ходе', async () => {
    const events: PoolEvent[] = [];
    const state = base();
    const before = JSON.stringify(state);
    const results = await computeVariants(
      { base: state, sideId: 'red', arrows: [A1, A2], hours: 2 },
      { onEvent: event => events.push(event), engine: 'fixed' },
    );
    expect(results.map(r => ('failed' in r ? 'failed' : r.arrowId))).toEqual(['v1', 'v2']);
    for (const id of ['v1', 'v2']) {
      expect(events.filter(e => e.type === 'progress' && e.progress.arrowId === id).length).toBeGreaterThan(0);
      expect(events.filter(e => e.type === 'done' && e.arrowId === id)).toHaveLength(1);
    }
    expect(JSON.stringify(state)).toBe(before);
  }, 60_000);

  it('упавший вариант — failed, второй досчитан', async () => {
    const events: PoolEvent[] = [];
    const results = await computeVariants(
      { base: base(), sideId: 'red', arrows: [BROKEN, A2], hours: 2 },
      { onEvent: event => events.push(event), engine: 'fixed' },
    );
    expect(results[0]).toMatchObject({ arrowId: 'bad' });
    expect('failed' in results[0]!).toBe(true);
    expect('failed' in results[1]!).toBe(false);
    expect(events.some(e => e.type === 'failed' && e.arrowId === 'bad')).toBe(true);
    expect(events.some(e => e.type === 'done' && e.arrowId === 'v2')).toBe(true);
  }, 60_000);

  it('отмена завершает потоки сообщением, каждый поток закрыл командира', async () => {
    const controller = new AbortController();
    const events: PoolEvent[] = [];
    const started = Date.now();
    const promise = computeVariants(
      { base: base(), sideId: 'red', arrows: [A1, A2], hours: 24 },
      {
        onEvent: event => { events.push(event); if (event.type === 'progress') controller.abort(); },
        signal: controller.signal,
        engine: 'fixed',
      },
    );
    const results = await promise;
    expect(results.every(r => 'failed' in r && r.failed === 'отменено')).toBe(true);
    for (const id of ['v1', 'v2']) {
      const own = events.filter(e => e.type !== 'progress' && e.arrowId === id).map(e => e.type);
      expect(own).toEqual(['closed', 'failed']);
    }
    expect(Date.now() - started).toBeLessThan(30_000);
  }, 60_000);

  it('после обычного расчёта командир закрыт до результата в каждом потоке', async () => {
    const events: PoolEvent[] = [];
    await computeVariants(
      { base: base(), sideId: 'red', arrows: [A1, A2], hours: 2 },
      { onEvent: event => events.push(event), engine: 'fixed' },
    );
    for (const id of ['v1', 'v2']) {
      expect(events.filter(e => e.type !== 'progress' && e.arrowId === id).map(e => e.type)).toEqual(['closed', 'done']);
    }
  }, 60_000);

  it('упавший вариант закрывает командира и сообщает причину', async () => {
    const events: PoolEvent[] = [];
    await computeVariants(
      { base: base(), sideId: 'red', arrows: [BROKEN], hours: 2 },
      { onEvent: event => events.push(event), engine: 'fixed' },
    );
    expect(events.filter(e => e.type !== 'progress').map(e => e.type)).toEqual(['closed', 'failed']);
  }, 60_000);

  it('ошибка создания потока одной стрелки — остальные досчитаны', async () => {
    const events: PoolEvent[] = [];
    const uncloneable = { ...A1, id: 'fn', note: () => 1 } as unknown as StrikeArrow;
    const results = await computeVariants(
      { base: base(), sideId: 'red', arrows: [uncloneable, A2], hours: 2 },
      { onEvent: event => events.push(event), engine: 'fixed' },
    );
    expect(results[0]).toMatchObject({ arrowId: 'fn' });
    expect('failed' in results[0]!).toBe(true);
    expect('failed' in results[1]!).toBe(false);
    expect(events.some(e => e.type === 'failed' && e.arrowId === 'fn')).toBe(true);
    expect(events.some(e => e.type === 'done' && e.arrowId === 'v2')).toBe(true);
  }, 60_000);
});
