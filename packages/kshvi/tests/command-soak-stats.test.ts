import { describe, expect, it } from 'vitest';
import {
  COMMAND_BUDGETS,
  combinePhaseVerdicts,
  evaluateSoak,
  linearSlope,
  percentile,
  soakPreparePlan,
} from '../../../scripts/lib/command-soak-stats.mjs';

function report(over: Readonly<{
  payloadMaxBytes?: number;
  slope?: number;
  frame?: number;
  resyncMs?: number | null;
}>) {
  const slope = over.slope ?? 0;
  const heapPair = [
    { showHour: 0, mb: 100 },
    { showHour: 1, mb: 100 + slope },
  ];
  const base = {
    payloadMaxBytes: over.payloadMaxBytes ?? 0,
    heapSamples: heapPair,
    frameP95Ms: over.frame ?? null,
    resyncMs: null as number | null,
  };
  return {
    windows: ([1, 2, 3] as const).map(screen => ({
      screen,
      ...base,
      resyncMs: screen === 2 ? (over.resyncMs ?? null) : null,
    })),
  };
}

describe('command-soak-stats', () => {
  it('бюджеты — ровно из спецификации', () => {
    expect(COMMAND_BUDGETS).toEqual({ tickPayloadBytes: 204800, heapGrowthMbPerHour: 50, frameP95Ms: 33 });
  });

  it('percentile и linearSlope', () => {
    expect(percentile([1, 2, 3, 4, 100], 95)).toBe(100);
    expect(percentile([10, 20, 30], 50)).toBe(20);
    expect(linearSlope([{ x: 0, y: 100 }, { x: 1, y: 112 }, { x: 2, y: 124 }])).toBeCloseTo(12, 6);
  });

  it('в бюджете — ok без нарушений', () => {
    expect(evaluateSoak(report({ payloadMaxBytes: 150_000, slope: 10, frame: 20 }))).toEqual({ ok: true, breaches: [] });
  });

  it('каждое превышение — своя русская фраза с номером окна', () => {
    const r = evaluateSoak(report({ payloadMaxBytes: 214 * 1024, slope: 61, frame: 41 }));
    expect(r.ok).toBe(false);
    expect(r.breaches).toEqual(expect.arrayContaining([
      expect.stringContaining('Окно 1: сообщение шага 214 КБ при бюджете 200 КБ'),
      expect.stringContaining('рост кучи 61 МБ/час при бюджете 50'),
      expect.stringContaining('95-й процентиль кадра 41 мс при бюджете 33'),
    ]));
  });

  it('возврат окна дольше 5 с — нарушение', () => {
    const r = evaluateSoak(report({ resyncMs: 7000 }));
    expect(r.ok).toBe(false);
    expect(r.breaches).toContain('Окно 2: возврат после обрыва 7 с при пределе 5 с');
  });

  it('план prepare: all — кадры на 1, длительность на запрошенной скорости', () => {
    expect(soakPreparePlan('all', 10)).toEqual([
      { phase: 'frames', soakSpeed: 1 },
      { phase: 'duration', soakSpeed: 10 },
    ]);
    expect(soakPreparePlan('frames', 10)).toEqual([{ phase: 'frames', soakSpeed: 1 }]);
    expect(soakPreparePlan('duration', 7)).toEqual([{ phase: 'duration', soakSpeed: 7 }]);
  });

  it('combinePhaseVerdicts: кадр судится только в фазе кадров', () => {
    const frames = evaluateSoak(report({ frame: 41, slope: 0, payloadMaxBytes: 0 }));
    const durationOnly = evaluateSoak({
      windows: report({ slope: 61, frame: 50, payloadMaxBytes: 0 }).windows.map(w => ({ ...w, frameP95Ms: null })),
    });
    expect(durationOnly.breaches.some(line => line.includes('95-й процентиль'))).toBe(false);
    const combined = combinePhaseVerdicts([frames, durationOnly]);
    expect(combined.ok).toBe(false);
    expect(combined.breaches).toEqual(expect.arrayContaining([
      expect.stringContaining('95-й процентиль кадра 41'),
      expect.stringContaining('рост кучи 61'),
    ]));
  });
});