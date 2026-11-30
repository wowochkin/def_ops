// @vitest-environment happy-dom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultCommandScenario } from '@def-ops/kshvi/command';
import { emptyPreparationDraft, validatePreparationDraft, type PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { ExerciseClient, type ExerciseCard, type ExerciseSession } from '../src/modern/kshvi/kshvi-api';
import { KshviView } from '../src/modern/kshvi/KshviView';
import { CommandModeSelect } from '../src/modern/kshvi/command/CommandModeSelect';
import { writeRoomSide } from '../src/modern/kshvi/command/room-side';
import { sideProjection } from './kshvi-command-fixtures';

const AT = '2030-01-01T06:00:00Z';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function launchReadyDraft(command?: PreparationDraft['command']): PreparationDraft {
  const base = emptyPreparationDraft(AT);
  return command ? validatePreparationDraft({ ...base, command }) : validatePreparationDraft(base);
}

function exerciseCard(over: Partial<ExerciseCard> & { draft: PreparationDraft }): ExerciseCard {
  const { draft, ...rest } = over;
  return {
    id: 'e1',
    title: 'Учение',
    revision: 2,
    state: 'SEALED',
    validation: 'OK',
    scale: 'operational',
    purpose: 'planned',
    ownerId: 'u1',
    startsAt: null,
    endsAt: null,
    readiness: 100,
    archivedAt: null,
    createdAt: AT,
    updatedAt: AT,
    lastSessionId: null,
    payloadAccess: 'FULL',
    sessions: [],
    revisions: [{
      id: 'r2',
      exerciseId: 'e1',
      revision: 2,
      state: 'SEALED',
      payload: { preparation: draft },
      createdAt: AT,
      createdBy: 'u1',
      supersedesId: null,
      sha256: 'a'.repeat(64),
      sealedArtifact: {
        schemaVersion: 1,
        id: 'e1',
        revision: 2,
        state: 'SEALED',
        scenario: {},
        scenarioSha256: 'a'.repeat(64),
        initialMap: {
          state: 'APPROVED',
          sha256: 'a'.repeat(64),
          environment: { snapshotId: 'snap', manifestSha256: 'a'.repeat(64), bounds: [0, 0, 1, 1] },
        } as never,
        environmentSnapshot: { manifestSha256: 'a'.repeat(64), contentRef: null, autonomous: true },
        hashes: {} as never,
        confirmations: [],
        rehearsal: { schemaVersion: 1, id: 'rh', scenarioSha256: 'a'.repeat(64), full: true, isolated: true, status: 'PASSED', eventLogId: 'e', officialEventLogId: 'e', checks: {} },
        rehearsalSha256: 'a'.repeat(64),
        sealedAt: AT,
      },
    }],
    ...rest,
  } as ExerciseCard;
}

const libraryItem = {
  id: 'e1',
  title: 'Учение',
  revision: 2,
  state: 'SEALED' as const,
  validation: 'OK' as const,
  scale: 'operational' as const,
  purpose: 'planned' as const,
  ownerId: 'u1',
  startsAt: null,
  endsAt: null,
  readiness: 100,
  archivedAt: null,
  createdAt: AT,
  updatedAt: AT,
  lastSessionId: null,
};

function walkTsFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) files.push(...walkTsFiles(path));
    else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) files.push(path);
  }
  return files;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  class FakeEventSource {
    addEventListener() { /* test stub */ }
    close() { /* test stub */ }
  }
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('CommandModeSelect: режимы из сценария, вход после выбора режима и стороны', () => {
  const onChoose = vi.fn();
  render(<CommandModeSelect modes={['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM']} sides={[{ sideId: 'blue', title: 'Синие' }, { sideId: 'red', title: 'Красные' }]} onChoose={onChoose} />);
  const enter = screen.getByRole('button', { name: 'Войти в комнату' });
  expect((enter as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Команда против компьютера' }));
  fireEvent.click(screen.getByRole('button', { name: 'Синие' }));
  fireEvent.click(enter);
  expect(onChoose).toHaveBeenCalledWith({ mode: 'TEAM_VS_COMPUTER', sideId: 'blue' });
});

it('CommandModeSelect: режима нет в сценарии — кнопки нет; fixedMode — только сторона', () => {
  const onChoose = vi.fn();
  const { rerender } = render(<CommandModeSelect modes={['TEAM_VS_COMPUTER']} sides={[{ sideId: 'blue', title: 'Синие' }]} onChoose={onChoose} />);
  expect(screen.queryByRole('button', { name: 'Команда против команды' })).toBeNull();
  rerender(<CommandModeSelect modes={[]} fixedMode="TEAM_VS_COMPUTER" sides={[{ sideId: 'red', title: 'Красные' }]} onChoose={onChoose} />);
  expect(screen.queryByRole('button', { name: 'Команда против компьютера' })).toBeNull();
  expect(screen.getByText('Вторую сторону ведут агенты системы')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Красные' }));
  fireEvent.click(screen.getByRole('button', { name: 'Войти в комнату' }));
  expect(onChoose).toHaveBeenCalledWith({ mode: 'TEAM_VS_COMPUTER', sideId: 'red' });
});

it('запуск сценария с разделом command не создаёт сеанс до выбора режима', async () => {
  const createBodies: unknown[] = [];
  const commandDraft = launchReadyDraft(defaultCommandScenario(emptyPreparationDraft(AT)));
  const commandCard = exerciseCard({ draft: commandDraft });
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url.includes('/auth/me')) return json({ userId: 'cmd', activeRole: 'COMMANDER', organizationId: 'o1', authorities: ['exercise:read', 'exercise:conduct', 'command:decide', 'command:area'] });
    if (url.endsWith('/exercises') || url.includes('/exercises?')) return json({ items: [libraryItem] });
    if (url.endsWith('/exercises/e1') && method === 'GET') return json(commandCard);
    if (url.endsWith('/exercises/e1/sessions') && method === 'POST') {
      createBodies.push(JSON.parse(String(init?.body)));
      const body = createBodies.at(-1) as { commandMode?: string };
      return json({
        id: 's-cmd', exerciseId: 'e1', scenarioRevisionId: 'r2', revision: 2, state: 'ACTIVE', mode: 'NETWORK', authority: 'SERVER',
        confirmedRevision: 0, createdBy: 'cmd', createdAt: AT, commandMode: body.commandMode ?? null,
      }, 201);
    }
    if (url.includes('/command/projection')) return json(sideProjection());
    if (url.endsWith('/exercises/e1/participant-roster')) return json({ revision: 1, items: [], candidates: [] });
    if (url.endsWith('/environment/atlases')) return json([]);
    if (url.endsWith('/symbols/catalog')) return json({ set: { symbols: [] } });
    if (url.includes('/environment/snapshots/snap')) {
      return json({
        id: 'snap', manifestSha256: 'a'.repeat(64), region: { bounds: [0, 0, 1, 1] }, capturedAt: AT,
      });
    }
    throw new Error(`Неожиданный запрос ${method} ${url}`);
  });
  const client = new ExerciseClient({ fetch: fetcher, csrfToken: () => 'csrf' });
  render(<KshviView client={client} role="COMMANDER" authorities={['exercise:read', 'exercise:conduct', 'command:decide', 'command:area']} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Запустить учение Учение' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(await screen.findByRole('heading', { name: 'Проверка перед запуском' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Запустить учение' }));
  expect(await screen.findByRole('heading', { name: 'Выбор режима проведения' })).toBeTruthy();
  expect(createBodies).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Команда против компьютера' }));
  fireEvent.click(screen.getByRole('button', { name: 'Синие' }));
  fireEvent.click(screen.getByRole('button', { name: 'Войти в комнату' }));
  await waitFor(() => expect(createBodies).toEqual([{ revision: 2, commandMode: 'TEAM_VS_COMPUTER' }]));
  expect(await screen.findByRole('heading', { name: 'Командная комната' })).toBeTruthy();
});

it('запуск обычного сценария: createSession без commandMode, прежнее рабочее место руководителя', async () => {
  const createBodies: unknown[] = [];
  const legacyCard = {
    id: 'e1', title: 'Учение', revision: 2, state: 'SEALED', validation: 'OK', scale: 'operational', purpose: 'planned',
    ownerId: 'leader-1', startsAt: null, endsAt: null, readiness: 100, archivedAt: null, createdAt: AT, updatedAt: AT,
    lastSessionId: null, payloadAccess: 'PROJECTED', revisions: [], sessions: [],
  } satisfies ExerciseCard;
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url.includes('/auth/me')) return json({ userId: 'leader', activeRole: 'LEADER', organizationId: 'o1', authorities: ['exercise:read', 'exercise:conduct', 'TRUTH_READ'] });
    if (url.endsWith('/exercises') || url.includes('/exercises?')) return json({ items: [libraryItem] });
    if (url.endsWith('/exercises/e1')) return json(legacyCard);
    if (url.endsWith('/exercises/e1/sessions') && method === 'POST') {
      createBodies.push(JSON.parse(String(init?.body)));
      return json({
        id: 's1', exerciseId: 'e1', scenarioRevisionId: 'r2', revision: 2, state: 'ACTIVE', mode: 'NETWORK', authority: 'SERVER',
        confirmedRevision: 0, createdBy: 'leader', createdAt: AT, commandMode: null,
      }, 201);
    }
    if (url.includes('/sessions/s1/projection')) {
      return json({
        perspective: 'TRUTH',
        session: { id: 's1', exerciseId: 'e1', revision: 2, state: 'ACTIVE', confirmedRevision: 0, commandMode: null },
        domains: {
          EventFeed: { status: 'KNOWN', items: [] },
          Map: { status: 'KNOWN', summary: 'Карта', snapshotId: 'snap', sha256: 'a'.repeat(64), markerCount: 1 },
          Documents: { status: 'KNOWN', summary: 'Нет документов', items: [] },
        },
        reference: { status: 'KNOWN' },
      });
    }
    if (url.endsWith('/environment/atlases')) return json([]);
    if (url.endsWith('/symbols/catalog')) return json({ set: { symbols: [] } });
    throw new Error(`Неожиданный запрос ${method} ${url}`);
  });
  const client = new ExerciseClient({ fetch: fetcher, csrfToken: () => 'csrf' });
  render(<KshviView client={client} role="LEADER" authorities={['exercise:read', 'exercise:conduct', 'TRUTH_READ']} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Запустить учение Учение' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(await screen.findByRole('heading', { name: 'Проверка перед запуском' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Запустить учение' }));
  expect(await screen.findByRole('heading', { name: 'Руководитель учения' })).toBeTruthy();
  expect(createBodies).toEqual([{ revision: 2 }]);
  expect(createBodies[0]).not.toHaveProperty('commandMode');
});

function commandSessionClient(
  role: string,
  authorities: readonly string[],
  session: ExerciseSession,
  card: ExerciseCard,
): ExerciseClient {
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url.includes('/auth/me')) return json({ userId: 'u1', activeRole: role, organizationId: 'o1', authorities });
    if (url.endsWith('/exercises') || url.includes('/exercises?')) return json({ items: [{ ...libraryItem, lastSessionId: session.id, lastSessionState: session.state }] });
    if (url.endsWith('/exercises/e1')) return json({ ...card, lastSessionId: session.id, lastSessionState: session.state });
    if (url.endsWith(`/exercises/e1/sessions/${session.id}`)) return json(session);
    if (url.includes('/command/projection')) return json(sideProjection());
    if (url.endsWith('/exercises/e1/participant-roster')) return json({ revision: 1, items: [], candidates: [] });
    if (url.includes(`/sessions/${session.id}/projection`)) {
      return json({
        perspective: 'TRUTH',
        session,
        domains: {
          EventFeed: { status: 'KNOWN', items: [] },
          Map: { status: 'KNOWN', summary: 'Карта', snapshotId: 'snap', sha256: 'a'.repeat(64), markerCount: 1 },
          Documents: { status: 'KNOWN', summary: 'Нет документов', items: [] },
        },
        reference: { status: 'KNOWN' },
      });
    }
    if (url.endsWith('/environment/atlases')) return json([]);
    if (url.endsWith('/symbols/catalog')) return json({ set: { symbols: [] } });
    throw new Error(`Неожиданный запрос ${method} ${url}`);
  });
  return new ExerciseClient({ fetch: fetcher, csrfToken: () => 'csrf' });
}

const commandSession: ExerciseSession = {
  id: 's1',
  exerciseId: 'e1',
  scenarioRevisionId: 'r2',
  revision: 2,
  state: 'ACTIVE',
  mode: 'NETWORK',
  authority: 'SERVER',
  confirmedRevision: 0,
  createdBy: 'u1',
  createdAt: AT,
  commandMode: 'TEAM_VS_COMPUTER',
};

const commandCard = exerciseCard({ draft: launchReadyDraft(defaultCommandScenario(emptyPreparationDraft(AT))) });

it('командный сеанс: командующий — комната, директор — сообщение, техническая эксплуатация — прежнее рабочее место', async () => {
  writeRoomSide('s1', 'blue');
  const commander = commandSessionClient('COMMANDER', ['exercise:read', 'command:decide', 'command:area'], commandSession, commandCard);
  const commanderView = render(<KshviView client={commander} role="COMMANDER" authorities={['exercise:read', 'command:decide', 'command:area']} />);
  fireEvent.click(await commanderView.findByRole('button', { name: 'Открыть проведение Учение' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(await commanderView.findByRole('heading', { name: 'Командная комната' })).toBeTruthy();
  commanderView.unmount();
  localStorage.clear();
  sessionStorage.clear();
  writeRoomSide('s1', 'blue');

  const director = commandSessionClient('DIRECTOR', ['exercise:read', 'TRUTH_READ'], commandSession, commandCard);
  const directorView = render(<KshviView client={director} role="DIRECTOR" authorities={['exercise:read', 'TRUTH_READ']} />);
  fireEvent.click(await directorView.findByRole('button', { name: 'Открыть проведение Учение' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(await directorView.findByText(/Сеанс идёт в командном режиме/)).toBeTruthy();
  directorView.unmount();
  localStorage.clear();
  sessionStorage.clear();
  writeRoomSide('s1', 'blue');

  const tech = commandSessionClient('TECH_ADMIN', ['exercise:read', 'exercise:conduct'], commandSession, commandCard);
  const techView = render(<KshviView client={tech} role="TECH_ADMIN" authorities={['exercise:read', 'exercise:conduct']} />);
  fireEvent.click(await techView.findByRole('button', { name: 'Открыть проведение Учение' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(await techView.findByRole('heading', { name: 'Технический администратор' })).toBeTruthy();
});

it('командный сеанс не монтирует старый пульт: нет кнопок «Пауза», «Продолжить», «Скачок»', async () => {
  writeRoomSide('s1', 'blue');
  const client = commandSessionClient('COMMANDER', ['exercise:read', 'command:decide', 'command:area'], commandSession, commandCard);
  render(<KshviView client={client} role="COMMANDER" authorities={['exercise:read', 'command:decide', 'command:area']} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Открыть проведение Учение' }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  await screen.findByRole('heading', { name: 'Командная комната' });
  expect(screen.queryByRole('button', { name: 'Пауза' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Продолжить' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Скачок' })).toBeNull();
});

it('охранный тест: command/** не импортирует conduct/', () => {
  const root = resolve('apps/editor/src/modern/kshvi/command');
  for (const file of walkTsFiles(root)) {
    expect(readFileSync(file, 'utf8')).not.toMatch(/from ['"]\.\.\/conduct|from ['"]\.\.\/\.\.\/conduct/);
  }
});