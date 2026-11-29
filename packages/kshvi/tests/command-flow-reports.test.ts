import { describe, expect, it } from 'vitest';
import { REPORTS_SYSTEM, STAFF_AREAS, advanceOperation, applyOperationEvent, makeOperationEvent, projectSide } from '../src/command';
import { AT, flatEscalation, flowOperation, flowUnit, runStep } from './helpers/command-flow-fixture';

void REPORTS_SYSTEM;

const t = (hours: number) => new Date(Date.parse(AT) + hours * 3_600_000).toISOString();
const created = (state: ReturnType<typeof flowOperation>) => state.journal.filter(fact => fact.type === 'report').map(fact => fact.payload.report as { id: string; sideId: string; area: string; at: string; receivedAt: string; isFalse: boolean; contradictsReportId: string | null; facts: { value: unknown }[]; kind: string });

describe('донесения о событиях', () => {
  const inject = (comms: 'CONNECTED' | 'LOST') => {
    const base = flowOperation({ units: [flowUnit({ id: 'a1', sideId: 'red', comms })] });
    const stepped = { ...base, clock: { ...base.clock, tick: 1, now: '2030-01-01T06:05:00.000Z' } };
    const event = makeOperationEvent(stepped, { id: 'e1', kind: 'command-red-dir-ambush', at: '2030-01-01T06:03:00.000Z', sideIds: ['red'], areaId: 'DIRECTIONS', severity: 'IMPORTANT', affectedUnitIds: ['a1'] });
    return runStep(applyOperationEvent(stepped, event), 'reports', 0);
  };
  it('донесение о событии идёт стороне и приходит с лагом связи: исправная — 1–3 минуты, потерянная — 45–135', () => {
    for (const [comms, min, max] of [['CONNECTED', 1, 3], ['LOST', 45, 135]] as const) {
      const report = created(inject(comms).state).find(item => item.kind !== 'Доклад о состоянии области')!;
      const lag = (Date.parse(report.receivedAt) - Date.parse(report.at)) / 60_000;
      expect(lag).toBeGreaterThanOrEqual(min);
      expect(lag).toBeLessThanOrEqual(max);
      expect(report.sideId).toBe('red');
    }
  });
  it('до receivedAt донесения нет у штаба, после — есть; снимок устарел: значения из момента события', () => {
    const { state } = inject('LOST');
    const report = created(state).find(item => item.kind !== 'Доклад о состоянии области')!;
    expect(state.reports.red?.some(item => item.id === report.id) ?? false).toBe(false);
    const changed = { ...state, units: { ...state.units, a1: { ...state.units.a1!, personnel: { ...state.units.a1!.personnel, strength: 100 } } } };
    const later = advanceOperation({ ...changed, clock: { ...changed.clock, now: t(3) } }, t(4));
    const delivered = later.reports.red!.find(item => item.id === report.id)!;
    expect(delivered.facts.find(fact => fact.label === 'Личный состав в строю')!.value).toBe(3000);
  });
});

describe('противоречия', () => {
  it('принудительное противоречие: пара с общей единицей, ровно одно ложное, значения различаются', () => {
    const base = flowOperation({ units: [flowUnit({ id: 'a1', sideId: 'red' })] });
    const stepped = { ...base, clock: { ...base.clock, tick: 1, now: '2030-01-01T06:05:00.000Z' } };
    const event = makeOperationEvent(stepped, { id: 'e2', kind: 'command-red-int-false-position', at: stepped.clock.now, sideIds: ['red'], areaId: 'DIRECTIONS', affectedUnitIds: ['a1'], payload: { forceContradiction: true } });
    const reports = created(runStep(applyOperationEvent(stepped, event), 'reports', 0).state);
    const twin = reports.find(item => item.contradictsReportId)!;
    const first = reports.find(item => item.id === twin.contradictsReportId)!;
    expect([first.isFalse, twin.isFalse].filter(Boolean)).toHaveLength(1);
    expect(twin.facts[0]!.value).not.toBe(first.facts[0]!.value);
    expect(Date.parse(twin.receivedAt)).toBeGreaterThan(Date.parse(first.receivedAt));
  });
  it('в фоне противоречий немного, но они есть', () => {
    const all = created(advanceOperation(flowOperation({ scenario: { escalation: flatEscalation(1) } }), t(6)));
    const share = all.filter(item => item.contradictsReportId).length / all.length;
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(0.4);
  });
});

describe('поток по областям', () => {
  it('ни одна область не простаивает: в каждом получасе шести часов у каждой стороны и области есть донесение', () => {
    const all = created(advanceOperation(flowOperation({ scenario: { escalation: flatEscalation(0) } }), t(6)));
    for (const side of ['red', 'blue']) for (const area of STAFF_AREAS) {
      for (let window = 0; window < 12; window += 1) {
        const from = Date.parse(t(window / 2)); const to = Date.parse(t((window + 1) / 2));
        expect(all.some(item => item.sideId === side && item.area === area && Date.parse(item.at) >= from && Date.parse(item.at) < to)).toBe(true);
      }
    }
  });
  it('неизвестное остаётся неизвестным: запас null и область без единиц дают value null', () => {
    const state = advanceOperation(flowOperation({ units: [flowUnit({ id: 'f1', sideId: 'red', service: 'ARTILLERY', stocks: { fuelKm: null, ammoSalvos: null } })] }), t(2));
    const fires = created(state).filter(item => item.sideId === 'red' && item.area === 'FIRES');
    const logistics = created(state).filter(item => item.sideId === 'red' && item.area === 'LOGISTICS');
    expect(fires.length).toBeGreaterThan(0);
    expect(fires.every(item => item.facts[0]!.value === null)).toBe(true);
    expect(logistics.every(item => item.facts[0]!.value === null)).toBe(true);
  });
  it('проекция стороны: только свои донесения, без isFalse и без ещё не дошедших', () => {
    const state = advanceOperation(flowOperation({ scenario: { escalation: flatEscalation(1) } }), t(3));
    const red = projectSide(state, 'red');
    expect(red.reports.every(item => item.sideId === 'red' && Date.parse(item.receivedAt) <= Date.parse(state.clock.now))).toBe(true);
    expect(JSON.stringify(red.reports)).not.toContain('isFalse');
  });
});