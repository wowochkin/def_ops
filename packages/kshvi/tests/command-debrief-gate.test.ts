import { describe, expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { DEBRIEF_RULES, DebriefNotCompletedError, buildCommandDebrief, isPlanBroken } from '../src/command';
import { completedOperation } from './helpers/command-debrief-fixture';

describe('фикстура завершённого боя', () => {
  it('бой завершён, журнал содержит все виды фактов разбора, повтор даёт то же состояние', { timeout: 600_000 }, () => {
    const { final } = completedOperation();
    expect(final.status).toBe('COMPLETED');
    const types = new Set(final.journal.map(fact => fact.type));
    for (const type of ['checkpoint', 'event', 'report', 'decision.assembled', 'decision.accepted', 'decision.delivered',
      'decision.executed', 'morale.changed', 'agent.intent']) expect(types).toContain(type);
    expect(Object.values(final.knowledge).flat().some(contact => contact.isFalse)).toBe(true);
    expect(JSON.stringify(completedOperation().final)).toBe(JSON.stringify(final));
  });
});

describe('отказ до завершения', () => {
  it('запущенная операция: ошибка с русским текстом, ничего не построено', { timeout: 600_000 }, () => {
    const { initial } = completedOperation();
    expect(initial.status).toBe('RUNNING');
    expect(() => buildCommandDebrief(initial)).toThrow(DebriefNotCompletedError);
    expect(() => buildCommandDebrief(initial)).toThrow('Разбор открывается только после завершения операции');
  });
  it('шапка разбора; без исходного состояния — пометка ограничения', { timeout: 600_000 }, () => {
    const { initial, final } = completedOperation();
    const full = buildCommandDebrief(final, initial);
    expect(full).toMatchObject({ schemaVersion: 1, sessionId: 's-debrief', mode: 'TEAM_VS_COMPUTER',
      startAt: final.clock.startAt, endAt: final.clock.endAt, builtFromSeq: final.journal.at(-1)!.seq, limitations: [] });
    expect(full.sides.map(side => side.sideId)).toEqual(final.scenario.sides.map(side => side.sideId));
    expect(buildCommandDebrief(final).limitations).toEqual([expect.stringContaining('Нет исходного состояния')]);
  });
});

it('правила разбора — строка norms.json с теми же числами', () => {
  const row = (norms.modernEnvironment as Array<Record<string, unknown>>).find(item => item.id === 'kshvi-debrief-rules');
  expect(row).toMatchObject({ kind: 'assumption', parameters: DEBRIEF_RULES });
  expect(String(row!.title)).toContain('учебное допущение');
});

it('срыв строки плана: допуск 10 % плановой величины, неизвестное — null', () => {
  expect([isPlanBroken(100, 95), isPlanBroken(100, 85), isPlanBroken(100, null), isPlanBroken(0, 0), isPlanBroken(0, 1)])
    .toEqual([false, true, null, false, true]);
});