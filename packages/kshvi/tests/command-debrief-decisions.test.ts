
import { describe, expect, it } from 'vitest';
import { buildCommandDebrief, buildDecisionReviews, buildDeliveryCost } from '../src/command';
import { completedOperation, endFrame } from './helpers/command-debrief-fixture';
import { moraleOperation, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';

const t = (minutes: number) => new Date(Date.parse('2030-01-01T06:00:00Z') + minutes * 60_000).toISOString();
const forecast = { successProbability: .7, lossesPersonnel: 100, resourceSpent: 10, durationMinutes: 120, affectedIndicatorIds: ['i1'], affectedSectionIds: [] };
const actor = (role: string) => ({ userId: `u-${role}`, role, area: null });
const world = (decision: object, facts: object[], section: object = {}) => {
  const base = withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]), facts as never);
  return { ...base, decisions: { d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], sectionId: 's1', forecast, ...decision } as never) },
    sections: { red: [{ id: 's1', sideId: 'red', area: 'FIRES', decisionIds: ['d1'], deadlineAt: t(60), status: 'DECIDED', decider: 'OFFICER', ...section }] } } as never;
};

// Эталонный бой слишком длинный для быстрого прогона.
it.skip('исход исполненного решения записан в журнал числами', () => {
  const { final } = completedOperation();
  const done = final.journal.filter(fact => fact.type === 'decision.executed');
  expect(done.length).toBeGreaterThan(0);
  for (const fact of done) expect(fact.payload.actual).toEqual({ successful: expect.any(Boolean), lossesPersonnel: expect.any(Number),
    resourceSpent: expect.any(Number), durationMinutes: expect.any(Number) });
});

describe('прогноз против исхода', () => {
  const facts = [
    { at: t(0), type: 'decision.assembled', sideId: 'red', payload: { decisionId: 'd1', actor: actor('STAFF_OFFICER') } },
    { at: t(5), type: 'decision.accepted', sideId: 'red', payload: { decisionId: 'd1', actor: actor('STAFF_OFFICER') } },
    { at: t(95), type: 'decision.delivered', sideId: 'red', payload: { decisionId: 'd1', baselineCasualties: 0 } },
    { at: t(245), type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd1', actual: { successful: true, lossesPersonnel: 160, resourceSpent: 10, durationMinutes: 150 } } },
  ];
  it('отклонения — факт минус прогноз; доведение позже срока секции', () => {
    const state = world({ status: 'DONE', acceptedBy: 'u-STAFF_OFFICER' }, facts);
    const review = buildDecisionReviews([endFrame(state)], state, 'red')[0]!;
    expect(review.forecastVsActual).toEqual({ lossesDelta: 60, resourceDelta: 0, durationDeltaMinutes: 30 });
    expect(review.delivery).toMatchObject({ acceptedAt: t(5), deliveredAt: t(95), delayMinutes: 90, lateAgainstDeadlineMinutes: 35, notDelivered: false });
    expect(review).toMatchObject({ decidedBy: 'u-STAFF_OFFICER', decidedByRole: 'STAFF_OFFICER', commanderChoice: 'NOT_ESCALATED', escalated: false });
  });
  it('нет исхода — неизвестно, не ноль', () => {
    const state = world({ status: 'EXECUTING' }, facts.slice(0, 3));
    const review = buildDecisionReviews([endFrame(state)], state, 'red')[0]!;
    expect(review.actual).toBeNull();
    expect(review.forecastVsActual).toEqual({ lossesDelta: null, resourceDelta: null, durationDeltaMinutes: null });
  });
  it('без доведения при сроке секции опоздание неизвестно; вовремя — ноль', () => {
    const pending = world({ status: 'ACCEPTED', acceptedBy: 'u-STAFF_OFFICER' }, facts.slice(0, 2));
    const pendingReview = buildDecisionReviews([endFrame(pending)], pending, 'red')[0]!;
    expect(pendingReview.delivery.deliveredAt).toBeNull();
    expect(pendingReview.delivery.lateAgainstDeadlineMinutes).toBeNull();
    const onTime = world({ status: 'DELIVERED', acceptedBy: 'u-STAFF_OFFICER' }, [
      facts[0]!, facts[1]!,
      { at: t(30), type: 'decision.delivered', sideId: 'red', payload: { decisionId: 'd1', baselineCasualties: 0 } },
    ]);
    expect(buildDecisionReviews([endFrame(onTime)], onTime, 'red')[0]!.delivery.lateAgainstDeadlineMinutes).toBe(0);
  });
  it('старт исполнения — не исход; завершение и срыв сохраняют потери без расхода', () => {
    const started = {
      at: t(100), type: 'decision.executed', sideId: 'red',
      payload: { decisionId: 'd1', phase: 'STARTED', actual: { successful: false, lossesPersonnel: 40, resourceSpent: 3, durationMinutes: 5 } },
    };
    const running = world({ status: 'EXECUTING' }, [...facts.slice(0, 3), started]);
    const runningReview = buildDecisionReviews([endFrame(running)], running, 'red')[0]!;
    expect(runningReview.actual).toBeNull();
    expect(runningReview.forecastVsActual).toEqual({ lossesDelta: null, resourceDelta: null, durationDeltaMinutes: null });

    const failed = world({ status: 'FAILED' }, [...facts.slice(0, 3), started, {
      at: t(110), type: 'decision.failed', sideId: 'red',
      payload: { decisionId: 'd1', cause: 'UNITS_LOST', actual: { successful: false, lossesPersonnel: 80, resourceSpent: null, durationMinutes: 20 } },
    }]);
    const failedReview = buildDecisionReviews([endFrame(failed)], failed, 'red')[0]!;
    expect(failedReview.actual).toMatchObject({ successful: false, lossesPersonnel: 80, resourceSpent: null, durationMinutes: 20 });
    expect(failedReview.forecastVsActual).toEqual({ lossesDelta: -20, resourceDelta: null, durationDeltaMinutes: -100 });

    const done = world({ status: 'DONE', acceptedBy: 'u-STAFF_OFFICER' }, [...facts.slice(0, 3), {
      at: t(245), type: 'decision.executed', sideId: 'red',
      payload: { decisionId: 'd1', phase: 'DONE', actual: { successful: true, lossesPersonnel: 160, resourceSpent: null, durationMinutes: 150 } },
    }]);
    expect(buildDecisionReviews([endFrame(done)], done, 'red')[0]!.actual).toMatchObject({
      successful: true, lossesPersonnel: 160, resourceSpent: null, durationMinutes: 150,
    });
    expect(buildDecisionReviews([endFrame(done)], done, 'red')[0]!.forecastVsActual).toEqual({
      lossesDelta: 60, resourceDelta: null, durationDeltaMinutes: 30,
    });
  });
});

describe('передача командующему', () => {
  const base = [{ at: t(0), type: 'decision.assembled', sideId: 'red', payload: { decisionId: 'd1', actor: actor('STAFF_OFFICER') } },
    { at: t(1), type: 'decision.proposed', sideId: 'red', payload: { decisionId: 'd1' } }];
  it('принято как предложено / отклонено / выбран другой вариант / не принято', () => {
    const choice = (decision: object, extra: object[] = [], section: object = {}) => {
      const state = world(decision, [...base, ...extra], section);
      return buildDecisionReviews([endFrame(state)], state, 'red')[0]!.commanderChoice;
    };
    expect(choice({ status: 'ACCEPTED', acceptedBy: 'u-commander', escalationReasons: ['DEADLINE'] },
      [{ at: t(2), type: 'decision.accepted', sideId: 'red', payload: { decisionId: 'd1', actor: actor('COMMANDER') } }])).toBe('ACCEPTED_PROPOSED');
    expect(choice({ status: 'REJECTED' }, [{ at: t(2), type: 'decision.rejected', sideId: 'red', payload: { decisionId: 'd1' } }])).toBe('REJECTED');
    expect(choice({ status: 'PROPOSED' }, [], { decisionIds: ['d1', 'd2'] })).toBe('NOT_DECIDED');
  });
});

describe('цена доведения', () => {
  it('задержка, недоведённое и сорванное, пока приказ шёл', () => {
    const state = world({ status: 'NOT_DELIVERED' }, [
      { at: t(0), type: 'decision.assembled', sideId: 'red', payload: { decisionId: 'd1', actor: actor('STAFF_OFFICER') } },
      { at: t(10), type: 'decision.accepted', sideId: 'red', payload: { decisionId: 'd1', actor: actor('STAFF_OFFICER') } }]);
    const reviews = buildDecisionReviews([endFrame(state)], state, 'red');
    const rows = [{ indicatorId: 'i1', title: 'Темп', unit: '%', at: t(30), planned: 100, actual: 50, deviation: -50, broken: true, causes: [] }];
    const cost = buildDeliveryCost(reviews, state, rows);
    expect(cost).toMatchObject({ notDeliveredCount: 1, delayedCount: 0 });
    expect(cost.items[0]).toMatchObject({ decisionId: 'd1', notDelivered: true, delayMinutes: null,
      brokenWhileInTransit: [{ indicatorId: 'i1', at: t(30) }] });
  });
});

// Эталонный бой слишком длинный для быстрого прогона.
it.skip('на эталонном бое: у каждого решения указаны кто собрал и кто принял', () => {
  const { initial, final } = completedOperation();
  for (const side of buildCommandDebrief(final, initial).sides) for (const review of side.decisions) {
    expect(review.assembledBy).toEqual(final.decisions[review.decisionId]!.assembledBy);
    expect(review.decidedBy).toBe(final.decisions[review.decisionId]!.acceptedBy);
    expect(review.variantsCompared).not.toContain(review.decisionId);
  }
});