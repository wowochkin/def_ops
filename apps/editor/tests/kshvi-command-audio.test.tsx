// @vitest-environment happy-dom
import type { SideProjection } from '@def-ops/kshvi/command';
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { silentAudio, type CommandAudioPort } from '../src/modern/kshvi/command/audio-port';
import { AudioToggle } from '../src/modern/kshvi/command/audio/AudioToggle';
import { CommandAudioProvider, CommandAudioTestProvider } from '../src/modern/kshvi/command/audio/CommandAudioProvider';
import { createCommandAudio, type CommandAudio } from '../src/modern/kshvi/command/audio/command-audio';
import { useCommandCues } from '../src/modern/kshvi/command/audio/useCommandCues';
import { fixtureProjection, fixtureUnit } from '../src/modern/kshvi/command/screens/decisions/fixtures';

afterEach(() => cleanup());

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

function testAudio(): CommandAudio {
  return createCommandAudio({
    storage: memoryStorage(),
    createContext: () =>
      ({
        currentTime: 0,
        state: 'running',
        destination: {},
        resume: async () => {},
        close: async () => {},
        createOscillator: () =>
          ({
            type: 'sine',
            frequency: { setValueAtTime: () => {} },
            connect: () => {},
            start: () => {},
            stop: () => {},
          }) as unknown as OscillatorNode,
        createGain: () =>
          ({
            gain: { setValueAtTime: () => {}, linearRampToValueAtTime: () => {} },
            connect: () => {},
          }) as unknown as GainNode,
      }),
  });
}

describe('AudioToggle', () => {
  it('в состоянии LOCKED показывает «Звук ждёт нажатия»', () => {
    const audio = testAudio();
    const view = render(
      <CommandAudioTestProvider audio={audio}>
        <AudioToggle />
      </CommandAudioTestProvider>,
    );
    expect(view.getByText('Звук ждёт нажатия')).toBeTruthy();
  });

  it('клик по кнопке переключает aria-pressed', async () => {
    const audio = testAudio();
    const view = render(
      <CommandAudioTestProvider audio={audio}>
        <AudioToggle />
      </CommandAudioTestProvider>,
    );
    const button = view.getByRole('button', { name: 'Выключить звук' });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    await audio.unlock();
    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(view.getByRole('button', { name: 'Включить звук' })).toBeTruthy();
  });

  it('Alt+M делает то же', async () => {
    const audio = testAudio();
    const view = render(
      <CommandAudioProvider audio={audio} projection={null}>
        <AudioToggle />
      </CommandAudioProvider>,
    );
    await audio.unlock();
    await act(async () => {
      fireEvent.keyDown(document, { key: 'M', code: 'KeyM', altKey: true });
    });
    expect(audio.isMuted()).toBe(true);
    expect(view.getByRole('button', { name: 'Включить звук' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('useCommandCues', () => {
  it('на экране 2 не вызывает audio.cue', () => {
    const prevSearch = window.location.search;
    window.history.replaceState({}, '', '?kshviCommandScreen=2&exercise=e&session=s&side=blue');
    const cue = vi.fn();
    const audio: CommandAudioPort = { play: vi.fn(), cue };
    const first: SideProjection = fixtureProjection();
    const second: SideProjection = {
      ...first,
      events: [
        ...first.events,
        {
          id: 'new-ev',
          kind: 'ROUTINE_REPORT',
          at: first.clock.now,
          sideIds: ['blue'],
          payload: {},
          tick: first.clock.tick,
          templateId: null,
          areaId: 'FIRES',
          directionId: null,
          severity: 'ROUTINE',
          affectedUnitIds: [],
          changes: [],
          mark: null,
          causeEventIds: [],
        },
      ],
    };
    const { rerender } = renderHook(
      ({ projection }: { projection: SideProjection | null }) => useCommandCues(projection, audio),
      { initialProps: { projection: first } },
    );
    rerender({ projection: second });
    expect(cue).not.toHaveBeenCalled();
    window.history.replaceState({}, '', prevSearch || '/');
  });

  it('на главном окне вызывает cue при изменении', () => {
    window.history.replaceState({}, '', '?exercise=e&session=s&side=blue');
    const cue = vi.fn();
    const audio: CommandAudioPort = { ...silentAudio, cue };
    const first = fixtureProjection({ ownUnits: [fixtureUnit({ id: 'u2', comms: 'CONNECTED' })] });
    const second = {
      ...first,
      ownUnits: [fixtureUnit({ id: 'u2', comms: 'LOST' })],
    };
    const { rerender } = renderHook(
      ({ projection }: { projection: SideProjection | null }) => useCommandCues(projection, audio),
      { initialProps: { projection: first as SideProjection | null } },
    );
    rerender({ projection: second });
    expect(cue).toHaveBeenCalledWith('COMMS_LOST');
    window.history.replaceState({}, '', '/');
  });
});