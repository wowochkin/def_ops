import { expect, it } from 'vitest';
import { projectSide, type OperationState } from '../src/command';
import { moraleOperation, runMoraleStep, testDecision, testUnit } from './helpers/command-morale-fixture';

const setup = (morale: number | null, belowSince: string | null): OperationState => {
  const base = moraleOperation([testUnit({ id: 'b1', sideId: 'red', name: '1-я бригада', morale, activeDecisionId: 'd1' }), testUnit({ id: 'x', sideId: 'blue' })]);
  const book = base.morale!;
  return { ...base,
    decisions: { d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], status: 'EXECUTING' }) },
    morale: { ...book, tracks: { ...book.tracks, b1: { ...book.tracks.b1!, belowRefusalSince: belowSince } } } };
};

it('ниже порога час — решение сорвано отказом, причина названа, факт в журнале, видно своей стороне', () => {
  const { state, facts } = runMoraleStep(setup(12, '2030-01-01T05:00:00Z'));
  const text = 'Отказ от выполнения задачи из-за МПС: «1-я бригада» 12 % (порог 15 %)';
  expect(state.decisions.d1).toMatchObject({ status: 'FAILED', failure: { code: 'MORALE_REFUSAL', unitIds: ['b1'], text } });
  expect(state.units.b1!.activeDecisionId).toBeNull();
  expect(state.morale!.refusals.red).toBe(1);
  expect(facts).toContainEqual(expect.objectContaining({ type: 'decision.failed', sideId: 'red', payload: { decisionId: 'd1', cause: 'MORALE_REFUSAL', unitIds: ['b1'], text } }));
  expect(projectSide(state, 'red').decisions.find(item => item.id === 'd1')!.failure!.text).toBe(text);
  expect(projectSide(state, 'blue').decisions.some(item => item.id === 'd1')).toBe(false);
});
it('ниже порога меньше часа — ещё исполняет', () => {
  expect(runMoraleStep(setup(12, '2030-01-01T05:30:00Z')).state.decisions.d1!.status).toBe('EXECUTING');
});
it('неизвестное МПС отказа не даёт', () => {
  expect(runMoraleStep(setup(null, null)).state.decisions.d1!.status).toBe('EXECUTING');
});
it('отказ не роняет МПС как сорванная задача', () => {
  const first = runMoraleStep(setup(12, '2030-01-01T05:00:00Z')).state;
  expect(runMoraleStep(first).state.units.b1!.morale).toBe(first.units.b1!.morale);
});