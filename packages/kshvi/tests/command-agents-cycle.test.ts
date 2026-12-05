import { describe, expect, it } from 'vitest';
import {
  COMMAND_AGENTS,
  applyAgentPlan,
  centroid,
  distanceKm,
  intentReasonsOf,
  nextAgentCycleAt,
  nextPressure,
  planAgentCycle,
  type AgentBoldness,
  type AgentPosture,
  type AgentPostureKind,
  type Contact,
  type OperationState,
  type PlannedDecision,
} from '../src/command';
import { summaryFor } from '../src/command/agents/agent-cycle';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { AT, testUnit } from './helpers/command-morale-fixture';

const postureLabel: Record<AgentPostureKind, string> = {
  CONTINUE_ORDER: 'Продолжить действующий приказ',
  HOLD: 'Сохранить безопасное состояние',
  DEFEND: 'Оборонять доступный район',
  ADVANCE: 'Наступать по доступному маршруту',
  WITHDRAW: 'Сократить риск и сохранить силы',
  REQUEST_SUPPORT: 'Запросить восстановление снабжения',
  ESCALATE: 'Запросить решение руководства',
};

const posture = (kind: AgentPostureKind): AgentPosture => ({
  choiceId: kind.toLowerCase(),
  kind,
  label: postureLabel[kind],
  inputHash: 'h',
  utilities: [],
  unknown: [],
});

function minutesBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 60_000;
}

function contact(over: Partial<Contact> & Pick<Contact, 'id' | 'position'>): Contact {
  return {
    observerSideId: 'red',
    unitId: over.unitId ?? over.id,
    observedAt: over.observedAt ?? AT,
    confidence: over.confidence ?? 1,
    source: over.source ?? 'RECON',
    isFalse: false,
    ...over,
  };
}

function armedOperation(over?: Parameters<typeof agentOperation>[0]): OperationState {
  return withContacts(
    agentOperation({
      ...over,
      units: [
        testUnit({ id: 'r1', sideId: 'red', position: [30, 50] }),
        testUnit({ id: 'r-msl', sideId: 'red', service: 'MISSILE', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
        testUnit({ id: 'r-drn', sideId: 'red', service: 'DRONES', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
        testUnit({ id: 'r-ew', sideId: 'red', service: 'EW' }),
        ...(over?.units ?? []),
      ],
    }),
    'red',
    [
      contact({ id: 'j1a', position: [30.08, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j1b', position: [30.09, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j1c', position: [30.1, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j2a', position: [30.33, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j2b', position: [30.34, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j2c', position: [30.35, 50], observedClass: 'COMBAT' }),
      contact({ id: 'cp', position: [30.02, 50.2], observedClass: 'COMMAND_POST', source: 'RADIO' }),
      contact({ id: 'rear', position: [31.2, 50], observedClass: 'COMBAT' }),
    ],
  );
}

function withBoldness(state: OperationState, boldness: AgentBoldness): OperationState {
  return {
    ...state,
    scenario: {
      ...state.scenario,
      sides: state.scenario.sides.map(side => (side.sideId === 'red' ? { ...side, agentBoldness: boldness } : side)),
    },
    agents: { ...state.agents, red: { ...state.agents!.red!, boldness } },
  };
}

function advanceForCycle(state: OperationState, sideId: string): OperationState {
  const memory = state.agents![sideId]!;
  const now = nextAgentCycleAt(state.rng.seed, sideId, memory.cycleIndex + 1, memory.nextCycleAt);
  return {
    ...state,
    clock: {
      ...state.clock,
      now,
      checkpointIndex: state.clock.checkpointIndex + 1,
    },
  };
}

function planSeries(state: OperationState, count: number, agentPosture: AgentPosture, sideId = 'red') {
  const plans = [];
  let current = state;
  for (let i = 0; i < count; i += 1) {
    current = advanceForCycle(current, sideId);
    const plan = planAgentCycle(current, sideId, agentPosture);
    plans.push(plan);
    current = { ...current, agents: { ...current.agents, [sideId]: plan.memoryAfter } };
  }
  return plans;
}

function cycles(state: OperationState, count: number, agentPosture: AgentPosture, sideId = 'red') {
  const states: OperationState[] = [];
  let current = state;
  for (let i = 0; i < count; i += 1) {
    current = advanceForCycle(current, sideId);
    const plan = planAgentCycle(current, sideId, agentPosture);
    current = applyAgentPlan(current, plan);
    states.push(current);
  }
  return states;
}

function runCycles(state: OperationState, count: number, agentPosture: AgentPosture = posture('ADVANCE')) {
  return cycles(state, count, agentPosture).at(-1)!;
}

function ids(state: OperationState): string[] {
  return Object.keys(state.decisions)
    .filter(id => id.startsWith('agent-red-'))
    .sort()
    .map(id => `${id}:${state.decisions[id]!.actionTypeId}:${state.decisions[id]!.unitIds.join(',')}`);
}

describe('цикл агента', () => {
  it('давление копится между контрольными точками и падает от собственных потерь', () => {
    // Без ударов: удар сбрасывает давление, а здесь проверяется только накопление.
    const series = cycles(armedOperation(), 5, posture('HOLD')).map(s => s.agents!.red!.pressure);
    for (let i = 1; i < series.length; i += 1) expect(series[i]).toBeGreaterThanOrEqual(series[i - 1]!);
    expect(series.at(-1)!).toBeGreaterThan(series[0]!);
    expect(
      nextPressure(0.5, { boldness: 'BOLD', intensity: 0.5, dtMinutes: 30, ownLossShare: 0.2, blowStruck: false }),
    ).toBeLessThan(0.5);
  }, 60_000);

  it('главный удар не в первом цикле: сначала пробы, удар — когда давление выше порога', () => {
    const plans = planSeries(armedOperation(), 12, posture('ADVANCE'));
    const firstBlow = plans.findIndex(p => p.decisions.some(d => d.cost === COMMAND_AGENTS.budget.cost.MAIN_BLOW));
    expect(firstBlow).toBeGreaterThan(0);
    expect(plans[0]!.decisions.every(d => d.cost === 1)).toBe(true);
  });

  it('безрассудный бьёт раньше дерзкого, осторожный — позже дерзкого или не доходит до удара за 12 циклов', () => {
    const firstBlow = (boldness: AgentBoldness) => {
      const plans = planSeries(withBoldness(armedOperation(), boldness), 12, posture('ADVANCE'));
      return plans.findIndex(p => p.decisions.some(d => d.cost === COMMAND_AGENTS.budget.cost.MAIN_BLOW));
    };
    expect(firstBlow('RECKLESS')).toBeLessThan(firstBlow('BOLD'));
    const cautious = firstBlow('CAUTIOUS');
    expect(cautious === -1 || cautious > firstBlow('BOLD')).toBe(true);
  });

  it('одна цель даёт демонстрацию в стороне на feintOffsetKm', () => {
    const targetPos = [30.4, 50] as const;
    const base = withContacts(
      agentOperation({
        seed: 'feint-base',
        units: [
          testUnit({ id: 'r1', sideId: 'red', position: [30, 50] }),
          testUnit({ id: 'r-msl', sideId: 'red', service: 'MISSILE', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
          testUnit({ id: 'r-drn', sideId: 'red', service: 'DRONES', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
          testUnit({ id: 'r-ew', sideId: 'red', service: 'EW' }),
        ],
      }),
      'red',
      [contact({ id: 'only', position: targetPos, observedClass: 'COMBAT' })],
    );
    const pressured = withBoldness(base, 'RECKLESS');
    const ready = {
      ...pressured,
      agents: { ...pressured.agents, red: { ...pressured.agents!.red!, pressure: 0.95 } },
    };
    let coordinates: readonly (readonly [number, number])[] | undefined;
    for (let n = 0; n < 40 && !coordinates; n += 1) {
      const seeded = { ...ready, rng: { ...ready.rng, seed: `feint-${n}` } };
      const plan = planAgentCycle(advanceForCycle(seeded, 'red'), 'red', posture('ADVANCE'));
      if (!plan.decisions.some(row => row.cost === COMMAND_AGENTS.budget.cost.MAIN_BLOW)) continue;
      const geometry = plan.decisions.find(row => row.slot === 'DEMONSTRATE')?.command.draft.geometry;
      if (geometry) coordinates = geometry.coordinates;
    }
    expect(coordinates?.length).toBeGreaterThan(0);
    const center = centroid(coordinates!);
    expect(center).not.toBeNull();
    expect(Math.abs(distanceKm(center!, targetPos) - COMMAND_AGENTS.deception.feintOffsetKm)).toBeLessThan(1);
  });

  it('причины решения не читаются до завершения боя', () => {
    const state = advanceForCycle(armedOperation(), 'red');
    const plan = planAgentCycle(state, 'red', posture('ADVANCE'));
    const applied = applyAgentPlan(state, plan);
    const decisionId = plan.decisions[0]?.command.draft.id;
    expect(decisionId).toBeDefined();
    expect(intentReasonsOf(applied, decisionId!)).toEqual([]);
    expect(intentReasonsOf({ ...applied, status: 'COMPLETED' }, decisionId!).length).toBeGreaterThan(0);
  });

  it('позиция ограничивает средства: в обороне ударов нет, при HOLD решений нет', () => {
    const defend = planSeries(armedOperation(), 8, posture('DEFEND'));
    expect(defend.some(p => p.decisions.some(d => d.cost > 1))).toBe(false);
    const hold = planSeries(armedOperation(), 3, posture('HOLD'));
    expect(hold.every(p => p.decisions.length === 0)).toBe(true);
    expect(hold.every(p => !p.intent.summary.includes('HOLD') && !p.intent.summary.includes('FRONT'))).toBe(true);
  });

  it('перед ударом по цели без неба сначала проба RECON_SKY; с узлом — парный EW_SUPPRESS при наличии РЭБ', () => {
    const junctionOnly = withContacts(
      agentOperation({
        units: [
          testUnit({ id: 'r1', sideId: 'red', position: [30, 50] }),
          testUnit({ id: 'r-msl', sideId: 'red', service: 'MISSILE', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
          testUnit({ id: 'r-drn', sideId: 'red', service: 'DRONES', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
          testUnit({ id: 'r-ew', sideId: 'red', service: 'EW' }),
        ],
      }),
      'red',
      [
        contact({ id: 'j1a', position: [30.08, 50], observedClass: 'COMBAT' }),
        contact({ id: 'j1b', position: [30.09, 50], observedClass: 'COMBAT' }),
        contact({ id: 'j1c', position: [30.1, 50], observedClass: 'COMBAT' }),
        contact({ id: 'j2a', position: [30.33, 50], observedClass: 'COMBAT' }),
        contact({ id: 'j2b', position: [30.34, 50], observedClass: 'COMBAT' }),
        contact({ id: 'j2c', position: [30.35, 50], observedClass: 'COMBAT' }),
      ],
    );
    const plans = planSeries(junctionOnly, 14, posture('ADVANCE'));
    const blowPlan = plans.find(p => p.decisions.some(d => d.slot === 'STRIKE_NODE'));
    expect(blowPlan?.decisions.some(d => d.slot === 'RECON_SKY')).toBe(true);
    expect(blowPlan?.decisions.some(d => d.slot === 'EW_SUPPRESS')).toBe(true);
  });

  it('Review Focus: тот же seed и история — те же решения; другой seed — другие', () => {
    expect(ids(runCycles(armedOperation({ seed: 's1' }), 12))).toEqual(ids(runCycles(armedOperation({ seed: 's1' }), 12)));
    expect(ids(runCycles(armedOperation({ seed: 's1' }), 12))).not.toEqual(ids(runCycles(armedOperation({ seed: 's2' }), 12)));
  }, 400_000);

  it('Review Focus: невидимое не меняет план, видимое меняет', () => {
    const base = armedOperation({ seed: 'focus' });
    const agentPosture = posture('ADVANCE');
    const advance = (state: OperationState) => ({
      ...state,
      clock: { ...state.clock, now: state.agents!.red!.nextCycleAt, checkpointIndex: state.clock.checkpointIndex + 1 },
    });
    const planOnce = (state: OperationState) => planAgentCycle(advance(state), 'red', agentPosture);
    const baseline = planOnce(base);

    const hiddenBlue = {
      ...base,
      units: { ...base.units, 'blue-ghost': testUnit({ id: 'blue-ghost', sideId: 'blue', position: [30.02, 50.01] }) },
      agents: { ...base.agents, blue: { ...base.agents!.red!, sideId: 'blue', cycleIndex: 99, pressure: 0.9 } },
      events: [
        ...base.events,
        {
          id: 'future-event',
          kind: 'TEST',
          at: '2030-02-01T00:00:00Z',
          sideIds: ['blue'],
          payload: {},
          tick: 0,
          templateId: null,
          areaId: 'DIRECTIONS' as const,
          directionId: null,
          severity: 'ROUTINE' as const,
          affectedUnitIds: [],
          changes: [],
          mark: null,
          causeEventIds: [],
        },
      ],
    };
    expect(planOnce(hiddenBlue).decisions.map(d => d.command.draft.id)).toEqual(baseline.decisions.map(d => d.command.draft.id));

    const extra = withContacts(base, 'red', [
      contact({ id: 'extra', position: [30.15, 50.05], observedClass: 'COMBAT' }),
    ]);
    expect(planOnce(extra).decisions).not.toEqual(baseline.decisions);
  });

  it('повторное применение плана не удваивает решения и факты', () => {
    const state = advanceForCycle(armedOperation(), 'red');
    const plan = planAgentCycle(state, 'red', posture('ADVANCE'));
    const once = applyAgentPlan(state, plan);
    expect(applyAgentPlan(once, plan)).toEqual(once);
  }, 60_000);

  it('заведомо неисполнимое не собирается: причина с текстом проблемы, отклонённое запоминается на цикл', () => {
    const state = advanceForCycle(armedOperation(), 'red');
    const plan = planAgentCycle(state, 'red', posture('HOLD'));
    const section = state.sections.red!.find(row => row.status === 'OPEN' && row.area === 'DIRECTIONS')!;
    const broken: PlannedDecision = {
      command: {
        type: 'assemble',
        draft: {
          id: 'agent-red-x-0', sideId: 'red', sectionId: section.id, actionTypeId: 'attack', unitIds: ['r1'],
          geometry: { kind: 'POINT', coordinates: [[30.1, 50]] }, startAt: state.clock.now, resourceAmount: null,
          assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' }, escalationReasons: [],
        },
      },
      slot: 'ATTACK', targetId: 'FRONT:x', cost: 4, deceptive: false, reasons: [],
    };
    const after = applyAgentPlan(state, { ...plan, decisions: [broken] });
    expect(after.decisions['agent-red-x-0']).toBeUndefined();
    const intent = after.journal.filter(row => row.type === 'agent.intent').at(-1)!.payload as { skipped: string[] };
    expect(intent.skipped.join(' ')).toContain('Решение неисполнимо: Не указана цель требуемого вида');
    expect(after.agents!.red!.rejectedKeys).toEqual(['ATTACK:FRONT:x']);
  }, 60_000);

  it('повтор отклонённого в прошлом цикле не собирается', () => {
    const state = advanceForCycle(armedOperation(), 'red');
    const first = planAgentCycle(state, 'red', posture('ADVANCE'));
    const planned = first.decisions.find(row => !row.command.draft.id!.startsWith('agent-task-'))!;
    expect(planned).toBeDefined();
    const key = `${planned.slot}:${planned.targetId}`;
    const remembered = { ...state, agents: { ...state.agents, red: { ...state.agents!.red!, rejectedKeys: [key] } } };
    const again = planAgentCycle(remembered, 'red', posture('ADVANCE'));
    expect(again.decisions.some(row => `${row.slot}:${row.targetId}` === key)).toBe(false);
    expect(again.intent.skipped.join(' ')).toContain('отклонено в прошлом цикле');
    expect(again.memoryAfter.rejectedKeys ?? []).toEqual([]);
  });

  it('цикл только с огнём и резервом обороны — «Оборона: резерв и огонь», не «Разведка и пробы»', () => {
    const state = advanceForCycle(armedOperation(), 'red');
    const plan = planAgentCycle(state, 'red', posture('HOLD'));
    const fire = { ...plan.decisions[0] ?? {}, slot: 'DEFENSIVE_FIRE', cost: 0, targetId: 'FIRE:c', deceptive: false, reasons: [], decisionId: 'agent-fire-red-1-0' };
    expect(summaryFor({ posture: posture('HOLD'), decisions: [fire as never], skipped: [] })).toBe('Оборона: резерв и огонь, 1 решений');
  });

  it('интервал цикла нерегулярен, но воспроизводим', () => {
    const gaps = [1, 2, 3, 4].map(i => minutesBetween(AT, nextAgentCycleAt('s', 'red', i, AT)));
    expect(new Set(gaps).size).toBeGreaterThan(1);
    expect(gaps.every(g => g >= 21 && g <= 39)).toBe(true);
  });
});