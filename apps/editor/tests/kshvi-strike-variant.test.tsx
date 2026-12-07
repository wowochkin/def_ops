// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { memoryCommandBus, type CommandBusMsg } from '../src/modern/kshvi/command/command-bus';
import { readRoomSide } from '../src/modern/kshvi/command/room-side';
import type { ExerciseCard, KshviClient, PlanningView } from '../src/modern/kshvi/kshvi-api';
import { PotentialBreakdown } from '../src/modern/kshvi/strike/PotentialBreakdown';
import { StrikePlanningTab, type StrikeScenarioInfo } from '../src/modern/kshvi/strike/StrikePlanningTab';
import { StrikeScreenWindow } from '../src/modern/kshvi/strike/StrikeScreenWindow';
import { strikeStateMsg, type StrikeState } from '../src/modern/kshvi/strike/strike-sync';

afterEach(() => { cleanup(); sessionStorage.clear(); });

const bd = (tank: number, total: number) => ({
  rows: [{ typeId: 't72', title: 'Т-72', weaponClass: 'TANK' as const, ready: tank, coefficient: 1, contribution: tank }],
  personnel: { strength: 5000, coefficientPer1000: 4, contribution: 20 },
  base: tank + 20,
  corrections: { morale: 0.85, supply: 1, comms: 1, fatigue: 1 },
  total,
});

const result = (arrowId: string) => ({
  arrowId, rows: { 'enemy.guessed': 'да', 'enemy.effort': 'Белгородское' },
  potential: { own: [100, 80], enemy: [60, 30], directionRatio: [null, null] },
  breakdowns: {
    start: { side: bd(70, 120), enemySide: bd(35, 70), strike: bd(60, 100), secondEchelon: bd(10, 20), defense: bd(30, 60) },
    end: { side: bd(50, 100), enemySide: bd(15, 40), strike: bd(40, 80), secondEchelon: bd(10, 20), defense: bd(10, 30) },
  },
  achievedLine: [], lineTakenAt: null,
  mainEffort: { reasons: ['Сосредоточились у Белгорода'], directionId: 'd1', reserveUnitIds: [] },
  timeline: [{ at: '2030-01-01T09:00:00Z', text: 'Начата огневая подготовка' }],
});

const unit = (id: string, name: string) => ({ id, name, position: [36, 50] as [number, number] });
const arrow = (id: string) => ({ id, label: id, points: [[36, 50], [37, 51]] as [number, number][] });

function viewOf(results: unknown[]): PlanningView {
  return {
    record: {
      organizationId: 'o', sessionId: 's1', exerciseId: 'e1', sideId: 'blue', phase: 'PLANNING', dayIndex: 0,
      dayStartAt: '2030-01-01T06:00:00Z', arrows: [arrow('a1'), arrow('a2')], results,
      summary: null, best: null, acceptedArrowId: null, updatedAt: '2030-01-01T06:00:00Z',
    },
    issues: [],
    enemy: { sideIds: ['red'], potential: { low: 1, mid: 2, high: 3 }, confidence: 0.5, byClass: { COMBAT: 1, SUPPLY: 1, COMMAND_POST: 1, UNKNOWN: 1 } },
    own: { potential: 100, byClass: { personnel: 1 } as never },
    dayTask: { line: null, label: 'Овладеть рубежом Н' },
    formations: {
      a1: { strike: [unit('u1', '1-я бригада')], echelon: [unit('u2', '2-я бригада')], reserve: [unit('u3', 'Резервный полк')], fires: [unit('u4', 'Артполк')], dayLine: null },
    },
  } as unknown as PlanningView;
}

const results = [result('a1'), { arrowId: 'a2', failed: 'нет пути' }];

function stateOf(over: Partial<StrikeState> = {}): StrikeState {
  return { sessionId: 's1', sideId: 'blue', stage: 'RESULTS', view: viewOf(results), selectedArrowId: 'a1', progress: {}, notes: [], ...over };
}

function mountWindow(state: StrikeState) {
  const [host, win] = memoryCommandBus();
  const seen: CommandBusMsg[] = [];
  host.on((m) => { seen.push(m); if (m.type === 'strikeHello') host.send(strikeStateMsg(state)); });
  render(<StrikeScreenWindow windowRef={{ screen: 3, exerciseId: 'e1', sessionId: 's1', sideId: 'blue', mode: 'strike' }} bus={win} />);
  return { host, seen };
}

it('показывает замысел, оборону, ход суток и развёртку потенциала', async () => {
  mountWindow(stateOf());
  await screen.findByText('1-я бригада');
  expect(screen.getByText('Резервный полк')).toBeTruthy();
  expect(screen.getByText('Артполк')).toBeTruthy();
  expect(screen.getByText('Сосредоточились у Белгорода')).toBeTruthy();
  expect(screen.getByText(/Начата огневая подготовка/)).toBeTruthy();
  expect(screen.getByText('× МПС')).toBeTruthy();
  expect(screen.getByText('×0,85')).toBeTruthy();
  expect(screen.getByText(/Начало → конец суток: 120,0 → 100,0 \(−17%\)\. Больше всего потеряно: Танки/)).toBeTruthy();
});

it('rowId pot.enemy.start переключает сторону и момент', async () => {
  mountWindow(stateOf({ breakdown: { arrowId: 'a1', rowId: 'pot.enemy.start' } }));
  await screen.findByText('1-я бригада');
  expect(screen.getByRole('button', { name: 'Противник' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: 'Начало суток' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: 'Оборона на направлении' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Вся сторона' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Наши силы' }));
  expect(screen.getByRole('button', { name: 'Второй эшелон' })).toBeTruthy();
});

it('новое состояние без нового запроса переключатели не сбрасывает', async () => {
  const [host, win] = memoryCommandBus();
  const state = stateOf({ breakdown: { arrowId: 'a1', rowId: 'pot.own.end', seq: 1 } });
  host.on((m) => { if (m.type === 'strikeHello') host.send(strikeStateMsg(state)); });
  render(<StrikeScreenWindow windowRef={{ screen: 3, exerciseId: 'e1', sessionId: 's1', sideId: 'blue', mode: 'strike' }} bus={win} />);
  await screen.findByText('1-я бригада');
  fireEvent.click(screen.getByRole('button', { name: 'Противник' }));
  act(() => { host.send(strikeStateMsg({ ...state, breakdown: { arrowId: 'a1', rowId: 'pot.own.end', seq: 1 }, notes: [{ arrowId: 'a1', at: 1, text: 'x' }] })); });
  expect(screen.getByRole('button', { name: 'Противник' }).getAttribute('aria-pressed')).toBe('true');
  act(() => { host.send(strikeStateMsg({ ...state, breakdown: { arrowId: 'a1', rowId: 'pot.own.end', seq: 2 } })); });
  expect(screen.getByRole('button', { name: 'Наши силы' }).getAttribute('aria-pressed')).toBe('true');
});

it('компонент развёртки: итог и разница', () => {
  render(<PotentialBreakdown start={bd(60, 100)} end={bd(40, 80)} moment="end" />);
  expect(screen.getByText('Танки')).toBeTruthy();
  expect(screen.getByText('60 → 40')).toBeTruthy();
});

it('направление основных усилий — человеческое название; служебного кода на экране нет', async () => {
  mountWindow(stateOf());
  expect((await screen.findByText('Белгородское')).tagName).toBe('STRONG');
  expect(document.body.textContent).not.toContain('d1');
  cleanup();
  const coded = { ...result('a1'), rows: { 'enemy.guessed': 'нет', 'enemy.effort': 'dir-red-akhtyrka' } };
  mountWindow(stateOf({ view: viewOf([coded, { arrowId: 'a2', failed: 'нет пути' }]) }));
  await screen.findByText('не определены');
  expect(document.body.textContent).not.toContain('dir-');
});

it('развёртка: «в строю» — целые числа без хвостов, классы техники — по-русски', () => {
  const long = { ...bd(934.7835167530061, 100), rows: [{ typeId: 'ifv', title: 'БМП-2', weaponClass: 'IFV' as const, ready: 1438.2783891766867, coefficient: 0.5, contribution: 719 }] };
  render(<PotentialBreakdown start={long} end={long} moment="end" />);
  expect(screen.getByText('БМП')).toBeTruthy();
  expect(screen.getByText(/^1\s438 → 1\s438$/)).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/\d\.\d{4,}/);
  expect(document.body.textContent).not.toContain('IFV');
});

it('«Принять» шлёт strikeAccept; блокировка на время запроса и для неудачного варианта', async () => {
  const { seen } = mountWindow(stateOf());
  fireEvent.click(await screen.findByRole('button', { name: 'Принять вариант и начать КШВИ' }));
  expect(seen).toContainEqual({ type: 'strikeAccept', arrowId: 'a1' });
  cleanup();
  mountWindow(stateOf({ accept: { busy: true, error: null } }));
  expect((await screen.findByRole('button', { name: 'Принять вариант и начать КШВИ' }) as HTMLButtonElement).disabled).toBe(true);
  cleanup();
  mountWindow(stateOf({ selectedArrowId: 'a2', accept: { busy: false, error: '409: уже принят' } }));
  expect(await screen.findByText(/нет пути/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Принять вариант и начать КШВИ' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText('409: уже принят')).toBeTruthy();
});

const info: StrikeScenarioInfo = { modes: ['TEAM_VS_COMPUTER'], sides: [{ sideId: 'blue', title: 'Синие' }], isBlue: (s) => s === 'blue' };

async function openTab(over: Record<string, unknown> = {}) {
  const card = { id: 'e1', title: 'Белгород', state: 'SEALED' } as unknown as ExerciseCard;
  const client = {
    list: vi.fn().mockResolvedValue([card]), getCard: vi.fn().mockResolvedValue(card),
    planningStart: vi.fn().mockResolvedValue({ exerciseId: 'e1', sessionId: 's1' }),
    planningGet: vi.fn().mockResolvedValue(viewOf(results)),
    planningAccept: vi.fn().mockResolvedValue(viewOf(results)),
    ...over,
  };
  const [host, win] = memoryCommandBus();
  const windows = { open: vi.fn(), isOpen: vi.fn(), focus: vi.fn(), closeAll: vi.fn().mockResolvedValue(undefined) };
  const onAccepted = vi.fn().mockResolvedValue(undefined);
  render(<StrikePlanningTab client={client as unknown as KshviClient} scenarioInfo={() => info} bus={host} windows={windows} onAccepted={onAccepted} />);
  fireEvent.click(await screen.findByRole('button', { name: /Белгород/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Синие' }));
  fireEvent.click(screen.getByRole('button', { name: 'Открыть планирование' }));
  await waitFor(() => expect(client.planningGet).toHaveBeenCalled());
  return { client, win, windows, onAccepted };
}

it('экран 1: strikeAccept → planningAccept, сторона сеанса, переход в «Проведение», окна экранов не закрываются', async () => {
  const { client, win, windows, onAccepted } = await openTab();
  await screen.findByRole('button', { name: 'Выбрать Вар. 1' });
  win.send({ type: 'strikeAccept', arrowId: 'a1' });
  await waitFor(() => expect(onAccepted).toHaveBeenCalledWith({ exerciseId: 'e1', sessionId: 's1' }));
  expect(client.planningAccept).toHaveBeenCalledWith('e1', 's1', 'a1');
  expect(readRoomSide('s1')).toBe('blue');
  expect(windows.closeAll).not.toHaveBeenCalled();
});

it('экран 1: отказ сервера показывается текстом, переход не выполняется', async () => {
  const { win, onAccepted } = await openTab({ planningAccept: vi.fn().mockRejectedValue(new Error('Вариант уже принят')) });
  await screen.findByRole('button', { name: 'Выбрать Вар. 1' });
  win.send({ type: 'strikeAccept', arrowId: 'a1' });
  expect((await screen.findAllByText('Вариант уже принят')).length).toBeGreaterThan(0);
  expect(onAccepted).not.toHaveBeenCalled();
});

it('экран 1: неудачный вариант и уже принятый не принимаются', async () => {
  const { client, win, onAccepted } = await openTab();
  await screen.findByRole('button', { name: 'Выбрать Вар. 1' });
  win.send({ type: 'strikeAccept', arrowId: 'a2' });
  expect((await screen.findAllByText(/нельзя/)).length).toBeGreaterThan(0);
  expect(client.planningAccept).not.toHaveBeenCalled();
  expect(onAccepted).not.toHaveBeenCalled();
});

it('экран 1: двойное нажатие даёт один planningAccept', async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => { release = r; });
  const { client, win, onAccepted } = await openTab({ planningAccept: vi.fn().mockImplementation(async () => { await gate; return viewOf(results); }) });
  await screen.findByRole('button', { name: 'Выбрать Вар. 1' });
  win.send({ type: 'strikeAccept', arrowId: 'a1' });
  win.send({ type: 'strikeAccept', arrowId: 'a1' });
  release();
  await waitFor(() => expect(onAccepted).toHaveBeenCalledTimes(1));
  expect(client.planningAccept).toHaveBeenCalledTimes(1);
});

it('экран 1: принято, но переход не удался — повтор только переход', async () => {
  const card = { id: 'e1', title: 'Белгород', state: 'SEALED' } as unknown as ExerciseCard;
  const planningAccept = vi.fn().mockResolvedValue(viewOf(results));
  const client = {
    list: vi.fn().mockResolvedValue([card]), getCard: vi.fn().mockResolvedValue(card),
    planningStart: vi.fn().mockResolvedValue({ exerciseId: 'e1', sessionId: 's1' }),
    planningGet: vi.fn().mockResolvedValue(viewOf(results)), planningAccept,
  };
  const [host, win] = memoryCommandBus();
  const windows = { open: vi.fn(), isOpen: vi.fn(), focus: vi.fn(), closeAll: vi.fn().mockResolvedValue(undefined) };
  const onAccepted = vi.fn().mockRejectedValueOnce(new Error('сеть')).mockResolvedValue(undefined);
  render(<StrikePlanningTab client={client as unknown as KshviClient} scenarioInfo={() => info} bus={host} windows={windows} onAccepted={onAccepted} />);
  fireEvent.click(await screen.findByRole('button', { name: /Белгород/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Синие' }));
  fireEvent.click(screen.getByRole('button', { name: 'Открыть планирование' }));
  await screen.findByRole('button', { name: 'Выбрать Вар. 1' });
  win.send({ type: 'strikeAccept', arrowId: 'a1' });
  expect(await screen.findByText('Принято, но не удалось открыть Проведение')).toBeTruthy();
  win.send({ type: 'strikeAccept', arrowId: 'a1' });
  await waitFor(() => expect(onAccepted).toHaveBeenCalledTimes(2));
  expect(planningAccept).toHaveBeenCalledTimes(1);
});

it('развёртка по стороне с запасами сходится с итогом: остаток поправок по частям показан строкой', () => {
  const side = {
    rows: [
      { typeId: 't72', title: 'Т-72', weaponClass: 'TANK' as const, ready: 100, coefficient: 1, contribution: 100 },
      { typeId: 'pool:uav', title: 'Беспилотники стороны', weaponClass: 'UAV' as const, ready: 40, coefficient: 0.5, contribution: 20 },
    ],
    personnel: { strength: 12500, coefficientPer1000: 0.8, contribution: 10 },
    base: 110,
    corrections: { morale: 0.9, supply: 1, comms: 1, fatigue: 1 },
    total: 125,
  };
  render(<PotentialBreakdown start={side} end={side} moment="start" />);
  const row = screen.getByText('Поправки по частям сверх средневзвешенных').closest('tr')!;
  expect(row.textContent).toContain('+6,0');
  expect(screen.getByText('+ запасы стороны (без поправок)').closest('tr')!.textContent).toContain('20,0');
});

it('без выбранного варианта экран 3 просит выбрать и не предлагает принять', async () => {
  mountWindow(stateOf({ selectedArrowId: null }));
  expect(await screen.findByText('Выберите вариант на экране 1 или 2')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Принять вариант и начать КШВИ' })).toBeNull();
});
