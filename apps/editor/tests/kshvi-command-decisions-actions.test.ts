import { describe, expect, it } from 'vitest';
import type { StaffAreaId } from '@def-ops/kshvi/command';
import { ESCALATION_REASON_LABELS } from '../src/modern/kshvi/command/screens/decisions/model/labels';
import { ACTION_TYPES } from '@def-ops/kshvi/command';
import {
  HIGH_LOSSES_SHARE,
  acceptVariantCommands,
  acceptVerdict,
  canEditArea,
  copyForEditCommand,
  defaultBounds,
  forcedReasons,
  proposeCommand,
  rejectCommand,
  resolveConflictCommands,
  suggestedReasons,
  validateBounds,
} from '../src/modern/kshvi/command/screens/decisions/model/decision-actions';
import { fixtureClock, fixtureDecision, fixtureSection } from '../src/modern/kshvi/command/screens/decisions/fixtures';

function officer(...ownAreas: StaffAreaId[]) {
  return { userId: 'officer', role: 'STAFF_OFFICER' as const, ownAreas };
}

function commander() {
  return { userId: 'cmd', role: 'COMMANDER' as const, ownAreas: [] as StaffAreaId[] };
}

const forecast = {
  successProbability: 0.7,
  lossesPersonnel: 150,
  resourceSpent: 2,
  durationMinutes: 60,
  affectedIndicatorIds: [] as string[],
  affectedSectionIds: [] as string[],
};

const open = fixtureSection({ id: 'sec-open', area: 'FIRES', status: 'OPEN', decider: 'OFFICER' });
const draft = fixtureDecision({
  id: 'd-draft',
  sectionId: 'sec-open',
  status: 'DRAFT',
  forecast,
  feasibility: [],
  conflictsWith: [],
});

describe('права и действия решений', () => {
  it('офицер в границах, прогноз есть, силы свободны — может принять', () => {
    expect(acceptVerdict({ actor: officer('FIRES'), decision: draft, section: open, boundsIssues: [] })).toMatchObject({
      canAccept: true,
      mustPropose: false,
    });
    const serverBounds = fixtureDecision({
      id: 'd-server-bounds',
      sectionId: 'sec-open',
      status: 'DRAFT',
      forecast,
      feasibility: [{ code: 'OUT_OF_BOUNDS', text: 'Доля сил превышает допустимый предел области' }],
    });
    expect(
      acceptVerdict({ actor: officer('FIRES'), decision: serverBounds, section: open, boundsIssues: [] }),
    ).toMatchObject({ canAccept: false, mustPropose: true });
    expect(forcedReasons(serverBounds, [])).toEqual(['OUT_OF_BOUNDS']);
  });

  it('офицер вне границ — принять нельзя, обязательно передать, основание «Выход за границы»', () => {
    const boundsIssue = [{ code: 'UNIT_SHARE' as const, text: 'x' }];
    const verdict = acceptVerdict({ actor: officer('FIRES'), decision: draft, section: open, boundsIssues: boundsIssue });
    expect(verdict).toMatchObject({ canAccept: false, mustPropose: true });
    expect(forcedReasons(draft, boundsIssue)).toEqual(['OUT_OF_BOUNDS']);
    expect(ESCALATION_REASON_LABELS.OUT_OF_BOUNDS).toBe('Выход за границы');
  });

  it('столкновение с чужой областью — только передача; секция уровня командующего — только передача', () => {
    const withConflict = fixtureDecision({
      id: 'd-conf',
      sectionId: 'sec-open',
      status: 'DRAFT',
      forecast,
      conflictsWith: ['other-decision'],
    });
    expect(
      acceptVerdict({ actor: officer('FIRES'), decision: withConflict, section: open, boundsIssues: [] }),
    ).toMatchObject({ canAccept: false, mustPropose: true });

    const commanderSection = fixtureSection({ id: 'sec-cmd', area: 'FIRES', decider: 'COMMANDER' });
    const draftCmd = fixtureDecision({ id: 'd-cmd', sectionId: 'sec-cmd', forecast });
    expect(
      acceptVerdict({
        actor: officer('FIRES'),
        decision: draftCmd,
        section: commanderSection,
        boundsIssues: [],
      }),
    ).toMatchObject({ canAccept: false, mustPropose: true });
  });

  it('чужая область: readOnly, ни принять, ни передать', () => {
    const fireSection = fixtureSection({ id: 'sec-fires', area: 'FIRES' });
    const fireDraft = fixtureDecision({ id: 'd-fires', sectionId: 'sec-fires', forecast });
    expect(
      acceptVerdict({ actor: officer('LOGISTICS'), decision: fireDraft, section: fireSection, boundsIssues: [] }),
    ).toMatchObject({ readOnly: true, canAccept: false, mustPropose: false, blockers: [] });
  });

  it('погасшая секция и прогноз null блокируют обоих, причина названа по-русски', () => {
    expect(
      acceptVerdict({
        actor: officer('FIRES'),
        decision: draft,
        section: { ...open, status: 'DEAD' },
        boundsIssues: [],
      }).blockers,
    ).toContain('Секция погасла');
    expect(
      acceptVerdict({
        actor: commander(),
        decision: draft,
        section: { ...open, status: 'DECIDED' },
        boundsIssues: [],
      }).blockers,
    ).toContain('Секция уже решена');
    expect(
      acceptVerdict({
        actor: officer('FIRES'),
        decision: { ...draft, forecast: null },
        section: open,
        boundsIssues: [],
      }).blockers,
    ).toContain('Прогноз ещё не получен');
  });

  it('командующий принимает PROPOSED вне границ; NO_RESOURCE блокирует и его', () => {
    const proposed = fixtureDecision({
      id: 'd-prop',
      sectionId: 'sec-open',
      status: 'PROPOSED',
      forecast,
      feasibility: [{ code: 'OUT_OF_BOUNDS', text: 'Горизонт решения превышает допустимый предел области' }],
    });
    const boundsIssue = [{ code: 'HORIZON' as const, text: 'дальний горизонт' }];
    expect(
      acceptVerdict({
        actor: commander(),
        decision: proposed,
        section: open,
        boundsIssues: boundsIssue,
        selectedStrength: 100,
      }),
    ).toMatchObject({ canAccept: true, mustPropose: false });

    const noResource = fixtureDecision({
      id: 'd-res',
      sectionId: 'sec-open',
      status: 'PROPOSED',
      forecast,
      feasibility: [{ code: 'NO_RESOURCE', text: 'Не хватает ресурса' }],
    });
    const blocked = acceptVerdict({ actor: commander(), decision: noResource, section: open, boundsIssues: [] });
    expect(blocked).toMatchObject({ canAccept: false, mustPropose: false });
    expect(blocked.blockers).toContain('Не хватает ресурса');
  });

  it('suggestedReasons: срочный срок → DEADLINE; потери 6 % → HIGH_LOSSES; столкновение → CONFLICT', () => {
    const clock = fixtureClock('2030-01-01T06:00:00Z');
    const urgentSection = fixtureSection({
      id: 'urgent',
      deadlineAt: '2030-01-01T06:10:00Z',
    });
    const lossesForecast = { ...forecast, lossesPersonnel: 600 };
    const lossDecision = fixtureDecision({
      id: 'loss',
      sectionId: 'urgent',
      forecast: lossesForecast,
    });
    expect(
      suggestedReasons({
        decision: lossDecision,
        section: urgentSection,
        clock,
        boundsIssues: [],
        selectedStrength: 10_000,
      }),
    ).toEqual(expect.arrayContaining(['DEADLINE', 'HIGH_LOSSES']));
    expect(HIGH_LOSSES_SHARE).toBe(0.05);
    expect(
      acceptVerdict({
        actor: officer('FIRES'),
        decision: lossDecision,
        section: urgentSection,
        boundsIssues: [],
        selectedStrength: 10_000,
      }),
    ).toMatchObject({ canAccept: false, mustPropose: true });

    const conflictDecision = fixtureDecision({
      id: 'conf',
      sectionId: 'urgent',
      forecast,
      conflictsWith: ['x'],
    });
    expect(forcedReasons(conflictDecision, [])).toEqual(['CONFLICT']);
    expect(
      suggestedReasons({
        decision: conflictDecision,
        section: urgentSection,
        clock,
        boundsIssues: [],
        selectedStrength: 10_000,
      }),
    ).toEqual(expect.arrayContaining(['CONFLICT', 'DEADLINE']));
  });

  it('proposeCommand без оснований бросает; с основаниями — команда propose', () => {
    expect(() => proposeCommand('d1', [])).toThrow('Нет основания для передачи');
    expect(proposeCommand('d1', ['OUT_OF_BOUNDS'])).toEqual({
      type: 'propose',
      decisionId: 'd1',
      reasons: ['OUT_OF_BOUNDS'],
    });
  });

  it('acceptVariantCommands: принять выбранный, отклонить PROPOSED-сестёр с SUPERSEDED, DRAFT не трогать', () => {
    const chosen = fixtureDecision({ id: 'chosen', sectionId: 's1', status: 'DRAFT', forecast });
    const a = fixtureDecision({ id: 'a', sectionId: 's1', status: 'PROPOSED', forecast });
    const b = fixtureDecision({ id: 'b', sectionId: 's1', status: 'PROPOSED', forecast });
    const draftSibling = fixtureDecision({ id: 'draft-s', sectionId: 's1', status: 'DRAFT', forecast });
    expect(acceptVariantCommands(chosen, [a, b, draftSibling])).toEqual([
      { type: 'accept', decisionId: 'chosen' },
      { type: 'reject', decisionId: 'a', reason: 'SUPERSEDED' },
      { type: 'reject', decisionId: 'b', reason: 'SUPERSEDED' },
    ]);
  });

  it('copyForEditCommand: новый id, assembledBy командующего, исходный вариант не меняется', () => {
    const original = fixtureDecision({
      id: 'orig',
      sectionId: 'sec-open',
      status: 'PROPOSED',
      forecast,
      assembledBy: { userId: 'officer-fires', role: 'STAFF_OFFICER', area: 'FIRES' },
    });
    const cmd = copyForEditCommand(original, 'new-id', commander(), fixtureClock().now);
    expect(cmd).toEqual({
      type: 'assemble',
      draft: expect.objectContaining({
        id: 'new-id',
        sideId: 'blue',
        assembledBy: { userId: 'cmd', role: 'COMMANDER', area: null },
      }),
    });
    expect(original.id).toBe('orig');
    expect(original.assembledBy.area).toBe('FIRES');
  });

  it('canEditArea: командующий — любая область; офицер — только свои', () => {
    expect(canEditArea(commander(), 'FIRES')).toBe(true);
    expect(canEditArea(officer('FIRES', 'LOGISTICS'), 'FIRES')).toBe(true);
    expect(canEditArea(officer('LOGISTICS'), 'FIRES')).toBe(false);
  });

  it('rejectCommand и resolveConflictCommands', () => {
    expect(rejectCommand('d1', 'TOO_RISKY')).toEqual({ type: 'reject', decisionId: 'd1', reason: 'TOO_RISKY' });
    const keepDraft = fixtureDecision({ id: 'keep', sectionId: 's', status: 'DRAFT', forecast });
    const drop = fixtureDecision({ id: 'drop', sectionId: 's', status: 'PROPOSED', forecast });
    expect(resolveConflictCommands(keepDraft, drop)).toEqual([
      { type: 'accept', decisionId: 'keep' },
      { type: 'reject', decisionId: 'drop', reason: 'CONFLICT' },
    ]);
    const keepAccepted = fixtureDecision({ id: 'ka', sectionId: 's', status: 'ACCEPTED', forecast });
    expect(resolveConflictCommands(keepAccepted, drop)).toEqual([
      { type: 'reject', decisionId: 'drop', reason: 'CONFLICT' },
    ]);
  });

  it('валидация границ и границы по умолчанию', () => {
    const base = defaultBounds('blue', 'FIRES', ACTION_TYPES);
    expect(base.maxUnitShare).toBe(0.5);
    expect(base.maxResourceShare).toBe(0.5);
    expect(base.maxHorizonMinutes).toBe(360);
    expect(base.allowedActionTypeIds.length).toBeGreaterThan(0);
    expect(validateBounds({ ...base, allowedActionTypeIds: [] }, ACTION_TYPES)).toContain(
      'Выберите хотя бы одно действие',
    );
    expect(validateBounds({ ...base, maxUnitShare: 0.04 }, ACTION_TYPES)).toContain('Доля сил — от 5 до 100 %');
    expect(validateBounds({ ...base, maxResourceShare: 1.1 }, ACTION_TYPES)).toContain('Доля ресурса — от 5 до 100 %');
    expect(validateBounds({ ...base, maxHorizonMinutes: 10 }, ACTION_TYPES)).toContain('Горизонт — от 15 до 720 мин');
  });

  it('предупреждение UNIT_BUSY: офицер только передаёт, командующий может принять', () => {
    const busy = fixtureDecision({
      id: 'busy',
      sectionId: 'sec-open',
      status: 'DRAFT',
      forecast,
      feasibility: [{ code: 'UNIT_BUSY', text: 'Силы заняты' }],
    });
    expect(acceptVerdict({ actor: officer('FIRES'), decision: busy, section: open, boundsIssues: [] })).toMatchObject({
      canAccept: false,
      mustPropose: true,
    });
    const proposedBusy = { ...busy, status: 'PROPOSED' as const };
    expect(
      acceptVerdict({ actor: commander(), decision: proposedBusy, section: open, boundsIssues: [] }),
    ).toMatchObject({ canAccept: true, mustPropose: false, warnings: ['Силы заняты другим решением'] });
  });
});