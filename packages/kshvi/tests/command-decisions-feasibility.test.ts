import { describe, expect, it } from 'vitest';
import { decisionFeasibility, defaultAreaBounds, getAreaBounds, requiredEscalation, resourceAvailable, resourcePool } from '../src/command';
import { dUnit, decisionOperation, draftOf, withSections } from './helpers/command-decisions-fixture';

const dirSection = { id: 'sec:red:dir:dir-n', sideId: 'red', area: 'DIRECTIONS', directionId: 'dir-n', title: 'Направление «dir-n»', activeDecisionId: null,
  situation: [], deadlineAt: null, irreversibleAt: null, decisionIds: [], status: 'OPEN', decider: 'OFFICER', urgency: 0, kind: 'STANDING' } as const;

describe('границы и ресурсы', () => {
  it('по умолчанию: доли 0,25 и 0,3, горизонт 480 мин, все типы области', { timeout: 35_000 }, () => {
    expect(defaultAreaBounds('red', 'FIRES')).toMatchObject({ maxUnitShare: 0.25, maxResourceShare: 0.3, maxHorizonMinutes: 480 });
    expect(defaultAreaBounds('red', 'FIRES').allowedActionTypeIds).toContain('missile-strike-node');
    expect(getAreaBounds(decisionOperation(), 'red', 'FIRES')).toEqual(defaultAreaBounds('red', 'FIRES'));
  });
  it('пулы: ракеты — залпы ракетных частей; вылеты — исправные самолёты; пул вычитает принятые решения', () => {
    const state = decisionOperation();
    expect(resourcePool(state, 'red', 'MISSILES')).toBe(10);
    expect(resourcePool(state, 'red', 'SORTIES')).toBe(12);
    const busy = { ...state, decisions: { d1: draftOf({ id: 'd1', sectionId: 's', actionTypeId: 'missile-strike-node', unitIds: ['r-m1'], resourceAmount: 4, status: 'EXECUTING' }) } };
    expect(resourceAvailable(busy, 'red', 'MISSILES')).toBe(6);
    expect(resourceAvailable(busy, 'red', 'MISSILES', 'd1')).toBe(10);
  });
});

describe('исполнимость', () => {
  const base = () => withSections(decisionOperation(), [dirSection]);
  it('чистое решение — без проблем', () => {
    const op = decisionOperation();
    const state = withSections({
      ...op,
      units: {
        ...op.units,
        'r-n3': dUnit({ id: 'r-n3', sideId: 'red', directionId: 'dir-n' }),
        'r-n4': dUnit({ id: 'r-n4', sideId: 'red', directionId: 'dir-n' }),
      },
    }, [dirSection]);
    const decision = draftOf({ id: 'a', sectionId: dirSection.id, actionTypeId: 'defend', unitIds: ['r-n3'], geometry: { kind: 'AREA', coordinates: [[30, 50], [30.1, 50], [30.1, 50.1]] } });
    expect(decisionFeasibility(state, decision)).toEqual([]);
  });
  it('нет сил, нет цели, часть занята, не хватает ресурса, нет связи', () => {
    const state = withSections({ ...decisionOperation([dUnit({ id: 'u1', sideId: 'red' }), dUnit({ id: 'u2', sideId: 'red', comms: 'LOST' }), dUnit({ id: 'm', sideId: 'red', service: 'MISSILE', stocks: { fuelKm: null, ammoSalvos: 2 } })]),
      decisions: { x: draftOf({ id: 'x', sectionId: dirSection.id, actionTypeId: 'attack', unitIds: ['u1'], status: 'EXECUTING' }) } }, [dirSection]);
    const codes = (d: Parameters<typeof decisionFeasibility>[1]) => decisionFeasibility(state, d).map(item => item.code);
    expect(codes(draftOf({ id: 'n', sectionId: dirSection.id, actionTypeId: 'defend', unitIds: [] }))).toContain('NO_UNITS');
    expect(codes(draftOf({ id: 't', sectionId: dirSection.id, actionTypeId: 'defend', unitIds: ['u2'] }))).toEqual(expect.arrayContaining(['NO_TARGET', 'NO_COMMS']));
    expect(codes(draftOf({ id: 'b', sectionId: dirSection.id, actionTypeId: 'attack', unitIds: ['u1'] }))).toContain('UNIT_BUSY');
    expect(codes(draftOf({ id: 'r', sectionId: dirSection.id, actionTypeId: 'missile-strike-node', unitIds: ['m'], resourceAmount: 5, geometry: { kind: 'POINT', coordinates: [[30, 50]] } }))).toContain('NO_RESOURCE');
  });
  it('выход за границы: доля сил выше предела — OUT_OF_BOUNDS и основание передачи', () => {
    const state = base();
    const decision = draftOf({ id: 'w', sectionId: dirSection.id, actionTypeId: 'defend', unitIds: ['r-n1', 'r-n2'], geometry: { kind: 'AREA', coordinates: [[30, 50], [30.1, 50], [30.1, 50.1]] } });
    expect(decisionFeasibility(state, decision).map(item => item.code)).toContain('OUT_OF_BOUNDS');
    expect(requiredEscalation(state, { ...decision, feasibility: decisionFeasibility(state, decision) })).toContain('OUT_OF_BOUNDS');
  });
  it('столкновение с другой областью и высокие потери требуют командующего; с той же областью — нет', () => {
    const state = base();
    const other = draftOf({ id: 'o', sectionId: dirSection.id, actionTypeId: 'defend', unitIds: ['r-n1'], assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' } });
    const withOther = { ...state, decisions: { o: other } };
    const mine = draftOf({ id: 'm', sectionId: dirSection.id, actionTypeId: 'defend', unitIds: ['r-n1'], conflictsWith: ['o'] });
    expect(requiredEscalation(withOther, mine)).toContain('CONFLICT');
    expect(requiredEscalation(withOther, { ...mine, conflictsWith: ['m2'] })).not.toContain('CONFLICT');
    expect(requiredEscalation(state, { ...mine, conflictsWith: [], forecast: { successProbability: 0.5, lossesPersonnel: 400, resourceSpent: 0, durationMinutes: 60, affectedIndicatorIds: [], affectedSectionIds: [] } })).toContain('HIGH_LOSSES');
  });
});