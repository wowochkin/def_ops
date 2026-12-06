# Часть 05. Расчёт вариантов — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** от одного состояния операции система просчитывает 2–4 варианта стрелки на сутки — каждый в своём потоке, в памяти, с командирами обеих сторон — и выдаёт для каждого все строки колонок сравнения, данные карты результата, развёртки потенциала и ход суток; все варианты вместе — не дольше 30 (+5) с на «Белгороде»; один и тот же вариант от того же состояния даёт тот же результат.

**Architecture:** модель — `packages/kshvi/src/command/planning/` (`createPlanningFork`, `runVariant` с внешним источником позиции командира, `computeVariantResult`, `compareVariants`); режим расчёта `OperationState.planningRun` выключает прогнозы типовых вариантов экрана решений; сервис — `services/kshvi/src/command/planning/` (пул `worker_threads`, в каждом потоке свой `RustWorker`, ход расчёта сообщениями, отказ одного потока не роняет остальные).

**Tech Stack:** TypeScript, Node `worker_threads`, Rust-процесс `agents-kshvi-worker`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-kshvi-strike-planning-design.md` («Показатели в колонках», «Ограничения»). **Общий план:** `docs/superpowers/plans/2026-12-05-kshvi-strike-planning-roadmap.md`. Журналы частей 01–04 (`.superpowers/sdd/…/progress.md`) — решения, в том числе «угадала ли оборона» по направлению и честное «подавлено до атаки».

## Global Constraints

- Бюджет: все варианты (до 4) — ≤ 30 с, допустимо +5 с, на «Белгороде», этот Mac (16 ядер). Один вариант ≤ бюджета сам по себе.
- Детерминизм: одинаковые состояние, стрелка и источник позиции → одинаковый результат (сравнение по хэшу строк и итогового состояния частей).
- Варианты считаются от одного форка исходного состояния; исходное состояние сеанса не меняется.
- Оборона решает только по своим сведениям (как в частях 03–04); цифры по противнику в результатах — из истины расчёта.
- Строка без данных модели не показывается (не выдумывать).
- Язык подписей — русский. Проверки — только тесты задачи; полный прогон — в части 09. Модели агентов: исполнители — Sonnet medium (high — пул потоков и детерминизм), проверяющие — Sonnet low/medium.

## Review Focus

- Поток расчёта упал или Rust-процесс не поднялся — остальные варианты досчитаны, упавший помечен с причиной, ответ не висит (задача 5).
- Варианты с одинаковой стрелкой дают одинаковые строки (задача 2, задача 6).
- Обороняющаяся сторона без командира-компьютера, сторона без артиллерии, стрелка без ударной группировки — результат с понятной причиной, а не исключение (задачи 2–3).
- Сравнение лучших значений учитывает направление «больше — лучше / меньше — лучше» и равенство (задача 4).
- Повторный расчёт не накапливает Rust-процессы и потоки (задача 5).

---

### Task 1: Форк для расчёта и режим без прогнозов экрана решений

**Files:** `packages/kshvi/src/command/operation/types.ts` (`planningRun?: true`), `packages/kshvi/src/command/decisions/sections-system.ts` и/или `typical-variants.ts` (при `planningRun` не считать прогнозы типовых вариантов — найти место: профиль показал `ensureTypicalVariants → forecastDecision → simulateAhead`), Create `planning/fork.ts`; Test `packages/kshvi/tests/command-planning-fork.test.ts`.

**Interfaces — Produces:** `createPlanningFork(state: OperationState): OperationState` — глубокая копия без журнала (`journal: []`), `planningRun: true`; исходное не меняется.

- [ ] Тесты: форк не делит объекты с исходным; журнал пуст; шаг модели на форке не вызывает прогноз типовых вариантов (шпион через счётчик на экспортируемой функции или проверка, что у типовых вариантов нет нового прогноза); исходное состояние без `planningRun` считает как раньше.
- [ ] Run (FAIL) → Implement → Run (PASS) + тесты типовых вариантов (`rg -l "TypicalVariant|typical-variants" packages/kshvi/tests`).
- [ ] Commit — «Планирование удара: форк для расчёта без прогнозов экрана решений».

### Task 2: Прогон варианта в памяти

**Files:** Create `planning/run-variant.ts`; Modify агентский модуль пакета (перенести `isDue` из `services/kshvi/src/command/agents/command-agents.ts` в пакет как `agentCycleDue(state, sideId): boolean`, сервисный раннер — использовать её); Test `packages/kshvi/tests/command-planning-run-variant.test.ts`.

**Interfaces — Produces:**
```ts
type PostureSource = (state: OperationState, sideId: string) => Promise<AgentPosture>;
type VariantProgress = Readonly<{ arrowId: string; modelAt: string; fraction: number; phase: StrikePlan['phase'] | null; note: string | null }>;
function runVariant(base: OperationState, sideId: string, arrow: StrikeArrow, options: Readonly<{
  hours: number; stepMinutes: number; posture: PostureSource; onProgress?: (p: VariantProgress) => void;
}>): Promise<Readonly<{ start: OperationState; end: OperationState; formation: Formation; issues: readonly string[]; timeline: readonly Readonly<{ at: string; text: string }>[] }>>;
```
- `createPlanningFork(base)` → `applyStrikePlan` → цикл: `advanceOperation(state, next, 5)` на `stepMinutes` (по умолчанию 10); после шага для каждой стороны с `agentCycleDue` — `posture(state, side)` → `planAgentCycle` → `applyAgentPlan`; ход — после каждого шага.
- `timeline` — смены фаз плана, взятие рубежа, ввод второго эшелона, отходы обороны в полосе, решения основных усилий обороны (из фактов `agent.intent` и событий).
- Нет ударной группировки — результат с `issues`, без прогона.

- [ ] Тесты (фикстура `tests/helpers/command-agents-fixture.ts`, источник позиции — функция, возвращающая `CONTINUE_ORDER`): прогон 6 ч даёт ход и фазы; два прогона от одного состояния → одинаковый хэш `end.units` и `end.decisions`; исходное состояние не меняется; без ударной группировки — причина.
- [ ] Run (FAIL) → Implement → Run (PASS) + `services/kshvi/tests/command-agents-runner.test.ts` (после переноса `isDue`).
- [ ] Commit — «Планирование удара: прогон варианта в памяти».

### Task 3: Строки колонок сравнения

**Files:** Create `planning/variant-rows.ts`, `planning/variant-result.ts`; Test `packages/kshvi/tests/command-planning-variant-result.test.ts`.

**Interfaces — Produces:**
```ts
type VariantRowGroup = 'Боевой потенциал' | 'Задача дня' | 'Наши силы' | 'Противник';
type VariantRow = Readonly<{ id: string; group: VariantRowGroup; title: string; unit: string; better: 'higher' | 'lower' | null }>;
const VARIANT_ROWS: readonly VariantRow[];
function computeVariantResult(run: Awaited<ReturnType<typeof runVariant>>, sideId: string, arrow: StrikeArrow): VariantResult;
```
`VariantResult` — как в общем плане, плюс `rows: Record<rowId, number | string | null>`. Строки (только из модели; если величины нет — `null`, строка в интерфейсе скрывается):
- Боевой потенциал: наш в начале / в конце / сохранено %; противника в начале / в конце / сохранено %; соотношение потенциалов на направлении удара (части в полосе ± 10 км) в начале / в конце.
- Задача дня: рубеж взят (время или «нет»); осталось до рубежа, км; глубина продвижения передовой, км; средний темп, км/ч; огонь подготовки — ударов; позиций противника, подавленных до атаки (> 0,2).
- Наши силы: погибшие; раненые; танки потеряно; БМП и БТР потеряно; артиллерия потеряно; залпов израсходовано и остаток %; горючее — запас хода в конце, км; МПС средний %; частей с МПС ниже порога отказа; беспилотников потеряно / в строю; доля частей на связи %.
- Противник: погибшие и раненые; техника потеряно; залпов и средств ПВО израсходовано; МПС средний %; основные усилия — направление; угадал ли (`да`/`нет` — направление основных усилий в конце суток = направление, чей сектор пересекает стрелка, иначе ближайшее к полосе); резерв — введён (частей) и куда; позиций потеряно; потенциал на следующем рубеже (части противника в полосе за рубежом задачи дня).
- `breakdowns.start/end` — `groupPotential` для ударной группировки, второго эшелона, обороны в полосе; `achievedLine` — позиции передовых частей ударной группировки в конце; `mainEffort` — последнее решение обороны.

- [ ] Тесты на фикстуре: каждая группа строк считает ожидаемое на подготовленных состояниях «начало/конец»; «угадал» — да/нет; строка без данных — `null`.
- [ ] Run (FAIL) → Implement → Run (PASS).
- [ ] Commit — «Планирование удара: строки колонок сравнения».

### Task 4: Сравнение вариантов

**Files:** Create `planning/compare.ts`; Test `packages/kshvi/tests/command-planning-compare.test.ts`.

**Interfaces — Produces:** `compareVariants(results: readonly VariantResult[], labels: Record<arrowId, string>): Readonly<{ best: Record<rowId, readonly string[]>; summary: string }>` — лучшие значения по `better` (равные — все); вывод одной фразой: «Вариант N: рубеж взят к HH:MM при наименьших потерях» / «Ни один вариант не взял рубеж; дальше всех продвинулся вариант N (X км)» / «Вариант N сохранил больше потенциала (X %)» — правило выбора фразы: рубеж взят → самый ранний; иначе — наибольшая глубина; при равенстве — наибольший сохранённый потенциал.
- [ ] Тесты на каждую ветку фразы и на равенство.
- [ ] Run (FAIL) → Implement → Run (PASS).
- [ ] Commit — «Планирование удара: сравнение вариантов и вывод».

### Task 5: Пул расчёта в сервисе

**Files:** Create `services/kshvi/src/command/planning/variant-pool.ts`, `services/kshvi/src/command/planning/variant-worker.ts`; Test `services/kshvi/tests/command-planning-pool.test.ts`.

**Interfaces — Produces:**
```ts
type PoolEvent = { type: 'progress'; progress: VariantProgress } | { type: 'done'; arrowId: string; result: VariantResult } | { type: 'failed'; arrowId: string; reason: string };
function computeVariants(input: Readonly<{ base: OperationState; sideId: string; arrows: readonly StrikeArrow[]; hours: number }>,
  options: Readonly<{ onEvent: (e: PoolEvent) => void; signal?: AbortSignal; engine?: 'rust' | 'fixed' }>): Promise<readonly (VariantResult | { arrowId: string; failed: string })[]>;
```
- Один `worker_threads.Worker` на вариант (не больше числа вариантов, не больше `min(4, os.availableParallelism() − 1)`); в потоке — `RustWorker` (`persistentRustTransport()`), источник позиции — `buildEngineProjection` + `evaluateChoices` как в сервисном раннере; закрытие Rust-процесса в `finally`.
- Загрузка кода в потоке под `tsx` (в разработке): `new Worker(url, { execArgv: ['--import', 'tsx'] })` — проверить, как сервис запускается в приложении (`apps/desktop/server/launch.mjs`), и сделать путь, работающий и там.
- Отказ потока (исключение, выход, отказ Rust) → событие `failed`, остальные продолжают; `signal` отменяет всё и завершает потоки.
- Тест: два варианта на фикстуре с `engine: 'fixed'` (без Rust) — оба результата, события хода; искусственно падающий вариант — `failed`, второй досчитан; отмена — потоки завершены.
- [ ] Run (FAIL) → Implement → Run (PASS).
- [ ] Commit — «Планирование удара: пул расчёта вариантов в потоках».

### Task 6: Замер и детерминизм на «Белгороде»; описание

- [ ] Скрипт контролёра (неотслеживаемый) — 3 стрелки на «Белгороде» через `computeVariants` с Rust: общее время (бюджет 30 (+5) с), время каждого варианта, строки и вывод `compareVariants`; повтор того же варианта дважды — одинаковые строки (если нет — найти источник недетерминизма в цепочке командира: Rust-движок, порядок вызовов, `Date.now`, и исправить отдельной задачей).
- [ ] Описание `docs/system.md`: расчёт вариантов (форк, параллельно, без прогнозов экрана решений, строки колонок, «угадала ли оборона», вывод одной фразой); генераторы.
- [ ] Commit — «Планирование удара: описание расчёта вариантов».
