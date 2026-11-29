import { describe, expect, it } from 'vitest';
import { advanceOperation, applyDecisionCommand, parseDecisionCommand, replayOperation, resolveDecisionActor } from '../src/command';
import { AT, commander, decisionOperation, draftOf, dUnit, officer, stepMinutes, withAssignment } from './helpers/command-decisions-fixture';

const area = { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] } as const;
const north = 'sec:red:dir:dir-n';
const o1 = officer('o1', 'DIRECTIONS');
const setup = () => {
  const base = decisionOperation();
  const extra = [
    dUnit({ id: 'r-n3', sideId: 'red', directionId: 'dir-n' }),
    dUnit({ id: 'r-n4', sideId: 'red', directionId: 'dir-n' }),
  ];
  const state = {
    ...base,
    units: { ...base.units, ...Object.fromEntries(extra.map(unit => [unit.id, unit])) },
  };
  return withAssignment(withAssignment(state, 'o1', ['DIRECTIONS']), 'o2', ['FIRES']);
};
const assemble = (state: ReturnType<typeof setup>, actor = o1, over: Record<string, unknown> = {}) => applyDecisionCommand(state, { type: 'assemble', draft: {
  sectionId: north, actionTypeId: 'defend', unitIds: ['r-n1'], geometry: area, startAt: AT, resourceAmount: null,
  assembledBy: { userId: 'ignored', role: 'COMMANDER', area: 'DIRECTIONS' }, escalationReasons: [], ...over } } as never, actor);

const suite = { timeout: 300_000 };

describe('сборка', suite, () => {
  it('черновик собирается на сервере с прогнозом и исполнимостью; автор — из актёра, не из тела', () => {
    const state = assemble(setup());
    const decision = Object.values(state.decisions).find(item => item.assembledBy.userId === 'o1')!;
    expect(decision).toMatchObject({ status: 'DRAFT', sideId: 'red', assembledBy: { userId: 'o1', role: 'STAFF_OFFICER', area: 'DIRECTIONS' }, feasibility: [] });
    expect(decision.forecast).not.toBeNull();
    expect(state.sections.red!.find(item => item.id === north)!.decisionIds).toContain(decision.id);
    expect(state.journal.at(-1)).toMatchObject({ type: 'decision.assembled', sideId: 'red', payload: { decisionId: decision.id } });
  });
  it('черновик переживает ход времени и пересборку на месте', () => {
    let state = assemble(setup());
    const id = Object.values(state.decisions).find(item => item.assembledBy.userId === 'o1')!.id;
    state = stepMinutes(state, 60);
    expect(state.decisions[id]!.status).toBe('DRAFT');
    state = assemble(state, o1, { id, unitIds: ['r-n2'] });
    expect(state.decisions[id]).toMatchObject({ status: 'DRAFT', unitIds: ['r-n2'] });
  });
  it('два офицера собирают одну часть — конфликт у обоих до принятия любого', () => {
    let state = withAssignment(setup(), 'o3', ['DIRECTIONS']);
    state = assemble(state, o1, { id: 'dec:red:a' });
    state = assemble(state, officer('o3', 'DIRECTIONS'), { id: 'dec:red:b', actionTypeId: 'cover-flank' });
    expect(state.decisions['dec:red:a']!.conflictsWith).toEqual(['dec:red:b']);
    expect(state.decisions['dec:red:b']!.conflictsWith).toEqual(['dec:red:a']);
  });
  it('секция другой области и чужая область офицера — 403; офицер без закрепления — 403', () => {
    const state = setup();
    expect(() => assemble(state, officer('o2', 'FIRES'), { assembledBy: { userId: 'x', role: 'STAFF_OFFICER', area: 'FIRES' } })).toThrow('403');
    expect(() => resolveDecisionActor(state, { type: 'assemble', draft: { assembledBy: { area: 'FIRES' } } } as never, { userId: 'o1', role: 'STAFF_OFFICER', sideId: 'red' })).toThrow('403: Область не закреплена');
    expect(() => resolveDecisionActor(state, { type: 'setBounds' } as never, { userId: 'o1', role: 'STAFF_OFFICER', sideId: 'red' })).toThrow('403: Команда доступна только командующему');
    expect(() => resolveDecisionActor(state, { type: 'accept', decisionId: 'x' } as never, { userId: 'o1', role: 'DIRECTOR', sideId: 'red' })).toThrow('403: Роль не участвует');
  });
});

describe('передача и принятие', suite, () => {
  it('офицер принимает решение в границах', () => {
    let state = assemble(setup(), o1, { id: 'dec:red:a' });
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:a' }, o1);
    expect(state.decisions['dec:red:a']).toMatchObject({ status: 'ACCEPTED', acceptedBy: 'o1' });
  });
  it('офицер не может принять решение вне границ; передаёт командующему с основаниями; командующий принимает', () => {
    let state = assemble(setup(), o1, { id: 'dec:red:w', unitIds: ['r-n1', 'r-n2'] });
    expect(state.decisions['dec:red:w']!.feasibility.map(item => item.code)).toContain('OUT_OF_BOUNDS');
    expect(() => applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:w' }, o1)).toThrow('403: Решение выходит за границы области');
    state = applyDecisionCommand(state, { type: 'propose', decisionId: 'dec:red:w', reasons: ['DEADLINE'] }, o1);
    expect(state.decisions['dec:red:w']).toMatchObject({ status: 'PROPOSED', escalationReasons: expect.arrayContaining(['DEADLINE', 'OUT_OF_BOUNDS']) });
    expect(state.sections.red!.find(item => item.id === north)!.decider).toBe('COMMANDER');
    expect(() => applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:w' }, o1)).toThrow('403');
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:w' }, commander);
    expect(state.decisions['dec:red:w']).toMatchObject({ status: 'ACCEPTED', acceptedBy: 'cmd' });
  });
  it('столкновение с чужой областью и высокие потери — тоже 403 для офицера', () => {
    let state = assemble(setup(), o1, { id: 'dec:red:a' });
    state = { ...state, decisions: { ...state.decisions, 'dec:red:f': draftOf({ id: 'dec:red:f', sectionId: 'sec:red:area:FIRES', actionTypeId: 'artillery-fire-area', unitIds: ['r-n1'], assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' } }) } };
    state = assemble(state, o1, { id: 'dec:red:a' });
    expect(state.decisions['dec:red:a']!.conflictsWith).toEqual(['dec:red:f']);
    expect(() => applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:a' }, o1)).toThrow('403');
  });
  it('второе решение на ту же часть после принятия первого неисполнимо (UNIT_BUSY) даже для командующего', () => {
    let state = assemble(setup(), o1, { id: 'dec:red:a' });
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:a' }, o1);
    state = assemble(state, o1, { id: 'dec:red:b', actionTypeId: 'cover-flank' });
    expect(state.decisions['dec:red:b']!.feasibility.map(item => item.code)).toContain('UNIT_BUSY');
    expect(() => applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:b' }, commander)).toThrow('Решение неисполнимо');
  });
  it('решение другой стороны — не найдено', () => {
    const state = assemble(setup(), o1, { id: 'dec:red:a' });
    expect(() => applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:a' }, { ...commander, sideId: 'blue' })).toThrow('не найдено');
  });
});

describe('отклонение, возврат, границы, закрепление', suite, () => {
  it('командующий возвращает с новыми границами; офицер видит границы и решение снова DRAFT', () => {
    let state = assemble(setup(), o1, { id: 'dec:red:w', unitIds: ['r-n1', 'r-n2'] });
    state = applyDecisionCommand(state, { type: 'propose', decisionId: 'dec:red:w', reasons: ['OUT_OF_BOUNDS'] }, o1);
    const wide = { sideId: 'red', area: 'DIRECTIONS', maxUnitShare: 1, maxResourceShare: 0.3, allowedActionTypeIds: ['defend'], maxHorizonMinutes: 480 } as const;
    state = applyDecisionCommand(state, { type: 'return', decisionId: 'dec:red:w', bounds: wide }, commander);
    expect(state.decisions['dec:red:w']).toMatchObject({ status: 'DRAFT', escalationReasons: [] });
    expect(state.decisions['dec:red:w']!.feasibility).toEqual([]);
    expect(state.areaBounds.red).toContainEqual(wide);
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:w' }, o1);
    expect(state.decisions['dec:red:w']!.status).toBe('ACCEPTED');
  });
  it('границы и закрепление меняет только командующий и только своей стороны', () => {
    const state = setup();
    const bounds = { sideId: 'blue', area: 'FIRES', maxUnitShare: 1, maxResourceShare: 1, allowedActionTypeIds: [], maxHorizonMinutes: 60 } as const;
    expect(() => applyDecisionCommand(state, { type: 'setBounds', bounds }, commander)).toThrow('403');
    const next = applyDecisionCommand(state, { type: 'assignAreas', userId: 'o9', areas: ['LOGISTICS', 'COMMUNICATIONS'] }, commander);
    expect(next.areaAssignments.red).toContainEqual({ userId: 'o9', areas: ['LOGISTICS', 'COMMUNICATIONS'] });
    expect(next.journal.at(-1)!.type).toBe('area.assigned');
  });
  it('офицер отбрасывает свой черновик; командующий отменяет принятое, пока оно обратимо', () => {
    let state = assemble(setup(), o1, { id: 'dec:red:a' });
    state = applyDecisionCommand(state, { type: 'reject', decisionId: 'dec:red:a' }, o1);
    expect(state.decisions['dec:red:a']!.status).toBe('REJECTED');
    state = assemble(state, o1, { id: 'dec:red:b' });
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:b' }, o1);
    expect(applyDecisionCommand(state, { type: 'reject', decisionId: 'dec:red:b' }, commander).decisions['dec:red:b']!.status).toBe('REJECTED');
  });
  it('принятое и необратимо исполняемое решение отменить нельзя', () => {
    const state = { ...setup(), decisions: { 'dec:red:x': draftOf({ id: 'dec:red:x', sectionId: north, actionTypeId: 'cross-river', unitIds: ['r-n1'], status: 'EXECUTING' }) } };
    expect(() => applyDecisionCommand(state, { type: 'reject', decisionId: 'dec:red:x' }, commander)).toThrow('Решение необратимо');
  });
});

describe('разбор тела и повтор по журналу', suite, () => {
  const ok = { type: 'assemble', draft: { sectionId: north, actionTypeId: 'defend', unitIds: ['r-n1'], geometry: { kind: 'AREA', coordinates: [[30, 50], [30.1, 50], [30.1, 50.1]] }, startAt: AT, resourceAmount: null, assembledBy: { userId: 'u', role: 'STAFF_OFFICER', area: 'DIRECTIONS' }, escalationReasons: [] } };
  it('корректное тело проходит', () => expect(parseDecisionCommand(ok).type).toBe('assemble'));
  it('лишнее поле — в том числе «комментарий» и «название» — отклоняется', () => {
    expect(() => parseDecisionCommand({ ...ok, draft: { ...ok.draft, comment: 'прошу' } })).toThrow('Неизвестное поле «comment»');
    expect(() => parseDecisionCommand({ ...ok, title: 'Приказ' })).toThrow('Неизвестное поле «title»');
  });
  it('идентификатор со свободным текстом, чужая дата, плохие координаты и размер горизонта отклоняются', () => {
    expect(() => parseDecisionCommand({ ...ok, draft: { ...ok.draft, sectionId: 'атаковать на рассвете' } })).toThrow();
    expect(() => parseDecisionCommand({ ...ok, draft: { ...ok.draft, startAt: 'завтра' } })).toThrow();
    expect(() => parseDecisionCommand({ ...ok, draft: { ...ok.draft, geometry: { kind: 'POINT', coordinates: [[300, 50]] } } })).toThrow();
    expect(() => parseDecisionCommand({ type: 'setBounds', bounds: { sideId: 'red', area: 'FIRES', maxUnitShare: 2, maxResourceShare: 0.3, allowedActionTypeIds: [], maxHorizonMinutes: 60 } })).toThrow();
  });
  it('повтор по журналу даёт то же состояние', () => {
    const initial = setup();
    let state = assemble(initial, o1, { id: 'dec:red:a' });
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:a' }, o1);
    state = advanceOperation(state, '2030-01-01T07:00:00Z');
    expect(replayOperation(initial, state.journal)).toEqual(state);
  });
});