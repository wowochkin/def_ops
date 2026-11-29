import { describe, expect, it } from 'vitest';
import { createAutonomyProfile } from '../../kshvi-events/src';
import { advanceOperation, commandModeProfile, escalationIntensityAt, reactionFactor, STAFF_AREAS } from '../src/command';
import { AT, flatEscalation, flowOperation, flowUnit } from './helpers/command-flow-fixture';

const t = (hours: number) => new Date(Date.parse(AT) + hours * 3_600_000).toISOString();
const events = (state: ReturnType<typeof flowOperation>) => state.events.map(item => item.id);

describe('кривая наращивания и профиль', () => {
  const curve = [{ at: AT, intensity: 0.3 }, { at: t(10), intensity: 0.9 }];
  it('линейная интерполяция, края и пустая кривая', () => {
    expect(escalationIntensityAt(curve, t(5))).toBeCloseTo(0.6, 9);
    expect([escalationIntensityAt(curve, t(-1)), escalationIntensityAt(curve, t(20)), escalationIntensityAt([], t(1))]).toEqual([0.3, 0.9, 0]);
  });
  it('шлюз вычищен: ручное утверждение 0, интервал 5 минут; уровень OFF даёт ноль попыток', () => {
    const base = createAutonomyProfile({ profileId: 'p', level: 'CUSTOM', settings: { attemptsPerOperationalHour: 8, intervalMinutes: 60, maxEventsPerInterval: 2, maxEventsPerStage: 5,
      maxSeverityCost: 2, severityBudgetPerStage: 10, maxCascadeDepth: 1, maxCascadeEvents: 1, manualApprovalShare: 1 } });
    const profile = commandModeProfile(base, { intensity: 0.5, sideFactors: { red: 1.2 } });
    expect(profile.settings).toMatchObject({ manualApprovalShare: 0, intervalMinutes: 5, attemptsPerOperationalHour: 1, maxEventsPerInterval: 40, maxSeverityCost: 3 });
    expect(profile.intensity.sides.red).toBeCloseTo(1.2, 9);
    expect(commandModeProfile(createAutonomyProfile({ profileId: 'o', level: 'OFF' }), { intensity: 1, sideFactors: {} }).settings.attemptsPerOperationalHour).toBe(0);
  });
  it('реакция на действия стороны: 4 решения за час — 1,2, потолок 1,3, чужие и старые не считаются', () => {
    const facts = (n: number, side: string, at: string) => Array.from({ length: n }, () => ({ at, type: 'decision.executed' as const, sideId: side, payload: {} }));
    const base = flowOperation();
    const withFacts = (list: ReturnType<typeof facts>) => list.reduce((s, f) => ({ ...s, journal: [...s.journal, { ...f, seq: s.journal.length + 1 }] }), base);
    const at = t(2);
    expect(reactionFactor(base, 'red', at)).toBe(1);
    expect(reactionFactor(withFacts(facts(4, 'red', t(1.5))), 'red', at)).toBeCloseTo(1.2, 9);
    expect(reactionFactor(withFacts(facts(10, 'red', t(1.5))), 'red', at)).toBe(1.3);
    expect(reactionFactor(withFacts([...facts(4, 'blue', t(1.5)), ...facts(4, 'red', t(0.5))]), 'red', at)).toBe(1);
  });
});

describe('система scheduler', () => {
  const busy = () => flowOperation({ scenario: { escalation: flatEscalation(1) } });
  it('события идут: каждая область каждой стороны получает события за сутки', () => {
    const state = advanceOperation(busy(), t(24));
    for (const side of ['red', 'blue']) for (const area of STAFF_AREAS) {
      expect(state.events.filter(item => item.sideIds[0] === side && item.areaId === area).length).toBeGreaterThan(0);
    }
  });
  it('шлюзы не стопорят: профиль подготовки с ручным утверждением 100 % всё равно даёт применённые события', () => {
    const autonomy = createAutonomyProfile({ profileId: 'gate', level: 'CUSTOM', settings: { attemptsPerOperationalHour: 8, intervalMinutes: 15, maxEventsPerInterval: 6,
      maxEventsPerStage: 120, maxSeverityCost: 3, severityBudgetPerStage: 240, maxCascadeDepth: 2, maxCascadeEvents: 4, manualApprovalShare: 1 } });
    const state = advanceOperation(flowOperation({ autonomy, scenario: { escalation: flatEscalation(1) } }), t(12));
    expect(state.events.length).toBeGreaterThan(20);
    expect(state.journal.some(fact => /approval/i.test(JSON.stringify(fact)))).toBe(false);
  });
  it('размер шага часов не влияет: 24 секунды и 5 минут дают одни и те же события', () => {
    const fine = advanceOperation(busy(), t(2), 0.4);
    const coarse = advanceOperation(busy(), t(2), 5);
    expect(events(fine)).toEqual(events(coarse));
    expect(fine.flow!.schedulerCursorSecond).toBe(coarse.flow!.schedulerCursorSecond);
    expect(fine.flow!.schedulerCursorSecond).toBe(7200);
  });
  it('повтор с тем же зерном даёт те же события, другое зерно — другие', () => {
    expect(events(advanceOperation(busy(), t(6)))).toEqual(events(advanceOperation(busy(), t(6))));
    expect(events(advanceOperation(flowOperation({ seed: 'other', scenario: { escalation: flatEscalation(1) } }), t(6)))).not.toEqual(events(advanceOperation(busy(), t(6))));
  });
  it('одно событие — один факт, в тот же шаг: мир, список событий и журнал согласованы', () => {
    const state = advanceOperation(busy(), t(6));
    const facts = state.journal.filter(fact => fact.type === 'event');
    expect(facts.map(fact => fact.payload.eventId)).toEqual(state.events.map(item => item.id));
    const hit = state.events.find(item => item.changes.length > 0)!;
    expect(facts.find(fact => fact.payload.eventId === hit.id)!.payload).toMatchObject({ areaId: hit.areaId, mark: hit.mark, changes: hit.changes });
    expect(hit.tick).toBeGreaterThan(0);
    expect(Date.parse(hit.at)).toBeLessThanOrEqual(Date.parse(state.clock.now));
  });
  it('на каждый закрытый интервал записана выдача планировщика', () => {
    const state = advanceOperation(busy(), t(1));
    expect(state.journal.filter(fact => fact.type === 'random' && fact.payload.purpose === 'scheduler.interval')).toHaveLength(12);
  });
  it('запас null остаётся null после суток событий', () => {
    const state = advanceOperation(flowOperation({ scenario: { escalation: flatEscalation(1) }, units: [flowUnit({ id: 'f1', sideId: 'red', service: 'ARTILLERY', stocks: { fuelKm: null, ammoSalvos: null } })] }), t(24));
    expect(state.units.f1!.stocks).toEqual({ fuelKm: null, ammoSalvos: null });
  });
});