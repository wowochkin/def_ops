import { describe, expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { COMMAND_FLOW, FLOW_NORM_ROWS, appendFact, ensureFlow, isMajorEvent, makeOperationEvent, markerLine } from '../src/command';
import { AT, flowOperation } from './helpers/command-flow-fixture';

describe('коэффициенты потока', () => {
  it('каждая секция — строка norms.json с теми же числами', () => {
    const rows = (norms.modernEnvironment as Array<Record<string, unknown>>).filter(row => String(row.id).startsWith('kshvi-flow-'));
    expect(rows.map(row => row.id).sort()).toEqual(Object.keys(FLOW_NORM_ROWS).sort());
    for (const row of rows) {
      expect(row.kind).toBe('assumption');
      expect(String(row.title)).toContain('учебное допущение');
      expect(row.parameters).toEqual(COMMAND_FLOW[FLOW_NORM_ROWS[String(row.id)]!]);
    }
  });
});

describe('состояние потока', () => {
  it('создание операции заводит поток: профиль MEDIUM, рубежи задач, курсор в нуле', () => {
    const state = flowOperation();
    expect(state.flow!.autonomy.level).toBe('MEDIUM');
    expect(state.flow!.schedulerCursorSecond).toBe(0);
    expect(state.flow!.objectiveLines['obj-red']).toEqual([[29.9, 50.5], [30.1, 50.5]]);
    expect(state.flow!.scheduler.environmentCoverageAreaIds).toEqual(state.scenario.staffAreas);
    expect(state.flow!.lastCheckpointAt).toBe(state.clock.startAt);
  });
  it('состояние, сохранённое до части, продолжает ход: поток заводится из текущего времени', () => {
    const { flow: _flow, ...legacy } = flowOperation();
    const fixed = ensureFlow(legacy as never);
    expect(fixed.flow!.autonomy.level).toBe('MEDIUM');
    expect(fixed.flow!.lastCheckpointAt).toBe(fixed.clock.now);
    expect(fixed.flow!.objectiveLines).toEqual({});
    expect(ensureFlow(fixed)).toBe(fixed);
  });
  it('рубеж из знака: линия, кольцо, точка; нет знака или геометрии — null', () => {
    const markers = [
      { id: 'l', geometry: { type: 'LineString', coordinates: [[1, 2], [3, 4]] } },
      { id: 'p', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
      { id: 'd', geometry: { type: 'Point', coordinates: [5, 6] } }, { id: 'n' },
    ];
    expect(markerLine(markers, 'l')).toEqual([[1, 2], [3, 4]]);
    expect(markerLine(markers, 'p')).toEqual([[0, 0], [1, 0], [1, 1], [0, 0]]);
    expect(markerLine(markers, 'd')).toEqual([[5, 6]]);
    expect([markerLine(markers, 'n'), markerLine(markers, 'нет'), markerLine(markers, null)]).toEqual([null, null, null]);
  });
  it('событие по умолчанию: тик шага, без изменений; крупными считаются виды сценария', () => {
    const state = flowOperation();
    const event = makeOperationEvent(state, { id: 'e1', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], areaId: 'DIRECTIONS' });
    expect(event).toMatchObject({ tick: state.clock.tick, changes: [], mark: null, affectedUnitIds: [], severity: 'ROUTINE', templateId: null });
    expect([isMajorEvent(event), isMajorEvent({ kind: 'cmd-red-dir-ambush' })]).toEqual([true, false]);
  });
  it('факт получает следующий seq', () => {
    const state = appendFact(appendFact(flowOperation(), { at: AT, type: 'tick', sideId: null, payload: {} }), { at: AT, type: 'tick', sideId: null, payload: {} });
    expect(state.journal.slice(-2).map(fact => fact.seq)).toEqual([state.journal.at(-2)!.seq, state.journal.at(-2)!.seq + 1]);
  });
});