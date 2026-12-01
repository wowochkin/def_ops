import { describe, expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import {
  applyDecisionCommand,
  applyDecisionOptions,
  DECISION_RISK_COEFFICIENTS,
} from '../src/command';
import { AT, decisionOperation, officer, withAssignment } from './helpers/command-decisions-fixture';

const base = {
  successProbability: 0.8,
  lossesPersonnel: 100,
  resourceSpent: 10,
  durationMinutes: 60,
  affectedIndicatorIds: ['i1'],
  affectedSectionIds: ['s1'],
};

const area = { kind: 'AREA' as const, coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] as const };
const north = 'sec:red:dir:dir-n';
const o1 = officer('o1', 'DIRECTIONS');

const suite = { timeout: 300_000 };

describe('опции решения', suite, () => {
  it('без опций прогноз не меняется', () => expect(applyDecisionOptions(base, undefined)).toEqual(base));
  it('«Рискованно»: вероятность 0,88, потери 140 чел., срок 48 мин', () => {
    expect(applyDecisionOptions(base, { durationMinutes: null, riskLevel: 'BOLD' })).toMatchObject({
      successProbability: 0.88,
      lossesPersonnel: 140,
      durationMinutes: 48,
    });
  });
  it('«Осторожно» со сроком вдвое короче нормы: вероятность 0,36, срок 39 мин', () => {
    expect(applyDecisionOptions(base, { durationMinutes: 39, riskLevel: 'CAUTIOUS' })).toMatchObject({
      successProbability: 0.36,
      durationMinutes: 39,
      lossesPersonnel: 70,
    });
  });
  it('вероятность не выше 0,99', () =>
    expect(
      applyDecisionOptions({ ...base, successProbability: 0.95 }, { durationMinutes: null, riskLevel: 'BOLD' }).successProbability,
    ).toBe(0.99));
  it('отклонение с причиной: причина в факте decision.rejected', () => {
    const state = withAssignment(decisionOperation(), 'o1', ['DIRECTIONS']);
    let next = applyDecisionCommand(
      state,
      {
        type: 'assemble',
        draft: {
          sideId: 'red',
          sectionId: north,
          actionTypeId: 'defend',
          unitIds: ['r-n1'],
          geometry: area,
          startAt: AT,
          resourceAmount: null,
          assembledBy: { userId: 'ignored', role: 'STAFF_OFFICER', area: 'DIRECTIONS' },
          escalationReasons: [],
          id: 'dec:red:rej',
        },
      },
      o1,
    );
    next = applyDecisionCommand(next, { type: 'reject', decisionId: 'dec:red:rej', reason: 'CONFLICT' }, o1);
    expect(next.journal.at(-1)).toMatchObject({ type: 'decision.rejected', payload: { reason: 'CONFLICT' } });
  });
  it('коэффициенты — строка norms.json с теми же числами', () => {
    const row = (norms.modernEnvironment as Array<Record<string, unknown>>).find(item => item.id === 'kshvi-decision-risk');
    expect(row?.kind).toBe('assumption');
    expect(row?.source).toBe('Учебное допущение DECISION-RISK-V1');
    expect(row?.parameters).toEqual(DECISION_RISK_COEFFICIENTS);
  });
});