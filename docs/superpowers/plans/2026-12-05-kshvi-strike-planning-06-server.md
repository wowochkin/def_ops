# Часть 06. Сервер планирования — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** сервис КШВИ ведёт планирование удара: по сценарию библиотеки и стороне открывает сеанс «против компьютера» в фазе планирования, хранит стрелки вариантов, считает варианты с потоком хода расчёта, принимает вариант (план в операцию, время пошло), а в конце суток плана останавливает время и снова открывает планирование — от достигнутого положения в том же сеансе.

**Architecture:** `services/kshvi/src/command/planning/` — `PlanningStore` (файл рядом с операциями, как разбор), `PlanningService` (start/arrows/compute/accept/endOfDay), маршруты `planning-routes.ts`; время — через `CommandSessionLifecycle` (старт на паузе, пуск при «Принять», техническая пауза в конце суток); расчёт — `computeVariants` (часть 05); план — `applyStrikePlan` через `command.mutate` (факты в журнал).

**Tech Stack:** TypeScript, `@def-ops/service-kit` (маршруты, SSE), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-kshvi-strike-planning-design.md`. **Общий план:** `…-roadmap.md`. Журналы частей 01–05.

## Решения контролёра (ledger части 06)
- Сеанс планирования создаётся на самом запечатанном сценарии библиотеки (без копии): сценарий не меняется, у него появляется сеанс. Это заменяет прежнее решение «учение-копия на пару сценарий/сторона».
- Фаза и результаты планирования — в отдельном хранилище по сеансу (не в журнале операции); в журнал операции попадает только принятие плана (`plan.accepted` и решения командира — часть 04).

## Global Constraints
- Права — как у запуска проведения: открыть/считать/принять — `exercise:conduct` (найти точное имя полномочия, которым защищён `POST …/command/start`, и использовать его же).
- Расчёт — не дольше 30 (+5) с на «Белгороде»; поток хода — SSE с событиями `progress`, `variant`, `failed`, `done`; повторный расчёт отменяет предыдущий (`AbortSignal`).
- Варианты: 2–4, проверка — `validateArrows` (сообщения — в ответе).
- Сценарий только «команда против компьютера» и только современный (исторических не открывать — понятная ошибка 422).
- Русские тексты ошибок. Проверки — только тесты задачи; полный прогон — в части 09.

## Review Focus
- Двойное «Принять», «Принять» во время расчёта, расчёт после «Принять» (фаза не та) — 409 с понятным текстом (задача 3).
- Сервер перезапустился посреди планирования — фаза и стрелки восстановлены из хранилища, результаты — тоже (задача 1).
- Конец суток во время отсутствия клиента — пауза и фаза планирования, при входе клиент видит планирование (задача 4).
- Отказ одного варианта в расчёте — остальные в ответе, отказ с причиной (задача 3).
- Собранное приложение: поток расчёта запускается из сборки (задача 5).

---

### Task 1: Хранилище планирования
**Files:** Create `services/kshvi/src/command/planning/planning-store.ts`; Modify `services/kshvi/src/persistence.ts` (файловое хранилище в каталоге `command/` рядом с операциями; память — для тестов/без файла); Test `services/kshvi/tests/command-planning-store.test.ts`.
```ts
type PlanningRecord = Readonly<{ organizationId: string; sessionId: string; exerciseId: string; sideId: string;
  phase: 'PLANNING' | 'COMPUTING' | 'CONDUCT'; dayIndex: number; dayStartAt: string;
  arrows: readonly StrikeArrow[]; results: readonly (VariantResult | Readonly<{ arrowId: string; failed: string }>)[] | null;
  summary: string | null; best: Readonly<Record<string, readonly string[]>> | null; acceptedArrowId: string | null; updatedAt: string }>;
interface PlanningStore { get(org: string, sessionId: string): Promise<PlanningRecord | null>; put(record: PlanningRecord): Promise<void>; listByExercise(org: string, exerciseId: string): Promise<readonly PlanningRecord[]> }
```
Файл — по образцу `FileCommandDebriefRepository` (`file-command-stores.ts`), атомарная запись.
- [ ] Тесты: запись/чтение, восстановление после «перезапуска» (новый экземпляр на том же каталоге), список по учению. Run (FAIL) → Implement → Run (PASS). Commit — «Планирование удара: хранилище планирования».

### Task 2: Сервис планирования — открыть, стрелки
**Files:** Create `services/kshvi/src/command/planning/planning-service.ts`; Test `services/kshvi/tests/command-planning-service.test.ts`.
- `start(actor, exerciseId, sideId)`: учение запечатано, режимы сценария включают `TEAM_VS_COMPUTER`, сторона есть и играбельна → `store.createSession(actor, exerciseId, { revision, commandMode: 'TEAM_VS_COMPUTER' })` (сторона игрока — `sideId`, как это делает проведение: найти, где выбирается сторона комнаты), `command.ensureOperation`, `lifecycle.start(sessionId, { paused: true })`, запись `PlanningRecord` (фаза `PLANNING`, `dayIndex: 1`, `dayStartAt = clock.now`). Возврат `{ exerciseId, sessionId }`. Уже есть незавершённый сеанс планирования этого учения и стороны — вернуть его (не плодить).
- `get(org, sessionId)` → запись + `issues` (`validateArrows` по текущей операции) + оценка противника для правого экрана: потенциал противника по оценке стороны (`buildSideBeliefState` → `sidePotential` по заместителям) диапазоном ±20 % с «достоверностью» — средней уверенностью контактов.
- `saveArrows(org, sessionId, arrows)` — только в фазе `PLANNING`; проверка; сброс прежних результатов.
- [ ] Тесты (in-memory хранилища, как в `command-session-service.test.ts`; учение — помощник `sealApprovedExercise` из `tests/helpers/full-seal.ts`): старт создаёт сеанс на паузе и запись; повторный старт возвращает тот же; исторический/без TEAM_VS_COMPUTER — 422; стрелки сохраняются и проверяются; в фазе не `PLANNING` — 409. Commit — «Планирование удара: сервис — открытие и стрелки».

### Task 3: Расчёт и принятие
**Files:** Modify `planning-service.ts`; Test тот же файл.
- `compute(org, sessionId, onEvent, signal)`: фаза `PLANNING`, стрелок 2–4 без ошибок проверки → фаза `COMPUTING`; `computeVariants({ base: текущая операция, sideId, arrows, hours: PLANNING.formation…dayTaskHours })` (взять часы суток плана из `PLANNING`); события наружу; итог → `results`, `compareVariants` → `summary`/`best`, фаза `PLANNING`. Повторный вызов отменяет предыдущий расчёт этого сеанса.
- `accept(org, sessionId, arrowId)`: фаза `PLANNING`, есть результаты, стрелка из них и не `failed` → `command.mutate(org, sessionId, s => applyStrikePlan(s, sideId, arrow).state)` (найти точную сигнатуру `mutate`), `acceptedArrowId`, фаза `CONDUCT`, `lifecycle` — снять паузу (тот же путь, что `POST …/command/pace` с `paused: false`).
- [ ] Тесты (`engine: 'fixed'`): расчёт двух стрелок → результаты и вывод; один вариант падает → в результатах `failed`; принятие → в операции `strikePlan`, фаза `CONDUCT`, часы идут; двойное принятие / принятие во время расчёта / расчёт после принятия — 409. Commit — «Планирование удара: расчёт и принятие».

### Task 4: Конец суток — снова планирование
**Files:** Modify `services/kshvi/src/command/command-lifecycle.ts` (или обработчик шага часов в `app.ts`), `planning-service.ts`; Test `services/kshvi/tests/command-planning-day-end.test.ts`.
- На шаге часов сеанса с записью планирования в фазе `CONDUCT`: модельное время ≥ `strikePlan.acceptedAt + сутки плана` → техническая пауза часов (`lifecycle` pause), запись: фаза `PLANNING`, `dayIndex + 1`, `dayStartAt = now`, стрелки и результаты очищены, `acceptedArrowId: null`.
- [ ] Тесты: часы дошли до конца суток → пауза, фаза `PLANNING`, день 2; до конца суток — ничего. Commit — «Планирование удара: конец суток возвращает планирование».

### Task 5: Маршруты и поток хода; сборка приложения
**Files:** Create `services/kshvi/src/command/planning/planning-routes.ts`; Modify `services/kshvi/src/app.ts` (регистрация), `scripts/desktop-bundle.mjs` (если сервис КШВИ собирается — отдельная точка входа для `variant-worker`; если не собирается — проверить, как он запускается в приложении, и убедиться, что поток стартует там же); Test `services/kshvi/tests/command-planning-routes.test.ts`.
- `POST /kshvi/planning/start` `{ exerciseId, sideId }` → `{ exerciseId, sessionId }`.
- `GET /kshvi/exercises/:exerciseId/sessions/:sessionId/planning` → запись + проверка + оценка противника.
- `PUT …/planning/arrows` `{ arrows }`.
- `POST …/planning/compute` → SSE (`event: progress|variant|failed|done`, `data: JSON`); обрыв соединения отменяет расчёт.
- `POST …/planning/accept` `{ arrowId }`.
- Ошибки — `HttpError` с русскими текстами (409/422/404/403).
- [ ] Тесты маршрутов (как `command-routes.test.ts`): права, коды, SSE-события расчёта с `engine: 'fixed'` (параметр сервиса для тестов), принятие. Commit — «Планирование удара: маршруты и поток хода расчёта».

### Task 6: Клиент и описание; проверка контролёра
**Files:** `apps/editor/src/modern/kshvi/kshvi-api.ts` (методы `planningStart`, `planningGet`, `planningSaveArrows`, `planningCompute` (EventSource-подобный поток через fetch, т. к. POST), `planningAccept` — по образцу существующих), тест клиента рядом с существующими (`rg -l "commandDecision" apps/editor/tests`); `docs/system.md` — подраздел «Сервер планирования» (фазы, сутки, повтор каждого дня, права); генераторы.
- [ ] Commit — «Планирование удара: клиент сервиса и описание».
- [ ] Проверка контролёра (скрипт): старт на «Белгороде» → 3 стрелки → расчёт (время) → принятие → проведение с темпом до конца суток → пауза и фаза планирования; итог проведения против строки результата принятого варианта — совпадение по существу (рубеж: тот же исход; потери ± 20 %).
