# Часть 09. Экран 1: показатели, графики, прогнозы — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** экран 1 командной комнаты показывает не меньше 40 показателей с единицами и 30 графиков восьми видов, план против факта с выделением срыва и прогноз с полосой неопределённости, подсвечивает показатели, задетые собираемым на экране 3 решением, и остаётся читаемым с трёх метров на телевизоре 1920×1080.

**Architecture:** сервер дополняет `SideProjection` двумя полями (`checkpoints`, `forecast`) и держит кольцо истории показателей на сторону (`IndicatorFeed`); клиент берёт показатели и план только из проекции, историю — из серверного кольца с дозаписью по тикам, рисует всё чистым SVG без библиотеки (в `package.json` редактора графических библиотек нет). Экран — шесть листов («Обзор» со всеми показателями и пять тематических: плитки группы + графики группы) на сцене 1920×1080, масштабируемой по окну; один `requestAnimationFrame` на экран, плитки и графики — `React.memo` по версии данных.

**Tech Stack:** TypeScript, React 19, чистый SVG, Vitest + Testing Library (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 8.1, 5а.2 «задетые решением показатели подсвечиваются на экране 1», 7.4, 11, 16, 17, 20 п. 4; этапы 74–78 раздела 21). **Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md` (раздел «Общие интерфейсы» — имена дословно).

## Входы от частей 01–08, которых нет в общем договоре

Части 01–08 считаются смерженными. Перед задачей 1 исполнитель находит имена одной командой и, если имя другое, меняет только место подключения:

- заглушка экрана и тип роли: `rg -n "IndicatorsScreen" apps/editor/src/modern/kshvi/command` — берём из неё тип `role`; если роли нет в типе, использовать `'COMMANDER' | 'STAFF_OFFICER'` (часть 01);
- шина: `rg -n "export (type|interface) CommandBus|export function commandBus" apps/editor/src/modern/kshvi/command` — используется только подписка на сообщения и отправка `CommandBusMsg`;
- факт контрольной точки: `rg -n "'checkpoint'" packages/kshvi/src/command` — считается, что `payload` факта — `CheckpointSummary` (общий план, часть 03); иначе адаптер только в `checkpointsOf` (задача 2);
- наращивание: `rg -n "escalation" packages/kshvi/src/command/operation` — функция интенсивности на момент нужна `buildSideBeliefState` (задача 2);
- такт часов и SSE: `rg -n "projection" services/kshvi/src/command/command-clock.ts services/kshvi/src/command/command-routes.ts` — места, где вызывается `projectSide`;
- база HTTP клиента: `rg -n "const .*(BASE|Url)|function .*request" apps/editor/src/modern/kshvi/kshvi-api.ts`.

## Решения части

- **Новые поля проекции** (общий план разрешает добавлять поля): `SideProjection.checkpoints: readonly CheckpointSummary[]` и `SideProjection.forecast: IndicatorForecast | null`. `projectSide` возвращает `forecast: null`; прогноз накладывает сервис (`IndicatorFeed`), потому что расчёт дорогой и не идёт на каждый тик.
- **Прогноз** строит `simulateAhead` (часть 03) не от истины, а от **состояния по сведениям стороны** (`buildSideBeliefState`): без будущих событий большого размера, без замысла и решений другой стороны, без истинной силы противника; противник — по обнаруженным контактам с допущенной силой «равна средней своей части того же эшелона» (допущение `IND-FORECAST-V1`). Иначе полоса прогноза выдавала бы стороне то, чего она не знает (спецификация, разделы 3.2, 16). Ансамбль из 5 прогонов с разными зёрнами ГСЧ: линия — медиана, полоса — разброс от наименьшего до наибольшего. Горизонт — до следующей контрольной точки и ещё один интервал точек, 12 точек.
- **История показателей.** Проекция приходит снимком на тик, поэтому историю ведёт кольцо `IndicatorHistory` (≤ 480 отсчётов, при переполнении старые отсчёты прореживаются вдвое, шаг удваивается, отсчёты контрольных точек не удаляются). Источник истины — сервер (`IndicatorFeed.history(sideId)`, маршрут `.../command/indicator-history`): окно, подключившееся позже или после обрыва, получает кольцо целиком; дальше клиент дописывает отсчёты теми же чистыми функциями. Кольцо серверное, в памяти: после перезапуска сервера оно начинается заново (в базу не пишется; графики честно показывают меньший срок, а не выдуманный).
- **Показатели не придумываются на клиенте.** Плитка есть только у показателя из `projection.indicators`; `null` — «нет данных», никогда не 0. Распределения по направлениям, эшелонам, типам техники и возрасту контактов — агрегаты проекции (`ownUnits`, `contacts`, `objectives`), подписаны как распределения и не выдаются за показатели.
- **Статус** — по плану: `IND-STATUS-V1` — учебное допущение отображения: недобор против плана больше 10 % — `WARN`, больше 25 % — `BREAK`.
- **Читаемость.** Сцена 1920×1080, масштаб по окну; шрифт не меньше 22 px в логических пикселях, значение плитки — 40–56 px. Цвет не единственный носитель смысла: у каждого статуса своя форма.
- **Клавиши экрана:** `1…6` и `←/→` — листы; события с Alt/Ctrl/Meta и из полей ввода не обрабатываются (клавиши Alt+цифра принадлежат части 08).

## Global Constraints

- Язык интерфейса, сообщений и коммитов — русский; на экране нет английских подписей состояний (раздел 17).
- Каждая цифра с единицей измерения; «неизвестно» не заменяется нулём: пропуск линии, штриховка ячейки, «нет данных» (разделы 2, 8.1, 11).
- Не меньше 40 показателей и не меньше 24 графиков не меньше пяти видов — нижняя граница (раздел 8.1).
- Срыв планового показателя выделяется в момент срыва, без отдельного перехода (раздел 8.1): полоса срыва видна на каждом листе.
- Экран не меняет состояние боя: ни одного запроса, кроме чтения проекции и истории (раздел 16).
- Тёмная тема, переменные `--kshvi-*` из `apps/editor/src/modern/kshvi/kshvi.css`; анимация только по смыслу: вспышка срыва, затухание устаревшего (раздел 17).
- Шрифты — `Roboto Condensed`, `PT Sans Narrow` (уже подключены в приложении).
- Проверки во время работы — `npx vitest run <файл>`; перед коммитом задачи — `npm run typecheck 2>&1 | tail -3`; коммиты на русском.

## Review Focus

- Не меньше 40 показателей и 24 графиков присутствуют и питаются реальной проекцией (модель операции эталонного сценария), а не фикстурой экрана — тест в задаче 9.
- Ни один показатель не придуман на клиенте: нет в проекции — нет плитки; `null` — «нет данных»; график без данных пишет «нет данных», а не рисует нулевую линию — тесты в задачах 4, 5, 9.
- Стоимость отрисовки на каждом тике в бюджете: на тик меняется только то, что изменилось; один `requestAnimationFrame`; невидимые листы не монтируются — тесты в задачах 4, 9, 10.
- Прогноз не раскрывает скрытого: два состояния, различающиеся только скрытым (будущее событие, замысел агента, сила необнаруженного противника), дают одинаковый прогноз — тест в задаче 2.
- Окно, переподключившееся посреди длинного боя, получает историю целиком, память кольца ограничена, шрифты не мельче 22 px — тесты в задачах 3, 4, 10.

---

### Task 1: Полярность показателей, план на момент и статус

**Files:**
- Create: `packages/kshvi/src/command/indicators/polarity.ts`
- Create: `packages/kshvi/src/command/indicators/status.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт)
- Modify: `packages/sim/data/rules/norms.json` — строка `kshvi-indicator-status` (`modernEnvironment`, `kind: "assumption"`, `parameters` = `INDICATOR_STATUS_V1` без `assumptionId`)
- Test: `packages/kshvi/tests/command-indicator-status.test.ts`

**Interfaces:**
- Consumes: `COMMAND_INDICATORS`, `CommandScenario['plannedIndicators']` (часть 01)
- Produces:
  - `type IndicatorPolarity = 'HIGHER_BETTER' | 'LOWER_BETTER' | 'NEUTRAL'`; `const INDICATOR_POLARITY: Readonly<Record<string, IndicatorPolarity>>` — по одной записи на каждый `COMMAND_INDICATORS[i].id` (в строю — выше лучше; потери, возраст сведений, задержка, неразобранные донесения — ниже лучше; погода и «открытые секции» — нейтральные)
  - `type IndicatorStatus = 'OK' | 'WARN' | 'BREAK' | 'NO_PLAN' | 'UNKNOWN'`
  - `const INDICATOR_STATUS_V1 = { assumptionId: 'IND-STATUS-V1', warnShortfall: 0.1, breakShortfall: 0.25, scaleFloor: 1 } as const`
  - `type PlanPoint = CommandScenario['plannedIndicators'][number]`
  - `function planValueAt(plan: readonly PlanPoint[], sideId: string, indicatorId: string, at: string): number | null` — линейная интерполяция между соседними точками стороны и показателя; до первой точки — `null`; после последней — значение последней
  - `function classifyIndicator(input: Readonly<{ value: number | null; plan: number | null; polarity: IndicatorPolarity }>): IndicatorStatus`

Недобор: `HIGHER_BETTER` — `(plan − value) / max(|plan|, scaleFloor)`, `LOWER_BETTER` — `(value − plan) / max(|plan|, scaleFloor)`; ≤ 0 — `OK`; ≤ `warnShortfall` — `OK`; ≤ `breakShortfall` — `WARN`; иначе `BREAK`.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { COMMAND_INDICATORS, INDICATOR_POLARITY, INDICATOR_STATUS_V1, classifyIndicator, planValueAt } from '../src/command';

const t = (hours: number) => new Date(Date.UTC(2030, 0, 1, 6 + hours)).toISOString();
const plan = [
  { id: 'p1', sideId: 'blue', indicatorId: 'x', at: t(0), value: 100 },
  { id: 'p2', sideId: 'blue', indicatorId: 'x', at: t(10), value: 200 },
  { id: 'p3', sideId: 'red', indicatorId: 'x', at: t(0), value: 999 },
];

describe('план на момент', () => {
  it('интерполирует между точками стороны и показателя', () => expect(planValueAt(plan, 'blue', 'x', t(5))).toBe(150));
  it('до первой точки плана нет, после последней держится последнее значение', () => {
    expect(planValueAt(plan, 'blue', 'x', t(-1))).toBeNull();
    expect(planValueAt(plan, 'blue', 'x', t(20))).toBe(200);
  });
  it('точки другой стороны и другого показателя не учитываются', () => expect(planValueAt(plan, 'blue', 'y', t(5))).toBeNull());
});

describe('статус показателя', () => {
  it.each([
    [null, 100, 'HIGHER_BETTER', 'UNKNOWN'], [50, null, 'HIGHER_BETTER', 'NO_PLAN'], [50, 100, 'NEUTRAL', 'NO_PLAN'],
    [950, 1000, 'HIGHER_BETTER', 'OK'], [1200, 1000, 'HIGHER_BETTER', 'OK'], [880, 1000, 'HIGHER_BETTER', 'WARN'], [700, 1000, 'HIGHER_BETTER', 'BREAK'],
    [140, 100, 'LOWER_BETTER', 'BREAK'], [0.2, 0, 'LOWER_BETTER', 'WARN'], [0.5, 0, 'LOWER_BETTER', 'BREAK'], [80, 100, 'LOWER_BETTER', 'OK'],
  ] as const)('значение %s при плане %s (%s) — %s', (value, planValue, polarity, status) => {
    expect(classifyIndicator({ value, plan: planValue, polarity })).toBe(status);
  });
  it('у каждого показателя каталога есть полярность', () => {
    for (const item of COMMAND_INDICATORS) expect(INDICATOR_POLARITY[item.id], item.id).toBeDefined();
  });
  it('пороги — строка norms.json с теми же числами', () => {
    const row = (norms.modernEnvironment as Array<Record<string, unknown>>).find(item => item.id === 'kshvi-indicator-status');
    expect(row?.kind).toBe('assumption');
    expect(row?.parameters).toEqual({ warnShortfall: 0.1, breakShortfall: 0.25, scaleFloor: 1 });
    expect(INDICATOR_STATUS_V1.assumptionId).toBe('IND-STATUS-V1');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-indicator-status.test.ts`
Expected: FAIL — `planValueAt` не экспортирован.

- [ ] **Step 3: Implement `polarity.ts`, `status.ts`, реэкспорт, строку norms.json** (по образцу строк `kshvi-morale-*` части 06: `module`, `title` с «учебное допущение», `source: "Учебное допущение IND-STATUS-V1"`, `limitations`: «Только отображение; на ход модели не влияет»).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-indicator-status.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/sim/data/rules/norms.json packages/kshvi/tests/command-indicator-status.test.ts
git commit -m "КШВИ: полярность показателей, план на момент и статус против плана"
```

---

### Task 2: Контрольные точки и прогноз в проекции стороны

**Files:**
- Create: `packages/kshvi/src/command/indicators/belief-state.ts`
- Create: `packages/kshvi/src/command/indicators/forecast.ts`
- Modify: `packages/kshvi/src/command/operation/projection.ts` — поля `checkpoints`, `forecast` в `SideProjection` и в `projectSide`
- Modify: `packages/kshvi/src/command/index.ts`
- Modify: `packages/sim/data/rules/norms.json` — строка `kshvi-forecast-belief` (допущение `IND-FORECAST-V1`: сила противника в прогнозе, число прогонов, число точек)
- Test: `packages/kshvi/tests/command-indicator-forecast.test.ts`

**Interfaces:**
- Consumes: `OperationState`, `projectSide`, `computeIndicators`, `simulateAhead`, `createRng`-независимые поля `state.rng` (часть 02/03); `CheckpointSummary`
- Produces:

```ts
export type ForecastPoint = Readonly<{ at: string; value: number | null; low: number | null; high: number | null }>;
export type IndicatorForecast = Readonly<{
  computedAtTick: number; computedAt: string; checkpointIndex: number;
  horizonMinutes: number; members: number;
  basis: 'BELIEF'; assumptionId: 'IND-FORECAST-V1';
  series: Readonly<Record<string, readonly ForecastPoint[]>>;   // по indicatorId; значения null — неизвестно в любом из прогонов
}>;
export const FORECAST_V1 = { assumptionId: 'IND-FORECAST-V1', members: 5, points: 12 } as const;
export function buildSideBeliefState(state: OperationState, sideId: string, member?: number): OperationState;
export function buildIndicatorForecast(state: OperationState, sideId: string, options?: Readonly<{ members?: number; points?: number }>): IndicatorForecast;
export function checkpointsOf(state: OperationState, sideId: string): readonly CheckpointSummary[];
```

`buildSideBeliefState`: свои единицы, решения (кроме `DRAFT`), секции, донесения и `terrain`/`sky` — как в `projectSide`; единицы противника заменены прокси по контактам стороны (позиция контакта, `strength` = среднее по своим единицам того же эшелона, МПС `null`, запасы `null`); `events` — только уже наступившие и видимые стороне; `scenario.majorEvents = []`, `scenario.escalation` — константа текущей интенсивности; `journal = []`; решения и секции другой стороны удалены; `rng = { seed: 'belief:' + sessionId + ':' + sideId + ':' + member, counter: 0 }`.

`buildIndicatorForecast`: горизонт — от `clock.now` до `nextCheckpointAt` плюс интервал `checkpointEveryOperationalMinutes`, не позже `endAt`; шаг — горизонт / `points`, округлён вверх до кратного 5 минутам; для каждого члена ансамбля цепочка `simulateAhead` по шагам от `buildSideBeliefState(state, sideId, member)` и `computeIndicators(…, sideId)` в каждой точке; `value` — медиана, `low`/`high` — наименьшее/наибольшее; хотя бы один `null` среди прогонов — все три `null`.

`checkpointsOf`: факты `checkpoint` журнала, `brokenObjectiveIds` оставляют только задачи стороны (`scenario.objectives[].sideId`).

- [ ] **Step 1: Write the failing tests** (состояние — `createOperation` на `referenceCommandScenario`, продвинутое `advanceOperation` на 2 контрольные точки; `members: 2, points: 4` для скорости, кроме теста бюджета)

```ts
it('прогноз: ряд на каждый показатель каталога, точки по времени, low ≤ value ≤ high', () => {
  const forecast = buildIndicatorForecast(state, 'blue', { members: 3, points: 6 });
  expect(Object.keys(forecast.series).sort()).toEqual(COMMAND_INDICATORS.map(item => item.id).sort());
  for (const points of Object.values(forecast.series)) {
    expect(points).toHaveLength(6);
    expect(points.map(point => point.at)).toEqual([...points.map(point => point.at)].sort());
    for (const p of points) if (p.value !== null) { expect(p.low!).toBeLessThanOrEqual(p.value); expect(p.high!).toBeGreaterThanOrEqual(p.value); }
  }
});
it('неизвестное остаётся неизвестным: null во всех трёх полях', () => { /* показатель с computeIndicators === null → value, low, high null */ });
it('прогноз не раскрывает скрытого: различие только в будущем событии, замысле агента и необнаруженном противнике не меняет ряды', () => {
  const hidden = withHiddenDifferences(state, 'blue');   // majorEvents += будущая DAM_BREACH; fact agent.intent; сила необнаруженной единицы red ×3; решение red изменено
  expect(buildIndicatorForecast(hidden, 'blue', small)).toEqual(buildIndicatorForecast(state, 'blue', small));
});
it('состояние по сведениям: нет чужих решений, будущих событий и необнаруженных единиц, свои не-черновики на месте', () => { /* структурные проверки buildSideBeliefState */ });
it('контрольные точки проекции — только задачи своей стороны; projectSide отдаёт forecast: null', () => { /* brokenObjectiveIds чужой стороны отфильтрованы */ });
it('ансамбль воспроизводим: два вызова дают одинаковый результат', () => { /* toEqual */ });
it('расчёт прогноза на эталонном сценарии укладывается в 1500 мс (цель — до 300 мс)', () => {
  const started = performance.now(); buildIndicatorForecast(state, 'blue'); expect(performance.now() - started).toBeLessThan(1500);
});
it('допущение прогноза — строка norms.json с теми же числами', () => { /* kshvi-forecast-belief: members 5, points 12 */ });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-indicator-forecast.test.ts`
Expected: FAIL — `buildIndicatorForecast` не экспортирован.

- [ ] **Step 3: Implement** `belief-state.ts`, `forecast.ts`, `checkpointsOf`, поля проекции (тип и `projectSide`), строку norms.json; существующие тесты проекции, сравнивающие объект целиком, дополнить полями `checkpoints` и `forecast: null`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-indicator-forecast.test.ts && npx vitest run packages/kshvi/tests/command-*.test.ts 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: PASS. Если бюджет 1500 мс не выдержан — уменьшить стоимость шага прогноза (не число показателей), а не бюджет.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/sim/data/rules/norms.json packages/kshvi/tests
git commit -m "КШВИ: прогноз показателей по сведениям стороны с полосой разброса и контрольные точки в проекции"
```

---

### Task 3: Кольцо истории показателей, лента на сервере и маршрут

**Files:**
- Create: `packages/kshvi/src/command/indicators/history.ts`
- Create: `services/kshvi/src/command/indicator-feed.ts`
- Modify: `services/kshvi/src/command/command-clock.ts` (вызов `feed.publish(state)` вместо прямых `projectSide` на тике) и `services/kshvi/src/command/command-routes.ts` (проекция и SSE берут `feed.latest(side)`; маршрут истории)
- Modify: `apps/editor/src/modern/kshvi/kshvi-api.ts` — `getIndicatorHistory(exerciseId, sessionId, sideId, signal?)`
- Test: `packages/kshvi/tests/command-indicator-history.test.ts`, `services/kshvi/tests/command-indicator-feed.test.ts`

**Interfaces:**
- Consumes: `SideProjection`, `IndicatorValue`, `buildIndicatorForecast`, `projectSide`, `checkpointsOf` (задачи 1–2)
- Produces:

```ts
export type IndicatorHistorySample = Readonly<{ tick: number; at: string; checkpointIndex: number; isCheckpoint: boolean; values: Readonly<Record<string, number | null>> }>;
export type IndicatorHistory = Readonly<{ sideId: string; capacity: number; strideTicks: number; samples: readonly IndicatorHistorySample[] }>;
export const HISTORY_V1 = { capacity: 480, strideTicks: 5 } as const;
export function createIndicatorHistory(sideId: string, capacity?: number, strideTicks?: number): IndicatorHistory;
export function sampleFromProjection(projection: Pick<SideProjection, 'indicators' | 'clock'>, previousCheckpointIndex: number | null): IndicatorHistorySample;
export function appendHistorySample(history: IndicatorHistory, sample: IndicatorHistorySample): IndicatorHistory;
export function historySeries(history: IndicatorHistory, indicatorId: string): readonly (readonly [atMs: number, value: number | null])[];
export type IndicatorFeedOptions = Readonly<{ forecastRefreshTicks?: number /* 30 */; forecastMembers?: number; forecastPoints?: number }>;
export class IndicatorFeed {
  constructor(options?: IndicatorFeedOptions);
  publish(state: OperationState): ReadonlyMap<string, SideProjection>;   // одна проекция на играбельную сторону; один вызов на тик часов
  latest(sideId: string): SideProjection | null;
  history(sideId: string): IndicatorHistory;
}
```

`appendHistorySample`: отсчёт принимается, если `isCheckpoint` или `tick − последний.tick ≥ strideTicks`; при `samples.length > capacity` старшие 75 % отсчётов прореживаются (через один, отсчёты с `isCheckpoint` сохраняются), `strideTicks` удваивается. Прогноз `IndicatorFeed` пересчитывает, если прошло `forecastRefreshTicks` тиков, сменился `checkpointIndex` или изменился набор пар «решение + статус» своей стороны; между пересчётами в проекцию кладётся тот же объект прогноза. Маршрут `GET /kshvi/exercises/:id/sessions/:sessionId/command/indicator-history?side=` — полномочие `projection:read`, сторона участника, как у проекции; тело — `IndicatorHistory`.

- [ ] **Step 1: Write the failing tests**

```ts
describe('кольцо истории', () => {
  it('отсчёт принимается раз в strideTicks, отсчёт контрольной точки — всегда', () => { /* tick 1..4 не принимаются при stride 5; isCheckpoint на tick 2 принимается */ });
  it('память ограничена: 20 000 тиков дают не больше capacity отсчётов, шаг вырос, последние отсчёты шаговые, контрольные точки целы', () => {
    expect(history.samples.length).toBeLessThanOrEqual(480);
    expect(history.strideTicks).toBeGreaterThan(5);
    expect(history.samples.filter(s => s.isCheckpoint).map(s => s.checkpointIndex)).toEqual(allCheckpointIndexes);
  });
  it('historySeries сохраняет null как пропуск, а не 0', () => { /* значение null → [at, null] */ });
});
describe('лента показателей сервера', () => {
  it('publish отдаёт проекцию каждой играбельной стороны с checkpoints и forecast', () => { /* forecast не null после первого тика */ });
  it('прогноз между пересчётами — тот же объект; пересчёт при смене контрольной точки и набора решений', () => { /* toBe / not.toBe */ });
  it('history(side) после переподключения содержит все принятые отсчёты, а чужая сторона — только свои значения', () => { /* ключи values — показатели; sideId совпадает */ });
  it('маршрут истории отдаёт кольцо своей стороны и отказывает чужой (403) и без полномочия', () => { /* через существующий тестовый сервер маршрутов команд */ });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-indicator-history.test.ts services/kshvi/tests/command-indicator-feed.test.ts`
Expected: FAIL — нет модуля `history` / `indicator-feed`.

- [ ] **Step 3: Implement `history.ts`, `IndicatorFeed`, подключение к часам и маршрутам, клиентский `getIndicatorHistory`.** Один `IndicatorFeed` на сеанс, создаётся там же, где создаётся `CommandClock`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-indicator-history.test.ts services/kshvi/tests/command-indicator-feed.test.ts services/kshvi/tests/command-*.test.ts 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command services/kshvi/src/command apps/editor/src/modern/kshvi/kshvi-api.ts packages/kshvi/tests services/kshvi/tests
git commit -m "КШВИ: серверное кольцо истории показателей, лента проекций с прогнозом и маршрут истории"
```

---

### Task 4: Формат, модель плиток и клиентские потоки данных

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/indicators/indicator-format.ts`
- Create: `apps/editor/src/modern/kshvi/command/indicators/indicator-model.ts`
- Create: `apps/editor/src/modern/kshvi/command/indicators/use-frame-projection.ts`
- Create: `apps/editor/src/modern/kshvi/command/indicators/use-indicator-history.ts`
- Create: `apps/editor/src/modern/kshvi/command/indicators/highlight.ts` (`postHighlightIndicators`, `useHighlightedIndicators`)
- Create: `apps/editor/src/modern/kshvi/command/indicators/render-probe.ts`
- Test: `apps/editor/tests/kshvi-command-indicators-model.test.ts`, `apps/editor/tests/kshvi-command-indicators-hooks.test.tsx`

**Interfaces:**
- Consumes: `IndicatorHistory`, `appendHistorySample`, `sampleFromProjection`, `IndicatorStatus`, `classifyIndicator`, `planValueAt`, `INDICATOR_POLARITY`, `COMMAND_INDICATORS` (задачи 1, 3); `CommandBus` (часть 08)
- Produces:

```ts
export function formatIndicatorValue(value: number | null, unit: string): Readonly<{ text: string; unit: string }>;   // null → { text: 'нет данных', unit: '' }
export function formatDelta(delta: number | null): string | null;       // «+12», «−3,5», «0»; null → null
export type TrendDirection = 'UP' | 'DOWN' | 'FLAT';
export const STALE_AFTER_OPERATIONAL_MINUTES = 15;
export type IndicatorView = Readonly<{
  id: string; group: CommandIndicatorGroup; title: string; unit: string;
  value: number | null; valueText: string; unitText: string;
  delta: number | null; deltaText: string | null;       // с прошлой контрольной точки
  trend: TrendDirection | null; status: IndicatorStatus; planValue: number | null;
  stale: boolean; staleMinutes: number | null; highlighted: boolean; justBroke: boolean;
}>;
export function buildIndicatorViews(input: Readonly<{
  projection: Pick<SideProjection, 'indicators' | 'plan' | 'clock' | 'sideId'>;
  history: IndicatorHistory | null; highlighted: ReadonlySet<string>; previous: ReadonlyMap<string, IndicatorView> | null;
}>): readonly IndicatorView[];      // порядок каталога; без показателей, которых нет в projection.indicators; неизменные плитки — тот же объект, что в previous
export function useFrameProjection(projection: SideProjection): SideProjection;   // не чаще одного обновления за кадр; единственный requestAnimationFrame экрана
export function useIndicatorHistory(projection: SideProjection, loadHistory?: (signal: AbortSignal) => Promise<IndicatorHistory>): Readonly<{ history: IndicatorHistory; version: number }>;
export function postHighlightIndicators(bus: CommandBus, ids: readonly string[]): void;   // для экрана 3 (часть 11): дедупликация, [] снимает подсветку
export function useHighlightedIndicators(bus: CommandBus, ttlMs?: number): ReadonlySet<string>;   // ttlMs по умолчанию 90 000
export function useRenderProbe(id: string): void;   // считает отрисовки в globalThis.__INDICATOR_RENDERS__, только если объект задан
```

Правила: `delta` — значение минус значение в последнем отсчёте с `isCheckpoint` (нет отсчёта — `null`); `trend` — по последним 6 известным отсчётам, изменение меньше 1 % от `max(|первое|, 1)` — `FLAT`, пропуски не учитываются, известных меньше двух — `null`; `stale` — `clock.now − at` больше `STALE_AFTER_OPERATIONAL_MINUTES`; `justBroke` — статус стал `BREAK`, а в `previous` не был (чистая функция выставляет флаг в одном вызове); хук экрана удерживает флаг 8 с реального времени таймером и после этого пересобирает плитку без флага. Форматирование: `Intl.NumberFormat('ru-RU')`, знаков после запятой — 0 при `|v| ≥ 100`, 1 при `≥ 10`, иначе 2, хвостовые нули убраны, минус «−», проценты не больше одного знака, `≥ 1 000 000` — «1,2 млн».

- [ ] **Step 1: Write the failing tests**

```ts
describe('формат', () => {
  it.each([[null, 'нет данных'], [0, '0'], [1234.5, '1 235'], [12.34, '12,3'], [0.456, '0,46'], [-3.5, '−3,5'], [1_200_000, '1,2 млн']])('%s → %s', (value, text) => {
    expect(formatIndicatorValue(value, 'чел.').text).toBe(text);
  });
  it('ноль и «нет данных» различаются', () => expect(formatIndicatorValue(0, '%').text).not.toBe(formatIndicatorValue(null, '%').text));
  it('разность: знак и минус', () => { expect(formatDelta(12)).toBe('+12'); expect(formatDelta(-3.5)).toBe('−3,5'); expect(formatDelta(null)).toBeNull(); });
});
describe('модель плиток', () => {
  it('плитки только для показателей проекции, в порядке каталога; чужой идентификатор отброшен', () => { /* projection.indicators без двух → плиток на две меньше */ });
  it('null — «нет данных», статус UNKNOWN, значение не 0', () => { /* view.value === null */ });
  it('разность и тренд считаются от отсчёта контрольной точки и пропуски не обнуляются', () => {});
  it('устаревшее значение помечено и показывает возраст', () => { /* at на 20 оперативных минут старше clock.now */ });
  it('неизменная плитка — тот же объект, изменившаяся — новый', () => { expect(next[0]).toBe(prev[0]); expect(next[3]).not.toBe(prev[3]); });
  it('задетый показатель подсвечен, остальные нет', () => {});
  it('переход в BREAK даёт justBroke на один вызов', () => {});
});
describe('потоки данных', () => {
  it('три обновления проекции в одном кадре — одно обновление состояния', () => { /* фальшивый requestAnimationFrame, счётчик рендеров */ });
  it('история: серверное кольцо подгружается и дописывается тиками; дублирующие тики не удваивают', () => {});
  it('разрыв по тикам больше двух шагов кольца или смена контрольной точки — повторная загрузка истории', () => { /* loadHistory вызван второй раз */ });
  it('подсветка: сообщение highlightIndicators включает, пустой список снимает, без обновлений гаснет через ttl', () => { /* vi.useFakeTimers */ });
  it('postHighlightIndicators не шлёт одинаковый набор дважды подряд', () => {});
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-indicators-model.test.ts apps/editor/tests/kshvi-command-indicators-hooks.test.tsx`
Expected: FAIL — нет модуля `indicator-format`.

- [ ] **Step 3: Implement** модули по сигнатурам выше. `useIndicatorHistory` держит кольцо в `useRef`, `version` увеличивает только при принятом отсчёте.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-indicators-model.test.ts apps/editor/tests/kshvi-command-indicators-hooks.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/indicators apps/editor/tests/kshvi-command-indicators-model.test.ts apps/editor/tests/kshvi-command-indicators-hooks.test.tsx
git commit -m "КШВИ: экран 1 — формат, модель плиток, история, подсветка и покадровое обновление"
```

---

### Task 5: Геометрия графиков и простые виды: линия, область, столбцы, составные столбцы, шкала

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/indicators/chart-geometry.ts`
- Create: `apps/editor/src/modern/kshvi/command/indicators/charts/ChartFrame.tsx`, `LineChart.tsx` (линия и область), `BarChart.tsx`, `StackedBarChart.tsx`, `GaugeChart.tsx`
- Create: `apps/editor/src/modern/kshvi/command/indicators/use-element-size.ts`
- Test: `apps/editor/tests/kshvi-command-chart-geometry.test.ts`, `apps/editor/tests/kshvi-command-charts-basic.test.tsx`

**Interfaces:**
- Produces (`chart-geometry.ts`, чистые):

```ts
export const TV_FONT = { min: 22, axis: 22, label: 24, legend: 22 } as const;
export type SeriesPoint = readonly [x: number, y: number | null];
export function linearScale(domain: readonly [number, number], range: readonly [number, number]): (value: number) => number;
export function niceTicks(min: number, max: number, count: number): readonly number[];
export function extent(series: readonly (readonly SeriesPoint[])[], extra?: readonly number[]): readonly [number, number] | null;   // все null → null
export function linePath(points: readonly SeriesPoint[], x: (v: number) => number, y: (v: number) => number): string;      // null разрывает путь
export function areaPath(points: readonly SeriesPoint[], x: (v: number) => number, y: (v: number) => number, baseline: number): string;
export function bandPath(upper: readonly SeriesPoint[], lower: readonly SeriesPoint[], x: (v: number) => number, y: (v: number) => number): string;
export function downsampleMinMax(points: readonly SeriesPoint[], buckets: number): readonly SeriesPoint[];   // в каждой корзине минимум и максимум в порядке x; null-пропуск сохраняется
export function heatColor(share: number | null): string;      // null → 'url(#ind-unknown-hatch)'
```

- Produces (компоненты; общий контракт `ChartFrame`: размер из `useElementSize`, SVG по пикселям контейнера, подпись и единица в заголовке карточки; пустые данные — текст «нет данных» по центру):

```ts
export type ChartSeries = Readonly<{ id: string; label: string; role: 'FACT' | 'PLAN' | 'FORECAST' | 'OTHER'; points: readonly SeriesPoint[]; }>;
export type ForecastBand = Readonly<{ line: readonly SeriesPoint[]; low: readonly SeriesPoint[]; high: readonly SeriesPoint[] }>;
export type LineChartProps = Readonly<{ series: readonly ChartSeries[]; forecast?: ForecastBand | null; unit: string; fill?: boolean; marks?: readonly Readonly<{ x: number; label: string; broken: boolean }>[]; highlighted?: boolean }>;
export type BarDatum = Readonly<{ label: string; value: number | null }>;
export type StackedDatum = Readonly<{ label: string; parts: readonly Readonly<{ key: string; label: string; value: number | null }>[] }>;
export function LineChart(props: LineChartProps): JSX.Element;
export function BarChart(props: Readonly<{ data: readonly BarDatum[]; unit: string; highlighted?: boolean }>): JSX.Element;
export function StackedBarChart(props: Readonly<{ data: readonly StackedDatum[]; unit: string; highlighted?: boolean }>): JSX.Element;
export function GaugeChart(props: Readonly<{ value: number | null; min: number; max: number; unit: string; target?: number | null; highlighted?: boolean }>): JSX.Element;
```

Факт — сплошная линия `--kshvi-accent`, план — пунктир светлый, прогноз — линия `#56B4E9` с полосой той же краски 25 %; части составных столбцов различаются заливкой **и** штриховкой; шкала — дуга 240° со стрелкой и подписью значения; везде `font-size` из `TV_FONT`.

- [ ] **Step 1: Write the failing tests**

```ts
describe('геометрия', () => {
  it('niceTicks даёт круглые деления внутри области, в том числе для постоянного ряда', () => { expect(niceTicks(0, 97, 5)).toEqual([0, 25, 50, 75, 100]); expect(niceTicks(5, 5, 3).length).toBeGreaterThan(1); });
  it('linePath разрывает путь на null и не рисует нуль', () => { expect(linePath([[0, 1], [1, null], [2, 3]], id, id).match(/M/g)).toHaveLength(2); });
  it('downsampleMinMax не теряет экстремумы, сохраняет порядок и пропуски, длина ≤ 2·корзин', () => {});
  it('extent: все null → null; extra расширяет границы', () => {});
  it('heatColor(null) — штриховка «неизвестно», не цвет нуля', () => {});
  it('минимальные шрифты не меньше 22', () => { for (const size of Object.values(TV_FONT)) expect(size).toBeGreaterThanOrEqual(22); });
});
describe('простые графики', () => {
  it('линия: ряд с пропуском рисует два пути, план — пунктирный, прогноз — полосу', () => {});
  it('линия без единой известной точки пишет «нет данных» и не содержит path ряда', () => {});
  it('область заполняет до нижней границы, столбцы подписывают значения с единицей', () => {});
  it('составной столбец: части различаются штриховкой, null-часть не рисуется и не считается нулём', () => {});
  it('шкала: значение null — «нет данных» без стрелки; значение вне диапазона зажато, подпись показывает настоящее', () => {});
  it('highlighted добавляет атрибут data-highlighted', () => {});
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-chart-geometry.test.ts apps/editor/tests/kshvi-command-charts-basic.test.tsx`
Expected: FAIL — нет модуля `chart-geometry`.

- [ ] **Step 3: Implement** геометрию и пять компонентов; `useElementSize(ref)` — `ResizeObserver` по `clientWidth/clientHeight` (не по `getBoundingClientRect`, чтобы масштаб сцены не искажал шрифт), при отсутствии `ResizeObserver` (happy-dom) — размер 480×300.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-chart-geometry.test.ts apps/editor/tests/kshvi-command-charts-basic.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/indicators apps/editor/tests/kshvi-command-chart-geometry.test.ts apps/editor/tests/kshvi-command-charts-basic.test.tsx
git commit -m "КШВИ: экран 1 — геометрия SVG и графики линия, область, столбцы, составные столбцы, шкала"
```

---

### Task 6: Тепловая матрица, таблица спарклайнов, план против факта

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/indicators/charts/HeatMatrix.tsx`, `SparklineTable.tsx`, `PlanFactBand.tsx`
- Test: `apps/editor/tests/kshvi-command-charts-plan.test.tsx`

**Interfaces:**
- Consumes: геометрия и `ChartFrame` (задача 5), `IndicatorStatus` (задача 1)
- Produces:

```ts
export type HeatCell = Readonly<{ value: number | null; text: string }>;     // value — доля 0..1 для цвета; text — подпись с единицей
export function HeatMatrix(props: Readonly<{ rows: readonly string[]; columns: readonly string[]; cells: readonly (readonly HeatCell[])[]; highlighted?: boolean }>): JSX.Element;
export type SparkRow = Readonly<{ id: string; label: string; unit: string; valueText: string; deltaText: string | null; status: IndicatorStatus; points: readonly SeriesPoint[] }>;
export function SparklineTable(props: Readonly<{ rows: readonly SparkRow[]; highlightedIds?: ReadonlySet<string> }>): JSX.Element;
export type PlanFactProps = Readonly<{
  fact: readonly SeriesPoint[]; plan: readonly SeriesPoint[]; forecast?: ForecastBand | null; unit: string;
  polarity: IndicatorPolarity; tolerance: number;                                  // доля допуска вокруг плана, INDICATOR_STATUS_V1.warnShortfall
  checkpoints: readonly Readonly<{ x: number; index: number; broken: readonly string[] }>[];   // названия сорванных задач
  highlighted?: boolean;
}>;
export function PlanFactBand(props: PlanFactProps): JSX.Element;
export function breakSpans(fact: readonly SeriesPoint[], plan: readonly SeriesPoint[], polarity: IndicatorPolarity, breakShortfall: number): readonly (readonly [fromX: number, toX: number])[];   // отрезки, где факт хуже плана больше порога; null-значения отрезок не продолжают
```

`PlanFactBand`: план — пунктирная линия с полосой допуска (`±tolerance`), факт — сплошная; отрезки срыва (`breakSpans`) закрашены `#D55E00` 30 % и отмечены сверху знаком ✕ в квадрате; вертикали контрольных точек, на которых `broken` не пуст, — красные с подписью сорванных задач (первая задача + «ещё N»); прогноз — продолжение справа от «сейчас» с полосой. `HeatMatrix`: цвет — `heatColor`, подпись в каждой ячейке (≥ 22 px), неизвестная ячейка — штриховка и «?». `SparklineTable`: строка — название, значение с единицей, разность, форма статуса, спарклайн (без осей).

- [ ] **Step 1: Write the failing tests**

```ts
describe('срыв плана', () => {
  it('breakSpans: факт хуже плана больше 25 % образует отрезок; null его не продолжает', () => {});
  it('для показателя «ниже лучше» срывом считается превышение плана', () => {});
  it('PlanFactBand рисует отрезок срыва, знак срыва и красную вертикаль контрольной точки с названием задачи', () => { /* data-break-span, data-checkpoint-broken, текст названия */ });
  it('без срыва нет ни отрезков, ни красных вертикалей', () => {});
  it('прогноз продолжает кривую справа от последней точки факта и несёт полосу', () => { /* data-forecast-band */ });
});
describe('матрица и таблица', () => {
  it('неизвестная ячейка — штриховка и «?», не цвет нуля', () => {});
  it('каждая ячейка подписана значением с единицей', () => {});
  it('таблица спарклайнов: форма статуса у каждой строки, подсвеченная строка помечена', () => {});
  it('строка без точек пишет «нет данных» вместо спарклайна', () => {});
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-charts-plan.test.tsx`
Expected: FAIL — нет модуля `PlanFactBand`.

- [ ] **Step 3: Implement** три компонента и `breakSpans`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-charts-plan.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/indicators/charts apps/editor/tests/kshvi-command-charts-plan.test.tsx
git commit -m "КШВИ: экран 1 — тепловая матрица, таблица спарклайнов и план против факта с выделением срыва"
```

---

### Task 7: Каталог тридцати графиков, данные графиков и карточка

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/indicators/chart-catalog.ts`
- Create: `apps/editor/src/modern/kshvi/command/indicators/aggregates.ts`
- Create: `apps/editor/src/modern/kshvi/command/indicators/chart-data.ts`
- Create: `apps/editor/src/modern/kshvi/command/indicators/ChartCard.tsx`
- Test: `apps/editor/tests/kshvi-command-chart-catalog.test.ts`

**Interfaces:**
- Consumes: графики задач 5–6; `IndicatorHistory`, `historySeries`, `IndicatorForecast`, `planValueAt`, `INDICATOR_POLARITY`, `COMMAND_INDICATORS` (задачи 1–3); `SideProjection`
- Produces:

```ts
export type ChartKind = 'LINE' | 'AREA' | 'BAR' | 'STACKED_BAR' | 'GAUGE' | 'HEAT_MATRIX' | 'SPARKLINE_TABLE' | 'PLAN_FACT';
export const CHART_KIND_LABELS: Readonly<Record<ChartKind, string>>;
export type ChartPageId = 'FORCES' | 'FIRE_SUPPLY' | 'SKY_COMMS' | 'INTEL_WEATHER' | 'PLAN_STAFF';
export type ChartSpec = Readonly<{ id: string; page: ChartPageId; kind: ChartKind; title: string; unit: string; source: 'HISTORY' | 'UNITS' | 'CONTACTS' | 'OBJECTIVES'; indicatorIds: readonly string[]; forecast: boolean }>;
export const CHART_CATALOG: readonly ChartSpec[];       // 30 записей, таблица ниже
export type ChartData = Readonly<{ state: 'ready' | 'no-data'; kind: ChartKind; props: unknown; indicatorIds: readonly string[] }>;
export function buildChartData(spec: ChartSpec, input: Readonly<{ projection: SideProjection; history: IndicatorHistory; views: ReadonlyMap<string, IndicatorView> }>): ChartData;
export function aggregateByDirection(units: SideProjection['ownUnits'], directions: SideProjection['directions']): readonly DirectionAggregate[];
export type DirectionAggregate = Readonly<{ directionId: string; name: string; strength: number; authorized: number; killed: number; wounded: number; moraleKnown: number | null; moraleKnownShare: number; commsConnected: number; commsDegraded: number; commsLost: number; fuelKmMin: number | null; ammoSalvosMin: number | null }>;
export function equipmentByType(units: SideProjection['ownUnits']): readonly Readonly<{ type: string; ready: number; damaged: number; destroyed: number }>[];
export function contactAgeBuckets(contacts: SideProjection['contacts'], nowAt: string): readonly BarDatum[];        // 0–15, 15–60, 1–3 ч, 3–12 ч, >12 ч
export function contactConfidenceBuckets(contacts: SideProjection['contacts']): readonly BarDatum[];             // 0–25, 25–50, 50–75, 75–100 %
export const ChartCard: React.NamedExoticComponent<Readonly<{ spec: ChartSpec; data: ChartData; version: number; highlighted: boolean }>>;   // React.memo; перерисовка только при смене version или highlighted
```

Группы каждой страницы (главный носитель — тематическая страница): `FORCES` — «Личный состав», «Техника», «Морально-психологическое состояние»; `FIRE_SUPPLY` — «Огонь», «ГСМ и подвоз», «Инженерия», «Медицина»; `SKY_COMMS` — «Небо», «ПВО», «РЭБ и связь»; `INTEL_WEATHER` — «Разведка и осведомлённость», «Противник по своим сведениям», «Погода и местность»; `PLAN_STAFF` — «Темп и план», «Нагрузка штаба».

Каталог (шесть графиков на страницу; `indicatorIds` исполнитель берёт из `COMMAND_INDICATORS` по смыслу и группе — в таблице смысл; прогноз `+F`):

| № | Страница | Вид | Что показывает | Источник |
|---|----------|-----|----------------|----------|
| 1 | FORCES | LINE +F | в строю, чел. | HISTORY |
| 2 | FORCES | AREA | потери накопительно (убитые и раненые), чел. | HISTORY |
| 3 | FORCES | STACKED_BAR | личный состав по направлениям: в строю / раненые / убитые | UNITS |
| 4 | FORCES | STACKED_BAR | техника по типам: исправна / повреждена / уничтожена | UNITS |
| 5 | FORCES | BAR | МПС по направлениям (только известное, доля неизвестного в подписи) | UNITS |
| 6 | FORCES | LINE +F | МПС группировки, % | HISTORY |
| 7 | FIRE_SUPPLY | LINE +F | осталось залпов | HISTORY |
| 8 | FIRE_SUPPLY | GAUGE | готовность батарей, % | HISTORY |
| 9 | FIRE_SUPPLY | LINE +F | запас хода, км | HISTORY |
| 10 | FIRE_SUPPLY | AREA | пропускная способность маршрутов подвоза | HISTORY |
| 11 | FIRE_SUPPLY | STACKED_BAR | раненые на этапах эвакуации | HISTORY |
| 12 | FIRE_SUPPLY | BAR | проходы, переправы, мины известные | HISTORY |
| 13 | SKY_COMMS | AREA | плотность беспилотников / обнаружения своих сил | HISTORY |
| 14 | SKY_COMMS | LINE | потерянные свои аппараты | HISTORY |
| 15 | SKY_COMMS | GAUGE | готовность ПВО, % | HISTORY |
| 16 | SKY_COMMS | STACKED_BAR | ПВО: сбитые / пропущенные | HISTORY |
| 17 | SKY_COMMS | LINE +F | связь с подразделениями, % | HISTORY |
| 18 | SKY_COMMS | HEAT_MATRIX | направления × состояние связи (на связи / ухудшена / потеряна) | UNITS |
| 19 | INTEL_WEATHER | BAR | возраст сведений о противнике (распределение контактов) | CONTACTS |
| 20 | INTEL_WEATHER | BAR | достоверность контактов (распределение) | CONTACTS |
| 21 | INTEL_WEATHER | AREA | обнаруженные силы противника | HISTORY |
| 22 | INTEL_WEATHER | LINE | давление на участках | HISTORY |
| 23 | INTEL_WEATHER | GAUGE | видимость | HISTORY |
| 24 | INTEL_WEATHER | SPARKLINE_TABLE | показатели группы «Погода и местность» | HISTORY |
| 25 | PLAN_STAFF | PLAN_FACT +F | выполнение задач по рубежам, % | HISTORY |
| 26 | PLAN_STAFF | PLAN_FACT +F | темп колонн | HISTORY |
| 27 | PLAN_STAFF | PLAN_FACT +F | в строю против плана | HISTORY |
| 28 | PLAN_STAFF | HEAT_MATRIX | отклонение от плана: показатели с планом × контрольные точки | HISTORY |
| 29 | PLAN_STAFF | SPARKLINE_TABLE | нагрузка штаба: донесения, неразобранные, открытые секции, истекающие сроки | HISTORY |
| 30 | PLAN_STAFF | STACKED_BAR | задачи по направлениям: сорваны / исполняются | OBJECTIVES |

Правила данных: линия, область и план-факт — из `historySeries` (факт), `planValueAt` в моменты отсчётов (план), `forecast.series` (прогноз; нет прогноза — график без него); распределения — из агрегатов проекции; диаграмма без единой известной точки — `state: 'no-data'`; `version` карточки — сумма версий её источников (версия истории, `forecast.computedAtTick`, `clock.checkpointIndex`, для UNITS/CONTACTS — `clock.tick`).

- [ ] **Step 1: Write the failing tests**

```ts
it('в каталоге ровно 30 графиков, 8 видов, по 6 на каждой из 5 страниц', () => {});
it('каждый график привязан к существующим показателям, а источник HISTORY не пуст', () => { for (const spec of CHART_CATALOG) for (const id of spec.indicatorIds) expect(COMMAND_INDICATORS.map(i => i.id)).toContain(id); });
it('у каждой из 15 групп каталога есть хотя бы один график или плитка страницы', () => {});
it('агрегат по направлениям: известное МПС усредняется взвешенно, неизвестное не входит и не становится нулём', () => {});
it('распределение возраста контактов: корзины, сумма равна числу контактов', () => {});
it('данные графика без известных точек — no-data; пропуск в ряду остаётся null', () => {});
it('прогноз попадает в график только если он есть в проекции; чужих рядов нет', () => {});
it('карточка не перерисовывается, если version и highlighted прежние', () => { /* useRenderProbe */ });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-chart-catalog.test.ts`
Expected: FAIL — нет модуля `chart-catalog`.

- [ ] **Step 3: Implement** каталог, агрегаты, `buildChartData`, `ChartCard` (выбор компонента по виду; в заголовке название, единица, у графика с прогнозом — сноска «прогноз: 5 прогонов по сведениям стороны»).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-chart-catalog.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/indicators apps/editor/tests/kshvi-command-chart-catalog.test.ts
git commit -m "КШВИ: экран 1 — каталог тридцати графиков и данные графиков из проекции"
```

---

### Task 8: Плитки показателей, лист «Обзор», полоса срыва и вкладки

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/indicators/IndicatorTile.tsx`
- Create: `apps/editor/src/modern/kshvi/command/indicators/StatusMark.tsx`
- Create: `apps/editor/src/modern/kshvi/command/indicators/IndicatorOverview.tsx`
- Create: `apps/editor/src/modern/kshvi/command/indicators/BreakStrip.tsx`
- Create: `apps/editor/src/modern/kshvi/command/indicators/PageTabs.tsx`
- Test: `apps/editor/tests/kshvi-command-indicators-tiles.test.tsx`

**Interfaces:**
- Consumes: `IndicatorView` (задача 4), `CheckpointSummary`, `SideProjection['objectives']`
- Produces:

```ts
export const STATUS_SHAPES: Readonly<Record<IndicatorStatus, 'circle' | 'diamond' | 'crossed-square' | 'ring' | 'dashed-ring'>>;
// OK — круг, WARN — ромб, BREAK — квадрат с крестом, NO_PLAN — кольцо, UNKNOWN — пунктирное кольцо с «?»
export const STATUS_LABELS: Readonly<Record<IndicatorStatus, string>>;   // «В плане», «Отставание», «План сорван», «Плана нет», «Неизвестно»
export const STATUS_COLORS: Readonly<Record<IndicatorStatus, string>>;   // #009E73, #E69F00, #D55E00, #a7bbb8, #7f9997
export function StatusMark(props: Readonly<{ status: IndicatorStatus; size?: number }>): JSX.Element;    // с <title> — подписью статуса
export type TileDensity = 'compact' | 'large';
export const IndicatorTile: React.NamedExoticComponent<Readonly<{ view: IndicatorView; density: TileDensity }>>;   // React.memo по view
export function IndicatorOverview(props: Readonly<{ views: readonly IndicatorView[] }>): JSX.Element;            // 8 колонок, порядок каталога, полоса цвета группы
export function BreakStrip(props: Readonly<{ views: readonly IndicatorView[]; checkpoints: readonly CheckpointSummary[]; objectives: SideProjection['objectives']; highlightedViews: readonly IndicatorView[] }>): JSX.Element;
export type PageId = 'OVERVIEW' | ChartPageId;
export const PAGES: readonly Readonly<{ id: PageId; label: string; groups: readonly CommandIndicatorGroup[] }>[];   // «Обзор», «Силы и потери», «Огонь и снабжение», «Небо и связь», «Разведка и обстановка», «План и штаб»
export function PageTabs(props: Readonly<{ pages: typeof PAGES; active: PageId; badges: Readonly<Record<PageId, Readonly<{ breaks: number; highlighted: number }>>>; onSelect(id: PageId): void }>): JSX.Element;
```

Плитка: название (до двух строк, 22 px, полное в `title`), значение (`compact` — 34 px, `large` — 52 px) с единицей, разность «с контрольной точки» со стрелкой тренда (SVG-стрелки вверх/вниз/вправо, не символы), форма статуса, значок часов и возраст у устаревшего, `data-status`, `data-highlighted`, `data-just-broke` (вспышка 8 с), `role="group"` и `aria-label` «название: значение единица, статус». Полоса срыва: «Сорвано показателей: N», названия до трёх, «Контрольная точка №k: сорваны задачи — …» из `checkpoints.at(-1).brokenObjectiveIds` через `objectives`, справа «Задето собираемым решением: N» с названиями до трёх; на каждом листе одинаковая высота 56 px.

- [ ] **Step 1: Write the failing tests**

```tsx
it('форма статуса различима без цвета: у пяти статусов пять разных форм', () => { expect(new Set(Object.values(STATUS_SHAPES)).size).toBe(5); });
it('плитка: значение с единицей, разность, стрелка, форма статуса и подпись для чтения с экрана', () => {});
it('плитка null — «нет данных», без разности и без цифры 0', () => {});
it('устаревшее значение помечено часами и возрастом', () => {});
it('сорванный показатель получает вспышку, подсвеченный — рамку', () => { /* data-just-broke, data-highlighted */ });
it('обзор: по плитке на каждый показатель, порядок каталога, у каждой плитки цвет группы', () => {});
it('полоса срыва перечисляет сорванные показатели и задачи контрольной точки и названия задетых решением', () => {});
it('вкладки: бейдж срыва и подсветки на листе, активная вкладка помечена aria-current', () => {});
it('в подписях плиток и полосы нет английских слов состояний', () => { expect(text).not.toMatch(/\b(OK|WARN|BREAK|NO_PLAN|UNKNOWN)\b/); });
it('плитка не перерисовывается при новом объекте view с теми же полями (тот же объект)', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-indicators-tiles.test.tsx`
Expected: FAIL — нет модуля `IndicatorTile`.

- [ ] **Step 3: Implement** компоненты; стили — `indicators.css` (создаётся в задаче 9, здесь допустимы inline-классы `ind-*`, файл подключается в задаче 9).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-indicators-tiles.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/indicators apps/editor/tests/kshvi-command-indicators-tiles.test.tsx
git commit -m "КШВИ: экран 1 — плитки показателей, форма статуса, лист «Обзор», полоса срыва"
```

---

### Task 9: Экран 1 в сборе: листы, сцена 1920×1080, стили, подключение к комнате

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/indicators/ThemePage.tsx`, `StageScaler.tsx`, `indicators.css`
- Modify: `apps/editor/src/modern/kshvi/command/screens/IndicatorsScreen.tsx` (заглушка части 08 → реальный экран; контракт `projection`, `role`, `bus` сохранён)
- Modify: место сборки комнаты (`CommandRoom.tsx` / `useSideProjection`, см. «Входы») — передать `loadHistory`, построенный из `getIndicatorHistory`
- Create: `apps/editor/src/modern/kshvi/command/indicators/fixtures/reference-feed.ts` — проекция эталонного сценария из настоящей модели (используют тесты и предпросмотр)
- Test: `apps/editor/tests/kshvi-command-indicators-screen.test.tsx`

**Interfaces:**
- Consumes: всё из задач 1–8; `createOperation`, `advanceOperation`, `projectSide`, `referenceCommandScenario`, `IndicatorFeed` (части 01–02 и задача 3)
- Produces:

```ts
export type IndicatorsScreenProps = Readonly<{
  projection: SideProjection; role: CommandRole; bus: CommandBus;       // контракт части 08
  loadHistory?: (signal: AbortSignal) => Promise<IndicatorHistory>;     // необязательно: без него история копится только на клиенте
}>;
export function IndicatorsScreen(props: IndicatorsScreenProps): JSX.Element;
export function referenceFeed(minutes: number): Readonly<{ projections: readonly SideProjection[]; history: IndicatorHistory }>;
// fixtures/reference-feed.ts: createOperation на referenceCommandScenario, advanceOperation шагами по 5 минут до minutes,
// IndicatorFeed.publish на каждом шаге; projections — проекции стороны 'blue' по шагам, history — feed.history('blue')
```

Устройство: `IndicatorsScreen` → `useFrameProjection` → `StageScaler` (сцена 1920×1080 с `transform: scale(min(w/1920, h/1080))`, центрирование, чёрные поля) → шапка 88 px (`PageTabs`, оперативное время `clock.now`, следующая контрольная точка) → `BreakStrip` 56 px → содержимое 936 px: `IndicatorOverview` либо `ThemePage` (слева плитки групп листа `large`, 3 колонки по 232 px, заголовки групп 26 px; справа 6 графиков сеткой 2×3). Монтируется только активный лист. `views` строятся один раз на экран (`buildIndicatorViews` с `previous`), графики получают `version`; `highlighted` у графика — если его `indicatorIds` пересекаются с подсвеченными. Клавиши: `1…6`, `←/→`. Стили: все `font-size` в `indicators.css` не меньше 22 px (кроме значений — крупнее), переменные `--kshvi-*`, фон `#0b181b`/`--kshvi-surface-deep`.

- [ ] **Step 1: Write the failing tests** (`referenceFeed(15 * 5)` — не меньше трёх контрольных точек эталона)

```tsx
it('на проекции эталонной модели присутствуют не меньше 40 показателей и 24 графиков не меньше пяти видов', () => {
  const { container } = renderAcrossPages(referenceFeed(...));   // перебор листов клавишами 1…6
  expect(uniqueTileIds(container).size).toBeGreaterThanOrEqual(40);
  const charts = uniqueCharts(container);                          // [data-chart-id] + data-chart-kind + data-chart-state
  expect(charts.size).toBeGreaterThanOrEqual(24);
  expect(new Set([...charts.values()].map(chart => chart.kind)).size).toBeGreaterThanOrEqual(5);
  expect([...charts.values()].filter(chart => chart.state === 'ready').length).toBeGreaterThanOrEqual(24);
});
it('показатель, которого нет в проекции, не получает плитки; null — «нет данных»', () => {});
it('лист «Обзор» содержит плитку каждого показателя проекции', () => {});
it('на проекции изменился один показатель — отрисована одна плитка и графики, зависящие от него', () => { /* __INDICATOR_RENDERS__ до/после */ });
it('невидимые листы не смонтированы', () => { expect(container.querySelectorAll('[data-chart-id]').length).toBeLessThanOrEqual(6); });
it('highlightIndicators подсвечивает плитку, график и вкладку; [] снимает', () => {});
it('срыв виден на любом листе: полоса и бейдж вкладки, у плитки форма «квадрат с крестом»', () => {});
it('клавиши листов работают, с Alt и в поле ввода — игнорируются', () => {});
it('по англоязычным подписям состояний экран чист', () => {});
it('прогноз: график с прогнозом несёт полосу, а подпись называет число прогонов и «по сведениям стороны»', () => {});
```

Если на эталонной модели `ready` меньше 24, смотреть, какой показатель `null`, и чинить источник (части 05–06 / привязку `indicatorIds`), а не рисовать заглушку.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-indicators-screen.test.tsx`
Expected: FAIL — экран отображает заглушку части 08.

- [ ] **Step 3: Implement** `ThemePage`, `StageScaler`, `indicators.css`, экран, `referenceFeed`, подключение `loadHistory` в комнате.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-indicators-*.test.ts* apps/editor/tests/kshvi-command-chart*.test.ts* 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: PASS; тесты комнаты части 08, использовавшие заглушку, обновить на настоящий экран.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command apps/editor/tests
git commit -m "КШВИ: экран 1 в сборе — листы показателей и графиков, сцена 1920×1080, подключение к комнате"
```

---

### Task 10: Сквозная проверка в браузере: читаемость, бюджет отрисовки, снимок

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/indicators/preview.html`, `preview.tsx` — страница предпросмотра: `referenceFeed` в браузере, подача проекции раз в `tickMs` (`?tickMs=1000&page=forces&probe=1`), `bus` на `BroadcastChannel`; при `probe=1` оборачивает экран в `React.Profiler` и пишет `actualDuration` коммитов в `window.__indicatorCommits`
- Test: `apps/editor/tests/kshvi-command-screen1.spec.ts`
- Create: `docs/img/kshvi-command-screen1.jpg`

- [ ] **Step 1: Write the Playwright spec** (по образцу `apps/editor/tests/kshvi-replay.spec.ts`; базовый адрес `process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173'`)

```ts
test.describe('экран 1 на телевизоре 1920×1080', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });
  test('любой видимый текст не мельче 22 px, сцена без прокрутки на всех шести листах', async ({ page }) => {
    // для каждого листа: перебрать элементы с непустым текстом (включая SVG text), getComputedStyle(fontSize) × масштаб сцены ≥ 22
    // document.documentElement.scrollWidth/Height ≤ окну
  });
  test('бюджет отрисовки: 120 тиков по 1 с, p95 коммита ≤ 8 мс, максимум ≤ 32 мс, узлов DOM на листе ≤ 3500', async ({ page }) => {});
  test('срыв и подсветка видны без смены листа; три окна реального времени не копят память: кольцо ≤ 480 отсчётов', async ({ page }) => {});
});
test.describe('снимок для описания', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test('лист «Силы и потери» с прогнозом и срывом', async ({ page }) => {
    await page.screenshot({ path: resolve('docs/img/kshvi-command-screen1.jpg'), type: 'jpeg', quality: 88, fullPage: false });
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx playwright test apps/editor/tests/kshvi-command-screen1.spec.ts 2>&1 | tail -15` (dev-сервер редактора запущен: `npm run dev -w @def-ops/editor`)
Expected: FAIL — страница предпросмотра не найдена.

- [ ] **Step 3: Implement** страницу предпросмотра; исправить найденное (шрифты мельче 22 px, переполнение, медленные листы). Если бюджет не выдержан в dev-сборке, замерить в собранной (`npm run build -w @def-ops/editor` и `vite preview`), бюджет не ослаблять — оптимизировать (версии данных, число узлов SVG).

- [ ] **Step 4: Run to verify it passes**

Run: `npx playwright test apps/editor/tests/kshvi-command-screen1.spec.ts 2>&1 | tail -8`
Expected: PASS; глазами проверить снимок `docs/img/kshvi-command-screen1.jpg` один раз: плитки, графики, полоса срыва, прогноз с полосой читаются.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/indicators apps/editor/tests/kshvi-command-screen1.spec.ts docs/img/kshvi-command-screen1.jpg
git commit -m "КШВИ: экран 1 — предпросмотр, проверка читаемости, бюджета отрисовки и снимок"
```

---

### Task 11: Описание системы и полная проверка

**Files:**
- Modify: `docs/system.md` — раздел о проведении КШВИ (командная комната, экран 1): состав листов, показатели и графики по группам, виды графиков, план против факта и срыв, прогноз и его допущение, подсветка задетых показателей, история и переподключение, читаемость
- Modify: `docs/norms-check.md` (генерируется), `packages/knowledge/data/model-index.json` (генерируется), `docs/system.pdf`, `docs/system.docx`

- [ ] **Step 1: Update `docs/system.md`**

Абзацы и таблица «лист → группы → графики по видам» из `CHART_CATALOG` (числа берутся из каталога, не по памяти); прогноз — «по сведениям стороны, ансамбль из пяти прогонов, полоса — разброс прогонов», допущения `IND-STATUS-V1` и `IND-FORECAST-V1`; снимок `docs/img/kshvi-command-screen1.jpg` с подписью курсивом, описывающей то, что на нём видно (лист, срыв, прогноз). Без дат, без упоминаний ассистента и служебных названий веток.

- [ ] **Step 2: Отчёт нормативов и выжимка модели**

Run: `npm run sim:norms -- --doc docs/norms-check.md 2>&1 | tail -3 && npm run model:index 2>&1 | tail -3`
Expected: отчёт без новых расхождений; `packages/knowledge/data/model-index.json` обновлён (строки `kshvi-indicator-status`, `kshvi-forecast-belief`).

- [ ] **Step 3: Собрать PDF и Word**

Run: `npm run docs:system 2>&1 | tail -3`
Expected: строки `PDF:` и `Word:` с путями `docs/system.pdf` и `docs/system.docx`.

- [ ] **Step 4: Полная проверка**

Run: `npm run typecheck 2>&1 | tail -3 && npm test 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: typecheck без ошибок; `Test Files` и `Tests` без `failed`.

- [ ] **Step 5: Commit**

```bash
git add docs/system.md docs/system.pdf docs/system.docx docs/norms-check.md packages/knowledge/data/model-index.json
git commit -m "КШВИ: описание экрана 1 командной комнаты — показатели, графики, прогноз"
```
