import { describe, expect, it } from 'vitest';
import { FirstFrameError, HIDDEN_FROM_OTHER_SIDE, createOperation, initialContacts, ownScenarioView, buildFirstFrame } from '../src/command';
import { AT, fixtureDraft, fixtureForce, fixtureMarker } from './helpers/command-operation-fixture';

const input = (draft = fixtureDraft()) => ({ sessionId: 's1', mode: 'TEAM_VS_COMPUTER' as const, draft, seed: 'seed-1' });

describe('создание операции', () => {
  it('часы, ГСЧ, пустой журнал и ключи сторон', () => {
    const state = createOperation(input());
    expect(state).toMatchObject({ schemaVersion: 1, sessionId: 's1', mode: 'TEAM_VS_COMPUTER', status: 'RUNNING', journal: [], events: [], decisions: {}, rng: { seed: 'seed-1', counter: 0 } });
    expect(state.clock).toMatchObject({ startAt: new Date(AT).toISOString(), now: new Date(AT).toISOString(), tick: 0, checkpointIndex: 0, tempo: 24 });
    expect(state.clock.nextCheckpointAt).toBe(new Date(Date.parse(AT) + 300 * 60_000).toISOString());
    expect(Object.keys(state.knowledge).sort()).toEqual(['blue', 'red']);
    expect(state.weather).toBeNull();
  });
  it('без раздела «Проведение» и с режимом вне сценария — русские причины', () => {
    const draft = fixtureDraft({ mutate: d => ({ ...d, command: null }) });
    expect(() => createOperation(input(draft))).toThrow('В подготовке нет раздела «Проведение»');
    const only = fixtureDraft({ mutate: d => ({ ...d, command: { ...d.command!, modes: ['TEAM_VS_COMPUTER'] } }) });
    expect(() => createOperation({ ...input(only), mode: 'TEAM_VS_TEAM' })).toThrow('Сценарий не поддерживает режим «Команда против команды»');
  });
  it('силы без позиции дают FirstFrameError со всеми причинами', () => {
    const draft = fixtureDraft({ forces: [fixtureForce({ id: 'f', sideId: 'red', level: 'BRIGADE', quantity: null, position: null, name: 'Сила' })] });
    try { createOperation(input(draft)); expect.unreachable(); }
    catch (error) {
      expect(error).toBeInstanceOf(FirstFrameError);
      expect((error as FirstFrameError).issues).toEqual(['У силы «Сила» нет известной позиции на исходной карте', 'У силы «Сила» не задана численность']);
    }
  });
  it('начальные сведения — только отметки, открытые стороне, по наблюдаемой позиции', () => {
    const markers = [
      fixtureMarker({ id: 'm1', forceId: 'b-div-1', sideId: 'blue', position: [30.31, 50.01], visibleTo: ['red'], state: 'OBSERVED', confidence: 0.7 }),
      fixtureMarker({ id: 'm2', forceId: 'b-brig-1', sideId: 'blue', position: [30.28, 50] }),
      fixtureMarker({ id: 'm3', forceId: 'b-bat-1', sideId: 'blue', position: [30.29, 50], visibleTo: ['red'], state: 'ASSUMED', confidence: null }),
      fixtureMarker({ id: 'm4', forceId: 'r-div-1', sideId: 'red', position: [30, 50], visibleTo: ['red'] }),
    ];
    const draft = fixtureDraft({ markers });
    const { units } = buildFirstFrame(draft);
    const contacts = initialContacts(draft, units, 'red');
    expect(contacts.map(c => c.id).sort()).toEqual(['red:b-brig-1', 'red:b-div-1']);
    expect(contacts.find(c => c.unitId === 'b-div-1')).toEqual({ id: 'red:b-div-1', observerSideId: 'red', unitId: 'b-div-1', position: [30.31, 50.01], observedAt: draft.initialMap!.markers[0]!.validFrom, confidence: 0.7, source: 'RECON', isFalse: false });
    expect(contacts.find(c => c.unitId === 'b-brig-1')!.confidence).toBe(0.4);
    expect(initialContacts(draft, units, 'blue')).toEqual([]);
    expect(createOperation(input(draft)).knowledge.red).toHaveLength(2);
  });
  it('сторона видит из сценария только своё; перечень скрытого задан', () => {
    const { scenario } = createOperation(input());
    const view = ownScenarioView(scenario, 'red');
    expect(view.directions.every(d => d.sideId === 'red')).toBe(true);
    expect(view.objectives.map(o => o.sideId)).toEqual(['red']);
    expect(view.plannedIndicators.every(p => p.sideId === 'red')).toBe(true);
    expect(JSON.stringify(view)).not.toContain('СЕКРЕТ');
    expect(HIDDEN_FROM_OTHER_SIDE).toEqual(expect.arrayContaining(['units', 'scenario.majorEvents', 'journal.agent.intent', 'contacts.isFalse']));
  });
});