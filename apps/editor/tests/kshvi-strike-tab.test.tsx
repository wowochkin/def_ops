// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { memoryCommandBus, type CommandBusMsg } from '../src/modern/kshvi/command/command-bus';
import type { ExerciseCard, KshviClient, PlanningEvent, PlanningView } from '../src/modern/kshvi/kshvi-api';
import { StrikePlanningTab, type StrikeScenarioInfo } from '../src/modern/kshvi/strike/StrikePlanningTab';

afterEach(cleanup);

const arrow = (id: string) => ({ id, label: id, points: [[36, 50], [37, 51]] as [number, number][] });

function viewOf(arrows: string[], issues: PlanningView['issues'] = [], results: PlanningView['record']['results'] = null): PlanningView {
  return {
    record: {
      organizationId: 'o', sessionId: 's1', exerciseId: 'e1', sideId: 'blue', phase: results ? 'CONDUCT' : 'PLANNING',
      dayIndex: 0, dayStartAt: '2030-01-01T06:00:00Z', arrows: arrows.map(arrow), results,
      summary: null, best: null, acceptedArrowId: null, updatedAt: '2030-01-01T06:00:00Z',
    },
    issues,
    enemy: { sideIds: ['red'], potential: { low: 300, mid: 340, high: 380 }, confidence: 0.6, byClass: { COMBAT: 1, SUPPLY: 1, COMMAND_POST: 1, UNKNOWN: 1 } },
    own: { potential: 410, byClass: { personnel: 1 } as never },
    dayTask: { line: null, label: 'Овладеть рубежом Н' },
    formations: {},
  } as PlanningView;
}

const info: StrikeScenarioInfo = {
  modes: ['TEAM_VS_COMPUTER'],
  sides: [{ sideId: 'blue', title: 'Синие' }],
  isBlue: (s) => s === 'blue',
};

function setup(over: Partial<Record<string, unknown>> = {}) {
  const card = { id: 'e1', title: 'Белгород', state: 'SEALED' } as unknown as ExerciseCard;
  const client = {
    list: vi.fn().mockResolvedValue([card]),
    getCard: vi.fn().mockResolvedValue(card),
    planningStart: vi.fn().mockResolvedValue({ exerciseId: 'e1', sessionId: 's1' }),
    planningGet: vi.fn().mockResolvedValue(viewOf(['a1'])),
    planningSaveArrows: vi.fn().mockImplementation(async (_e: string, _s: string, arrows: { id: string }[]) => viewOf(arrows.map((a) => a.id))),
    planningCompute: vi.fn(),
    planningAccept: vi.fn(),
    ...over,
  };
  const [host, win] = memoryCommandBus();
  const seen: CommandBusMsg[] = [];
  win.on((m) => seen.push(m));
  render(<StrikePlanningTab client={client as unknown as KshviClient} scenarioInfo={() => info} bus={host} />);
  return { client, win, seen };
}

async function openPlanning() {
  fireEvent.click(await screen.findByRole('button', { name: /Белгород/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Синие' }));
  fireEvent.click(screen.getByRole('button', { name: 'Открыть планирование' }));
  await screen.findByText('Овладеть рубежом Н');
}

it('выбор сценария и стороны вызывает planningStart', async () => {
  const { client } = setup();
  await openPlanning();
  expect(client.planningStart).toHaveBeenCalledWith('e1', 'blue');
  expect(client.planningGet).toHaveBeenCalledWith('e1', 's1');
});

it('«Просчитать» неактивна при одной стрелке', async () => {
  setup();
  await openPlanning();
  expect((screen.getByRole('button', { name: 'Просчитать' }) as HTMLButtonElement).disabled).toBe(true);
});

it('«Просчитать» неактивна при ошибке проверки стрелок', async () => {
  const issues = [{ arrowId: 'a2', code: 'OUTSIDE_SHEET', message: 'Стрелка за листом' }];
  const { client } = setup({ planningGet: vi.fn().mockResolvedValue(viewOf(['a1', 'a2'], issues as never)) });
  await openPlanning();
  expect(screen.getByText('Стрелка за листом')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Просчитать' }) as HTMLButtonElement).disabled).toBe(true);
  expect(client.planningCompute).not.toHaveBeenCalled();
});

it('во время расчёта показан ход вариантов, по done — этап результатов', async () => {
  let emit!: (e: PlanningEvent) => void;
  let finish!: (v: PlanningView) => void;
  const planningCompute = vi.fn().mockImplementation((_e, _s, onEvent) => {
    emit = onEvent;
    return new Promise<PlanningView>((r) => { finish = r; });
  });
  const { seen } = setup({ planningGet: vi.fn().mockResolvedValue(viewOf(['a1', 'a2'])), planningCompute });
  await openPlanning();
  const button = screen.getByRole('button', { name: 'Просчитать' }) as HTMLButtonElement;
  expect(button.disabled).toBe(false);
  fireEvent.click(button);
  await waitFor(() => expect(planningCompute).toHaveBeenCalledTimes(1));
  expect(button.disabled).toBe(true);
  act(() => emit({ event: 'progress', data: { arrowId: 'a1', modelAt: '2030-01-01T09:00:00Z', fraction: 0.4, phase: 'ASSAULT', note: 'Прорыв первой линии' } }));
  await screen.findByText('Прорыв первой линии');
  expect(screen.getByRole('progressbar', { name: 'Вар. 1' }).getAttribute('aria-valuenow')).toBe('40');
  expect(seen.some((m) => m.type === 'strikeState' && m.stage === 'COMPUTING' && m.progress.a1?.fraction === 0.4)).toBe(true);
  await act(async () => { finish(viewOf(['a1', 'a2'], [], [])); });
  await screen.findByText(/Расчёт завершён/);
  expect(seen.some((m) => m.type === 'strikeState' && m.stage === 'RESULTS')).toBe(true);
});

it('экран 1 шлёт strikeState при открытии и отвечает на strikeHello', async () => {
  const { win, seen } = setup();
  await openPlanning();
  await waitFor(() => expect(seen.some((m) => m.type === 'strikeState' && m.sessionId === 's1')).toBe(true));
  const before = seen.length;
  win.send({ type: 'strikeHello', screen: 2 });
  expect(seen.length).toBe(before + 1);
});

it('strikeDraw сохраняет стрелки через API, strikeSelect выбирает вариант', async () => {
  const { client, win, seen } = setup({ planningGet: vi.fn().mockResolvedValue(viewOf(['a1', 'a2'])) });
  await openPlanning();
  act(() => win.send({ type: 'strikeDraw', arrows: [arrow('a1')] }));
  await waitFor(() => expect(client.planningSaveArrows).toHaveBeenCalledWith('e1', 's1', [arrow('a1')]));
  act(() => win.send({ type: 'strikeSelect', arrowId: 'a1' }));
  await waitFor(() => expect(seen.some((m) => m.type === 'strikeState' && m.selectedArrowId === 'a1')).toBe(true));
});
