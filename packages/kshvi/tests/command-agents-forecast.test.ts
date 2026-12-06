import { describe, expect, it } from 'vitest';
import { advanceOperation, applyDecisionCommand, buildDecisionReviews, evaluateDecision, type OperationState } from '../src/command';
import { endFrame } from './helpers/command-debrief-fixture';
import { moraleOperation, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';
import { decisionOperation, dUnit, draftOf } from './helpers/command-decisions-fixture';

// Просчёт вперёд упирается в конец операции: с испорченным концом он падает, дешёвый путь — нет.
function withoutLookAhead(state: OperationState): OperationState {
  return { ...state, clock: { ...state.clock, endAt: 'нет' } };
}

const target = { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] } as const;
const AGENT = { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' } as const;
const agentActor = { userId: 'agent:red', role: 'AGENT', sideId: 'red', area: null } as const;

function attack(assembledBy = AGENT as unknown as ReturnType<typeof draftOf>['assembledBy']) {
  return draftOf({ id: 'd-a', sectionId: 'sec:red:dir:dir-n', actionTypeId: 'attack', unitIds: ['march'], geometry: target, assembledBy });
}

describe('решения командира компьютера — без прогноза вперёд', () => {
  it('оценка решения командира не вызывает просчёт вперёд; срок — как у полного прогноза, потерь и показателей нет', () => {
    const state = decisionOperation([dUnit({ id: 'march', sideId: 'red', position: [30, 50] })]);
    const agent = evaluateDecision(withoutLookAhead(state), attack());
    expect(agent.forecast).toMatchObject({ simulated: false, lossesPersonnel: 0, affectedIndicatorIds: [] });

    const officer = draftOf({ sectionId: 's', actionTypeId: 'attack', unitIds: [] }).assembledBy;
    expect(() => evaluateDecision(withoutLookAhead(state), attack(officer))).toThrow();
    const human = evaluateDecision(state, attack(officer));
    expect(human.forecast?.simulated).toBeUndefined();
    expect(agent.forecast!.durationMinutes).toBe(human.forecast!.durationMinutes);
    expect(agent.forecast!.marchMinutes).toBe(human.forecast!.marchMinutes);
    expect(agent.forecast!.baseDurationMinutes).toBe(human.forecast!.baseDurationMinutes);
  }, 60_000);

  it('сборка и принятие командиром идут без просчёта вперёд; исполнение начинается как прежде', () => {
    const state = decisionOperation([dUnit({ id: 'march', sideId: 'red', position: [30, 50] })]);
    let next = applyDecisionCommand(withoutLookAhead(state), { type: 'assemble', draft: attack() }, agentActor);
    if (next.decisions['d-a']!.status === 'DRAFT') next = applyDecisionCommand(next, { type: 'accept', decisionId: 'd-a' }, agentActor);
    expect(next.decisions['d-a']!.status).toBe('ACCEPTED');
    next = { ...next, clock: state.clock };
    const later = advanceOperation(next, new Date(Date.parse(next.clock.now) + 60 * 60_000).toISOString(), 5);
    expect(['EXECUTING', 'DONE']).toContain(later.decisions['d-a']!.status);
  }, 60_000);

  it('разбор: у решения командира прогноз не считался — отклонений от прогноза нет', () => {
    const t = (minutes: number) => new Date(Date.parse('2030-01-01T06:00:00Z') + minutes * 60_000).toISOString();
    const forecast = { successProbability: 1, lossesPersonnel: 0, resourceSpent: 0, durationMinutes: 30, affectedIndicatorIds: [], affectedSectionIds: [], simulated: false };
    const facts = [
      { at: t(0), type: 'decision.assembled', sideId: 'red', payload: { decisionId: 'd1', actor: agentActor } },
      { at: t(0), type: 'decision.accepted', sideId: 'red', payload: { decisionId: 'd1', actor: agentActor } },
      { at: t(60), type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd1', actual: { successful: true, lossesPersonnel: 40, resourceSpent: 0, durationMinutes: 60 } } },
    ];
    const base = withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]), facts as never);
    const final = {
      ...base,
      decisions: { d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], sectionId: 's1', status: 'DONE', assembledBy: AGENT, forecast } as never) },
      sections: { red: [{ id: 's1', sideId: 'red', area: 'DIRECTIONS', decisionIds: ['d1'], deadlineAt: t(60), status: 'DECIDED', decider: 'OFFICER' }] },
    } as never;
    const review = buildDecisionReviews([endFrame(final)], final, 'red')[0]!;
    expect(review.actual).not.toBeNull();
    expect(review.forecast).toBeNull();
    expect(review.forecastVsActual).toEqual({ lossesDelta: null, resourceDelta: null, durationDeltaMinutes: null });
  });
});
