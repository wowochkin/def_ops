// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OperationEvent, SideProjection } from '@def-ops/kshvi/command';
import { describe, expect, it, vi } from 'vitest';
import {
  CUE_SPECS,
  cuesFromProjectionDelta,
  LEGACY_CUE_SPECS,
  type CommandCueKind,
  type CueSpec,
} from '../src/modern/kshvi/command/audio/cues';
import {
  COMMAND_AUDIO_MUTE_KEY,
  createCommandAudio,
  type AudioContextLike,
} from '../src/modern/kshvi/command/audio/command-audio';
import { fixtureClock, fixtureProjection, fixtureSection, fixtureUnit } from '../src/modern/kshvi/command/screens/decisions/fixtures';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

type FakeOscillator = {
  type: OscillatorType;
  frequency: { setValueAtTime: (value: number, time: number) => void };
  connect: (node: unknown) => void;
  start: (time: number) => void;
  stop: (time: number) => void;
};

type FakeGain = {
  gain: {
    setValueAtTime: (value: number, time: number) => void;
    linearRampToValueAtTime: (value: number, time: number) => void;
  };
  connect: (node: unknown) => void;
};

function fakeContext(): AudioContextLike & { oscillators: FakeOscillator[]; gains: FakeGain[] } {
  const oscillators: FakeOscillator[] = [];
  const gains: FakeGain[] = [];
  return {
    currentTime: 0,
    state: 'suspended',
    oscillators,
    gains,
    destination: {},
    async resume() {
      this.state = 'running';
    },
    async close() {},
    createOscillator() {
      const osc: FakeOscillator = {
        type: 'sine',
        frequency: { setValueAtTime: () => {} },
        connect: () => {},
        start: () => {},
        stop: () => {},
      };
      oscillators.push(osc);
      return osc as unknown as OscillatorNode;
    },
    createGain() {
      const gain: FakeGain = {
        gain: { setValueAtTime: () => {}, linearRampToValueAtTime: () => {} },
        connect: () => {},
      };
      gains.push(gain);
      return gain as unknown as GainNode;
    },
  };
}

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key() {
      return null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function shiftClock(projection: SideProjection, now: string): SideProjection {
  const ms = Math.round((Date.parse(now) - Date.parse(projection.clock.startAt)) / 60_000);
  return { ...projection, clock: { ...projection.clock, now, tick: ms } };
}

function addMinutes(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString();
}

function cueDurationMs(spec: CueSpec): number {
  const steps = spec.steps.reduce((sum, step) => sum + step.ms, 0);
  const gaps = spec.gapMs * Math.max(0, spec.steps.length - 1);
  return steps + gaps;
}

describe('cuesFromProjectionDelta', () => {
  const projection = fixtureProjection();

  it('первая проекция окна не звучит', () => {
    expect(cuesFromProjectionDelta(null, projection)).toEqual([]);
  });

  it('большое событие — MAJOR_EVENT, обычное — NEW_EVENT', () => {
    const major: OperationEvent = {
      id: 'ev-major',
      kind: 'DAM_BREACH',
      at: projection.clock.now,
      sideIds: ['blue'],
      payload: {},
      tick: projection.clock.tick,
      templateId: null,
      areaId: 'FIRES',
      directionId: null,
      severity: 'MAJOR',
      affectedUnitIds: [],
      changes: [],
      mark: null,
      causeEventIds: [],
    };
    const routine: OperationEvent = { ...major, id: 'ev-routine', kind: 'ROUTINE_REPORT', severity: 'ROUTINE' };
    const prev = fixtureProjection({ events: [] });
    expect(cuesFromProjectionDelta(prev, { ...prev, events: [major] })).toEqual([
      { kind: 'MAJOR_EVENT', refId: 'ev-major' },
    ]);
    expect(cuesFromProjectionDelta(prev, { ...prev, events: [routine] })).toEqual([
      { kind: 'NEW_EVENT', refId: 'ev-routine' },
    ]);
  });

  it('срок и необратимость — только при пересечении порога', () => {
    const tempo = 24;
    const baseNow = projection.clock.now;
    const section = fixtureSection({
      id: 'sec:deadline',
      deadlineAt: addMinutes(baseNow, 25),
      irreversibleAt: null,
    });
    const prev = fixtureProjection({
      clock: { ...fixtureClock(baseNow), tempo },
      sections: [section],
    });
    const far = shiftClock(prev, baseNow);
    const nearDeadline = shiftClock(prev, addMinutes(baseNow, 2));
    expect(cuesFromProjectionDelta(far, nearDeadline)).toEqual([
      { kind: 'DEADLINE_APPROACHING', refId: 'sec:deadline' },
    ]);
    expect(cuesFromProjectionDelta(nearDeadline, shiftClock(prev, addMinutes(baseNow, 3)))).toEqual([]);

    const irrevSection = fixtureSection({
      id: 'sec:irrev',
      deadlineAt: null,
      irreversibleAt: addMinutes(baseNow, 13),
    });
    const irrevPrev = fixtureProjection({
      clock: { ...fixtureClock(baseNow), tempo },
      sections: [irrevSection],
    });
    const nearIrrev = shiftClock(irrevPrev, addMinutes(baseNow, 1));
    expect(cuesFromProjectionDelta(irrevPrev, nearIrrev)).toEqual([
      { kind: 'IRREVERSIBLE', refId: 'sec:irrev' },
    ]);
  });

  it('потеря связи — по переходу в LOST, не по состоянию', () => {
    const unit = fixtureUnit({ id: 'u1', comms: 'LOST' });
    const prev = fixtureProjection({ ownUnits: [fixtureUnit({ id: 'u1', comms: 'LOST' })] });
    const next = fixtureProjection({ ownUnits: [unit] });
    expect(cuesFromProjectionDelta(prev, next)).toEqual([]);
    const fromConnected = fixtureProjection({ ownUnits: [fixtureUnit({ id: 'u1', comms: 'CONNECTED' })] });
    const lost = fixtureProjection({ ownUnits: [fixtureUnit({ id: 'u1', comms: 'LOST' })] });
    expect(cuesFromProjectionDelta(fromConnected, lost)).toEqual([{ kind: 'COMMS_LOST', refId: 'u1' }]);
  });

  it('заблокированный контекст и выключенный звук молчат и не бросают', async () => {
    const fake = fakeContext();
    const audio = createCommandAudio({ createContext: () => fake, storage: memoryStorage() });
    expect(() => audio.cue('MAJOR_EVENT')).not.toThrow();
    expect(fake.oscillators).toHaveLength(0);
    await audio.unlock();
    audio.setMuted(true);
    audio.cue('MAJOR_EVENT');
    expect(fake.oscillators).toHaveLength(0);
  });

  it('второй сигнал внутри 1500 мс отбрасывается, более важный проходит', async () => {
    let t = 0;
    const fake = fakeContext();
    const audio = createCommandAudio({
      createContext: () => fake,
      storage: memoryStorage(),
      now: () => t,
    });
    await audio.unlock();
    audio.cue('NEW_EVENT');
    expect(fake.oscillators.length).toBeGreaterThan(0);
    const firstCount = fake.oscillators.length;
    t += 500;
    audio.cue('NEW_EVENT');
    expect(fake.oscillators).toHaveLength(firstCount);
    t += 200;
    audio.cue('MAJOR_EVENT');
    expect(fake.oscillators.length).toBeGreaterThan(firstCount);
  });

  it('выключение переживает перезагрузку и доходит до другого окна', () => {
    const storage = memoryStorage();
    const audio = createCommandAudio({ createContext: () => fakeContext(), storage });
    audio.setMuted(true);
    const reloaded = createCommandAudio({ createContext: () => fakeContext(), storage });
    expect(reloaded.isMuted()).toBe(true);
    const listener = vi.fn();
    const synced = createCommandAudio({ createContext: () => fakeContext(), storage });
    synced.onState(listener);
    storage.setItem(COMMAND_AUDIO_MUTE_KEY, '0');
    window.dispatchEvent(new StorageEvent('storage', { key: COMMAND_AUDIO_MUTE_KEY, newValue: '0' }));
    expect(listener).toHaveBeenCalled();
    expect(synced.isMuted()).toBe(false);
  });

  it('нет файлов и сети: исходник не содержит fetch(, new Audio( и расширений .mp3 .wav .ogg', () => {
    const root = path.resolve(__dirname, '../src/modern/kshvi/command/audio');
    const sources = ['command-audio.ts', 'cues.ts'].map((name) => readFileSync(path.join(root, name), 'utf8')).join('\n');
    expect(sources).not.toMatch(/fetch\(/);
    expect(sources).not.toMatch(/new Audio\(/);
    expect(sources).not.toMatch(/\.mp3|\.wav|\.ogg/);
  });

  it('рисунки сигналов различны, частоты 300–2000 Гц, длительность ≤ 1200 мс', () => {
    const all = { ...CUE_SPECS, ...LEGACY_CUE_SPECS };
    const signatures = new Set<string>();
    for (const spec of Object.values(all)) {
      expect(cueDurationMs(spec)).toBeLessThanOrEqual(1200);
      for (const step of spec.steps) {
        expect(step.freqHz).toBeGreaterThanOrEqual(300);
        expect(step.freqHz).toBeLessThanOrEqual(2000);
      }
      signatures.add(JSON.stringify(spec));
    }
    expect(signatures.size).toBe(Object.keys(all).length);
  });
});