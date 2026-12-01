// @vitest-environment happy-dom
import type { SideProjection } from '@def-ops/kshvi/command';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandAudioContext, type CommandAudioPort } from '../src/modern/kshvi/command/audio-port';
import type { ScreenActor } from '../src/modern/kshvi/command/screens/decisions/model/decision-actions';
import {
  fixtureClock,
  fixtureDecision,
  fixtureProjection,
  fixtureSection,
} from '../src/modern/kshvi/command/screens/decisions/fixtures';
import { useProjectionChanges } from '../src/modern/kshvi/command/screens/decisions/useProjectionChanges';

const commander: ScreenActor = { userId: 'cmd', role: 'COMMANDER', ownAreas: [] };
const officer: ScreenActor = { userId: 'off', role: 'STAFF_OFFICER', ownAreas: ['FIRES'] };

const BASE_START = Date.parse('2030-01-01T00:00:00Z');

function projectionAtTick(tick: number, over: Partial<SideProjection> = {}): SideProjection {
  const now = new Date(BASE_START + tick * 60_000).toISOString();
  return fixtureProjection({ ...over, clock: { ...fixtureClock(now), tick } });
}

function wrapper(play: CommandAudioPort['play']) {
  const port: CommandAudioPort = { play, cue() {} };
  return ({ children }: { children: ReactNode }) => (
    <CommandAudioContext.Provider value={port}>{children}</CommandAudioContext.Provider>
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

beforeEach(() => {
  vi.useFakeTimers();
});

describe('одновременность проекции экрана 3', () => {
  it('первая проекция (подключение окна) не даёт «нового» и звука', () => {
    const play = vi.fn();
    const { result } = renderHook(() => useProjectionChanges(fixtureProjection(), commander, {}), {
      wrapper: wrapper(play),
    });
    expect(result.current.flashSectionIds.size).toBe(0);
    expect(play).not.toHaveBeenCalled();
  });

  it('одно серверное событие: новая секция вспыхивает и играет SECTION_NEW в том же рендере', () => {
    const play = vi.fn();
    const initial = projectionAtTick(360);
    const withNewSection = projectionAtTick(361, {
      sections: [
        ...initial.sections,
        fixtureSection({ id: 's-new', area: 'FIRES', title: 'Новая', status: 'OPEN' }),
      ],
    });
    const { result, rerender } = renderHook(
      ({ projection }: { projection: SideProjection }) => useProjectionChanges(projection, commander, {}),
      { initialProps: { projection: initial }, wrapper: wrapper(play) },
    );
    expect(result.current.flashSectionIds.size).toBe(0);
    rerender({ projection: withNewSection });
    expect([...result.current.flashSectionIds]).toEqual(['s-new']);
    expect(play).toHaveBeenCalledExactlyOnceWith('SECTION_NEW');
  });

  it('повторная доставка той же проекции не повторяет вспышку и звук', () => {
    const play = vi.fn();
    const initial = projectionAtTick(360);
    const withNewSection = projectionAtTick(361, {
      sections: [
        ...initial.sections,
        fixtureSection({ id: 's-new', area: 'FIRES', title: 'Новая', status: 'OPEN' }),
      ],
    });
    const { result, rerender } = renderHook(
      ({ projection }: { projection: SideProjection }) => useProjectionChanges(projection, commander, {}),
      { initialProps: { projection: initial }, wrapper: wrapper(play) },
    );
    rerender({ projection: withNewSection });
    expect(play).toHaveBeenCalledTimes(1);
    play.mockClear();
    rerender({ projection: { ...withNewSection } });
    expect([...result.current.flashSectionIds]).toEqual(['s-new']);
    expect(play).not.toHaveBeenCalled();
    rerender({ projection: projectionAtTick(360, { sections: withNewSection.sections }) });
    expect(play).not.toHaveBeenCalled();
  });

  it('вспышка гаснет через 4 с (fake timers)', () => {
    const play = vi.fn();
    const initial = projectionAtTick(360);
    const withNewSection = projectionAtTick(361, {
      sections: [
        ...initial.sections,
        fixtureSection({ id: 's-new', area: 'FIRES', title: 'Новая', status: 'OPEN' }),
      ],
    });
    const { result, rerender } = renderHook(
      ({ projection }: { projection: SideProjection }) => useProjectionChanges(projection, commander, {}),
      { initialProps: { projection: initial }, wrapper: wrapper(play) },
    );
    rerender({ projection: withNewSection });
    expect(result.current.flashSectionIds.has('s-new')).toBe(true);
    act(() => {
      vi.advanceTimersByTime(3999);
    });
    expect(result.current.flashSectionIds.has('s-new')).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.flashSectionIds.size).toBe(0);
  });

  it('предложение офицера: командующий слышит PROPOSAL_ARRIVED, офицер — нет', () => {
    const section = fixtureSection({ id: 'sec-prop', area: 'FIRES', status: 'OPEN' });
    const base = projectionAtTick(400, { sections: [section], decisions: [] });
    const proposed = projectionAtTick(401, {
      sections: [section],
      decisions: [
        fixtureDecision({ id: 'd-prop', sectionId: 'sec-prop', status: 'PROPOSED' }),
      ],
    });

    const cmdPlay = vi.fn();
    const { rerender: cmdRerender } = renderHook(
      ({ projection }: { projection: SideProjection }) => useProjectionChanges(projection, commander, {}),
      { initialProps: { projection: base }, wrapper: wrapper(cmdPlay) },
    );
    cmdRerender({ projection: proposed });
    expect(cmdPlay).toHaveBeenCalledExactlyOnceWith('PROPOSAL_ARRIVED');

    const offPlay = vi.fn();
    const { rerender: offRerender } = renderHook(
      ({ projection }: { projection: SideProjection }) => useProjectionChanges(projection, officer, {}),
      { initialProps: { projection: base }, wrapper: wrapper(offPlay) },
    );
    offRerender({ projection: proposed });
    expect(offPlay).not.toHaveBeenCalled();
  });

  it('секция погасла — SECTION_DEAD вспыхивает без звука; решение сорвано — DECISION_FAILED', () => {
    const play = vi.fn();
    const section = fixtureSection({ id: 'sec-dead', area: 'FIRES', status: 'OPEN' });
    const decision = fixtureDecision({ id: 'd-fail', sectionId: 'sec-dead', status: 'EXECUTING' });
    const base = projectionAtTick(500, { sections: [section], decisions: [decision] });
    const after = projectionAtTick(501, {
      sections: [{ ...section, status: 'DEAD' }],
      decisions: [{ ...decision, status: 'FAILED' }],
    });
    const { result, rerender } = renderHook(
      ({ projection }: { projection: SideProjection }) => useProjectionChanges(projection, commander, {}),
      { initialProps: { projection: base }, wrapper: wrapper(play) },
    );
    rerender({ projection: after });
    expect(result.current.flashSectionIds.has('sec-dead')).toBe(true);
    expect(play).toHaveBeenCalledExactlyOnceWith('DECISION_FAILED');
    expect(play).not.toHaveBeenCalledWith('SECTION_NEW');
  });

  it('срок перешёл в URGENT — DEADLINE_SOON один раз, не на каждый шаг часов', () => {
    const play = vi.fn();
    const deadlineAt = new Date(BASE_START + 520 * 60_000).toISOString();
    const section = fixtureSection({
      id: 'sec-urg',
      area: 'FIRES',
      status: 'OPEN',
      deadlineAt,
    });
    const tickNormal = 360;
    const tickUrgent = 506;
    const base = projectionAtTick(tickNormal, { sections: [section], decisions: [] });
    const urgent = projectionAtTick(tickUrgent, { sections: [section], decisions: [] });
    const stillUrgent = projectionAtTick(tickUrgent + 1, { sections: [section], decisions: [] });

    const { result, rerender } = renderHook(
      ({ projection }: { projection: SideProjection }) => useProjectionChanges(projection, commander, {}),
      { initialProps: { projection: base }, wrapper: wrapper(play) },
    );
    rerender({ projection: urgent });
    expect(result.current.flashSectionIds.has('sec-urg')).toBe(true);
    expect(play).toHaveBeenCalledExactlyOnceWith('DEADLINE_SOON');
    play.mockClear();
    rerender({ projection: stillUrgent });
    expect(play).not.toHaveBeenCalled();
    expect(result.current.flashSectionIds.has('sec-urg')).toBe(true);
  });

  it('смена потока сбрасывает активную вспышку без ожидания таймера', () => {
    const play = vi.fn();
    const initial = projectionAtTick(360);
    const withNewSection = projectionAtTick(361, {
      sections: [
        ...initial.sections,
        fixtureSection({ id: 's-flash', area: 'FIRES', title: 'Вспышка', status: 'OPEN' }),
      ],
    });
    const otherSide = projectionAtTick(1, {
      sideId: 'red',
      sections: [fixtureSection({ id: 's-red', sideId: 'red', area: 'FIRES', status: 'OPEN' })],
    });
    const { result, rerender } = renderHook(
      ({ projection }: { projection: SideProjection }) => useProjectionChanges(projection, commander, {}),
      { initialProps: { projection: initial }, wrapper: wrapper(play) },
    );
    rerender({ projection: withNewSection });
    expect(result.current.flashSectionIds.has('s-flash')).toBe(true);
    play.mockClear();
    rerender({ projection: otherSide });
    expect(result.current.flashSectionIds.size).toBe(0);
    expect(play).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(result.current.flashSectionIds.size).toBe(0);
  });

  it('смена sideId проекции не считается разностью', () => {
    const play = vi.fn();
    const initial = projectionAtTick(360);
    const otherSide = projectionAtTick(1, {
      sideId: 'red',
      sections: [
        ...initial.sections,
        fixtureSection({ id: 's-red-only', sideId: 'red', area: 'FIRES', status: 'OPEN' }),
      ],
    });
    const { result, rerender } = renderHook(
      ({ projection }: { projection: SideProjection }) => useProjectionChanges(projection, commander, {}),
      { initialProps: { projection: initial }, wrapper: wrapper(play) },
    );
    rerender({ projection: otherSide });
    expect(result.current.flashSectionIds.size).toBe(0);
    expect(play).not.toHaveBeenCalled();
  });
});