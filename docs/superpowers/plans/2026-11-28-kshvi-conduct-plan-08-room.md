# Часть 08. Комната трёх экранов и ввод одной мышью — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** вкладка «Проведение» сеанса с режимом проведения открывает командную комнату из трёх окон — выбор режима и стороны, экран 1 в главном окне, экраны 2 и 3 во втором и третьем окне, каждое со своей подпиской на проекцию стороны, с восстановлением окна, с клавишами областей и экранов для одной клавиатуры и мыши и с недособранным решением, которое не теряется при передаче мыши; сеансы без режима проведения работают по-прежнему.

**Источник закреплений:** истина о закреплении областей за офицерами — на сервере (часть 04: команда `assignAreas`, `OperationState.areaAssignments`, `SideProjection.areaAssignments`). `RoomAreaAssignment` в окнах — производное от проекции; панель командующего меняет закрепление командой `assignAreas` через `commandDecision`, а не только по шине.

**Architecture:** главное окно (экран 1) и окна экранов 2 и 3 — отдельные окна редактора; окна экранов 2 и 3 открываются по шаблону `apps/editor/src/expo/windows.ts` (в приложении — те же команды `expo_*`, охрана и опрос мониторов; в браузере — всплывающие окна), общаются по шаблону `apps/editor/src/expo/bus.ts` (`BroadcastChannel('def_ops.command')`, в приложении — события Tauri) и сами подписаны на SSE своей стороны (`useSideProjection`). Курсор между окнами переводит ОС: три окна — на трёх мониторах, одна мышь; программного переноса курсора нет. Клавиши `Alt+1…8`, `Alt+0`, `Alt+F1…F3` переводят выбор области и клавиатурный фокус окон (сообщение по шине, `window.focus()`; в приложении — команда `expo_focus_window`). Недособранное решение области хранится на сервере как `DRAFT` (часть 04); в окне — только зеркало выбора в `sessionStorage` и очередь команд по областям. Старые рабочие места `conduct/*` остаются для сеансов без `commandMode` и не удаляются; из пути командного сеанса они убраны маршрутизацией и охранным тестом на импорты.

**Tech Stack:** TypeScript, React, Vitest (happy-dom), Playwright, Tauri 2 (одна небольшая Rust-команда).

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 3.4, 3.5, 4, 5а.2, 6, 8, 16, 17; этапы 10а «замена прежних рабочих мест», 71–73, 86, 86ж–86и раздела 21).

**Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md` (раздел «Общие интерфейсы», подраздел «Комната» — дословно; здесь имена только добавляются).

## Входы от частей 01–04, которых нет в общем договоре

Части 01–04 считаются смерженными. Перед задачей 1 исполнитель сверяет одной командой и меняет только указанное место:

- `ExerciseSession.commandMode: CommandMode | null` и `createSession(exerciseId, { revision, commandMode? })` в `kshvi-api.ts` (часть 01): `rg -n "commandMode" apps/editor/src/modern/kshvi/kshvi-api.ts`;
- тип ответа `POST …/command/decisions` (часть 04): `rg -n "decisions" services/kshvi/src/command/command-routes.ts` — клиент типизирует ответ так же; ниже он назван `CommandDecisionResult`;
- поле, по которому участник списка `ScenarioParticipant` опознаётся как пользователь (для распределения областей): `rg -n "ScenarioParticipant" packages/kshvi/src/scenario`; ниже `userId`;
- что `@def-ops/kshvi/command` экспортирует `SideProjection`, `AssembledDecision`, `DecisionCommand`, `DecisionGeometry`, `StaffAreaId`, `STAFF_AREAS`, `STAFF_AREA_LABELS`, `CommandMode`, `COMMAND_MODES`, `COMMAND_MODE_LABELS`, `validateCommandScenario`, `COMMAND_DECIDE`, `COMMAND_AREA` (так записано в частях 01 и 02); если подпуть не разрешается в редакторе — добавить его рядом с `@def-ops/kshvi/browser` в `packages/kshvi/package.json` (часть 01 уже добавила `./command`);
- как `KshviView` читает подготовку карточки: `rg -n "preparation" apps/editor/src/modern/kshvi/preparation/PreparationWorkspace.tsx | head` — нужно задаче 9 для `commandModesOf`.

## Global Constraints

- Язык интерфейса, сообщений и коммитов — русский; на экранах комнаты нет английских подписей состояний (спецификация, раздел 2; общий план).
- Оборудование: три обычных телевизора не меньше 1920×1080, одна клавиатура и мышь на всю комнату, сенсора нет (разделы 5а.2, 8). Окна комнаты рассчитаны на 1920×1080 и читаются с расстояния стола; проверка вёрстки — Playwright 1440×900 для снимков и 1920×1080 для комнаты.
- Каждое окно само подписано на SSE своей стороны; сервер — источник истины, клиент не объявляет состояние официальным (раздел 16). Окно запрашивает только `side` своей стороны.
- Пауза не является действием командующего: ни одной кнопки паузы, скорости или скачка в комнате (разделы 3.5, 6, 7.1).
- Пустых текстовых полей в комнате нет: распределение областей — выбор из списка участников, режим и сторона — кнопки (раздел 5а.5).
- Недособранное решение области хранит сервер (`DRAFT`); локально — только выбор интерфейса (раздел 5а.2).
- Отключившееся окно возвращается в текущий момент боя без потери состояния; отключение одного окна не роняет остальные (раздел 8).
- Сеансы без `commandMode` — прежние рабочие места без изменений поведения; `apps/editor/src/modern/kshvi/conduct/*` не удаляется.
- Клавиши: `Alt+1…Alt+8` — панели областей в порядке `STAFF_AREAS`; `Alt+0` — панель командующего; `Alt+F1…Alt+F3` — клавиатурный фокус на экран 1–3 (роадмап, «Комната»).
- Снимки экрана — Playwright 1440×900, JPEG, `docs/img/`; `docs/system.md`, `npm run docs:system` (AGENTS.md).
- Проверки во время работы — `npx vitest run <файл>`; перед коммитом каждой задачи — `npm run typecheck 2>&1 | tail -3`; полный `npm test` — один раз в конце задачи 11.

## Review Focus

- Переподключившееся окно получает текущий момент боя, а не последний виденный кадр, и не принимает запоздавший старый кадр — тест в задаче 3 (и перезагрузка окна в задаче 7).
- Передача мыши другой области (и перезагрузка окна) не теряет недособранное решение; потерянный сервером черновик не оставляет в окне «висящего» выбора — тесты в задаче 5 и 8.
- Сеанс без `commandMode` открывает прежнее рабочее место, прежний сквозной сценарий проходит; командный сеанс не подтягивает `conduct/*` — тесты в задаче 9.
- Закрытое посреди боя окно показано как «Потеряно» с кнопкой повторного открытия, главное окно не падает; закрытое окно открывается снова с теми же сторонами и сеансом — тесты в задачах 6 и 8.
- Окно с чужой стороной или без входа получает отказ сервера и показывает «Нет доступа», без бесконечных повторов; офицер без назначенной области видит панели только для просмотра, команды не отправляются — тесты в задачах 3 и 4.

---

## Что остаётся, что скрывается (решение по `apps/editor/src/modern/kshvi/conduct/*`)

| Файл | Судьба в этой части |
|---|---|
| `ConductWorkspace.tsx`, `LeaderWorkspace.tsx`, `TraineeWorkspace.tsx`, `PlaygroupWorkspace.tsx`, `IntermediaryWorkspace.tsx`, `AnalystWorkspace.tsx`, `ProjectorWorkspace.tsx`, `LegacyConductWorkspace.tsx`, `ConductSessionMap.tsx`, `shared/*`, `conduct.css` | остаются для сеансов без `commandMode`; командный сеанс их не монтирует |
| `TechnicalAdminWorkspace.tsx` | остаётся и для командного сеанса: техническая остановка — роль вне комнаты (раздел 3.5) |
| пульт руководителя: пауза, скорость, скачок в `LeaderWorkspace.tsx` | не показывается командной комнатой; остаётся только в старом пути |
| Удаление файлов | нет: старые сеансы архива и реплея открываются прежними рабочими местами; удалять их позже, когда не останется сеансов без `commandMode` |

Охранный тест задачи 9 запрещает файлам `apps/editor/src/modern/kshvi/command/**` импортировать `../conduct/`.

## Файловая структура

Всё новое — в `apps/editor/src/modern/kshvi/command/`:

- `room-types.ts` — `RoomArea`, `ScreenNumber`, `CommandActor`, `PanelAccess`, `RoomAreaAssignment`, `CommandWindowRef`, `CommandRoomContext`, `ProjectionLink`
- `command-bus.ts` — `CommandBusMsg`, `CommandBus`, `commandBus()`, `memoryCommandBus()`
- `room-signals.ts` — `RoomSignals`, `PickRequest`, `WindowBeat`, `initialRoomSignals`, `roomSignalsReducer`
- `projection-feed.ts` — `createProjectionFeed`, `backoffDelay`
- `useSideProjection.ts` — хук
- `room-access.ts` — `commandActorOf`, `panelAccess`, `defaultAreaAssignment`, `conductRouteFor`
- `room-selection.ts` — зеркало выбора, `reconcileSelection`, `draftOfArea`
- `decision-queue.ts` — `createDecisionQueue`
- `hotkeys.ts` — `parseRoomHotkey`, `useRoomHotkeys`
- `command-windows.ts` — окна, `commandWindowRef`, `roomSync`
- `room-context.tsx` — `CommandRoomProvider`, `useCommandRoom`
- `CommandScreenWindow.tsx` — корень окна экрана 2 или 3
- `screens/IndicatorsScreen.tsx`, `screens/OperationMapScreen.tsx`, `screens/DecisionsScreen.tsx` — заглушки для частей 09–11
- `CommanderPanel.tsx`, `AreaPanelSlot.tsx` — панель командующего и слот панели области (на экране 3)
- `CommandRoom.tsx`, `RoomStatusBar.tsx` — главное окно
- `CommandModeSelect.tsx`, `room-side.ts` — выбор режима и стороны
- `command-room.css`

Изменяются: `apps/editor/src/modern/kshvi/kshvi-api.ts`, `apps/editor/src/modern/kshvi/KshviView.tsx`, `apps/editor/src/main.tsx`, `apps/desktop/src-tauri/src/expo.rs`, `main.rs`, `build.rs`, `capabilities/default.json`.

---

### Task 1: Клиент проекции, потока и решений

**Files:**
- Modify: `apps/editor/src/modern/kshvi/kshvi-api.ts` (интерфейс `KshviClient` рядом с `projection(...)`, класс `ExerciseClient` рядом с `projection(...)`)
- Create: `apps/editor/tests/kshvi-command-fixtures.ts`
- Test: `apps/editor/tests/kshvi-command-api.test.ts`

**Interfaces:**
- Consumes: `ExerciseClient.request` (приватный, уже ставит `X-CSRF-Token` и `credentials: 'same-origin'`); `SideProjection`, `DecisionCommand` из `@def-ops/kshvi/command`.
- Produces (в `KshviClient` и `ExerciseClient`):

```ts
commandProjection(exerciseId: string, sessionId: string, sideId: string): Promise<SideProjection>;
commandStreamUrl(exerciseId: string, sessionId: string, sideId: string): string;
commandDecision(exerciseId: string, sessionId: string, command: DecisionCommand): Promise<CommandDecisionResult>;
```

- Produces (`kshvi-command-fixtures.ts`): `sideProjection(tick?: number, over?: Partial<SideProjection>): SideProjection` — минимально допустимая проекция стороны `blue` сеанса `s1` (`mode: 'TEAM_VS_COMPUTER'`, `status: 'RUNNING'`, часы с `tick`, `now` = `2030-01-01T00:00:00Z` + `tick` минут, пустые массивы); `jsonResponse(body: unknown, status?: number): Response`.

- [ ] **Step 1: Write the failing test** — `kshvi-command-api.test.ts`:

```ts
it('commandProjection просит проекцию своей стороны', async () => {
  const fetch = vi.fn(async () => jsonResponse(sideProjection(7)));
  const result = await new ExerciseClient({ fetch, baseUrl: '/api/kshvi' }).commandProjection('e1', 's1', 'blue');
  expect(fetch.mock.calls[0][0]).toBe('/api/kshvi/exercises/e1/sessions/s1/command/projection?side=blue');
  expect(result.clock.tick).toBe(7);
});
it('commandStreamUrl — адрес SSE стороны', () => {
  expect(new ExerciseClient({ baseUrl: '/api/kshvi' }).commandStreamUrl('e1', 's1', 'blue'))
    .toBe('/api/kshvi/exercises/e1/sessions/s1/command/stream?side=blue');
});
it('commandDecision отправляет команду POST с CSRF', async () => {
  const fetch = vi.fn(async () => jsonResponse({}));
  const client = new ExerciseClient({ fetch, baseUrl: '/api/kshvi', csrfToken: () => 'csrf-1' });
  await client.commandDecision('e1', 's1', { type: 'accept', decisionId: 'd1' });
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe('/api/kshvi/exercises/e1/sessions/s1/command/decisions');
  expect(init).toMatchObject({ method: 'POST', body: JSON.stringify({ type: 'accept', decisionId: 'd1' }) });
  expect((init!.headers as Record<string, string>)['X-CSRF-Token']).toBe('csrf-1');
});
it('отказ сервера — KshviHttpError со статусом', async () => {
  const fetch = vi.fn(async () => jsonResponse({ error: { message: 'Нет доступа к стороне' } }, 403));
  await expect(new ExerciseClient({ fetch }).commandProjection('e1', 's1', 'red')).rejects.toMatchObject({ status: 403 });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-api.test.ts`
Expected: FAIL — `commandProjection is not a function`.

- [ ] **Step 3: Implement the three methods and the fixtures.** Идентификаторы — через `encodeURIComponent`, как у соседних методов; сторона — `URLSearchParams({ side })`. `commandStreamUrl` возвращает путь без запроса (для `EventSource`), `baseUrl` — тот же, что у клиента.
- [ ] **Step 4: Run test and typecheck**

Run: `npx vitest run apps/editor/tests/kshvi-command-api.test.ts && npm run typecheck 2>&1 | tail -3`
Expected: PASS; typecheck без ошибок. Где двойники `KshviClient` в тестах не компилируются — добавить три метода как `vi.fn()` (правка только двойников).
- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/kshvi-api.ts apps/editor/tests/kshvi-command-fixtures.ts apps/editor/tests/kshvi-command-api.test.ts
git commit -m "КШВИ: клиент проекции стороны, потока и решений проведения"
```

---

### Task 2: Типы комнаты, шина окон и сигналы

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/room-types.ts`, `command-bus.ts`, `room-signals.ts`
- Test: `apps/editor/tests/kshvi-command-bus.test.ts`

**Interfaces:**
- Consumes: `StaffAreaId`, `DecisionGeometry` (пакет `@def-ops/kshvi/command`); паттерн `hub()`, `memoryBus()`, `channelBus()`, `tauriBus()` из `apps/editor/src/expo/bus.ts` (копируется, не импортируется: у шины выставки закрытый тип сообщений).
- Produces (`room-types.ts`):

```ts
export type RoomArea = StaffAreaId | 'COMMANDER';
export type ScreenNumber = 1 | 2 | 3;
export type PanelAccess = 'EDIT' | 'VIEW';
export type CommandActor = Readonly<{ userId: string; role: 'COMMANDER' | 'STAFF_OFFICER'; sideId: string }>;
export type RoomAreaAssignment = Readonly<Partial<Record<StaffAreaId, readonly string[]>>>;   // область → userId
export type CommandWindowRef = Readonly<{ screen: ScreenNumber; exerciseId: string; sessionId: string; sideId: string }>;
export type CommandRoomContext = Readonly<{ csrfToken: string; assignment: RoomAreaAssignment }>;
export type ProjectionLink = 'CONNECTING' | 'LIVE' | 'RECONNECTING' | 'DENIED' | 'COMPLETED';
export const PROJECTION_LINK_LABELS: Readonly<Record<ProjectionLink, string>>;
// 'Подключение', 'На связи', 'Восстановление связи', 'Нет доступа', 'Бой завершён'
```

- Produces (`command-bus.ts`) — первые шесть сообщений дословно из общего плана, остальные добавлены:

```ts
export type CommandBusMsg =
  | { type: 'focusArea'; area: RoomArea }
  | { type: 'pickOnMap'; requestId: string; kind: DecisionGeometry['kind'] }
  | { type: 'picked'; requestId: string; geometry: DecisionGeometry }
  | { type: 'highlightIndicators'; ids: readonly string[] }
  | { type: 'selectUnit'; unitId: string }
  | { type: 'openDraft'; decisionId: string }
  // добавлено частью 08
  | { type: 'hello'; screen: ScreenNumber }
  | { type: 'context'; context: CommandRoomContext }
  | { type: 'beat'; screen: ScreenNumber; at: number; tick: number | null; link: ProjectionLink }
  | { type: 'focusScreen'; screen: ScreenNumber }
  | { type: 'assignment'; assignment: RoomAreaAssignment }
  | { type: 'cancelPick'; requestId: string };
export interface CommandBus { send(m: CommandBusMsg): void; on(f: (m: CommandBusMsg) => void): () => void; close(): void }
export function commandBus(): CommandBus;                     // 'def_ops.command' / в приложении событие Tauri 'command://bus'
export function memoryCommandBus(): [CommandBus, CommandBus]; // для тестов
```

Своё сообщение отправитель не получает (как у шины выставки); в приложении — метка отправителя и порядковый номер, устаревшие `beat`/`context` одного отправителя отбрасываются.

- Produces (`room-signals.ts`):

```ts
export type PickRequest = Readonly<{ requestId: string; kind: DecisionGeometry['kind']; area: RoomArea }>;
export type WindowBeat = Readonly<{ at: number; tick: number | null; link: ProjectionLink }>;
export type RoomSignals = Readonly<{
  focusedArea: RoomArea; highlightedIndicatorIds: readonly string[]; selectedUnitId: string | null;
  openDraftId: string | null; pick: PickRequest | null; windows: Readonly<Record<ScreenNumber, WindowBeat | null>>;
}>;
export const initialRoomSignals: RoomSignals;     // focusedArea: STAFF_AREAS[0]
export function roomSignalsReducer(state: RoomSignals, msg: CommandBusMsg): RoomSignals;
```

Сообщение, отправленное окном, окно применяет к себе само (шина эха не даёт) — одним вызовом `roomSignalsReducer`.

- [ ] **Step 1: Write the failing test** — `kshvi-command-bus.test.ts`:

```ts
it('шесть сообщений договора принимаются типом дословно', () => {
  const all: CommandBusMsg[] = [
    { type: 'focusArea', area: 'FIRES' }, { type: 'pickOnMap', requestId: 'r1', kind: 'ROUTE' },
    { type: 'picked', requestId: 'r1', geometry: { kind: 'ROUTE', coordinates: [[30, 50], [31, 51]] } },
    { type: 'highlightIndicators', ids: ['fuel.km'] }, { type: 'selectUnit', unitId: 'u1' }, { type: 'openDraft', decisionId: 'd1' },
  ];
  expect(all).toHaveLength(6);
});
it('сообщение доходит до соседнего окна и не возвращается отправителю', () => {
  const [a, b] = memoryCommandBus(); const got: CommandBusMsg[] = []; const echo = vi.fn();
  b.on(m => got.push(m)); a.on(echo);
  a.send({ type: 'focusArea', area: 'COMMANDER' });
  expect(got).toEqual([{ type: 'focusArea', area: 'COMMANDER' }]); expect(echo).not.toHaveBeenCalled();
});
it('BroadcastChannel def_ops.command: две шины одного канала обмениваются', () => { /* подставной BroadcastChannel с реестром по имени; имя канала === 'def_ops.command' */ });
it('в приложении свой отзвук Tauri отсекается по метке отправителя', async () => { /* шаблон expo-bus.test.ts: vi.mock('@tauri-apps/api/event'), window.__TAURI_INTERNALS__ */ });
it('reducer: focusArea меняет область и не трогает открытый черновик других', () => {
  const s = roomSignalsReducer({ ...initialRoomSignals, openDraftId: 'd1' }, { type: 'focusArea', area: 'LOGISTICS' });
  expect(s.focusedArea).toBe('LOGISTICS'); expect(s.openDraftId).toBe('d1');
});
it('reducer: pickOnMap запоминает область, которая указывает; picked с тем же requestId закрывает запрос', () => {
  let s = roomSignalsReducer({ ...initialRoomSignals, focusedArea: 'FIRES' }, { type: 'pickOnMap', requestId: 'r1', kind: 'POINT' });
  expect(s.pick).toEqual({ requestId: 'r1', kind: 'POINT', area: 'FIRES' });
  s = roomSignalsReducer(s, { type: 'picked', requestId: 'other', geometry: { kind: 'POINT', coordinates: [[1, 2]] } });
  expect(s.pick?.requestId).toBe('r1');
  s = roomSignalsReducer(s, { type: 'picked', requestId: 'r1', geometry: { kind: 'POINT', coordinates: [[1, 2]] } });
  expect(s.pick).toBeNull();
});
it('reducer: cancelPick, highlightIndicators (заменяет), selectUnit, openDraft, beat по окну', () => { /* по одному утверждению на сообщение */ });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-bus.test.ts`
Expected: FAIL — модуль `command-bus` не найден.
- [ ] **Step 3: Implement** `room-types.ts`, `command-bus.ts` (общая часть `hub()` — копия из `expo/bus.ts`; `commandBus()` выбирает `tauriBus()` при `'__TAURI_INTERNALS__' in window`, иначе `channelBus()`), `room-signals.ts`.
- [ ] **Step 4: Run test and typecheck**

Run: `npx vitest run apps/editor/tests/kshvi-command-bus.test.ts && npm run typecheck 2>&1 | tail -3`
Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command apps/editor/tests/kshvi-command-bus.test.ts
git commit -m "КШВИ: шина окон командной комнаты и сигналы области, указаний и сердцебиения"
```

---

### Task 3: Подписка окна на проекцию стороны (SSE, повтор, восстановление)

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/projection-feed.ts`, `useSideProjection.ts`
- Test: `apps/editor/tests/kshvi-command-feed.test.tsx`

**Interfaces:**
- Consumes: `ProjectionLink` (задача 2); `KshviHttpError` (`kshvi-api.ts`); `SideProjection`.
- Produces (`projection-feed.ts`):

```ts
export type BackoffPolicy = Readonly<{ baseMs: number; capMs: number }>;      // по умолчанию 500 и 10 000
export function backoffDelay(attempt: number, policy?: BackoffPolicy): number; // attempt с 0: 500, 1000, 2000, 4000, 8000, 10000, 10000…
export type EventSourceLike = Readonly<{
  addEventListener(type: 'projection' | 'open' | 'error', f: (e: MessageEvent | Event) => void): void; close(): void;
}>;
export type ProjectionFeedDeps = Readonly<{
  load(): Promise<SideProjection>;                  // GET …/command/projection?side=
  open(): EventSourceLike;                          // new EventSource(url, { withCredentials: true })
  expectedSessionId: string;
  setTimer?: typeof setTimeout; clearTimer?: typeof clearTimeout; now?: () => number;
  backoff?: BackoffPolicy; silenceMs?: number;      // тишина потока до принудительного переподключения, по умолчанию 5000
}>;
export type ProjectionFeedState = Readonly<{ projection: SideProjection | null; link: ProjectionLink; attempt: number; receivedAt: number | null }>;
export type ProjectionFeed = Readonly<{ start(): void; stop(): void; state(): ProjectionFeedState; subscribe(f: (s: ProjectionFeedState) => void): () => void }>;
export function createProjectionFeed(deps: ProjectionFeedDeps): ProjectionFeed;
```

Правила ленты (решения плана): сначала `load()` — при успехе проекция принимается и поток открывается; кадр потока принимается, только если `sessionId` совпал и `clock.tick` не меньше текущего (запоздавший старый кадр отбрасывается); ошибка потока или тишина дольше `silenceMs` — закрыть источник, `RECONNECTING`, через `backoffDelay(attempt)` снова `load()` (это возвращает окно в текущий момент не дожидаясь следующего шага часов) и новый источник; первый принятый кадр после сбоя обнуляет `attempt`; `load()` с отказом 401/403/404 — `DENIED` без повторов; повтор других ошибок — всегда, без предела; `status === 'COMPLETED'` — источник закрыт, `COMPLETED`, повторов нет; `stop()` закрывает источник и все таймеры.

- Produces (`useSideProjection.ts`):

```ts
export function useSideProjection(sessionId: string, sideId: string, deps?: Partial<ProjectionFeedDeps>):
  Readonly<{ projection: SideProjection | null; link: ProjectionLink; receivedAt: number | null }>;
```

`exerciseId` и клиент берутся из `useCommandRoom()` (задача 7: `CommandRoomProvider`); `deps` — для тестов.

- [ ] **Step 1: Write the failing tests** — `kshvi-command-feed.test.tsx` (`vi.useFakeTimers()`, подставной источник с методами `emit('projection', json)`, `emit('error')`, `closed`):

```ts
it('backoffDelay растёт вдвое до потолка 10 с', () => {
  expect([0, 1, 2, 3, 4, 5, 6].map(a => backoffDelay(a))).toEqual([500, 1000, 2000, 4000, 8000, 10000, 10000]);
});
it('кадр потока заменяет проекцию, link LIVE', async () => { /* load → tick 1; emit tick 2 → state.projection.clock.tick === 2 */ });
it('переподключившееся окно получает текущий момент, а не старый кадр', async () => {
  // load #1 → tick 5; emit error; link RECONNECTING; через 500 мс вызван load #2 → tick 12
  expect(feed.state().projection!.clock.tick).toBe(12);          // сразу после load, до любого кадра потока
  source2.emit('projection', frame(9));  expect(feed.state().projection!.clock.tick).toBe(12);   // запоздавший отброшен
  source2.emit('projection', frame(13)); expect(feed.state().projection!.clock.tick).toBe(13);
  expect(feed.state().attempt).toBe(0);
});
it('тишина потока дольше 5 с — переподключение', async () => { /* advanceTimersByTime(5001) → второй open и второй load */ });
it('отказ 403 при загрузке — DENIED и ни одного повтора', async () => {
  /* load rejects new KshviHttpError(403, 'Нет доступа к стороне'); advanceTimersByTime(60_000) */
  expect(feed.state().link).toBe('DENIED'); expect(load).toHaveBeenCalledTimes(1);
});
it('кадр чужого сеанса отброшен', async () => { /* expectedSessionId 's1', кадр sessionId 'other' */ });
it('COMPLETED закрывает поток без повторов', async () => { /* кадр status COMPLETED → link COMPLETED, source.closed, таймеров нет */ });
it('stop закрывает источник и таймеры', async () => { /* vi.getTimerCount() === 0 */ });
it('useSideProjection показывает проекцию и связь', async () => { /* render хуком с deps из подставной ленты */ });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-feed.test.tsx`
Expected: FAIL — нет `projection-feed`.
- [ ] **Step 3: Implement** `createProjectionFeed` (чистая, без React, таймеры и часы — из `deps`) и тонкий хук поверх неё (`useSyncExternalStore`); боевой `open` — `new EventSource(client.commandStreamUrl(exerciseId, sessionId, sideId), { withCredentials: true })`.
- [ ] **Step 4: Run test and typecheck**

Run: `npx vitest run apps/editor/tests/kshvi-command-feed.test.tsx && npm run typecheck 2>&1 | tail -3`
Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command apps/editor/tests/kshvi-command-feed.test.tsx
git commit -m "КШВИ: подписка окна на проекцию стороны с повтором и восстановлением текущего момента"
```

---

### Task 4: Роль, доступ к панелям и маршрут вкладки

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/room-access.ts`
- Test: `apps/editor/tests/kshvi-command-access.test.ts`

**Interfaces:**
- Consumes: `CommandActor`, `PanelAccess`, `RoomAreaAssignment`, `RoomArea` (задача 2); `COMMAND_DECIDE`, `COMMAND_AREA`, `STAFF_AREAS` (часть 01); `ExerciseSession.commandMode`.
- Produces:

```ts
export function commandActorOf(role: string, authorities: readonly string[], userId: string, sideId: string): CommandActor | null;
// COMMAND_DECIDE → 'COMMANDER'; иначе COMMAND_AREA → 'STAFF_OFFICER'; иначе null
export function panelAccess(actor: CommandActor | null, assignment: RoomAreaAssignment, area: RoomArea): PanelAccess;
// командующий — EDIT везде; офицер — EDIT только на назначенных ему областях, на панели командующего VIEW; нет актёра — VIEW
export function defaultAreaAssignment(userId: string): RoomAreaAssignment;                    // все области STAFF_AREAS → [userId]
export function assignArea(assignment: RoomAreaAssignment, area: StaffAreaId, userIds: readonly string[]): RoomAreaAssignment;   // новое значение, исходное не меняется
export type ConductRoute = 'LEGACY' | 'COMMAND_ROOM' | 'COMMAND_NOTICE';
export function conductRouteFor(session: Readonly<{ commandMode: CommandMode | null }>, role: string, actor: CommandActor | null): ConductRoute;
// commandMode === null → LEGACY; роль 'TECH_ADMIN' → LEGACY (техническая остановка вне комнаты); есть actor → COMMAND_ROOM; иначе COMMAND_NOTICE
```

- [ ] **Step 1: Write the failing test** — `kshvi-command-access.test.ts`:

```ts
it('роль определяется по полномочию, а не по названию', () => {
  expect(commandActorOf('COMMANDER', ['command:decide'], 'u1', 'blue')?.role).toBe('COMMANDER');
  expect(commandActorOf('STAFF_OFFICER', ['command:area'], 'u2', 'blue')?.role).toBe('STAFF_OFFICER');
  expect(commandActorOf('DIRECTOR', ['exercise:conduct'], 'u3', 'blue')).toBeNull();
});
it('командующий правит все панели, офицер — только назначенные', () => {
  const boss = commandActorOf('COMMANDER', ['command:decide'], 'u1', 'blue');
  const officer = commandActorOf('STAFF_OFFICER', ['command:area'], 'u2', 'blue');
  const assignment = { FIRES: ['u2'] } as const;
  expect(panelAccess(boss, {}, 'LOGISTICS')).toBe('EDIT'); expect(panelAccess(boss, {}, 'COMMANDER')).toBe('EDIT');
  expect(panelAccess(officer, assignment, 'FIRES')).toBe('EDIT');
  expect(panelAccess(officer, assignment, 'LOGISTICS')).toBe('VIEW');
  expect(panelAccess(officer, assignment, 'COMMANDER')).toBe('VIEW');
});
it('офицер без назначенной области видит все панели только для просмотра', () => {
  const officer = commandActorOf('STAFF_OFFICER', ['command:area'], 'u2', 'blue');
  for (const area of [...STAFF_AREAS, 'COMMANDER' as const]) expect(panelAccess(officer, {}, area)).toBe('VIEW');
});
it('нет актёра — только просмотр', () => expect(panelAccess(null, defaultAreaAssignment('u1'), 'FIRES')).toBe('VIEW'));
it('assignArea не меняет исходное значение', () => { /* исходный объект равен себе после вызова */ });
it('маршрут вкладки «Проведение»', () => {
  const boss = commandActorOf('COMMANDER', ['command:decide'], 'u1', 'blue');
  expect(conductRouteFor({ commandMode: null }, 'LEADER', null)).toBe('LEGACY');
  expect(conductRouteFor({ commandMode: 'TEAM_VS_COMPUTER' }, 'COMMANDER', boss)).toBe('COMMAND_ROOM');
  expect(conductRouteFor({ commandMode: 'TEAM_VS_TEAM' }, 'TECH_ADMIN', null)).toBe('LEGACY');
  expect(conductRouteFor({ commandMode: 'TEAM_VS_COMPUTER' }, 'DIRECTOR', null)).toBe('COMMAND_NOTICE');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-access.test.ts`
Expected: FAIL — нет `room-access`.
- [ ] **Step 3: Implement** функции выше; все они чистые.
- [ ] **Step 4: Run test and typecheck**

Run: `npx vitest run apps/editor/tests/kshvi-command-access.test.ts && npm run typecheck 2>&1 | tail -3`
Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/room-access.ts apps/editor/tests/kshvi-command-access.test.ts
git commit -m "КШВИ: роль комнаты, доступ к панелям областей и маршрут вкладки проведения"
```

---

### Task 5: Недособранное решение не теряется при передаче мыши

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/room-selection.ts`, `decision-queue.ts`
- Test: `apps/editor/tests/kshvi-command-drafts.test.ts`

**Interfaces:**
- Consumes: `RoomArea`, `RoomSignals`, `roomSignalsReducer` (задача 2); `AssembledDecision`, `DecisionCommand`, `SideProjection`; `STAFF_AREAS`.
- Produces (`room-selection.ts`):

```ts
export type RoomSelection = Readonly<{
  focusedArea: RoomArea; draftByArea: Readonly<Partial<Record<StaffAreaId, string>>>; selectedUnitId: string | null;
}>;
export function readRoomSelection(sessionId: string, sideId: string): RoomSelection;     // sessionStorage 'def_ops.command.selection:<sessionId>:<sideId>'; нет записи или битая — выбор по умолчанию
export function writeRoomSelection(sessionId: string, sideId: string, selection: RoomSelection): void;
export function reconcileSelection(selection: RoomSelection, projection: SideProjection): RoomSelection;
// убирает идентификаторы черновиков, которых нет в проекции или у которых статус не DRAFT; убирает выбранную единицу, которой нет среди ownUnits
export function draftOfArea(projection: SideProjection, area: StaffAreaId, preferredId?: string): AssembledDecision | null;
// решение со статусом DRAFT и assembledBy.area === area: preferredId, если он такой; иначе последнее такое в projection.decisions
```

- Produces (`decision-queue.ts`):

```ts
export type DecisionQueue = Readonly<{
  submit(key: string, command: DecisionCommand): Promise<void>;   // команды одного ключа (область) идут строго по очереди, разных — параллельно
  pending(): number; idle(): Promise<void>;
}>;
export function createDecisionQueue(post: (command: DecisionCommand) => Promise<unknown>, onChange?: (pending: number) => void): DecisionQueue;
```

Отказ одной команды отклоняет её `Promise`, но очередь ключа продолжает со следующей.

- [ ] **Step 1: Write the failing tests** — `kshvi-command-drafts.test.ts` (`// @vitest-environment happy-dom`):

```ts
const withDraft = (area: StaffAreaId, id = 'd1', status: AssembledDecision['status'] = 'DRAFT') =>
  sideProjection(3, { decisions: [{ id, sideId: 'blue', sectionId: 'sec1', actionTypeId: 'missile-strike', unitIds: [], geometry: null,
    startAt: '2030-01-01T01:00:00Z', resourceAmount: null, assembledBy: { userId: 'u2', role: 'STAFF_OFFICER', area }, status } as AssembledDecision] });

it('мышь ушла к другой области и вернулась — черновик области на месте', () => {
  let s = { ...initialRoomSignals, focusedArea: 'FIRES' as const };
  const projection = withDraft('FIRES');
  s = roomSignalsReducer(s, { type: 'focusArea', area: 'LOGISTICS' });
  s = roomSignalsReducer(s, { type: 'focusArea', area: 'FIRES' });
  expect(draftOfArea(projection, 'FIRES')?.id).toBe('d1');
  expect(draftOfArea(projection, 'LOGISTICS')).toBeNull();
});
it('окно перезагружено — выбор из зеркала и черновик из свежей проекции те же', () => {
  writeRoomSelection('s1', 'blue', { focusedArea: 'FIRES', draftByArea: { FIRES: 'd1' }, selectedUnitId: null });
  const back = reconcileSelection(readRoomSelection('s1', 'blue'), withDraft('FIRES'));
  expect(back.focusedArea).toBe('FIRES'); expect(back.draftByArea.FIRES).toBe('d1');
  expect(draftOfArea(withDraft('FIRES'), 'FIRES', back.draftByArea.FIRES)?.id).toBe('d1');
});
it('сервер больше не держит черновик — зеркало очищено без ошибки', () => {
  const stale = { focusedArea: 'FIRES' as const, draftByArea: { FIRES: 'd1' }, selectedUnitId: 'gone' };
  const next = reconcileSelection(stale, withDraft('FIRES', 'd1', 'PROPOSED'));
  expect(next.draftByArea.FIRES).toBeUndefined(); expect(next.selectedUnitId).toBeNull();
});
it('битая запись в sessionStorage — выбор по умолчанию', () => { /* setItem(key, '{'); read → focusedArea === STAFF_AREAS[0] */ });
it('очередь: команды одной области идут по порядку', async () => { /* первая post не завершена → вторая не начата; после resolve — начата */ });
it('очередь: разные области не ждут друг друга', async () => { /* оба post вызваны сразу */ });
it('очередь: отказ одной команды не останавливает следующую, idle() дожидается всех', async () => { /* submit rejects; следующая submit выполняется; pending() === 0 после idle() */ });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-drafts.test.ts`
Expected: FAIL — нет `room-selection`.
- [ ] **Step 3: Implement** оба модуля. `readRoomSelection`/`writeRoomSelection` глотают исключения `sessionStorage`, как `workspace-session.ts`.
- [ ] **Step 4: Run test and typecheck**

Run: `npx vitest run apps/editor/tests/kshvi-command-drafts.test.ts && npm run typecheck 2>&1 | tail -3`
Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command apps/editor/tests/kshvi-command-drafts.test.ts
git commit -m "КШВИ: зеркало выбора, черновик области и очередь команд решений для передачи мыши"
```

---

### Task 6: Окна экранов 2 и 3, восстановление, перевод фокуса

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/command-windows.ts`
- Modify: `apps/desktop/src-tauri/src/expo.rs` (новая команда `expo_focus_window` рядом с `expo_focus_main`; чистая `fn window_label(index: u32) -> String` и её тест), `apps/desktop/src-tauri/src/main.rs` (список `generate_handler!`), `apps/desktop/src-tauri/build.rs` (`COMMANDS`), `apps/desktop/src-tauri/capabilities/default.json` (`"allow-expo-focus-window"`); файл `permissions/autogenerated/expo_focus_window.toml` появляется от сборки
- Test: `apps/editor/tests/kshvi-command-windows.test.ts`

**Interfaces:**
- Consumes: `plan`, `orderedMonitors`, `desktopWindows`, `MonitorInfo`, `WindowPlan` из `apps/editor/src/expo/windows.ts`; `EXPO_DEFAULTS`, `ExpoSettings` из `expo/settings`; `CommandWindowRef`, `ScreenNumber`, `WindowBeat` (задача 2).
- Produces (`command-windows.ts`):

```ts
export function commandWindowRef(search: string): CommandWindowRef | null;
// '?kshviCommandScreen=2|3&exercise=…&session=…&side=…'; либо session/exercise/side без kshviCommandScreen и '&expo=1|2' → screen = expo + 1 (окна приложения); иначе null
export function commandWindowUrl(base: string, ref: CommandWindowRef): string;            // тот же адрес редактора с параметрами окна

export interface CommandWindows {
  open(screens: readonly (2 | 3)[], ref: Omit<CommandWindowRef, 'screen'>): Promise<void>;   // идемпотентно: открытое окно не открывается второй раз
  isOpen(screen: 2 | 3): boolean;                                                          // в приложении — всегда true до closeAll (охрана сама восстанавливает окно)
  focus(screen: ScreenNumber): Promise<void>;                                              // браузер: ссылка на окно → focus(); приложение: invoke('expo_focus_window', { index: screen - 1 })
  closeAll(): Promise<void>;
}
export function browserCommandWindows(w?: Window): CommandWindows;           // всплывающие окна 'def_ops-command-2|3', признаки popup
export function desktopCommandWindows(invoke?: Invoke, windows?: Windows, w?: Window, settings?: () => Promise<ExpoSettings>): CommandWindows;
export function commandWindows(): CommandWindows;                            // приложение или браузер, как expoWindows()

export type WindowSyncStatus = 'ABSENT' | 'OK' | 'LAG' | 'LOST';
export function roomSync(beats: Readonly<Record<ScreenNumber, WindowBeat | null>>, now: number):
  Readonly<{ statuses: Readonly<Record<ScreenNumber, WindowSyncStatus>>; inSync: boolean }>;
// нет сердцебиения — ABSENT; последнее старше 6000 мс — LOST; тик отстаёт от максимального среди живых более чем на 2 — LAG; иначе OK; inSync — все три OK
export const BEAT_INTERVAL_MS = 2000; export const BEAT_LOST_MS = 6000; export const BEAT_MAX_TICK_LAG = 2;
```

Приложение: перед `expo_open` в адрес главного окна кладутся `exercise`, `session`, `side` (`history.replaceState`) — `view_url` в `expo.rs` переносит прочие параметры в адрес окон `expo-1`, `expo-2`; раскладка — `plan(monitors, { ...EXPO_DEFAULTS, screens: { count: 3, order: сохранённый порядок } })`; после `expo_open` — `expo_set_guard(true)` (охрана переоткрывает закрытое окно и перекладывает окна при смене мониторов — это и есть восстановление окна в приложении); `closeAll` — `expo_set_guard(false)`, `expo_close_all`, параметры из адреса главного окна убраны. Окна `expo-1/2` общие с выставкой: выставка и командная комната одновременно не работают.

- [ ] **Step 1: Write the failing tests** — `kshvi-command-windows.test.ts`:

```ts
it('адрес окна экрана: браузер и приложение', () => {
  expect(commandWindowRef('?kshviCommandScreen=2&exercise=e1&session=s1&side=blue')).toEqual({ screen: 2, exerciseId: 'e1', sessionId: 's1', sideId: 'blue' });
  expect(commandWindowRef('?exercise=e1&session=s1&side=blue&expo=2')?.screen).toBe(3);
  expect(commandWindowRef('?kshviCommandScreen=1&exercise=e1&session=s1&side=blue')).toBeNull();
  expect(commandWindowRef('?kshviCommandScreen=2&session=s1')).toBeNull();
  expect(commandWindowRef('?expo=1')).toBeNull();
});
it('браузер: окна 2 и 3 открываются один раз, закрытое — снова', async () => {
  const open = vi.fn(() => fakeWin()); const w = fakeWindow({ open });
  const cw = browserCommandWindows(w);
  await cw.open([2, 3], base); await cw.open([2, 3], base);
  expect(open).toHaveBeenCalledTimes(2);
  expect(open.mock.calls.map(c => c[1])).toEqual(['def_ops-command-2', 'def_ops-command-3']);
  expect(String(open.mock.calls[0][0])).toContain('kshviCommandScreen=2');
  opened[0].closed = true; expect(cw.isOpen(2)).toBe(false);
  await cw.open([2], base); expect(open).toHaveBeenCalledTimes(3);
});
it('браузер: focus(2) вызывает focus окна', async () => { /* focus spy */ });
it('приложение: адрес главного окна, раскладка по трём мониторам, охрана, фокус', async () => {
  /* invoke-журнал: expo_monitors → expo_open с тремя окнами по плану → expo_set_guard {on:true};
     replaceState получил URL с exercise/session/side; focus(3) → expo_focus_window {index:2};
     closeAll → expo_set_guard {on:false}, expo_close_all, replaceState без параметров */
});
it('roomSync: нет окна, потеряно, отстаёт, в порядке', () => {
  const now = 100_000;
  const beats = { 1: { at: now - 500, tick: 40, link: 'LIVE' }, 2: { at: now - 7000, tick: 38, link: 'LIVE' }, 3: null } as const;
  expect(roomSync(beats, now).statuses).toEqual({ 1: 'OK', 2: 'LOST', 3: 'ABSENT' });
  expect(roomSync({ 1: { at: now, tick: 40, link: 'LIVE' }, 2: { at: now, tick: 36, link: 'LIVE' }, 3: { at: now, tick: 39, link: 'LIVE' } }, now))
    .toMatchObject({ statuses: { 1: 'OK', 2: 'LAG', 3: 'OK' }, inSync: false });
  expect(roomSync({ 1: ok(40), 2: ok(41), 3: ok(40) }, now).inSync).toBe(true);
});
```

Rust-тест (в `expo.rs`, модуль `tests`): `assert_eq!(window_label(0), "main"); assert_eq!(window_label(2), "expo-2");`

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-windows.test.ts` и `cargo test -p defops-desktop window_label 2>&1 | tail -5`
Expected: FAIL — нет модуля; Rust — нет `window_label`.
- [ ] **Step 3: Implement** `command-windows.ts` (браузер: `window.open(url, name, 'popup=yes,width=1920,height=1080')`; ссылки в `Map`; `isOpen` = ссылка есть и не `closed`) и Rust-команду `expo_focus_window(app, index: u32)` — как `expo_focus_main`, но окно по `window_label(index)`; добавить в `build.rs`, `main.rs`, `capabilities/default.json`.
- [ ] **Step 4: Run tests and checks**

Run: `npx vitest run apps/editor/tests/kshvi-command-windows.test.ts apps/editor/tests/expo-windows.test.ts && cargo test -p defops-desktop expo 2>&1 | tail -5 && npm run typecheck 2>&1 | tail -3`
Expected: PASS; тесты выставки без изменений — PASS.
- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/command-windows.ts apps/editor/tests/kshvi-command-windows.test.ts apps/desktop/src-tauri
git commit -m "КШВИ: окна экранов 2 и 3, восстановление окна и перевод фокуса по образцу окон выставки"
```

---

### Task 7: Окно экрана 2 или 3, заглушки экранов, корень окна

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/room-context.tsx`, `CommandScreenWindow.tsx`, `screens/IndicatorsScreen.tsx`, `screens/OperationMapScreen.tsx`, `screens/DecisionsScreen.tsx`, `CommanderPanel.tsx`, `AreaPanelSlot.tsx`, `command-room.css`
- Modify: `apps/editor/src/main.tsx` (ветка окна экрана до выбора корня выставки)
- Test: `apps/editor/tests/kshvi-command-screen-window.test.tsx`

**Interfaces:**
- Consumes: всё из задач 1–6; `readSessionCsrf`/`saveSessionCsrf` (`session-csrf.ts`); `KshviClient.me()`.
- Produces (`room-context.tsx`):

```ts
export type CommandRoomView = Readonly<{
  ref: CommandWindowRef; mode: CommandMode; actor: CommandActor | null; assignment: RoomAreaAssignment;
  access(area: RoomArea): PanelAccess; bus: CommandBus; client: KshviClient;
  submit(command: DecisionCommand, area: StaffAreaId | null): Promise<void>;   // очередь задачи 5: client.commandDecision, актёр из роли; без EDIT на область — отказ без запроса
  pendingSaves: number;
}>;
export function CommandRoomProvider(props: Readonly<{ view: CommandRoomView; children: React.ReactNode }>): JSX.Element;
export function useCommandRoom(): CommandRoomView;
```

- Produces (заглушки — **имена и свойства дословно, части 09–11 заменяют тело, не меняя сигнатуру**):

```ts
export type CommandScreenProps = Readonly<{
  projection: SideProjection;
  signals: RoomSignals;
  send(msg: CommandBusMsg): void;     // отправить в шину И применить к своему RoomSignals
}>;
// screens/IndicatorsScreen.tsx  — часть 09
export function IndicatorsScreen(props: CommandScreenProps): JSX.Element;
// screens/OperationMapScreen.tsx — часть 10
export function OperationMapScreen(props: CommandScreenProps): JSX.Element;
// screens/DecisionsScreen.tsx   — часть 11
export function DecisionsScreen(props: CommandScreenProps): JSX.Element;
```

  Корень каждой заглушки: `data-testid="command-screen-1|2|3"`, заголовок «Экран 1 · Показатели» / «Экран 2 · Карта» / «Экран 3 · Решения», строка «Оперативное время: дд.мм.гггг чч:мм» из `projection.clock.now` (UTC), число единиц стороны «Своих соединений и частей: N». Экран 2 дополнительно: при `signals.pick` строка «Указывает область: <название> · <вид указания>» (названия — `STAFF_AREA_LABELS`, виды — «точка», «район», «маршрут», «рубеж»). Экран 3: `CommanderPanel` и восемь `AreaPanelSlot` (по одному на область `STAFF_AREAS`), выбранная область отмечена; слот области показывает «Недособранное решение: <actionTypeId>» через `draftOfArea`, когда оно есть; доступ — `access(area)`: «Только просмотр» при `VIEW`.
- Produces: `CommanderPanel(props: Readonly<{ projection: SideProjection; signals: RoomSignals; send(msg: CommandBusMsg): void }>)` — «Панель командующего»: перечень областей с назначенными участниками; командующему — выбор участника из списка (`client.getParticipantRoster`) для каждой области, результат — сообщение `assignment`; офицеру — подпись «Распределяет только командующий»; `AreaPanelSlot(props: Readonly<{ area: StaffAreaId; projection: SideProjection; focused: boolean }>)`.
- Produces (`CommandScreenWindow.tsx`): `CommandScreenWindow(props: Readonly<{ windowRef: CommandWindowRef; client: KshviClient; bus?: CommandBus; feed?: Partial<ProjectionFeedDeps> }>): JSX.Element` — корень окна (`feed` — подстановка ленты в тестах, уходит в `useSideProjection`): при монтировании `hello`, получение `context` (токен кладётся `saveSessionCsrf`, распределение — в `view`), актёр из `client.me()` и `commandActorOf`, сердцебиение `beat` каждые `BEAT_INTERVAL_MS`, `useSideProjection`, переход в полноэкранный режим по первому нажатию клавиши или мыши (`requestFullscreen`, один раз, если доступен), `useRoomHotkeys` (задача 8), реакция на `focusScreen` для своего экрана — `window.focus()`; до первой проекции — «Подключение к операции…», при `DENIED` — «Нет доступа к стороне. Войдите в главном окне и откройте экран снова.».

- [ ] **Step 1: Write the failing tests** — `kshvi-command-screen-window.test.tsx` (happy-dom, `memoryCommandBus`, подставная лента через `deps`):

```ts
it('окно экрана 2 здоровается, принимает контекст и показывает свой экран', async () => {
  const [mainBus, windowBus] = memoryCommandBus(); const hello = vi.fn(); mainBus.on(m => m.type === 'hello' && hello(m));
  render(<CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(4))} />);
  expect(hello).toHaveBeenCalledWith({ type: 'hello', screen: 2 });
  mainBus.send({ type: 'context', context: { csrfToken: 'tok-1', assignment: {} } });
  expect(await screen.findByTestId('command-screen-2')).toBeTruthy();
  expect(readSessionCsrf()).toBe('tok-1');
});
it('сигнал области от соседнего окна виден в этом окне', async () => { /* focusArea FIRES → root[data-focused-area="FIRES"] */ });
it('focusScreen для своего экрана вызывает window.focus, для чужого — нет', async () => { /* spy на window.focus */ });
it('сердцебиение каждые 2 с несёт тик проекции и связь', async () => { /* fake timers: advanceTimersByTime(2000) → beat { screen: 2, tick: 4, link: 'LIVE' } */ });
it('нет доступа — русское сообщение, экран не показан', async () => { /* feed link DENIED */ expect(screen.getByText(/Нет доступа к стороне/)).toBeTruthy(); });
it('перезагрузка окна: снова hello и текущий момент из свежей проекции', async () => {
  /* unmount, render снова с лентой tick 20 → hello отправлено второй раз; на экране «Оперативное время» соответствует tick 20 */
});
it('заглушка экрана 2 называет область, которая указывает', async () => { /* signals.pick { area:'FIRES', kind:'ROUTE' } → 'Указывает область: Огневое поражение · маршрут' */ });
it('слот области на экране 3 показывает недособранное решение и «Только просмотр» офицеру без назначения', async () => { /* DRAFT в FIRES */ });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-screen-window.test.tsx`
Expected: FAIL — нет модулей.
- [ ] **Step 3: Implement** файлы; в `main.tsx` до `chooseRoot`: `const ref = commandWindowRef(location.search); if (ref) { … lazy import CommandScreenWindow, root.render(wrap(<CommandScreenWindow windowRef={ref} client={new ExerciseClient()} />)); return; }` — окно экрана не проходит ни импорт переносной библиотеки (`primary` ложно для окон), ни хост выставки.
- [ ] **Step 4: Run test and typecheck**

Run: `npx vitest run apps/editor/tests/kshvi-command-screen-window.test.tsx && npm run typecheck 2>&1 | tail -3`
Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command apps/editor/src/main.tsx apps/editor/tests/kshvi-command-screen-window.test.tsx
git commit -m "КШВИ: корень окна экрана 2 и 3, заглушки экранов, панель командующего и слоты областей"
```

---

### Task 8: Командная комната в главном окне, клавиши, состояние окон

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/hotkeys.ts`, `CommandRoom.tsx`, `RoomStatusBar.tsx`
- Modify: `apps/editor/src/modern/kshvi/command/CommandScreenWindow.tsx` (подключить `useRoomHotkeys`), `command-room.css`
- Test: `apps/editor/tests/kshvi-command-room.test.tsx`

**Interfaces:**
- Consumes: всё из задач 1–7.
- Produces (`hotkeys.ts`):

```ts
export type RoomHotkey = Readonly<{ kind: 'area'; area: RoomArea }> | Readonly<{ kind: 'screen'; screen: ScreenNumber }>;
export function parseRoomHotkey(e: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'code'>): RoomHotkey | null;
// только Alt без Ctrl/Meta/Shift; по e.code, не по e.key (на macOS Alt+1 даёт другой знак):
// Digit1…Digit8 → STAFF_AREAS[n-1]; Digit0 → 'COMMANDER'; F1…F3 → экран 1–3; всё прочее null
export function useRoomHotkeys(on: (hotkey: RoomHotkey) => void): void;   // keydown окна, фаза перехвата; найденное сочетание — preventDefault
```

- Produces (`CommandRoom.tsx`):

```ts
export function CommandRoom(props: Readonly<{
  client: KshviClient; exerciseId: string; session: ExerciseSession;   // commandMode не null
  sideId: string; userId: string; role: string; authorities: readonly string[];
  windows?: CommandWindows; bus?: CommandBus; feed?: Partial<ProjectionFeedDeps>;   // подстановки в тестах
}>): JSX.Element;
```

Поведение: заголовок «Командная комната», режим (`COMMAND_MODE_LABELS`) и сторона; в центре — `IndicatorsScreen` (экран 1); `RoomStatusBar`; кнопка «Раскрыть экраны 2 и 3» (жест пользователя нужен браузеру для всплывающих окон) вызывает `windows.open([2, 3], …)` и в приложении включает охрану; по `hello` окна отвечает `context` (`csrfToken` — из `client`/`readSessionCsrf`, текущее распределение) и повторно шлёт `assignment`; собирает `beat` в `signals.windows`, раз в секунду считает `roomSync`; на `focusScreen` для экрана 1 — `window.focus()`; хоткеи: область — `focusArea` всем (и себе) плюс `focusScreen: 3` (панели областей на экране 3), `Alt+0` — `focusArea: 'COMMANDER'` и `focusScreen: 3`, `Alt+F1…F3` — `focusScreen`; перевод на чужой экран — `windows.focus(n)` и сообщение `focusScreen`; выбор области, черновика и единицы пишется в `writeRoomSelection` и читается при монтировании через `reconcileSelection` (перезагрузка главного окна возвращает выбранную область); корень — `data-focused-area`, `data-open-draft`. Кнопок паузы, скорости и скачка нет. При уходе с вкладки — `windows.closeAll()`.

`RoomStatusBar(props: Readonly<{ statuses: Record<ScreenNumber, WindowSyncStatus>; link: ProjectionLink; pendingSaves: number; inSync: boolean; onOpenAgain(screen: 2 | 3): void }>)` — подписи состояний: «На связи», «Отстаёт», «Потеряно», «Не подключено»; у потерянного и неподключённого окна кнопка «Открыть экран N снова»; строка «Все три экрана показывают одну операцию» при `inSync`; при `pendingSaves > 0` — «Сохраняется изменений: N».

- [ ] **Step 1: Write the failing tests** — `kshvi-command-room.test.tsx`:

```ts
it('parseRoomHotkey: области, командующий, экраны; прочее игнорируется', () => {
  const key = (code: string, extra = {}) => parseRoomHotkey({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, code, ...extra });
  expect(key('Digit1')).toEqual({ kind: 'area', area: STAFF_AREAS[0] });
  expect(key('Digit8')).toEqual({ kind: 'area', area: STAFF_AREAS[7] });
  expect(key('Digit0')).toEqual({ kind: 'area', area: 'COMMANDER' });
  expect(key('F2')).toEqual({ kind: 'screen', screen: 2 });
  expect(key('Digit9')).toBeNull(); expect(key('F4')).toBeNull();
  expect(key('Digit1', { ctrlKey: true })).toBeNull(); expect(key('Digit1', { altKey: false })).toBeNull();
});
it('Alt+3 переводит область всем окнам и фокус на экран 3', () => { /* keydown Digit3 → bus: focusArea STAFF_AREAS[2], focusScreen 3; root[data-focused-area] */ });
it('Alt+0 — панель командующего; Alt+F2 — фокус экрана 2; Alt+F1 — фокус главного окна', () => { /* window.focus spy для F1 */ });
it('hello окна получает контекст', () => { /* sideBus.send hello 2 → sideBus получил context с csrfToken и assignment */ });
it('состояние окон: нет, на связи, отстаёт, потеряно; кнопка повторного открытия', async () => {
  /* без beat → «Не подключено»; beat 2 и 3 → «На связи»; тик 2 отстал на 5 → «Отстаёт»; 6 с тишины окна 3 → «Потеряно»;
     клик «Открыть экран 3 снова» → windows.open([3], …); главное окно не падает */
});
it('«Раскрыть экраны 2 и 3» открывает оба окна своей стороны и сеанса', async () => { /* windows.open([2,3], { exerciseId, sessionId, sideId }) */ });
it('перезагрузка главного окна возвращает выбранную область и открытый черновик', () => {
  /* проекция с DRAFT в FIRES; Alt+3; unmount; render снова → data-focused-area === 'FIRES', data-open-draft === 'd1' */
});
it('офицер без назначения: панели только для просмотра, submit не уходит на сервер', async () => { /* commandDecision не вызван */ });
it('в комнате нет паузы, скорости и скачка', () => { expect(screen.queryByRole('button', { name: /пауза|скорость|скачок/i })).toBeNull(); });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-room.test.tsx`
Expected: FAIL — нет `hotkeys` и `CommandRoom`.
- [ ] **Step 3: Implement** хоткеи, `CommandRoom`, `RoomStatusBar`, стили (тёмная тема командного пункта, шрифт тела не меньше 18 px, заголовки 28 px, расчёт на 1920×1080; цвета состояний — одна палитра для «на связи», «отстаёт», «потеряно»).
- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run apps/editor/tests/kshvi-command-room.test.tsx apps/editor/tests/kshvi-command-screen-window.test.tsx && npm run typecheck 2>&1 | tail -3`
Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command apps/editor/tests/kshvi-command-room.test.tsx
git commit -m "КШВИ: командная комната в главном окне, клавиши областей и экранов, состояние трёх окон"
```

---

### Task 9: Выбор режима и стороны, замена рабочих мест командного сеанса

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/CommandModeSelect.tsx`, `room-side.ts`
- Modify: `apps/editor/src/modern/kshvi/KshviView.tsx` (`startOfficialSession`, ветка `activeTab === 'conduct'`)
- Test: `apps/editor/tests/kshvi-command-launch.test.tsx`

**Interfaces:**
- Consumes: `CommandMode`, `COMMAND_MODES`, `COMMAND_MODE_LABELS`, `validateCommandScenario` (часть 01); `conductRouteFor`, `commandActorOf` (задача 4); `CommandRoom` (задача 8); `ExerciseClient.createSession`.
- Produces (`room-side.ts`): `readRoomSide(sessionId: string): string | null`, `writeRoomSide(sessionId: string, sideId: string): void` (`sessionStorage`, ключ `def_ops.command.side:<sessionId>`).
- Produces (`CommandModeSelect.tsx`):

```ts
export function CommandModeSelect(props: Readonly<{
  modes: readonly CommandMode[];                                         // из сценария; порядок COMMAND_MODES
  sides: readonly Readonly<{ sideId: string; title: string }>[];          // играбельные стороны сценария
  fixedMode?: CommandMode;                                               // у существующего сеанса режим уже задан — выбирается только сторона
  onChoose(choice: Readonly<{ mode: CommandMode; sideId: string }>): void;
}>): JSX.Element;
```

  Заголовок «Выбор режима проведения»; две большие кнопки режима («Команда против компьютера» / «Команда против команды») — выбранная `aria-pressed`; ниже кнопки сторон; пояснение под выбранным режимом: «Вторую сторону ведут агенты системы» / «Вторая команда подключается к этому же сеансу своей стороной, чужая комната не видна»; кнопка «Войти в комнату» неактивна, пока не выбраны режим и сторона. Текстовых полей нет.
- Produces (в `KshviView.tsx`): функция `commandModesOf(card): readonly CommandMode[] | null` — режимы из раздела `command` подготовки запечатанной редакции (через `validateCommandScenario`); раздела нет или подготовка недоступна (`payloadAccess === 'PROJECTED'`) — `null`.

Поведение `KshviView`:
- `startOfficialSession`: если у карточки нет сеанса и `commandModesOf(card)` не `null` — не создавать сеанс, а перейти на вкладку «Проведение» с состоянием «выбор режима» (`CommandModeSelect`); после выбора `createSession(card.id, { revision, commandMode })`, сторона — `writeRoomSide`, затем прежний `selectExercise(…, 'conduct', 'launch', started)`; иначе — прежний вызов `createSession(card.id, { revision })` **без ключа** `commandMode`.
- Вкладка «Проведение» с сеансом: `conductRouteFor(session, role, actor)`: `LEGACY` — прежний код без изменений (карточка сеанса и `ConductWorkspace`); `COMMAND_ROOM` — `CommandRoom` (карточка сеанса не показывается, старый пульт не монтируется); `COMMAND_NOTICE` — «Сеанс идёт в командном режиме. Войдите ролью «Командующий» или «Офицер штаба»; рабочих мест группы розыгрыша и посредника в этом режиме нет.» и кнопка «Открыть библиотеку».
- Сеанс с режимом, но без сохранённой стороны (второй командующий открыл сеанс из библиотеки) — `CommandModeSelect` с `fixedMode`, только выбор стороны.

- [ ] **Step 1: Write the failing tests** — `kshvi-command-launch.test.tsx`:

```ts
it('CommandModeSelect: режимы из сценария, вход после выбора режима и стороны', () => {
  const onChoose = vi.fn();
  render(<CommandModeSelect modes={['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM']} sides={[{ sideId: 'blue', title: 'Синие' }, { sideId: 'red', title: 'Красные' }]} onChoose={onChoose} />);
  const enter = screen.getByRole('button', { name: 'Войти в комнату' }); expect((enter as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Команда против компьютера' }));
  fireEvent.click(screen.getByRole('button', { name: 'Синие' }));
  fireEvent.click(enter);
  expect(onChoose).toHaveBeenCalledWith({ mode: 'TEAM_VS_COMPUTER', sideId: 'blue' });
});
it('CommandModeSelect: режима нет в сценарии — кнопки нет; fixedMode — только сторона', () => { /* … */ });
it('запуск сценария с разделом command не создаёт сеанс до выбора режима', async () => {
  /* KshviView с подставным клиентом; клик «Запустить учение» → createSession не вызван, виден «Выбор режима проведения»;
     после выбора: createSession вызван с { revision: 2, commandMode: 'TEAM_VS_COMPUTER' }, виден заголовок «Командная комната» */
});
it('запуск обычного сценария: createSession без commandMode, прежнее рабочее место руководителя', async () => {
  /* createSession вызван с { revision: 2 } (нет ключа commandMode); виден заголовок «Руководитель учения» */
});
it('командный сеанс: командующий — комната, директор — сообщение, техническая эксплуатация — прежнее рабочее место', async () => { /* по роли */ });
it('командный сеанс не монтирует старый пульт: нет кнопок «Пауза», «Продолжить», «Скачок»', async () => { /* … */ });
it('охранный тест: command/** не импортирует conduct/', () => {
  for (const file of glob('apps/editor/src/modern/kshvi/command/**/*.{ts,tsx}')) expect(read(file)).not.toMatch(/from ['"]\.\.\/conduct|from ['"]\.\.\/\.\.\/conduct/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-launch.test.tsx`
Expected: FAIL — нет `CommandModeSelect`.
- [ ] **Step 3: Implement** `CommandModeSelect`, `room-side`, правки `KshviView`; маршрутизация идёт через `conductRouteFor`, остальной JSX вкладки не переписывается.
- [ ] **Step 4: Run tests — новые и все существующие тесты КШВИ редактора**

Run: `npx vitest run apps/editor/tests/kshvi-command-launch.test.tsx && npx vitest run apps/editor/tests/kshvi-*.test.ts apps/editor/tests/kshvi-*.test.tsx 2>&1 | grep -E "Test Files|Tests |FAIL" && npm run typecheck 2>&1 | tail -3`
Expected: PASS; без `FAIL` (в частности `kshvi-full-navigation.test.tsx`, `kshvi-workspaces.test.tsx`, `kshvi-client-routing.test.ts`).
- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi apps/editor/tests/kshvi-command-launch.test.tsx
git commit -m "КШВИ: выбор режима и стороны перед комнатой, командная комната вместо рабочих мест командного сеанса"
```

---

### Task 10: Сквозная проверка комнаты на трёх окнах

**Files:**
- Create: `apps/editor/tests/kshvi-command-room.spec.ts`
- Modify: `apps/editor/tests/kshvi-command-fixtures.ts` (`commandSseBody(frames)` — тело `text/event-stream` из кадров `event: projection`)

**Interfaces:**
- Consumes: всё выше; `mockApi`-приём из `kshvi-full-navigation.spec.ts` (маршруты `**/api/kshvi/**`; здесь `context.route`, чтобы маршруты видели и всплывающие окна).
- Produces: сквозной сценарий; снимки `docs/img/modern-kshvi-command-mode.jpg`, `docs/img/modern-kshvi-command-room.jpg`.

- [ ] **Step 1: Write the failing test** — `kshvi-command-room.spec.ts` (`test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'dark' })`; сервер подменён: `/exercises` с запечатанным учением, у которого в подготовке раздел `command` с обоими режимами и сторонами `blue`/`red`; `POST …/sessions` возвращает сеанс с `commandMode`; `GET …/command/projection` и `GET …/command/stream` отдают `sideProjection`):

```ts
test('командная комната: три окна, шина, восстановление окна', async ({ context, page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await mockCommandApi(context, { tick: 10 });
  await page.addInitScript(() => { /* localStorage: modern, kshvi, library — как в kshvi-full-navigation.spec.ts */ });
  await page.goto(`${baseUrl}/`);
  await page.getByRole('button', { name: 'Запустить учение Сквозное учение' }).click();
  await page.getByRole('button', { name: 'Запустить учение', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Выбор режима проведения' })).toBeVisible();
  await page.screenshot({ path: resolve('docs/img/modern-kshvi-command-mode.jpg'), type: 'jpeg', quality: 88 });
  await page.getByRole('button', { name: 'Команда против компьютера' }).click();
  await page.getByRole('button', { name: 'Синие' }).click();
  await page.getByRole('button', { name: 'Войти в комнату' }).click();
  await expect(page.getByRole('heading', { name: 'Командная комната' })).toBeVisible();
  await expect(page.getByRole('button', { name: /пауза|скачок/i })).toHaveCount(0);

  const popups = [context.waitForEvent('page'), context.waitForEvent('page')];
  await page.getByRole('button', { name: 'Раскрыть экраны 2 и 3' }).click();
  const [screen2, screen3] = await Promise.all(popups);
  await expect(screen2.getByTestId('command-screen-2')).toBeVisible();
  await expect(screen3.getByTestId('command-screen-3')).toBeVisible();
  await expect(page.getByText('Все три экрана показывают одну операцию')).toBeVisible();

  // шина: клавиша в главном окне меняет область во всех окнах
  await page.keyboard.press('Alt+Digit3');
  await expect(screen3.locator('[data-focused-area]')).toHaveAttribute('data-focused-area', 'FIRES');
  await expect(screen2.locator('[data-focused-area]')).toHaveAttribute('data-focused-area', 'FIRES');
  // шина: клавиша в окне экрана 3 доходит до главного окна
  await screen3.keyboard.press('Alt+Digit0');
  await expect(page.locator('[data-focused-area]')).toHaveAttribute('data-focused-area', 'COMMANDER');

  // восстановление: окно 2 закрыто → «Потеряно», открыто снова → текущий момент
  await screen2.close();
  await expect(page.getByText('Потеряно')).toBeVisible({ timeout: 10_000 });
  const reopened = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Открыть экран 2 снова' }).click();
  const again = await reopened;
  await expect(again.getByTestId('command-screen-2')).toContainText('Оперативное время');
  await expect(page.getByText('Все три экрана показывают одну операцию')).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: resolve('docs/img/modern-kshvi-command-room.jpg'), type: 'jpeg', quality: 88 });
  expect(errors).toEqual([]);
});

test('сеанс без режима проведения открывает прежнее рабочее место', async ({ context, page }) => {
  /* mockCommandApi(context, { commandMode: null }); после запуска виден заголовок «Руководитель учения», «Командная комната» нет */
});
```

- [ ] **Step 2: Run test to verify it fails**

Запустить сервер редактора (`npm run dev -w @def-ops/editor` в отдельном терминале, порт 5173), затем:
Run: `KSHVI_BASE_URL=http://127.0.0.1:5173 npx playwright test apps/editor/tests/kshvi-command-room.spec.ts --workers=1 --reporter=line`
Expected: FAIL до подключения фикстур и маршрутов (нет `mockCommandApi` / `commandSseBody`).
- [ ] **Step 3: Implement** `mockCommandApi` и `commandSseBody` в `kshvi-command-fixtures.ts` (поток — конечный ответ с одним кадром; повторное подключение браузера и собственный повтор ленты дают следующий кадр с тем же тиком; отдельный маршрут `projection` — для восстановления).
- [ ] **Step 4: Run test to verify it passes**

Run: `KSHVI_BASE_URL=http://127.0.0.1:5173 npx playwright test apps/editor/tests/kshvi-command-room.spec.ts apps/editor/tests/kshvi-full-navigation.spec.ts --workers=1 --reporter=line`
Expected: оба файла PASS (прежний сквозной сценарий — без правок); в `docs/img/` обновились два новых снимка и не изменился `modern-kshvi-conduct.jpg` (`git status docs/img`).
- [ ] **Step 5: Commit**

```bash
git add apps/editor/tests/kshvi-command-room.spec.ts apps/editor/tests/kshvi-command-fixtures.ts docs/img/modern-kshvi-command-mode.jpg docs/img/modern-kshvi-command-room.jpg
git commit -m "КШВИ: сквозная проверка командной комнаты на трёх окнах и снимки экрана"
```

---

### Task 11: Описание системы, PDF и Word, полная проверка

**Files:**
- Modify: `docs/system.md` — раздел о проведении КШВИ (после абзаца «Вкладка «Проведение» при открытом официальном сеансе загружает серверную проекцию…», `rg -n "Вкладка «Проведение»" docs/system.md`); перечень вкладок и режимов в разделе 2.2 о КШВИ при необходимости
- Modify: `docs/system.pdf`, `docs/system.docx`

Модель, нормативы и часть II описания не меняются: `kb:seed`, `model:index`, `sim:norms` не нужны.

- [ ] **Step 1: Update `docs/system.md`**

Подраздел «Командная комната проведения». Содержание: вкладка «Проведение» сеанса с режимом (`commandMode`) открывает комнату вместо прежних рабочих мест руководителя, группы розыгрыша, посредника и обучаемого; сеансы без режима работают по-прежнему; режим и сторона выбираются при запуске (две кнопки режима, кнопки сторон; во втором режиме вторая команда входит в тот же сеанс своей стороной); три окна — главное окно (экран 1) и окна экранов 2 и 3, кнопка «Раскрыть экраны 2 и 3», в приложении окна раскладываются по мониторам и охраняются, в браузере открываются всплывающими окнами; каждое окно само подписано на SSE своей стороны и после обрыва возвращается в текущий момент (повтор 0,5 → 10 с, загрузка полной проекции при каждом переподключении); панель состояния окон («На связи», «Отстаёт», «Потеряно», кнопка «Открыть экран N снова»); одна клавиатура и мышь: курсор переводит ОС между мониторами, клавиши `Alt+1…8` — области, `Alt+0` — панель командующего, `Alt+F1…F3` — фокус экрана; недособранное решение области хранится на сервере и не теряется при передаче мыши и перезагрузке окна; роли «Командующий» и «Офицер штаба»: командующий правит все панели и распределяет области, офицер — назначенные ему; паузы, скорости и скачка в комнате нет. Одна фраза: содержимое экранов 1–3 наполняют следующие части, их описание дописывается вместе с ними. Без дат и без упоминаний ассистента.

Под текстом два снимка с подписями курсивом, описывающими видимое:

```markdown
![Выбор режима проведения](img/modern-kshvi-command-mode.jpg)

*Выбор режима проведения: две кнопки режима и кнопки сторон сценария; кнопка входа в комнату неактивна, пока не выбраны режим и сторона.*

![Командная комната](img/modern-kshvi-command-room.jpg)

*Командная комната в главном окне: режим и сторона, экран 1, панель состояния трёх окон с отметкой «На связи» и кнопки повторного открытия экранов 2 и 3.*
```

Подпись сверить со снимком перед коммитом (смотреть только эти два снимка).

- [ ] **Step 2: Собрать PDF и Word**

Run: `npm run docs:system 2>&1 | tail -3`
Expected: строки `PDF:` и `Word:` с `docs/system.pdf` и `docs/system.docx`.
- [ ] **Step 3: Полная проверка**

Run: `npm run typecheck 2>&1 | tail -3 && npm test 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: typecheck без ошибок; `Test Files` и `Tests` без `failed`; Rust: `cargo test -p defops-desktop expo 2>&1 | tail -3` — `test result: ok`.
- [ ] **Step 4: Commit**

```bash
git add docs/system.md docs/system.pdf docs/system.docx
git commit -m "КШВИ: описание командной комнаты проведения, снимки экрана, PDF и Word"
```

---

## Самопроверка плана

- **Покрытие спецификации:** выбор режима до комнаты и привязка к `session.commandMode` — задача 9; три окна по шаблону выставки и шина `def_ops.command` — задачи 2, 6, 7; синхронизация с проекцией стороны (этап 72) — задача 3; восстановление окна (этап 73, раздел 8) — задачи 3, 6, 7, 8; замена прежних рабочих мест (этап 10а) — задачи 4, 9 и таблица судьбы файлов; одна клавиатура и мышь (этап 86): клавиши — задача 8, фокус окон — задача 6, курсор — ОС (допущение в «Architecture»); панели областей и сохранение недособранного (86ж) — задачи 5, 7, 8 (содержимое панелей — часть 11); указание на карте и видимая область (86з) — шина и сигналы `pickOnMap/picked`, заглушка экрана 2 — задачи 2, 7 (карта — часть 10); читаемость (86и) — стили и проверка 1920×1080 в задаче 8, снимки 1440×900 в задаче 10.
- **Согласованность имён:** `CommandBusMsg`, `RoomArea`, `ScreenNumber`, `CommandWindowRef`, `RoomSignals`, `CommandScreenProps`, `CommandRoomView` определены в задачах 2 и 7 и используются в 3–10 без переименований.
- **Не сделано намеренно:** программный перенос курсора между окнами (невозможен в браузере; ОС водит мышь по мониторам); удаление `conduct/*` (нужен старым сеансам); содержимое экранов, конструктор решения и карта (части 09–11); серверное хранение распределения областей (в этой части оно живёт в окнах комнаты и передаётся по шине).
