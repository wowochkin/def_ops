import { describe, expect, it } from 'vitest';
import { tickMsFor } from '../src/command/command-clock';

function operationalMinutesPerStep(tempo: number, tickMs: number): number {
  return (tickMs * tempo) / 60_000;
}

describe('tickMsFor', () => {
  it('шаг часов: 1000 мс на показе, 100 мс при tempo 240 и включённой авторизации разработки', () => {
    expect(tickMsFor(24, true)).toBe(1000);
    expect(tickMsFor(240, true)).toBe(100);
    expect(tickMsFor(240, false)).toBe(1000);
  });

  it('за шаг проходит одно и то же оперативное время при tempo 24k и шаге 1000/k', () => {
    expect(operationalMinutesPerStep(24, tickMsFor(24, true))).toBeCloseTo(0.4, 10);
    expect(operationalMinutesPerStep(240, tickMsFor(240, true))).toBeCloseTo(0.4, 10);
    expect(operationalMinutesPerStep(48, tickMsFor(48, true))).toBeCloseTo(0.4, 10);
  });
});