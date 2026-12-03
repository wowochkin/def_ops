import { describe, expect, it, vi } from 'vitest';
import { advanceOperation, type WeatherSampler } from '@def-ops/kshvi/command';
import { CommandClock, operationalNowAt, type ClockTimers, type CommandClockPort } from '../src/command/command-clock';
import { flowOperation } from '../../../packages/kshvi/tests/helpers/command-flow-fixture';

const startAt = '2030-01-01T06:00:00.000Z';
function harness(over: Partial<ConstructorParameters<typeof CommandClock>[1]> = {}, initial = flowOperation()) {
  let real = 5_000;
  let handler: (() => void) | null = null;
  const timers: ClockTimers = { setInterval: fn => { handler = fn; return 1; }, clearInterval: () => { handler = null; } };
  const commits: Parameters<CommandClockPort['commit']>[0][] = [];
  const port: CommandClockPort = { commit: async input => { commits.push(input); } };
  const completed: unknown[] = [];
  const advance = (state: typeof initial, untilAt: string) => ({ ...state, clock: { ...state.clock, now: untilAt, tick: state.clock.tick + 1 } });
  const clock = new CommandClock(initial, { port, timers, realNow: () => real, advance, onCompleted: async s => { completed.push(s); }, ...over });
  return { clock, commits, completed, setReal: (ms: number) => { real = ms; }, advanceReal: (ms: number) => { real += ms; }, running: () => handler !== null };
}

describe('оперативное время', () => {
  it('формула: startAt + (realNow − realStartedAt) × tempo, не позже endAt', () => {
    expect(operationalNowAt({ startAt, realStartedAt: 1_000, realNow: 61_000, tempo: 24, endAt: '2030-01-04T06:00:00Z' })).toBe('2030-01-01T06:24:00.000Z');
    expect(operationalNowAt({ startAt, realStartedAt: 0, realNow: 1e12, tempo: 24, endAt: '2030-01-04T06:00:00Z' })).toBe('2030-01-04T06:00:00.000Z');
  });
  it('prepare передаёт сэмплер в advance', async () => {
    const sampler = () => ({ at: startAt, temperatureC: 1, windMps: 0, precipitationMmH: 0, visibilityKm: 10, soilMoisture: 0.5 });
    let passed: WeatherSampler | undefined;
    const h = harness({
      prepare: async () => sampler,
      advance: (state, untilAt, weather) => {
        passed = weather;
        return { ...state, clock: { ...state.clock, now: untilAt, tick: state.clock.tick + 1 } };
      },
    });
    h.clock.start();
    h.advanceReal(1000);
    await h.clock.tickOnce();
    expect(passed).toBe(sampler);
  });
  it('тик продвигает на 24 секунды оперативного времени за секунду реального', async () => {
    const h = harness(); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:24.000Z');
    expect(h.commits).toHaveLength(1);
  });
  it('интервал: часы доигрывают ровно до границы и встают на паузу; пауза до границы интервал снимает', async () => {
    let ended = 0;
    const h = harness({ onIntervalEnd: () => { ended += 1; } });
    h.clock.attachPaused();
    h.advanceReal(60_000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:00.000Z');
    h.clock.playUntil('2030-01-01T06:00:30.000Z');
    expect(h.clock.intervalEnd()).toBe('2030-01-01T06:00:30.000Z');
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:24.000Z');
    expect(ended).toBe(0);
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:30.000Z');
    expect(ended).toBe(1);
    expect(h.clock.intervalEnd()).toBeNull();
    h.advanceReal(5000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:30.000Z');
  });
  it('второй интервал после решения в обход часов: перерыв пишется к свежей операции, ошибки нет', async () => {
    let stored = flowOperation();
    const errors: unknown[] = [];
    const join: NonNullable<CommandClockPort['join']> = async step => { stored = await step(stored); return stored; };
    const h = harness({ port: { commit: async () => { throw new Error('Операция изменена другим процессом'); }, join }, onError: e => { errors.push(e); } });
    h.clock.attachPaused();
    h.clock.playUntil('2030-01-01T06:00:24.000Z');
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.intervalEnd()).toBeNull();
    stored = { ...stored, journal: [...stored.journal, { ...stored.journal.at(-1)!, type: 'room', payload: { kind: 'decision' } } as typeof stored.journal[number]] };
    const decisionFacts = stored.journal.length;
    h.clock.playUntil('2030-01-01T06:00:48.000Z');
    h.advanceReal(1000); await h.clock.tickOnce();
    await Promise.resolve();
    expect(errors).toEqual([]);
    expect(stored.journal.length).toBeGreaterThan(decisionFacts);
    expect(stored.journal.slice(decisionFacts - 1).some(f => f.type === 'room')).toBe(true);
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:48.000Z');
  });
  it('смена темпа: время не прыгает, дальше идёт с новой скоростью, темп записан в журнал', async () => {
    const h = harness(); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce();
    await h.clock.setTempo(6);
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:24.000Z');
    expect(h.clock.state().clock.tempo).toBe(6);
    expect(h.clock.state().journal.at(-1)).toMatchObject({ type: 'room', payload: { kind: 'tempo', tempo: 6 } });
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:30.000Z');
    expect(h.running()).toBe(true);
  });
});

describe('дрейф на длинном бою', () => {
  it('три часа реального времени с дрожанием ±150 мс и пропущенными тиками: ошибка не копится, время не идёт назад', async () => {
    const h = harness(); h.clock.start();
    let jitter = 7; let last = h.clock.state().clock.now; let idealReal = 0;
    for (let second = 1; second <= 10_800; second += 1) {
      jitter = (jitter * 48271) % 2147483647;
      idealReal = second * 1000;
      if (jitter % 50 === 0) continue;
      h.setReal(5_000 + idealReal + (jitter % 301) - 150);
      await h.clock.tickOnce();
      expect(Date.parse(h.clock.state().clock.now)).toBeGreaterThanOrEqual(Date.parse(last));
      last = h.clock.state().clock.now;
    }
    h.setReal(5_000 + idealReal); await h.clock.tickOnce();
    expect(Date.parse(h.clock.state().clock.now) - (Date.parse(startAt) + idealReal * 24)).toBe(0);
  });
  it('скачок настенных часов на сутки вперёд часы не трогает', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const h = harness(); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce();
    vi.setSystemTime(Date.now() + 86_400_000);
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:48.000Z');
    vi.useRealTimers();
  });
  it('зависание на 5 минут: за тик не больше 10 с × темп, факт перерыва, дальше обычный ход', async () => {
    const h = harness(); h.clock.start();
    h.advanceReal(300_000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:04:00.000Z');
    expect(h.clock.state().journal.at(-1)).toMatchObject({ type: 'break', payload: { reason: 'STALL', phase: 'END', realGapMs: 300_000 } });
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:04:24.000Z');
  });
  it('перезапуск от сохранённого состояния привязывается к его clock.now, прыжка нет', async () => {
    const base = flowOperation();
    const restored = { ...base, clock: { ...base.clock, now: '2030-01-01T10:00:00.000Z', tick: 600 } };
    const h = harness({}, restored); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T10:00:24.000Z');
  });
});

describe('остановка и завершение', () => {
  it('техническая остановка: время стоит, факты перерыва начало и конец, после возобновления — с того же места', async () => {
    const h = harness(); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce();
    await h.clock.pause('TECHNICAL_STOP');
    h.advanceReal(3_600_000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:24.000Z');
    h.clock.resume(); h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:48.000Z');
    const breaks = h.clock.state().journal.filter(fact => fact.type === 'break').map(fact => [fact.payload.reason, fact.payload.phase]);
    expect(breaks).toEqual([['TECHNICAL_STOP', 'START'], ['TECHNICAL_STOP', 'END']]);
    const snapshot = h.commits.find(item => item.snapshot)!;
    expect(snapshot.newFacts.map(fact => fact.type)).toEqual(['break']);
  });
  it('тики не перекрываются: второй тик во время первого пропускается, время не теряется', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    let advanceCalls = 0;
    const h = harness({
      advance: (state, untilAt) => { advanceCalls += 1; return { ...state, clock: { ...state.clock, now: untilAt, tick: state.clock.tick + 1 } }; },
      port: { commit: async () => { await gate; } },
    });
    h.clock.start(); h.advanceReal(1000);
    const first = h.clock.tickOnce();
    const second = h.clock.tickOnce();
    release();
    await Promise.all([first, second]);
    expect(advanceCalls).toBe(1);
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:48.000Z');
  });
  it('снимок раз в десять тиков', async () => {
    const h = harness(); h.clock.start();
    for (let i = 0; i < 20; i += 1) { h.advanceReal(1000); await h.clock.tickOnce(); }
    expect(h.commits.filter(item => item.snapshot)).toHaveLength(2);
  });
  it('конец боя: таймер остановлен, onCompleted один раз, снимок записан', async () => {
    const h = harness({ advance: (s, u) => ({ ...s, status: 'COMPLETED' as const, clock: { ...s.clock, now: u, tick: s.clock.tick + 1 } }) }); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.completed).toHaveLength(1);
    expect(h.running()).toBe(false);
    expect(h.commits.at(-1)!.snapshot).toBe(true);
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.completed).toHaveLength(1);
  });
  it('ошибка тика уходит в onError, следующий тик идёт', async () => {
    const errors: unknown[] = []; let fail = true;
    const h = harness({ onError: e => errors.push(e), advance: (s, u) => { if (fail) { fail = false; throw new Error('сбой'); } return { ...s, clock: { ...s.clock, now: u } }; } }); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce(); h.advanceReal(1000); await h.clock.tickOnce();
    expect(errors).toHaveLength(1);
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:48.000Z');
  });
});

describe('интеграция', () => {
  it('пять тиков advanceOperation: clock.now = startAt + 120 с, факты tick, state = commit', async () => {
    const h = harness({ advance: (state, untilAt) => advanceOperation(state, untilAt, 5) });
    h.clock.start();
    for (let i = 0; i < 5; i += 1) {
      h.advanceReal(1000);
      await h.clock.tickOnce();
    }
    const st = h.clock.state();
    expect(st.clock.now).toBe('2030-01-01T06:02:00.000Z');
    expect(st.clock.tick).toBeGreaterThan(flowOperation().clock.tick);
    expect(st.journal.some(fact => fact.type === 'tick')).toBe(true);
    const last = h.commits.at(-1)!;
    expect(st).toEqual(last.state);
  });
});