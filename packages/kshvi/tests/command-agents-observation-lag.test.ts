import { describe, expect, it } from 'vitest';
import {
  OBSERVATION_LAG_SYSTEM,
  advanceOperation,
  createRng,
  distanceKm,
  projectSide,
} from '../src/command';
import type { AssembledDecision, LonLat, OperationState } from '../src/command';
import { agentOperation } from './helpers/command-agents-fixture';
import { AT, testDecision } from './helpers/command-morale-fixture';
import { mwArea, mwZone } from './helpers/modern-war-fixture';

const plusMinutes = (iso: string, minutes: number) =>
  new Date(Date.parse(iso) + minutes * 60_000).toISOString();

const goal: LonLat = [30.5, 50.5];

function withSky(state: OperationState, density: 'LOW' | 'HIGH' | 'SATURATED', center: LonLat): OperationState {
  return {
    ...state,
    sky: {
      ...state.sky,
      areas: [mwArea('obs-sky', 'red', density, center)],
    },
  };
}

function redDecision(over: Partial<AssembledDecision> = {}): AssembledDecision {
  return testDecision({
    id: 'd-red-move',
    sideId: 'red',
    unitIds: ['r-brig-1'],
    actionTypeId: 'regroup',
    status: 'DELIVERED',
    geometry: { kind: 'POINT', coordinates: [goal] },
    ...over,
  });
}

function deliver(state: OperationState, decision: AssembledDecision): OperationState {
  const withDecision = {
    ...state,
    decisions: { ...state.decisions, [decision.id]: decision },
  };
  return OBSERVATION_LAG_SYSTEM.step(withDecision, {
    dtMinutes: 5,
    rng: createRng(withDecision.rng.seed, withDecision.rng.counter),
    weather: withDecision.weather,
    emit() {},
  });
}

function areaPosition(report: { facts: readonly { label: string; value: number | string | null }[] }): LonLat {
  const raw = String(report.facts.find(fact => fact.label === 'Район действий')!.value);
  const match = raw.match(/ш\.\s*([\d.-]+),\s*д\.\s*([\d.-]+)/);
  if (!match) throw new Error(`Не удалось разобрать координаты: ${raw}`);
  return [Number(match[2]), Number(match[1])];
}

function errorKmOf(report: ReturnType<typeof projectSide>['reports'][number], target: LonLat): number {
  return distanceKm(areaPosition(report), target);
}

describe('опоздание наблюдения', () => {
  it('над насыщенным небом синие узнают о выдвижении красных через 10 минут, с ошибкой не более 2 км', () => {
    const t0 = withSky(agentOperation({ mode: 'TEAM_VS_TEAM' }), 'SATURATED', goal);
    const s0 = deliver(t0, redDecision());
    expect(projectSide(s0, 'blue').reports.filter(r => r.kind === 'enemy.activity')).toHaveLength(0);
    expect(s0.reports.blue?.some(r => r.kind === 'enemy.activity')).toBe(true);
    const s1 = advanceOperation(s0, plusMinutes(AT, 10), 10);
    const report = projectSide(s1, 'blue').reports.find(r => r.kind === 'enemy.activity')!;
    expect(report.receivedAt).toBe(plusMinutes(AT, 10));
    expect(errorKmOf(report, goal)).toBeLessThanOrEqual(2);
  }, 15_000);

  it('над слабым небом — через 90 минут и с ошибкой до 15 км; в зоне РЭБ задержка вдвое больше', () => {
    const low = withSky(agentOperation({ mode: 'TEAM_VS_TEAM' }), 'LOW', goal);
    const s0 = deliver(low, redDecision());
    expect(projectSide(s0, 'blue').reports).toHaveLength(0);
    const at90 = advanceOperation(s0, plusMinutes(AT, 90), 90);
    const report = projectSide(at90, 'blue').reports.find(r => r.kind === 'enemy.activity')!;
    expect(report.receivedAt).toBe(plusMinutes(AT, 90));
    expect(errorKmOf(report, goal)).toBeLessThanOrEqual(15);

    const jammed = deliver(
      {
        ...low,
        terrain: {
          ...low.terrain,
          zones: [mwZone('jam', 'EW_COMMS', goal, 20, { sideId: 'red', knownBySideIds: ['blue'] })],
        },
      },
      redDecision({ id: 'd-red-jam' }),
    );
    const at180 = advanceOperation(jammed, plusMinutes(AT, 180), 180);
    const late = projectSide(at180, 'blue').reports.find(r => r.id === 'lag-d-red-jam-blue')!;
    expect(late.receivedAt).toBe(plusMinutes(AT, 180));
  }, 33_000);

  it('Review Focus: красные не получают ни донесения о собственных решениях, ни решений синих; проекции не пересекаются по решениям', () => {
    const t0 = withSky(agentOperation({ mode: 'TEAM_VS_TEAM' }), 'SATURATED', goal);
    let state = deliver(t0, redDecision());
    state = {
      ...state,
      decisions: {
        ...state.decisions,
        'd-blue-def': testDecision({
          id: 'd-blue-def',
          sideId: 'blue',
          unitIds: ['b-brig-1'],
          actionTypeId: 'defend',
          status: 'DELIVERED',
          geometry: { kind: 'POINT', coordinates: [[31, 51]] },
        }),
      },
    };
    state = OBSERVATION_LAG_SYSTEM.step(state, {
      dtMinutes: 5,
      rng: createRng(state.rng.seed, state.rng.counter),
      weather: state.weather,
      emit() {},
    });
    const final = advanceOperation(state, plusMinutes(AT, 10), 10);
    const red = projectSide(final, 'red');
    const blue = projectSide(final, 'blue');
    expect(red.decisions.every(d => d.sideId === 'red')).toBe(true);
    expect(blue.decisions.every(d => d.sideId === 'blue')).toBe(true);
    expect(red.reports.some(r => r.kind === 'enemy.activity' && r.unitIds.length > 0)).toBe(false);
    expect(red.reports.some(r => r.kind === 'enemy.activity')).toBe(false);
    expect(blue.reports.some(r => r.kind === 'enemy.activity')).toBe(true);
  }, 15_000);

  it('донесение не называет идентификаторы частей и тип решения противника, только район и характер', () => {
    const delivered = deliver(withSky(agentOperation({ mode: 'TEAM_VS_TEAM' }), 'SATURATED', goal), redDecision());
    const state = advanceOperation(delivered, plusMinutes(AT, 10), 10);
    const report = projectSide(state, 'blue').reports.find(r => r.kind === 'enemy.activity')!;
    const factText = report.facts.map(f => String(f.value)).join(' ');
    expect(factText).not.toContain('regroup');
    expect(factText).not.toContain('r-brig-1');
    expect(report.unitIds).toHaveLength(0);
    expect(report.facts.map(f => f.label)).toEqual(['Район действий', 'Погрешность района', 'Характер действий']);
  }, 15_000);

  it('шаг идемпотентен: повтор не создаёт второго донесения; два прогона дают те же смещения', () => {
    const base = deliver(withSky(agentOperation(), 'SATURATED', goal), redDecision());
    const again = OBSERVATION_LAG_SYSTEM.step(base, {
      dtMinutes: 5,
      rng: createRng(base.rng.seed, base.rng.counter),
      weather: base.weather,
      emit() {},
    });
    expect(again.reports.blue?.filter(r => r.kind === 'enemy.activity')).toHaveLength(1);

    const other = deliver(withSky(agentOperation(), 'SATURATED', goal), redDecision());
    expect(areaPosition(again.reports.blue![0]!)).toEqual(areaPosition(other.reports.blue![0]!));
  });

  it('смена огневых позиций противник видит как выдвижение, огонь артиллерии — как огневое воздействие', () => {
    // Характер иногда остаётся неопределённым (по уверенности наблюдения): берём несколько решений и смотрим определённые.
    const charactersOf = (actionTypeId: string): ReadonlySet<string> => {
      const found = new Set<string>();
      for (let i = 0; i < 12; i += 1) {
        const delivered = deliver(withSky(agentOperation({ mode: 'TEAM_VS_TEAM' }), 'SATURATED', goal), redDecision({ id: `d-char-${actionTypeId}-${i}`, actionTypeId }));
        const report = projectSide(advanceOperation(delivered, plusMinutes(AT, 10), 10), 'blue').reports.find(r => r.kind === 'enemy.activity')!;
        found.add(String(report.facts.find(f => f.label === 'Характер действий')!.value));
      }
      found.delete('Неопределённо');
      return found;
    };
    expect([...charactersOf('artillery-reposition')]).toEqual(['Выдвижение']);
    expect([...charactersOf('artillery-fire-area')]).toEqual(['Огневое воздействие']);
  }, 30_000);

  it('режим против компьютера: то же правило для донесений агенту (его проекция отстаёт так же)', () => {
    const t0 = withSky(agentOperation({ mode: 'TEAM_VS_COMPUTER', playerSideId: 'blue' }), 'SATURATED', goal);
    const s0 = deliver(t0, redDecision());
    expect(projectSide(s0, 'blue').reports.filter(r => r.kind === 'enemy.activity')).toHaveLength(0);
    const s1 = advanceOperation(s0, plusMinutes(AT, 10), 10);
    const report = projectSide(s1, 'blue').reports.find(r => r.kind === 'enemy.activity')!;
    expect(report.receivedAt).toBe(plusMinutes(AT, 10));
    expect(errorKmOf(report, goal)).toBeLessThanOrEqual(2);
  }, 15_000);
});