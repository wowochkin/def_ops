import { describe, expect, it } from 'vitest';
import { STAFF_AREAS } from '@def-ops/kshvi/command';
import { AREA_KEYS, COMMANDER_KEY } from '../src/modern/kshvi/command/screens/decisions/model/labels';
import {
  areaSummary,
  formatCountdown,
  formatSituationFact,
  sectionCountdown,
  sortSections,
} from '../src/modern/kshvi/command/screens/decisions/model/section-model';
import { fixtureClock, fixtureDecision, fixtureSection } from '../src/modern/kshvi/command/screens/decisions/fixtures';

describe('модель секций', () => {
  it('секции по срочности: открытая с большей urgency выше; решённая ниже; погасшая последняя', () => {
    const clock = fixtureClock('2030-01-01T06:00:00Z');
    const openHigh = fixtureSection({ id: 'open-high', status: 'OPEN', urgency: 0.9 });
    const openLow = fixtureSection({ id: 'open-low', status: 'OPEN', urgency: 0.3 });
    const decided = fixtureSection({ id: 'decided', status: 'DECIDED', urgency: 1 });
    const dead = fixtureSection({ id: 'dead', status: 'DEAD', urgency: 1 });
    const sorted = sortSections([dead, decided, openLow, openHigh], clock).map(s => s.id);
    expect(sorted).toEqual(['open-high', 'open-low', 'decided', 'dead']);
  });

  it('срок короче контрольной точки — URGENT и beforeCheckpoint', () => {
    const clock = fixtureClock('2030-01-01T06:00:00Z');
    const section = fixtureSection({ id: 'urgent', deadlineAt: '2030-01-01T06:20:00Z' });
    const countdown = sectionCountdown(section, clock);
    expect(countdown.level).toBe('URGENT');
    expect(countdown.beforeCheckpoint).toBe(true);
    expect(countdown.deadlineMs).toBe(20 * 60_000);
  });

  it('срок через 40 мин при точке через 10 мин: NORMAL; без срока: NONE; прошедший: EXPIRED', () => {
    const clock: ReturnType<typeof fixtureClock> = {
      ...fixtureClock('2030-01-01T06:00:00Z'),
      nextCheckpointAt: '2030-01-01T06:10:00Z',
    };
    const normal = sectionCountdown(fixtureSection({ id: 'normal', deadlineAt: '2030-01-01T06:40:00Z' }), clock);
    expect(normal.level).toBe('NORMAL');
    expect(normal.beforeCheckpoint).toBe(false);

    const none = sectionCountdown(fixtureSection({ id: 'none', deadlineAt: null }), clock);
    expect(none.level).toBe('NONE');

    const expired = sectionCountdown(fixtureSection({ id: 'expired', deadlineAt: '2030-01-01T05:00:00Z' }), clock);
    expect(expired.level).toBe('EXPIRED');
  });

  it.each([
    [null, 'срока нет'],
    [0, 'истёк'],
    [30_000, 'менее минуты'],
    [12 * 60_000, 'через 12 мин'],
    [65 * 60_000, 'через 1 ч 05 мин'],
  ] as const)('formatCountdown(%s) = %s', (ms, text) => {
    expect(formatCountdown(ms)).toBe(text);
  });

  it('обстановка: единица и неизвестное', () => {
    expect(formatSituationFact({ label: 'Запас хода', value: 120, unit: 'км' })).toBe('Запас хода: 120 км');
    expect(formatSituationFact({ label: 'Запас хода', value: null, unit: 'км' })).toBe('Запас хода: неизвестно');
  });

  it('сводка области: открытые, ближайший срок, черновик, ждущие командующего', () => {
    const clock = fixtureClock('2030-01-01T06:00:00Z');
    const s1 = fixtureSection({ id: 's1', area: 'FIRES', status: 'OPEN', deadlineAt: '2030-01-01T06:30:00Z' });
    const s2 = fixtureSection({ id: 's2', area: 'FIRES', status: 'OPEN', deadlineAt: '2030-01-01T07:00:00Z' });
    const s3 = fixtureSection({ id: 's3', area: 'FIRES', status: 'DECIDED' });
    const sOther = fixtureSection({ id: 's4', area: 'LOGISTICS', status: 'OPEN' });
    const dDraft = fixtureDecision({ id: 'd1', sectionId: 's1', status: 'DRAFT' });
    const dProposed = fixtureDecision({ id: 'd2', sectionId: 's2', status: 'PROPOSED' });
    expect(areaSummary('FIRES', [s1, s2, s3, sOther], [dDraft, dProposed], clock)).toEqual({
      area: 'FIRES',
      open: 2,
      nextDeadlineMs: 30 * 60_000,
      hasDraft: true,
      waitingForCommander: 1,
    });
  });

  it('AREA_KEYS: Alt+1 — первая область STAFF_AREAS, Alt+8 — последняя', () => {
    expect(AREA_KEYS[STAFF_AREAS[0]!]).toBe('Alt+1');
    expect(AREA_KEYS[STAFF_AREAS[STAFF_AREAS.length - 1]!]).toBe('Alt+8');
    expect(COMMANDER_KEY).toBe('Alt+0');
  });
});