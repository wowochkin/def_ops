import { expect, it } from 'vitest';
import { applyDecisionCommand, applyMoraleToForecast, moraleFeasibilityIssues } from '../src/command';
import { AT, commander, dUnit, decisionOperation, officer, withAssignment } from './helpers/command-decisions-fixture';
import { moraleOperation, testUnit } from './helpers/command-morale-fixture';

const forecast = { successProbability: 0.8, lossesPersonnel: 100, resourceSpent: 0, durationMinutes: 120, affectedIndicatorIds: [], affectedSectionIds: [] };
const low = { worstBand: 'LOW', tempoFactor: 0.7, delayMinutes: 90, executionShare: 0.6, lossesFactor: 1.3, refusalRiskUnitIds: [], unknownUnitIds: [] } as const;

it('карточка растягивает срок задержкой и темпом; вероятность и потери полного прогона не множатся снова', () => {
  expect(applyMoraleToForecast(forecast, low)).toEqual({
    ...forecast,
    durationMinutes: 261,
    baseDurationMinutes: 120,
    marchMinutes: 171,
    morale: low,
  });
});
it('риск отказа: вероятность ноль, задет показатель отказов, исполнимость называет часть', () => {
  const risky = { ...low, worstBand: 'CRITICAL', refusalRiskUnitIds: ['b1'] } as const;
  expect(applyMoraleToForecast(forecast, risky)).toMatchObject({ successProbability: 0, affectedIndicatorIds: ['morale-refusals'] });
  const state = moraleOperation([testUnit({ id: 'b1', sideId: 'red', name: '1-я бригада', morale: 12 })]);
  expect(moraleFeasibilityIssues(state, { unitIds: ['b1'] }))
    .toEqual([{ code: 'MORALE_REFUSAL', text: '«1-я бригада» откажется от задачи: МПС 12 % ниже порога 15 %' }]);
});
it('неизвестное МПС прогноз не меняет, но называется', () => {
  const unknown = { worstBand: null, tempoFactor: 1, delayMinutes: 0, executionShare: 1, lossesFactor: 1, refusalRiskUnitIds: [], unknownUnitIds: ['b1'] } as const;
  expect(applyMoraleToForecast(forecast, unknown)).toEqual({
    ...forecast,
    baseDurationMinutes: 120,
    marchMinutes: 120,
    morale: unknown,
  });
});

const area = { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] } as const;
const north = 'sec:red:dir:dir-n';
const o1 = officer('o1', 'DIRECTIONS');

function setupWithMorale(morale: number) {
  const units = [
    dUnit({ id: 'b1', sideId: 'red', directionId: 'dir-n', name: '1-я бригада', morale }),
    dUnit({ id: 'r-n2', sideId: 'red', directionId: 'dir-n' }),
    dUnit({ id: 'r-s1', sideId: 'red', directionId: 'dir-s' }),
    dUnit({ id: 'r-m1', sideId: 'red', service: 'MISSILE', directionId: null }),
    dUnit({ id: 'r-a1', sideId: 'red', service: 'AIR', directionId: null, equipment: { su: { ready: 12, damaged: 0, destroyed: 0 } } }),
    dUnit({ id: 'r-log', sideId: 'red', service: 'LOGISTICS', directionId: null, equipment: { truck: { ready: 2, damaged: 0, destroyed: 0 } } }),
    dUnit({ id: 'r-sig', sideId: 'red', service: 'SIGNALS', directionId: null }),
    dUnit({ id: 'b-1', sideId: 'blue', directionId: 'dir-b' }),
  ];
  return withAssignment(decisionOperation(units), 'o1', ['DIRECTIONS']);
}

it('assemble: прогноз учитывает МПС; отказ не блокирует принятие командующим', () => {
  let state = setupWithMorale(30);
  state = applyDecisionCommand(state, {
    type: 'assemble',
    draft: {
      sectionId: north,
      actionTypeId: 'defend',
      unitIds: ['b1'],
      geometry: area,
      startAt: AT,
      resourceAmount: null,
      assembledBy: { userId: 'ignored', role: 'STAFF_OFFICER', area: 'DIRECTIONS' },
      escalationReasons: [],
      id: 'dec:red:m',
    },
  } as never, o1);
  const drafted = state.decisions['dec:red:m']!;
  expect(drafted.forecast?.morale?.worstBand).toBe('LOW');

  state = setupWithMorale(12);
  state = applyDecisionCommand(state, {
    type: 'assemble',
    draft: {
      sectionId: north,
      actionTypeId: 'defend',
      unitIds: ['b1'],
      geometry: area,
      startAt: AT,
      resourceAmount: null,
      assembledBy: { userId: 'ignored', role: 'STAFF_OFFICER', area: 'DIRECTIONS' },
      escalationReasons: [],
      id: 'dec:red:r',
    },
  } as never, o1);
  const risky = state.decisions['dec:red:r']!;
  expect(risky.feasibility.map(item => item.code)).toContain('MORALE_REFUSAL');
  state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:r' }, commander);
  expect(state.decisions['dec:red:r']!.status).toBe('ACCEPTED');
});