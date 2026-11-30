import { describe, expect, it } from 'vitest';
import { ACTION_TYPES, actionTypeById } from '@def-ops/kshvi/command';
import {
  fixtureClock,
  fixtureDecision,
  fixtureSection,
  fixtureUnit,
} from '../src/modern/kshvi/command/screens/decisions/fixtures';
import {
  AREA_SERVICES,
  unitAvailability,
  unitsForArea,
} from '../src/modern/kshvi/command/screens/decisions/model/availability';
import {
  boundsIssues,
  resourceCeiling,
  unitShare,
} from '../src/modern/kshvi/command/screens/decisions/model/bounds-check';
import {
  constructorReducer,
  initialConstructor,
  isReadyToSubmit,
  stateFromDecision,
  stepsFor,
  toAssembleCommand,
} from '../src/modern/kshvi/command/screens/decisions/model/constructor-state';

const typeWithoutTargetOrResource = actionTypeById('comms-reroute')!;
const strikeAtPoint = actionTypeById('missile-strike-node')!;

describe('модель конструктора', () => {
  const clock = fixtureClock('2030-01-01T06:00:00Z');
  const section = fixtureSection({ id: 'sec:blue:comms', area: 'COMMUNICATIONS' });
  const firesSection = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });

  it('выбор типа без цели сбрасывает геометрию, смена ресурса — количество', () => {
    let state = initialConstructor({ draftId: 'd1', section: firesSection, clock });
    state = constructorReducer(state, { type: 'chooseAction', actionType: strikeAtPoint }, ACTION_TYPES);
    const point = { kind: 'POINT' as const, coordinates: [[30.3, 50.2] as const] };
    state = constructorReducer(state, { type: 'setGeometry', geometry: point }, ACTION_TYPES);
    state = constructorReducer(state, { type: 'setResource', amount: 3 }, ACTION_TYPES);
    expect(state.geometry).toEqual(point);
    expect(state.resourceAmount).toBe(3);

    state = constructorReducer(state, { type: 'chooseAction', actionType: typeWithoutTargetOrResource }, ACTION_TYPES);
    expect(state.geometry).toBeNull();

    const artillery = actionTypeById('artillery-fire-area')!;
    state = constructorReducer(state, { type: 'chooseAction', actionType: strikeAtPoint }, ACTION_TYPES);
    state = constructorReducer(state, { type: 'setResource', amount: 2 }, ACTION_TYPES);
    state = constructorReducer(state, { type: 'chooseAction', actionType: artillery }, ACTION_TYPES);
    expect(state.resourceAmount).toBeNull();
  });

  it('шаги: тип без цели и ресурса — ACTION, FORCES, TIMING, REVIEW; удар по узлу — с TARGET и RESOURCE', () => {
    expect(stepsFor(typeWithoutTargetOrResource)).toEqual(['ACTION', 'FORCES', 'TIMING', 'REVIEW']);
    expect(stepsFor(strikeAtPoint)).toEqual(['ACTION', 'FORCES', 'TARGET', 'TIMING', 'RESOURCE', 'REVIEW']);
  });

  it('isReadyToSubmit: удар готов только с силами, точкой и ресурсом > 0', () => {
    let state = initialConstructor({ draftId: 'd-strike', section: firesSection, clock });
    expect(isReadyToSubmit(state, null)).toBe(false);

    state = { ...state, actionTypeId: strikeAtPoint.id };
    expect(isReadyToSubmit(state, strikeAtPoint)).toBe(false);

    state = { ...state, unitIds: ['b-m1'] };
    expect(isReadyToSubmit(state, strikeAtPoint)).toBe(false);

    state = {
      ...state,
      geometry: { kind: 'POINT', coordinates: [[30.3, 50.2]] },
    };
    expect(isReadyToSubmit(state, strikeAtPoint)).toBe(false);

    state = { ...state, resourceAmount: 2 };
    expect(isReadyToSubmit(state, strikeAtPoint)).toBe(true);
  });

  it('toAssembleCommand: null без типа; с типом — id черновика, assembledBy области, опции, startAt не раньше «сейчас»', () => {
    const ctx = {
      sideId: 'blue',
      actor: { userId: 'officer-fires', role: 'STAFF_OFFICER' as const },
      clock,
    };
    const base = initialConstructor({ draftId: 'draft-1', section: firesSection, clock });
    expect(toAssembleCommand({ ...base, actionTypeId: null }, ctx)).toBeNull();

    const ready = {
      ...base,
      actionTypeId: strikeAtPoint.id,
      unitIds: ['b-m1'],
      geometry: { kind: 'POINT' as const, coordinates: [[30.3, 50.2] as const] },
      resourceAmount: 2,
    };
    const cmd = toAssembleCommand({ ...ready, startAt: '2030-01-01T05:00:00Z' }, ctx)!;
    expect(cmd.draft.id).toBe(ready.draftId);
    expect(cmd.draft.startAt).toBe(ctx.clock.now);
    expect(cmd.draft.assembledBy).toEqual({
      userId: 'officer-fires',
      role: 'STAFF_OFFICER',
      area: 'FIRES',
    });
    expect(cmd.draft.options).toEqual({ durationMinutes: null, riskLevel: 'NORMAL' });
    expect(cmd.draft.sideId).toBe('blue');
    expect(cmd.draft.escalationReasons).toEqual([]);
  });

  it('stateFromDecision: DRAFT с сервера восстанавливает тип, силы, цель, срок, риск; COPY получает новый id и origin COPY', () => {
    const decision = fixtureDecision({
      id: 'server-draft',
      sectionId: firesSection.id,
      actionTypeId: strikeAtPoint.id,
      unitIds: ['b-m1', 'b-a1'],
      geometry: { kind: 'POINT', coordinates: [[30.4, 50.3]] },
      startAt: '2030-01-01T07:00:00Z',
      resourceAmount: 4,
      options: { durationMinutes: 90, riskLevel: 'BOLD' },
    });

    const fromServer = stateFromDecision(decision, firesSection, clock, 'SERVER_DRAFT');
    expect(fromServer.draftId).toBe('server-draft');
    expect(fromServer.origin).toBe('SERVER_DRAFT');
    expect(fromServer.actionTypeId).toBe(strikeAtPoint.id);
    expect(fromServer.unitIds).toEqual(['b-m1', 'b-a1']);
    expect(fromServer.geometry).toEqual(decision.geometry);
    expect(fromServer.startAt).toBe('2030-01-01T07:00:00Z');
    expect(fromServer.durationMinutes).toBe(90);
    expect(fromServer.riskLevel).toBe('BOLD');
    expect(fromServer.resourceAmount).toBe(4);
    expect(fromServer.step).toBe('REVIEW');

    const copied = stateFromDecision(decision, firesSection, clock, 'COPY', 'copy-draft-99');
    expect(copied.draftId).toBe('copy-draft-99');
    expect(copied.origin).toBe('COPY');
    expect(copied.copiedFromId).toBe('server-draft');
    expect(copied.actionTypeId).toBe(strikeAtPoint.id);
  });

  it('доступность: запас неизвестен — null, занятость по activeDecisionId, свой черновик не считается занятостью', () => {
    expect(
      unitAvailability(
        fixtureUnit({
          morale: null,
          personnel: { strength: 1500, authorized: 3000, killed: 0, wounded: 0 },
          id: 'u1',
        }),
        null,
      ),
    ).toMatchObject({ morale: null, strengthShare: 0.5 });

    const busy = fixtureUnit({ id: 'u-busy', activeDecisionId: 'other-decision' });
    expect(unitAvailability(busy, null).busy).toBe(true);
    expect(unitAvailability(busy, 'other-decision').busy).toBe(false);

    const zeroAuth = fixtureUnit({
      id: 'u-zero',
      personnel: { strength: 100, authorized: 0, killed: 0, wounded: 0 },
    });
    expect(unitAvailability(zeroAuth, null).strengthShare).toBeNull();
  });

  it('границы: доля сил 60 % при maxUnitShare 0,5 — UNIT_SHARE; тип вне allowed — ACTION_NOT_ALLOWED; без границ — NO_BOUNDS; горизонт 7 ч при 6 ч — HORIZON', () => {
    const bounds = {
      sideId: 'blue',
      area: 'FIRES' as const,
      maxUnitShare: 0.5,
      maxResourceShare: 0.5,
      allowedActionTypeIds: ['artillery-fire-area'],
      maxHorizonMinutes: 360,
    };
    const u1 = fixtureUnit({ id: 'u1', service: 'MISSILE', personnel: { strength: 600, authorized: 600, killed: 0, wounded: 0 } });
    const u2 = fixtureUnit({ id: 'u2', service: 'ARTILLERY', personnel: { strength: 400, authorized: 400, killed: 0, wounded: 0 } });
    expect(unitShare(['u1'], [u1, u2])).toBeCloseTo(0.6);

    const shareIssues = boundsIssues({
      bounds,
      actionType: strikeAtPoint,
      unitIds: ['u1'],
      areaUnits: [u1, u2],
      resourceAmount: null,
      resourcePool: 10,
      startAt: clock.now,
      durationMinutes: null,
      clock,
    });
    expect(shareIssues.map(i => i.code)).toContain('UNIT_SHARE');
    expect(shareIssues.map(i => i.code)).toContain('ACTION_NOT_ALLOWED');

    const noBounds = boundsIssues({
      bounds: null,
      actionType: strikeAtPoint,
      unitIds: [],
      areaUnits: [],
      resourceAmount: 99,
      resourcePool: 10,
      startAt: clock.now,
      durationMinutes: null,
      clock,
    });
    expect(noBounds).toEqual([{ code: 'NO_BOUNDS', text: 'Командующий не задал границы области' }]);

    const horizon = boundsIssues({
      bounds: { ...bounds, allowedActionTypeIds: ['missile-strike-node'], maxUnitShare: 1 },
      actionType: strikeAtPoint,
      unitIds: [],
      areaUnits: [u1],
      resourceAmount: null,
      resourcePool: null,
      startAt: clock.now,
      durationMinutes: 7 * 60,
      clock,
    });
    expect(horizon.map(i => i.code)).toContain('HORIZON');
  });

  it('resourceCeiling: у командующего пул целиком, у офицера — доля; пул неизвестен — null', () => {
    const bounds = {
      sideId: 'blue',
      area: 'FIRES' as const,
      maxUnitShare: 0.6,
      maxResourceShare: 0.5,
      allowedActionTypeIds: [],
      maxHorizonMinutes: 360,
    };
    expect(resourceCeiling(null, bounds, false)).toBeNull();
    expect(resourceCeiling(20, bounds, true)).toBe(20);
    expect(resourceCeiling(20, bounds, false)).toBe(10);
    expect(resourceCeiling(20, null, false)).toBeNull();
  });

  it('unitsForArea отбирает только виды войск области', () => {
    const units = [
      fixtureUnit({ id: 'g', service: 'GROUND' }),
      fixtureUnit({ id: 'm', service: 'MISSILE' }),
      fixtureUnit({ id: 'a', service: 'ARTILLERY' }),
      fixtureUnit({ id: 's', service: 'SIGNALS' }),
    ];
    const firesUnits = unitsForArea(units, 'FIRES');
    expect(firesUnits.map(u => u.id).sort()).toEqual(['a', 'm']);
    expect(AREA_SERVICES.FIRES).toEqual(['MISSILE', 'ARTILLERY']);
  });
});