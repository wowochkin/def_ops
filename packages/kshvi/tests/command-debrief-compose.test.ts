import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { buildAreaLoads, buildCommandDebrief, buildMoraleChain, buildPersonLoads, buildTwoTeams } from '../src/command';
import { completedOperation, deepFreeze } from './helpers/command-debrief-fixture';
import { moraleOperation, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';

const S = Date.parse('2030-01-01T06:00:00Z');
const t = (minutes: number) => new Date(S + minutes * 60_000).toISOString();
const timed = (state: object, end: number, areas: string[]) => ({
  ...state,
  clock: { ...(state as never as { clock: object }).clock, startAt: t(0), endAt: t(end) },
  scenario: { ...(state as never as { scenario: object }).scenario, staffAreas: areas },
}) as never;

describe('цепочка МПС', () => {
  it('заметные перемены с причинами по-русски, отказ, задержанное, неизвестное', () => {
    const base = withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red', name: '1-я бригада' }), testUnit({ id: 'b2', sideId: 'red', morale: null })]), [
      { at: t(10), type: 'morale.changed', sideId: 'red', payload: { unitId: 'b1', from: 70, to: 40, causes: [{ cause: 'LOSSES', delta: -30, ref: null }] } },
      { at: t(11), type: 'morale.changed', sideId: 'red', payload: { unitId: 'b1', from: 40, to: 39, causes: [{ cause: 'FATIGUE', delta: -1, ref: null }] } },
      { at: t(20), type: 'decision.failed', sideId: 'red', payload: { decisionId: 'd1', cause: 'MORALE_REFUSAL', unitIds: ['b1'], text: 'МПС 12 % ниже порога 15 %' } }]);
    const chain = buildMoraleChain({ ...base, decisions: { d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], moraleApplied: { worstBand: 'LOW', delayMinutes: 90 } } as never) } } as never, 'red');
    expect(chain.links).toHaveLength(1);
    expect(chain.links[0]).toMatchObject({ unitName: '1-я бригада', from: 70, to: 40, causes: [{ label: 'Потери', delta: -30 }] });
    expect(chain.refusals).toEqual([{ decisionId: 'd1', at: t(20), unitIds: ['b1'], text: 'МПС 12 % ниже порога 15 %' }]);
    expect(chain.delayedDecisions).toEqual([{ decisionId: 'd1', delayMinutes: 90, worstBand: 'LOW' }]);
    expect(chain.unknownUnitIds).toEqual(['b2']);
    expect(chain.assumptionIds).toContain('MPS-COMMAND-V1');
  });
});

describe('нагрузка областей и людей', () => {
  it('простой — время без открытых секций; область без секций простаивает целиком', () => {
    const state = timed(withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]), [
      { at: t(60), type: 'section.opened', sideId: 'red', payload: { sectionId: 's1' } },
      { at: t(120), type: 'section.closed', sideId: 'red', payload: { sectionId: 's1' } }]), 240, ['FIRES', 'LOGISTICS']);
    const loads = buildAreaLoads({ ...state, sections: { red: [{ id: 's1', sideId: 'red', area: 'FIRES', decisionIds: [], status: 'DEAD' }] } } as never, 'red');
    expect(loads.find(item => item.area === 'FIRES')).toMatchObject({ busyMinutes: 60, idleMinutes: 180, longestIdleMinutes: 120, sectionsOpened: 1,
      idleWindows: [{ from: t(0), to: t(60) }, { from: t(120), to: t(240) }] });
    expect(loads.find(item => item.area === 'LOGISTICS')).toMatchObject({ idleShare: 1, sectionsOpened: 0 });
  });
  it('короткая секция внутри длинной не обрезает занятость до конца боя', () => {
    const state = timed(withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]), [
      { at: t(30), type: 'section.opened', sideId: 'red', payload: { sectionId: 's-short' } },
      { at: t(60), type: 'section.closed', sideId: 'red', payload: { sectionId: 's-short' } },
    ]), 240, ['FIRES']);
    const loads = buildAreaLoads(Object.assign(state, {
      sections: {
        red: [
          { id: 's-all', sideId: 'red', area: 'FIRES', decisionIds: [], status: 'OPEN' },
          { id: 's-short', sideId: 'red', area: 'FIRES', decisionIds: [], status: 'DEAD' },
        ],
      },
    }) as never, 'red');
    expect(loads.find(item => item.area === 'FIRES')).toMatchObject({
      busyMinutes: 240, idleMinutes: 0, idleWindows: [],
    });
  });
  it('люди: собрал, принял, отклонил', () => {
    const state = moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]);
    const decisions = { d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], status: 'DONE', acceptedBy: 'cmd', assembledBy: { userId: 'off', role: 'STAFF_OFFICER', area: 'FIRES' } }),
      d2: testDecision({ id: 'd2', sideId: 'red', unitIds: ['b1'], status: 'REJECTED', assembledBy: { userId: 'off', role: 'STAFF_OFFICER', area: 'FIRES' } }) };
    expect(buildPersonLoads({ ...state, decisions } as never, 'red').find(person => person.userId === 'off'))
      .toMatchObject({ role: 'STAFF_OFFICER', areas: ['FIRES'], assembled: 2, accepted: 0, rejected: 1 });
  });
});

it('в исходниках разбора нет случайности, часов, сети и языковой модели', () => {
  const dir = new URL('../src/command/debrief/', import.meta.url);
  for (const file of readdirSync(dir).filter(name => name.endsWith('.ts')))
    expect(readFileSync(new URL(file, dir), 'utf8'), file).not.toMatch(/Math\.random|Date\.now|new Date\(\)|createRng|fetch\(|lm-studio|Anthropic|openai/i);
});

describe('сборка', () => {
  it.skip('детерминизм: те же байты, вход не меняется, журнал и ГСЧ не тронуты, случайность и часы не вызываются', () => {
    const { initial, final } = completedOperation();
    const random = vi.spyOn(Math, 'random');
    const now = vi.spyOn(Date, 'now');
    const frozenFinal = deepFreeze(structuredClone(final));
    const frozenInitial = deepFreeze(structuredClone(initial));
    const first = JSON.stringify(buildCommandDebrief(frozenFinal, frozenInitial));
    expect(JSON.stringify(buildCommandDebrief(frozenFinal, frozenInitial))).toBe(first);
    expect(JSON.stringify(buildCommandDebrief(structuredClone(final), structuredClone(initial)))).toBe(first);
    expect(frozenFinal.rng).toEqual(final.rng);
    expect(frozenFinal.journal).toHaveLength(final.journal.length);
    expect(random).not.toHaveBeenCalled();
    expect(now).not.toHaveBeenCalled();
    random.mockRestore(); now.mockRestore();
  });
  it.skip('нет оценки, очков и победителя', () => {
    const { initial, final } = completedOperation();
    expect(JSON.stringify(buildCommandDebrief(final, initial))).not.toMatch(/"(score|winner|rating|grade|points|verdict)"/i);
  });
  it.skip('пустая операция: без решений, плана и исходного состояния — пустые разделы, не падение', () => {
    const { final } = completedOperation();
    const bare = { ...final, journal: final.journal.filter(fact => !fact.type.startsWith('decision.')), decisions: {}, sections: {},
      scenario: { ...final.scenario, plannedIndicators: [] } };
    const debrief = buildCommandDebrief(bare);
    for (const side of debrief.sides) {
      expect(side.decisions).toEqual([]);
      expect(side.planFact.rows).toEqual([]);
      expect(side.turningPoints).toEqual([]);
    }
    expect(debrief.limitations.length).toBeGreaterThan(0);
  });
  it.skip('против компьютера — одна команда и агенты; двух команд рядом нет', () => {
    const { initial, final } = completedOperation();
    const debrief = buildCommandDebrief(final, initial);
    expect(debrief.sides.map(side => side.controlledBy).sort()).toEqual(['AGENTS', 'TEAM']);
    expect(debrief.twoTeams).toBeNull();
  });
  it.skip('две команды: обе стороны рядом, строки знаний только о чужих силах', () => {
    const duel = completedOperation('TEAM_VS_TEAM');
    const debrief = buildCommandDebrief(duel.final, duel.initial);
    expect(debrief.sides.map(side => side.controlledBy)).toEqual(['TEAM', 'TEAM']);
    for (const side of debrief.sides) for (const frame of side.revealed.truthVsKnowledge) for (const row of frame.rows)
      expect(duel.final.units[row.unitId]!.sideId).not.toBe(side.sideId);
    const [a, b] = debrief.sides;
    expect(a!.revealed.opposingDecisions.map(item => item.decisionId)).toEqual(
      b!.decisions.map(item => item.decisionId).filter(id => duel.final.decisions[id]!.status !== 'DRAFT').sort());
    expect(debrief.twoTeams!.knowledgeGap.filter(row => row.sideId === a!.sideId)).toHaveLength(a!.revealed.truthVsKnowledge.length);
    expect(buildTwoTeams(debrief.sides, 'TEAM_VS_COMPUTER')).toBeNull();
  });
});