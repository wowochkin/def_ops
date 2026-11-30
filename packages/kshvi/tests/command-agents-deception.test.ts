import { describe, expect, it } from 'vitest';
import {
  DEMONSTRATION_ACTION_TYPE_ID,
  DECEPTION_SYSTEM,
  createRng,
  decoyContacts,
  projectSide,
  projectTruth,
} from '../src/command';
import type { AssembledDecision, OperationState } from '../src/command';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { AT, testDecision } from './helpers/command-morale-fixture';

const minutes = (m: number) => new Date(Date.parse(AT) + m * 60_000).toISOString();

const demo = (over: Partial<AssembledDecision> = {}) =>
  testDecision({
    id: 'd-demo',
    sideId: 'red',
    unitIds: ['r-ew'],
    actionTypeId: DEMONSTRATION_ACTION_TYPE_ID,
    geometry: {
      kind: 'AREA',
      coordinates: [
        [30.9, 50.4],
        [31.1, 50.4],
        [31.1, 50.6],
        [30.9, 50.6],
      ],
    },
    startAt: AT,
    status: 'EXECUTING',
    ...over,
  });

function withDecision(state: OperationState, decision: AssembledDecision): OperationState {
  return { ...state, decisions: { ...state.decisions, [decision.id]: decision } };
}

function at(state: OperationState, now: string): OperationState {
  return { ...state, clock: { ...state.clock, now } };
}

function step(state: OperationState): OperationState {
  const ctx = {
    dtMinutes: 5,
    rng: createRng(state.rng.seed, state.rng.counter),
    weather: state.weather,
    emit() {},
  };
  return DECEPTION_SYSTEM.step(state, ctx);
}

function falsePositions(state: OperationState, sideId = 'blue') {
  return (state.knowledge[sideId] ?? []).filter(c => c.isFalse).map(c => c.position);
}

function realContact(view: ReturnType<typeof projectSide>) {
  return view.contacts.find(c => c.id === 'contact:blue:b1')!;
}

describe('обман — демонстрации', () => {
  it('демонстрация красных создаёт у синих три ложных контакта; у красных — ничего', () => {
    const state = step(withDecision(agentOperation(), demo()));
    expect(state.knowledge.blue!.filter(c => c.isFalse)).toHaveLength(3);
    expect(state.knowledge.red?.some(c => c.isFalse) ?? false).toBe(false);
  });

  it('проекция игрока не отличает ложный контакт: нет isFalse, тот же набор полей, что у настоящего', () => {
    const real = {
      id: 'contact:blue:b1',
      observerSideId: 'blue',
      unitId: 'b-brig-1',
      position: [30, 50.05] as const,
      observedAt: AT,
      confidence: 0.75,
      source: 'DRONE' as const,
      isFalse: false,
      observedClass: 'COMBAT' as const,
    };
    const state = step(withDecision(withContacts(agentOperation(), 'blue', [real]), demo()));
    const view = projectSide(state, 'blue');
    const truthFake = projectTruth(state).knowledge.blue!.find(c => c.isFalse)!;
    const fake = view.contacts.find(c => c.id === truthFake.id)!;
    expect(fake.id.startsWith('decoy-')).toBe(false);
    expect(fake.id).not.toContain('d-demo');
    expect(fake.unitId.startsWith('decoy-')).toBe(false);
    expect(fake.unitId).not.toContain('d-demo');
    expect(fake.id).toMatch(/^contact:blue:[0-9a-f]{8}$/);
    expect(JSON.stringify(view)).not.toContain('isFalse');
    expect(Object.keys(fake).sort()).toEqual(Object.keys(realContact(view)).sort());
  });

  it('шаг идемпотентен и воспроизводим: два прогона и повтор шага дают те же положения', () => {
    const base = withDecision(agentOperation(), demo());
    const first = step(base);
    const second = step(base);
    expect(falsePositions(first)).toEqual(falsePositions(second));
    const again = step(first);
    expect(falsePositions(again)).toEqual(falsePositions(first));
  });

  it('ложные контакты гаснут через 90 минут и при отмене решения (статус REJECTED/FAILED)', () => {
    const active = step(at(withDecision(agentOperation(), demo()), minutes(89)));
    expect(active.knowledge.blue!.filter(c => c.isFalse)).toHaveLength(3);
    const expired = step(at(withDecision(agentOperation(), demo()), minutes(90)));
    expect(expired.knowledge.blue!.filter(c => c.isFalse)).toHaveLength(0);
    const rejected = step(withDecision(agentOperation(), demo({ status: 'REJECTED' })));
    expect(rejected.knowledge.blue?.filter(c => c.isFalse) ?? []).toHaveLength(0);
    const failed = step(withDecision(agentOperation(), demo({ status: 'FAILED' })));
    expect(failed.knowledge.blue?.filter(c => c.isFalse) ?? []).toHaveLength(0);
  });

  it('снятие просроченной обманки не удаляет настоящий контакт', () => {
    const real = {
      id: 'contact:blue:b1',
      observerSideId: 'blue',
      unitId: 'b-brig-1',
      position: [30, 50.05] as const,
      observedAt: AT,
      confidence: 0.75,
      source: 'DRONE' as const,
      isFalse: false,
    };
    const otherFalse = {
      id: 'contact:blue:stranger',
      observerSideId: 'blue',
      unitId: 'stranger',
      position: [30.2, 50.2] as const,
      observedAt: AT,
      confidence: 0.4,
      source: 'REPORT' as const,
      isFalse: true,
      observedClass: 'COMBAT' as const,
    };
    const live = step(withDecision(withContacts(agentOperation(), 'blue', [real, otherFalse]), demo()));
    expect(live.knowledge.blue!.find(c => c.id === real.id)).toMatchObject({ unitId: 'b-brig-1', isFalse: false });
    expect(live.knowledge.blue!.find(c => c.id === otherFalse.id)).toMatchObject({ isFalse: true, unitId: 'stranger' });
    expect(live.knowledge.blue!.filter(c => c.isFalse)).toHaveLength(4);
    const expired = step(at(withDecision(withContacts(agentOperation(), 'blue', [real, otherFalse]), demo()), minutes(90)));
    expect(expired.knowledge.blue!.find(c => c.id === real.id)).toMatchObject({ unitId: 'b-brig-1', isFalse: false });
    expect(expired.knowledge.blue!.find(c => c.id === otherFalse.id)).toMatchObject({ isFalse: true });
    expect(expired.knowledge.blue!.filter(c => c.isFalse)).toEqual([expect.objectContaining({ id: otherFalse.id })]);
  });

  it('в истине isFalse: true, decoyContacts(state, "blue") видны разбору', () => {
    const state = step(withDecision(agentOperation(), demo()));
    expect(projectTruth(state).knowledge.blue!.filter(c => c.isFalse)).toHaveLength(3);
    expect(decoyContacts(state, 'blue')).toHaveLength(3);
    expect(decoyContacts(state, 'blue').every(c => c.isFalse)).toBe(true);
  });
});