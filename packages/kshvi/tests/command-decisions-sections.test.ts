import { describe, expect, it } from 'vitest';
import { eventSectionHint, reconcileSections, reconcileSectionsInner, sectionUrgency } from '../src/command';
import { AT, decisionOperation, dUnit, draftOf, stepMinutes } from './helpers/command-decisions-fixture';

describe('секции', () => {
  it('первая секунда: секция на каждое направление стороны и на каждую область, кроме направлений', { timeout: 35_000 }, () => {
    const red = decisionOperation().sections.red!;
    expect(red.filter(item => item.area === 'DIRECTIONS').map(item => item.directionId).sort()).toEqual(['dir-n', 'dir-s']);
    expect(red.filter(item => item.kind === 'STANDING' && item.area !== 'DIRECTIONS')).toHaveLength(7);
    expect(decisionOperation().sections.blue!.filter(item => item.area === 'DIRECTIONS')).toHaveLength(1);
  });
  it('секция направления несёт действующее решение и обстановку с единицами', () => {
    const state = decisionOperation();
    const north = state.sections.red!.find(item => item.id === 'sec:red:dir:dir-n')!;
    expect(north.activeDecisionId).toBe('dec:red:standing:dir-n');
    expect(state.decisions['dec:red:standing:dir-n']).toMatchObject({ status: 'EXECUTING', unitIds: ['r-n1', 'r-n2'] });
    expect(north.situation).toContainEqual({ label: 'Частей на направлении', value: 2, unit: 'ед.' });
    expect(north.situation).toContainEqual({ label: 'Укомплектованность', value: 100, unit: '%' });
  });
  it('неизвестное остаётся неизвестным: нет сведений о ГСМ — запас хода null', () => {
    const state = decisionOperation([dUnit({ id: 'l', sideId: 'red', service: 'LOGISTICS', stocks: { fuelKm: null, ammoSalvos: null } })]);
    expect(state.sections.red!.find(item => item.area === 'LOGISTICS')!.situation).toContainEqual({ label: 'Запас хода', value: null, unit: 'км' });
  });
  it('событие открывает секцию со сроками; повторный проход её не дублирует', { timeout: 35_000 }, () => {
    const event = { id: 'ev1', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { affectedUnitIds: ['r-n1'] } } as const;
    const state = reconcileSections({ ...decisionOperation(), events: [event as never] });
    const section = state.sections.red!.find(item => item.id === 'sec:red:event:ev1')!;
    expect(section).toMatchObject({ kind: 'EVENT', area: 'ENGINEERING_AND_PROTECTION', deadlineAt: '2030-01-01T08:00:00.000Z', irreversibleAt: '2030-01-01T07:00:00.000Z', status: 'OPEN' });
    expect(reconcileSections(state).sections.red!.filter(item => item.id === section.id)).toHaveLength(1);
    expect(eventSectionHint({ ...event, kind: 'нет-в-таблице' } as never)).toBeNull();
  });
  it('срок короче контрольной точки: после deadlineAt секция события закрыта, черновик отклонён, действующее решение живёт', { timeout: 35_000 }, () => {
    const event = { id: 'ev1', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { affectedUnitIds: ['r-n1'] } } as const;
    let state = reconcileSections({ ...decisionOperation(), events: [event as never] });
    state = { ...state, decisions: { ...state.decisions, dr: draftOf({ id: 'dr', sectionId: 'sec:red:event:ev1', actionTypeId: 'disaster-response', unitIds: ['r-sig'] }) } };
    state = stepMinutes(state, 130);
    expect(state.sections.red!.find(item => item.id === 'sec:red:event:ev1')).toMatchObject({ status: 'DECIDED', closedReason: 'LAPSED' });
    expect(state.decisions.dr!.status).toBe('REJECTED');
    expect(state.journal).toContainEqual(expect.objectContaining({ type: 'decision.rejected', payload: expect.objectContaining({ decisionId: 'dr', reason: 'LAPSED' }) }));
    expect(state.sections.red!.find(item => item.id === 'sec:red:dir:dir-n')!.activeDecisionId).toBe('dec:red:standing:dir-n');
  });
  it('DEAD в одном вызове с emit: section.closed ровно один раз', { timeout: 35_000 }, () => {
    const event = { id: 'ev3', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { nodeId: 'bridge-2', destroyedNodeIds: ['bridge-2'] } } as const;
    const closed: string[] = [];
    reconcileSectionsInner(
      { ...decisionOperation(), events: [event as never] },
      fact => { if (fact.type === 'section.closed' && fact.payload.sectionId === 'sec:red:event:ev3') closed.push(fact.payload.reason as string); },
    );
    expect(closed).toEqual(['DEAD']);
  });
  it('узел уничтожен — секция DEAD один раз, факт section.closed', { timeout: 35_000 }, () => {
    const event = { id: 'ev2', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { nodeId: 'bridge-1', destroyedNodeIds: ['bridge-1'] } } as const;
    const state = stepMinutes(reconcileSections({ ...decisionOperation(), events: [event as never] }), 10);
    expect(state.sections.red!.find(item => item.id === 'sec:red:event:ev2')).toMatchObject({ status: 'DEAD', closedReason: 'DEAD' });
    expect(state.journal.filter(fact => fact.type === 'section.closed' && fact.payload.sectionId === 'sec:red:event:ev2')).toHaveLength(1);
  });
  it('стоячие секции не гаснут по сроку и сдвигают срок за контрольной точкой; порядок — по срочности', { timeout: 60_000 }, () => {
    const state = stepMinutes(decisionOperation(), 320);
    const dir = state.sections.red!.find(item => item.id === 'sec:red:dir:dir-n')!;
    expect(dir.status).toBe('OPEN');
    expect(Date.parse(dir.deadlineAt!)).toBeGreaterThan(Date.parse(state.clock.now));
    const urgencies = state.sections.red!.map(item => item.urgency);
    expect(urgencies).toEqual([...urgencies].sort((a, b) => b - a));
  });
  it('срочность: час до срока из шести — 0,83; срок прошёл — 1; срока нет — 0', () => {
    const section = { deadlineAt: '2030-01-01T07:00:00Z', status: 'OPEN' } as never;
    expect(sectionUrgency(section, AT)).toBeCloseTo(0.8333, 3);
    expect(sectionUrgency(section, '2030-01-01T07:30:00Z')).toBe(1);
    expect(sectionUrgency({ deadlineAt: null, status: 'OPEN' } as never, AT)).toBe(0);
  });
});