// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { memoryCommandBus, type CommandBusMsg } from '../src/modern/kshvi/command/command-bus';
import type { ExerciseCard, KshviClient, PlanningEvent, PlanningView } from '../src/modern/kshvi/kshvi-api';
import { StrikePlanningTab, type StrikeScenarioInfo } from '../src/modern/kshvi/strike/StrikePlanningTab';
import { canPlanStrike, strikeSummaryOf } from '../src/modern/kshvi/strike/strike-access';

vi.mock('../src/modern/kshvi/strike/StrikeMapScreen', () => ({
  StrikeMapScreen: () => { throw new Error('карта упала'); },
}));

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

function setup(over: Partial<Record<string, unknown>> = {}, windows?: unknown) {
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
  const view = render(<StrikePlanningTab client={client as unknown as KshviClient} scenarioInfo={() => info} bus={host} windows={windows as never} />);
  return { client, win, seen, view };
}

async function openResults() {
  fireEvent.click(await screen.findByRole('button', { name: /Белгород/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Синие' }));
  fireEvent.click(screen.getByRole('button', { name: 'Открыть планирование' }));
  await screen.findByRole('button', { name: 'Изменить варианты' });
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

it('«Начать заново» в планировании: своё предупреждение (не системный диалог), planningStart с fresh, открывается новый сеанс', async () => {
  const { client } = setup();
  (client.planningStart as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ exerciseId: 'e1', sessionId: 's1' }).mockResolvedValueOnce({ exerciseId: 'e1', sessionId: 's2' });
  await openPlanning();
  fireEvent.click(screen.getByRole('button', { name: 'Начать заново' }));
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(client.planningStart).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Начать заново' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Начать заново' }));
  await waitFor(() => expect(client.planningGet).toHaveBeenCalledWith('e1', 's2'));
  expect(client.planningStart).toHaveBeenLastCalledWith('e1', 'blue', { fresh: true });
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
  await waitFor(() => expect(seen.some((m) => m.type === 'strikeState' && m.stage === 'COMPUTING' && m.progress.a1?.fraction === 0.4)).toBe(true));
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

const two = () => vi.fn().mockResolvedValue(viewOf(['a1', 'a2']));
const compute = () => screen.getByRole('button', { name: 'Просчитать' }) as HTMLButtonElement;

it.each([
  ['409', 'Планирование уже считается (409)'],
  ['422', 'Стрелки не прошли проверку (422)'],
])('ошибка расчёта %s: текст показан, этап выходит из расчёта', async (_code, text) => {
  const planningCompute = vi.fn().mockRejectedValue(new Error(text));
  const { seen } = setup({ planningGet: two(), planningCompute });
  await openPlanning();
  fireEvent.click(compute());
  await screen.findByText(text);
  expect(compute().disabled).toBe(false);
  expect(seen.filter((m) => m.type === 'strikeState').at(-1)).toMatchObject({ stage: 'DRAW' });
});

it('ошибка потока: текст показан, этап выходит из расчёта', async () => {
  const planningCompute = vi.fn().mockImplementation(async (_e, _s, onEvent) => {
    onEvent({ event: 'error', data: { code: 'STREAM', message: 'Поток расчёта оборвался' } });
    throw new Error('Поток расчёта оборвался');
  });
  setup({ planningGet: two(), planningCompute });
  await openPlanning();
  fireEvent.click(compute());
  await screen.findByText('Поток расчёта оборвался');
  expect(compute().disabled).toBe(false);
});

it('пять стрелок — «Просчитать» неактивна', async () => {
  setup({ planningGet: vi.fn().mockResolvedValue(viewOf(['a1', 'a2', 'a3', 'a4', 'a5'])) });
  await openPlanning();
  expect(compute().disabled).toBe(true);
});

it('две быстрые правки strikeDraw сохраняются обе, по порядку', async () => {
  const { client, win } = setup({ planningGet: vi.fn().mockResolvedValue(viewOf([])) });
  await openPlanning().catch(() => undefined);
  act(() => {
    win.send({ type: 'strikeDraw', arrows: [arrow('a1')] });
    win.send({ type: 'strikeDraw', arrows: [arrow('a1'), arrow('a2')] });
  });
  await waitFor(() => expect(client.planningSaveArrows).toHaveBeenCalledTimes(2));
  expect(client.planningSaveArrows.mock.calls[1]![2]).toEqual([arrow('a1'), arrow('a2')]);
});

it('удаление применяется к последнему набору, а не к устаревшему', async () => {
  const { client } = setup({ planningGet: vi.fn().mockResolvedValue(viewOf(['a1', 'a2', 'a3'])) });
  await openPlanning();
  fireEvent.click(screen.getByRole('button', { name: 'Удалить Вар. 1' }));
  fireEvent.click(screen.getByRole('button', { name: 'Удалить Вар. 2' }));
  await waitFor(() => expect(client.planningSaveArrows).toHaveBeenCalledTimes(2));
  expect(client.planningSaveArrows.mock.calls[1]![2].map((a: { id: string }) => a.id)).toEqual(['a3']);
});

it('двойное нажатие «Просчитать» вызывает planningCompute один раз', async () => {
  const planningCompute = vi.fn().mockReturnValue(new Promise(() => undefined));
  setup({ planningGet: two(), planningCompute });
  await openPlanning();
  fireEvent.click(compute());
  fireEvent.click(compute());
  await waitFor(() => expect(planningCompute).toHaveBeenCalledTimes(1));
  expect(planningCompute).toHaveBeenCalledTimes(1);
});

it('размонтирование во время расчёта прерывает запрос', async () => {
  const planningCompute = vi.fn().mockReturnValue(new Promise(() => undefined));
  const { view } = setup({ planningGet: two(), planningCompute });
  await openPlanning();
  fireEvent.click(compute());
  await waitFor(() => expect(planningCompute).toHaveBeenCalled());
  const signal = planningCompute.mock.calls[0]![3] as AbortSignal;
  expect(signal.aborted).toBe(false);
  view.unmount();
  expect(signal.aborted).toBe(true);
});

it('strikeDraw во время расчёта отклонён: текст и повторная рассылка состояния', async () => {
  const planningCompute = vi.fn().mockReturnValue(new Promise(() => undefined));
  const { client, win, seen } = setup({ planningGet: two(), planningCompute });
  await openPlanning();
  fireEvent.click(compute());
  await waitFor(() => expect(planningCompute).toHaveBeenCalled());
  const before = seen.length;
  act(() => win.send({ type: 'strikeDraw', arrows: [arrow('a1')] }));
  await screen.findByText('Нанесение недоступно во время расчёта');
  expect(client.planningSaveArrows).not.toHaveBeenCalled();
  expect(seen.slice(before).some((m) => m.type === 'strikeState' && m.stage === 'COMPUTING')).toBe(true);
});

it('заблокированное окно: подсказка про всплывающие окна', async () => {
  const windows = { open: vi.fn().mockResolvedValue(undefined), isOpen: () => false, focus: vi.fn(), closeAll: vi.fn() };
  setup({}, windows);
  await openPlanning();
  fireEvent.click(screen.getByRole('button', { name: 'Раскрыть экраны 2 и 3' }));
  await screen.findByText(/Окно не открылось — разрешите всплывающие окна/);
});


it('initialSession открывает этап нанесения сразу, с «Сутки 2»', async () => {
  const day2 = viewOf(['a1']);
  const planningGet = vi.fn().mockResolvedValue({ ...day2, record: { ...day2.record, dayIndex: 2 } });
  const card = { id: 'e1', title: 'Белгород', state: 'SEALED' } as unknown as ExerciseCard;
  const client = { list: vi.fn().mockResolvedValue([card]), getCard: vi.fn().mockResolvedValue(card), planningGet };
  render(<StrikePlanningTab client={client as unknown as KshviClient} scenarioInfo={() => info} initialSession={{ exerciseId: 'e1', sessionId: 's1' }} />);
  expect(await screen.findByText('Сутки 2')).toBeTruthy();
  expect(await screen.findByText('Овладеть рубежом Н')).toBeTruthy();
  expect(planningGet).toHaveBeenCalledWith('e1', 's1');
  expect(screen.queryByRole('button', { name: 'Открыть планирование' })).toBeNull();
});

const okResult = (arrowId: string) => ({ arrowId, rows: {}, potential: { own: [1, 1], enemy: [1, 1], directionRatio: [null, null] }, breakdowns: { start: {}, end: {} }, achievedLine: [], lineTakenAt: null, mainEffort: null, timeline: [] }) as never;

it('после расчёта выбор не подставляется; выбор и развёртка другого варианта переключают экран 3', async () => {
  const results = [okResult('a1'), okResult('a2')];
  const { win, seen } = setup({ planningGet: vi.fn().mockResolvedValue(viewOf(['a1', 'a2'], [], results)) });
  await openResults();
  const last = () => [...seen].reverse().find((m) => m.type === 'strikeState') as Extract<CommandBusMsg, { type: 'strikeState' }>;
  await waitFor(() => expect(last()?.stage).toBe('RESULTS'));
  expect(last().selectedArrowId).toBeNull();
  act(() => win.send({ type: 'strikeBreakdown', arrowId: 'a1', open: true }));
  await waitFor(() => expect(last().breakdown?.arrowId).toBe('a1'));
  act(() => win.send({ type: 'strikeSelect', arrowId: 'a2' }));
  await waitFor(() => expect(last().selectedArrowId).toBe('a2'));
  expect(last().breakdown).toBeNull();
});

it('«Изменить варианты» возвращает к нанесению', async () => {
  const results = [okResult('a1'), okResult('a2')];
  setup({ planningGet: vi.fn().mockResolvedValue(viewOf(['a1', 'a2'], [], results)) });
  await openResults();
  fireEvent.click(screen.getByRole('button', { name: 'Изменить варианты' }));
  expect(await screen.findByRole('button', { name: 'Просчитать' })).toBeTruthy();
});

it('при открытых окнах встроенные панели 2 и 3 не монтируются', async () => {
  const windows = { open: vi.fn().mockResolvedValue(undefined), isOpen: vi.fn().mockReturnValue(true), focus: vi.fn(), closeAll: vi.fn().mockResolvedValue(undefined) };
  setup({}, windows);
  await openPlanning();
  fireEvent.click(screen.getByRole('button', { name: 'Раскрыть экраны 2 и 3' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: '2' })).toBeNull());
  expect(screen.queryByRole('button', { name: '3' })).toBeNull();
});

it('«На весь экран» разворачивает раздел, «Свернуть» и Esc возвращают', async () => {
  setup({});
  await openPlanning();
  const section = () => screen.getByLabelText('Планирование удара');
  expect(section().className).not.toContain('strike-tab--expanded');
  fireEvent.click(screen.getByRole('button', { name: 'На весь экран' }));
  expect(section().className).toContain('strike-tab--expanded');
  fireEvent.click(screen.getByRole('button', { name: 'Свернуть' }));
  expect(section().className).not.toContain('strike-tab--expanded');
  fireEvent.click(screen.getByRole('button', { name: 'На весь экран' }));
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(section().className).not.toContain('strike-tab--expanded');
});

it('вкладка по полномочиям: нужны и проведение, и решения командующего', () => {
  expect(canPlanStrike(['exercise:conduct', 'command:decide'])).toBe(true);
  expect(canPlanStrike(['exercise:conduct', 'TRUTH_READ'])).toBe(false);
  expect(canPlanStrike(['command:decide', 'exercise:read'])).toBe(false);
  expect(canPlanStrike([])).toBe(false);
});

it('сводка командного режима из проекции карточки: режимы, играемые стороны, цвет', () => {
  const card = {
    id: 'e1', revision: 2,
    revisions: [{ revision: 2, payload: { commandSummary: {
      modes: ['TEAM_VS_COMPUTER'],
      sides: [{ sideId: 's-n', title: 'Север', color: 'blue', playable: true }, { sideId: 's-s', title: 'Юг', color: 'red', playable: true }, { sideId: 's-x', title: 'Наблюдатели', color: null, playable: false }],
    } } }],
  } as unknown as ExerciseCard;
  const summary = strikeSummaryOf(card)!;
  expect(summary.modes).toEqual(['TEAM_VS_COMPUTER']);
  expect(summary.sides).toEqual([{ sideId: 's-n', title: 'Север' }, { sideId: 's-s', title: 'Юг' }]);
  expect(summary.isBlue('s-n')).toBe(true);
  expect(summary.isBlue('s-s')).toBe(false);
  expect(strikeSummaryOf({ id: 'e2', revision: 1, revisions: [{ revision: 1, payload: {} }] } as unknown as ExerciseCard)).toBeNull();
});

it('командующий со стороной видит в выборе только свою сторону', async () => {
  const card = { id: 'e1', title: 'Белгород', state: 'SEALED' } as unknown as ExerciseCard;
  const client = { list: vi.fn().mockResolvedValue([card]), getCard: vi.fn().mockResolvedValue(card) };
  const both: StrikeScenarioInfo = { modes: ['TEAM_VS_COMPUTER'], sides: [{ sideId: 'blue', title: 'Синие' }, { sideId: 'red', title: 'Красные' }], isBlue: (s) => s === 'blue' };
  render(<StrikePlanningTab client={client as unknown as KshviClient} scenarioInfo={() => both} ownSideId="blue" />);
  fireEvent.click(await screen.findByRole('button', { name: /Белгород/ }));
  expect(screen.getByRole('button', { name: 'Синие' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Красные' })).toBeNull();
  cleanup();
  render(<StrikePlanningTab client={client as unknown as KshviClient} scenarioInfo={() => both} />);
  fireEvent.click(await screen.findByRole('button', { name: /Белгород/ }));
  expect(screen.getByRole('button', { name: 'Красные' })).toBeTruthy();
});

it('падение встроенного экрана 2 не роняет вкладку: экран показывает причину, экран 1 жив', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    setup();
    await openPlanning();
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    const broken = await screen.findByRole('alert');
    expect(broken.textContent).toContain('карта упала');
    fireEvent.click(screen.getByRole('button', { name: '1' }));
    expect(screen.getByText('Овладеть рубежом Н')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Просчитать' })).toBeTruthy();
  } finally {
    log.mockRestore();
  }
});
