import { describe, expect, it } from 'vitest';
import {
  applyAgentPlan,
  nextAgentCycleAt,
  planAgentCycle,
  projectSide,
  replayOperation,
  revealIntents,
  COMMAND_AGENTS,
  unitHash,
  type AgentBoldness,
  type AgentPostureKind,
  type AgentIntent,
  type Contact,
  type OperationState,
} from '../src/command';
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

const posture = (kind: AgentPostureKind) => ({
  choiceId: kind.toLowerCase(),
  kind,
  label: postureLabel[kind],
  inputHash: 'h',
  utilities: [],
  unknown: [],
});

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

function armed(state: OperationState): OperationState {
  return withContacts(
    {
      ...state,
      units: {
        ...state.units,
        'r1': testUnit({ id: 'r1', sideId: 'red', position: [30, 50] }),
        'r-msl': testUnit({ id: 'r-msl', sideId: 'red', service: 'MISSILE', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
        'r-drn': testUnit({ id: 'r-drn', sideId: 'red', service: 'DRONES', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
        'r-ew': testUnit({ id: 'r-ew', sideId: 'red', service: 'EW' }),
      },
    },
    'red',
    [
      contact({ id: 'j1a', position: [30.08, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j1b', position: [30.09, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j1c', position: [30.1, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j2a', position: [30.33, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j2b', position: [30.34, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j2c', position: [30.35, 50], observedClass: 'COMBAT' }),
      contact({ id: 'rear', position: [31.2, 50], observedClass: 'COMBAT' }),
    ],
  );
}

function applyOneCycle(state: OperationState): OperationState {
  const memory = state.agents!.red!;
  const advanced = {
    ...state,
    clock: {
      ...state.clock,
      now: nextAgentCycleAt(state.rng.seed, 'red', memory.cycleIndex + 1, memory.nextCycleAt),
      checkpointIndex: state.clock.checkpointIndex + 1,
    },
  };
  const plan = planAgentCycle(advanced, 'red', posture('ADVANCE'));
  return applyAgentPlan(advanced, plan);
}

function runApplied(seed = 'intent-seed', cycles = 14): OperationState {
  let state = armed(agentOperation({ seed }));
  for (let i = 0; i < cycles; i += 1) state = applyOneCycle(state);
  return state;
}

function lastIntent(state: OperationState): AgentIntent {
  const fact = [...state.journal].reverse().find(row => row.type === 'agent.intent' && row.sideId === 'red');
  expect(fact).toBeDefined();
  const { memoryAfter: _m, ...intent } = fact!.payload as AgentIntent & { memoryAfter: unknown };
  return intent as AgentIntent;
}

describe('замысел агента', () => {
  it('каждое решение агента имеет причину в факте agent.intent с русским текстом, а замысел назван', () => {
    const applied = runApplied();
    const intent = lastIntent(applied);
    expect(intent.decisions.every(d => d.reasons.length > 0 && /[а-яё]/i.test(d.reasons[0]!))).toBe(true);
    expect(intent.summary).toMatch(/[а-яё]/i);
  }, 60_000);

  it('Review Focus: замысел не виден ни в одной проекции и не раскрывается до окончания боя', () => {
    const applied = runApplied();
    expect(JSON.stringify(projectSide(applied, 'blue'))).not.toContain('agent.intent');
    expect(JSON.stringify(projectSide(applied, 'red'))).not.toContain('agent.intent');
    expect(revealIntents(applied)).toEqual([]);
    expect(revealIntents({ ...applied, status: 'COMPLETED' }).length).toBeGreaterThan(0);
  }, 60_000);

  it('ложная позиция помечена в замысле: deceptive и ссылка на настоящую цель', () => {
    const withBoldness = (state: OperationState, boldness: AgentBoldness): OperationState => ({
      ...state,
      agents: { ...state.agents, red: { ...state.agents!.red!, boldness } },
    });
    let deceptive = null as { deceptive: boolean; reasons: readonly string[] } | null;
    for (let n = 0; n < 200; n += 1) {
      const seed = `dec-${n}`;
      let current = withBoldness(armed(agentOperation({ seed })), 'RECKLESS');
      for (let i = 0; i < 14; i += 1) {
        const memory = current.agents!.red!;
        current = {
          ...current,
          clock: {
            ...current.clock,
            now: nextAgentCycleAt(current.rng.seed, 'red', memory.cycleIndex + 1, memory.nextCycleAt),
            checkpointIndex: current.clock.checkpointIndex + 1,
          },
        };
        const plan = planAgentCycle(current, 'red', posture('ADVANCE'));
        const blow = plan.decisions.some(d => d.cost === COMMAND_AGENTS.budget.cost.MAIN_BLOW);
        if (blow) {
          const roll = unitHash(current.rng.seed, 'red', plan.cycleIndex, 'deception');
          if (roll < COMMAND_AGENTS.deception.share.RECKLESS) {
            deceptive = plan.decisions.find(d => d.deceptive) ?? null;
          }
          break;
        }
        current = { ...current, agents: { ...current.agents, red: plan.memoryAfter } };
      }
      if (deceptive) break;
    }
    expect(deceptive).not.toBeNull();
    expect(deceptive!.reasons.join(' ')).toMatch(/отвлечение от цели/i);
  });

  it('повтор операции по журналу не вызывает планировщик: replayOperation восстанавливает память и решения', () => {
    const initial = armed(agentOperation({ seed: 'replay-agents' }));
    const applied = runApplied('replay-agents', 8);
    expect(replayOperation(initial, applied.journal).agents).toEqual(applied.agents);
  }, 60_000);
});