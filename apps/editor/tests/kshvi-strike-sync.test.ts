// @vitest-environment happy-dom
import { createElement } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { memoryCommandBus, type CommandBusMsg } from '../src/modern/kshvi/command/command-bus';
import { commandWindowRef, commandWindowUrl } from '../src/modern/kshvi/command/command-windows';
import { bindStrikeHost, bindStrikeWindow, strikeStateMsg, type StrikeState } from '../src/modern/kshvi/strike/strike-sync';
import { CommandScreenWindow } from '../src/modern/kshvi/command/CommandScreenWindow';
import { StrikeScreenWindow } from '../src/modern/kshvi/strike/StrikeScreenWindow';

afterEach(cleanup);

const state: StrikeState = {
  sessionId: 's1', sideId: 'blue', stage: 'DRAW', view: null, selectedArrowId: 'a1',
  progress: {}, notes: [{ arrowId: 'a1', at: 5, text: 'заметка' }],
};

it('окно шлёт strikeHello, экран 1 отвечает текущим strikeState', () => {
  const [host, win] = memoryCommandBus();
  bindStrikeHost(host, () => state);
  const got: StrikeState[] = [];
  bindStrikeWindow(win, 2, (s) => got.push(s));
  expect(got).toEqual([state]);
});

it('URL с режимом собирается и разбирается', () => {
  const ref = { screen: 3 as const, exerciseId: 'e1', sessionId: 's1', sideId: 'blue', mode: 'strike' as const };
  const url = commandWindowUrl('http://x/', ref);
  expect(url).toContain('kshviScreenMode=strike');
  expect(commandWindowRef(new URL(url).search)).toEqual(ref);
  const plain = commandWindowUrl('http://x/?kshviScreenMode=strike', { ...ref, mode: undefined });
  expect(commandWindowRef(new URL(plain).search)?.mode).toBeUndefined();
});

it('окно командной комнаты strike-сообщения игнорирует', async () => {
  const [host, win] = memoryCommandBus();
  const ref = { screen: 2 as const, exerciseId: 'e1', sessionId: 's1', sideId: 'blue' };
  const errors: unknown[] = [];
  const onError = (e: ErrorEvent) => errors.push(e);
  window.addEventListener('error', onError);
  render(createElement(CommandScreenWindow, { windowRef: ref, client: { me: () => new Promise(() => {}), getParticipantRoster: () => new Promise(() => {}) } as never, bus: win, feed: { load: () => new Promise<never>(() => {}), open: () => ({ addEventListener: () => {}, close: () => {} }) as never } }));
  const msgs: CommandBusMsg[] = [
    { type: 'strikeHello', screen: 2 }, strikeStateMsg(state),
    { type: 'strikeDraw', arrows: [] }, { type: 'strikeSelect', arrowId: null },
    { type: 'strikeBreakdown', arrowId: 'a1', open: true },
  ];
  await act(async () => { for (const m of msgs) host.send(m); await Promise.resolve(); });
  window.removeEventListener('error', onError);
  expect(errors).toEqual([]);
});

it('каркас окна: ожидание экрана 1 до первого strikeState', async () => {
  const [host, win] = memoryCommandBus();
  const ref = { screen: 3 as const, exerciseId: 'e1', sessionId: 's1', sideId: 'blue', mode: 'strike' as const };
  render(createElement(StrikeScreenWindow, { windowRef: ref, bus: win }));
  expect(screen.getByText('Ожидание экрана 1')).toBeTruthy();
  await act(async () => { host.send(strikeStateMsg(state)); });
  expect(screen.queryByText('Ожидание экрана 1')).toBeNull();
});
