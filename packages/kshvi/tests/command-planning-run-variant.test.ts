import { describe, expect, it } from 'vitest';
import {
  agentCycleDue,
  runVariant,
  type AgentPosture,
  type CommandUnit,
  type Contact,
  type OperationState,
  type StrikeArrow,
} from '../src/command';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { AT, testUnit } from './helpers/command-morale-fixture';

const NORTH = 'ref-dir-red-north';
const EAST = 'ref-dir-red-east';
const KM_LON = 111.195 * Math.cos((50 * Math.PI) / 180);
const lonAt = (km: number): number => 30 + km / KM_LON;
const minutes = (iso: string, delta: number): string => new Date(Date.parse(iso) + delta * 60_000).toISOString();

const ARROW: StrikeArrow = { id: 'v2', label: '2', points: [[30, 50], [30.5, 50]] };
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

const STRIKE = [ground('r-s1', [30, 50]), ground('r-s2', [30, 50.01])];
const GUNS = [gun('r-a1', [lonAt(-6), 50]), gun('r-a2', [lonAt(-6), 50.005])];
const ENEMIES = [enemy('b-5', 5, 50), enemy('b-9', 9, 50.01), enemy('b-14', 14, 49.99)];

function base(units: readonly CommandUnit[] = [...STRIKE, ...GUNS, ...ENEMIES]): OperationState {
  const state = withContacts(agentOperation({ units, mode: 'TEAM_VS_COMPUTER', playerSideId: 'blue' }), 'red', ENEMIES.map(seen));
  return { ...state, clock: { ...state.clock, now: AT } };
}


const CONTINUE_ORDER: AgentPosture = {
  choiceId: 'continue-order', kind: 'CONTINUE_ORDER', label: 'Продолжить действующий приказ',
  inputHash: null, utilities: [], unknown: [],
};
const posture = async (): Promise<AgentPosture> => CONTINUE_ORDER;

function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v) => (
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v
  ));
}

describe('прогон варианта в памяти', () => {
  // Ударная группа сильнее противника в соприкосновении: темп боя не нулевой.
  const heavy = (unit: CommandUnit): CommandUnit => ({ ...unit, equipment: { tank: { ready: 30, damaged: 0, destroyed: 0 } } });
  const initial = (): OperationState => base([...STRIKE.map(heavy), ...GUNS, ...ENEMIES]);

  it('6 часов: ход, фазы плана, ход идёт на шаге; исходное состояние не меняется', async () => {
    const source = initial();
    const snapshot = stable(source);
    const progress: number[] = [];
    const frames: Array<Readonly<Record<string, readonly [number, number]>> | undefined> = [];
    const result = await runVariant(source, 'red', ARROW, {
      hours: 6, stepMinutes: 10, posture, onProgress: p => { progress.push(p.fraction); frames.push(p.positions); },
    });
    // Ход несёт места частей: свои живые есть в каждом кадре.
    expect(frames.every(f => f && Object.keys(f).length > 0)).toBe(true);
    expect(Object.keys(frames[0]!)).toContain(STRIKE[0]!.id);
    expect(stable(source)).toBe(snapshot);
    expect(result.issues).not.toContain('Ударной группировки нет');
    expect(result.formation.strikeGroup.length).toBeGreaterThan(0);
    expect(result.start.strikePlan).toMatchObject({ phase: 'PREPARATION', acceptedAt: AT });
    expect(result.end.clock.now).toBe(minutes(AT, 6 * 60));
    expect(result.end.strikePlan!.phase).not.toBe('PREPARATION');
    expect(result.end.journal.some(fact => fact.type === 'agent.intent')).toBe(true);
    expect(result.timeline.length).toBeGreaterThan(0);
    expect(result.assaultSnapshot).toMatchObject({ suppression: expect.any(Object) });
    expect(Date.parse(result.assaultSnapshot!.at)).toBeGreaterThan(Date.parse(AT));
    for (const row of result.timeline) {
      expect(row.text.length).toBeGreaterThan(0);
      expect(Date.parse(row.at)).toBeLessThanOrEqual(Date.parse(result.end.clock.now));
    }
    expect(progress.length).toBe(36);
    expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });

  it('два прогона от одного состояния дают одинаковый хэш частей и решений', async () => {
    const source = initial();
    const options = { hours: 6, stepMinutes: 10, posture } as const;
    const a = await runVariant(source, 'red', ARROW, options);
    const b = await runVariant(source, 'red', ARROW, options);
    expect(stable({ units: a.end.units, decisions: a.end.decisions }))
      .toBe(stable({ units: b.end.units, decisions: b.end.decisions }));
    expect(a.timeline).toEqual(b.timeline);
  });

  it('без ударной группировки: причина, прогона нет', async () => {
    const source = withContacts(base([...GUNS, ...ENEMIES]), 'red', []);
    const result = await runVariant(source, 'red', ARROW, { hours: 6, stepMinutes: 10, posture });
    expect(result.issues.join(' ')).toContain('Ударной группировки нет');
    expect(result.end.clock.now).toBe(result.start.clock.now);
    expect(result.end.strikePlan).toBeUndefined();
    expect(result.timeline).toEqual([]);
  });
});

describe('срок цикла командира', () => {
  it('цикл 0 — по расчётному сроку, потом по памяти; контрольная точка тоже поднимает цикл; без памяти — нет', () => {
    const state = base();
    expect(agentCycleDue(state, 'red')).toBe(false);
    const memory = state.agents!.red!;
    expect(agentCycleDue({ ...state, clock: { ...state.clock, now: minutes(AT, 24 * 60) } }, 'red')).toBe(true);
    const later = { ...state, agents: { ...state.agents, red: { ...memory, cycleIndex: 1, nextCycleAt: minutes(AT, 30) } } };
    expect(agentCycleDue({ ...later, clock: { ...later.clock, now: minutes(AT, 29) } }, 'red')).toBe(false);
    expect(agentCycleDue({ ...later, clock: { ...later.clock, now: minutes(AT, 30) } }, 'red')).toBe(true);
    expect(agentCycleDue({ ...later, clock: { ...later.clock, checkpointIndex: memory.lastCheckpointIndex + 1 } }, 'red')).toBe(true);
    const { agents: _agents, ...rest } = state;
    expect(agentCycleDue(rest as OperationState, 'red')).toBe(false);
  });
});
