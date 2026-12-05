# Планирование удара — общий план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** вкладка КШВИ «Планирование удара» на трёх экранах: оператор наносит 2–4 варианта направления главного удара, система за ≤ 30 (+5) с на «Белгороде» разыгрывает каждый на сутки против обороны, которая сама выбирает основные усилия, показывает колонки сравнения и карту; принятый вариант запускает проведение, которое в конце каждых суток снова открывает планирование; в проведении — вкладка «Замысел» с живой оценкой и боевой потенциал с развёрткой.

**Architecture:** модель (`packages/kshvi/src/command/`) получает боевой потенциал как силу части в бою, позиции обороны, подавление и плотность, «думающую оборону» в цикле командира и построение по стрелке; расчёт вариантов — чистая функция «форк состояния → построение → сутки с командирами → итог», которую сервис (`services/kshvi/src/command/planning/`) гоняет параллельно в `worker_threads`, каждый поток со своим Rust-процессом командира; планирование живёт внутри сеанса в фазе планирования, поэтому три окна, шина и поток проекции используются как есть; редактор (`apps/editor/src/modern/kshvi/planning/`) рисует экраны планирования, вкладку «Замысел» и развёртку потенциала.

**Tech Stack:** TypeScript, React, MapLibre, Node `worker_threads`, Rust-процесс `agents-kshvi-worker`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-kshvi-strike-planning-design.md`.

## Части и порядок

Каждая часть — отдельный план `docs/superpowers/plans/2026-12-05-kshvi-strike-planning-NN-<тема>.md`, пишется перед исполнением части по уже смерженному коду предыдущих (как в планах проведения). Подробно написан план части 01.

| № | Часть | Что даёт | Зависит от |
|---|---|---|---|
| 01 | Боевой потенциал | классы образцов, коэффициенты-допущения, потенциал части/группировки/стороны с поправками и развёрткой; потенциал — сила части в бою; показатели | — |
| 02 | Позиции, подавление, плотность | позиции обороны (множитель, потеря при отходе), подавление огнём с затуханием, плотность обороны на участке; огневая подготовка меняет исход | 01 |
| 03 | Думающая оборона | оценка угрозы по направлениям по проекции стороны, основные усилия, выдвижение резерва, перенос огня, пересмотр с задержкой разведки, причины в журнале | 01, 02 |
| 04 | Построение по стрелке | стрелка → ударная группировка, второй эшелон, сковывание, резерв, огневая поддержка и огневая подготовка; рубеж задачи дня; команды решений | 01, 02 |
| 05 | Расчёт вариантов | форк, сутки в памяти без прогнозов экрана решений, итог варианта (все строки колонок, развёртки, рубеж, полоса огня, зона усилий обороны), пул потоков, ход расчёта, замер бюджета | 03, 04 |
| 06 | Сервер планирования | фаза планирования сеанса, маршруты, поток хода расчёта, «Принять» (замысел в операцию и в журнал, старт/продолжение часов), остановка в конце суток | 05 |
| 07 | Экраны планирования | три экрана этапов нанесения и результатов, рисование стрелок, колонки, карта, подробности, развёртка, «Принять» | 06 |
| 08 | «Замысел» и потенциал в проведении | страница «Замысел» на экране 1, живое сопоставление замыслов по правилам, плитка потенциала на «Сводке», развёртка поверх экрана | 01, 03, 06 |
| 09 | Описание и приёмка | `docs/system.md` (обе части), снимки, `docs:system`, нормативы и `sim:norms`, `kb:seed`, `model:index`; сквозной Playwright-показ за 3 минуты; замер 30 (+5) с | все |

## Архитектурные решения (мои, в рамках «оставлено исполнителю»)

- **Планирование внутри сеанса.** Выбор сценария и стороны на вкладке создаёт (или переиспользует) учение-копию сценария для планирования — по одной на пару «исходный сценарий, сторона», заголовок `«<сценарий>» — планирование удара (<сторона>)` — запечатанное служебным путём, и сеанс `TEAM_VS_COMPUTER` в фазе `PLANNING` (часы не идут). Исходный сценарий библиотеки не меняется. «Принять» вносит замысел в операцию этого сеанса (факт журнала `plan.accepted` + решения построения) и запускает часы; в конце суток сеанс снова переходит в `PLANNING`. Так первое и последующие планирования — один путь, а окна 2 и 3, шина и проекция работают без переделки.
- **Расчёт без прогнозов экрана решений.** Замер: первые 15 шагов суток по ~580 мс уходят на `ensureTypicalVariants → forecastDecision → simulateAhead` в `sections-system.ts`; в прогоне варианта этот прогноз выключается признаком состояния (часть 05). Ожидание: сутки модели ≈ 9 с вместо 16,6 с.
- **Варианты параллельно, каждый в своём потоке** с отдельным Rust-процессом командира; одно зерно на все варианты.
- **Тексты** (выводы, причины, оценка «Замысла») — по шаблонам из фактов модели, без внешних моделей.

## Общие интерфейсы (имена дословно для всех частей)

Пакет `@def-ops/kshvi/command` (реэкспорт через `packages/kshvi/src/command/index.ts`):

```ts
// часть 01 — packages/kshvi/src/command/potential/
type WeaponClass = 'TANK' | 'IFV' | 'APC' | 'ARTILLERY' | 'MLRS' | 'ATGM' | 'SPAAG' | 'SAM' | 'UAV'
  | 'ATTACK_AIRCRAFT' | 'BOMBER' | 'FIGHTER' | 'HELICOPTER' | 'COMMAND' | 'TRANSPORT' | 'OTHER';
type WeaponCatalog = Readonly<Record<string, Readonly<{ title: string; weaponClass: WeaponClass; coefficient: number }>>>;
type PotentialCorrections = Readonly<{ morale: number; supply: number; comms: number; fatigue: number }>;
type PotentialBreakdown = Readonly<{
  rows: readonly Readonly<{ typeId: string; title: string; weaponClass: WeaponClass; ready: number; coefficient: number; contribution: number }>[];
  personnel: Readonly<{ strength: number; coefficientPer1000: number; contribution: number }>;
  base: number; corrections: PotentialCorrections; total: number;
}>;
function classifyWeapon(title: string): WeaponClass;
function buildWeaponCatalog(holdings: readonly EquipmentHolding[]): WeaponCatalog;
function unitPotential(unit: CommandUnit, state: OperationState): number;
function unitPotentialBreakdown(unit: CommandUnit, state: OperationState): PotentialBreakdown;
function groupPotential(unitIds: readonly string[], state: OperationState): PotentialBreakdown; // сумма строк по образцам
function sidePotential(state: OperationState, sideId: string): number;
// OperationState.weaponCatalog?: WeaponCatalog — заполняется в createOperation

// часть 02 — packages/kshvi/src/command/defense/
type DefensePosition = Readonly<{ id: string; sideId: string; center: LonLat; radiusKm: number;
  occupiedBy: string | null; preparation: number /* 0..1 */; lost: boolean; since: string }>;
type DefenseState = Readonly<{
  positions: Readonly<Record<string, DefensePosition>>;
  suppression: Readonly<Record<string, number>>; // unitId → 0..max
  nextPositionN: number;
}>;
// OperationState.defense?: DefenseState
function defenseMultiplier(unit: CommandUnit, state: OperationState): number;
function densitySupport(unit: CommandUnit, state: OperationState, engaged: ReadonlySet<string>): number;
function applySuppression(state: OperationState, input: SuppressionInput): OperationState; // задачи 3–4

// часть 03 — packages/kshvi/src/command/agents/main-effort.ts
type MainEffortDecision = Readonly<{ sideId: string; directionId: string | null; sectorCenter: LonLat;
  threatByDirection: Readonly<Record<string, number>>; distanceByDirection?: Readonly<Record<string, number>>;
  reserveUnitIds: readonly string[]; at: string; reasons: readonly string[] }>;
// distanceByDirection — среднее расстояние до противника по направлениям: основа approachKm следующего цикла
type DirectionThreat = Readonly<{ directionId: string; directionName: string; sectorCenter: LonLat; threat: number;
  enemyPotential: number; approachKm: number; enemyDistanceKm: number | null; ownSuppressed: number; reasons: readonly string[] }>;
function assessThreats(state: OperationState, sideId: string, previous: MainEffortDecision | null): readonly DirectionThreat[];
function chooseMainEffort(threats: readonly DirectionThreat[], previous: MainEffortDecision | null, at: string, sideId: string): MainEffortDecision;
// OperationState.agents[sideId].mainEffort?: MainEffortDecision; факт журнала 'agent.main-effort'

// часть 04 — packages/kshvi/src/command/planning/
type StrikeArrow = Readonly<{ id: string; label: string; points: readonly LonLat[] }>;
type Formation = Readonly<{ arrowId: string; sideId: string; dayTaskLine: readonly LonLat[]; objectiveId: string | null;
  strikeGroup: readonly string[]; secondEchelon: readonly string[]; pinning: readonly string[]; reserve: readonly string[];
  artillery: readonly string[]; air: readonly string[]; strip: readonly LonLat[];
  potential: Readonly<{ strike: number; secondEchelon: number; reserve: number; pinning: number }>;
  issues: readonly string[] }>;
function buildFormation(state: OperationState, sideId: string, arrow: StrikeArrow): Formation;
function formationCommands(state: OperationState, formation: Formation): readonly DecisionCommand[];

// часть 05 — packages/kshvi/src/command/planning/
type VariantResult = Readonly<{ arrowId: string; rows: Readonly<Record<string, number | string | null>>;
  potential: Readonly<{ own: readonly [number, number]; enemy: readonly [number, number]; directionRatio: readonly [number, number] }>;
  breakdowns: Readonly<Record<'start' | 'end', Readonly<Record<string, PotentialBreakdown>>>>;
  achievedLine: readonly LonLat[]; lineTakenAt: string | null; mainEffort: MainEffortDecision | null;
  timeline: readonly Readonly<{ at: string; text: string }>[] }>;
function runVariant(base: OperationState, sideId: string, arrow: StrikeArrow, hours: number, posture: PostureSource): VariantResult;
```

Сервис (часть 06): маршруты под `/kshvi/exercises/:exerciseId/sessions/:sessionId/planning` — `GET` (фаза, стрелки, итоги), `PUT arrows`, `POST compute` (SSE хода расчёта), `POST accept`; запуск планирования — `POST /kshvi/planning/start { exerciseId, sideId }` → `{ exerciseId, sessionId }`. Права — как на запуск проведения (`exercise:conduct`).

## Global Constraints

- Бюджет расчёта всех вариантов — 30 с от нажатия «Просчитать», допустимо +5 с; обязателен на сценарии «Белгород» на этом Mac (16 ядер, 128 ГБ).
- Вариантов 2–4; стрелки — цветом стороны, номер в кружке у острия, подпись «Вар. N»; выбранный — сплошной жирный, остальные — тонкий пунктир. Цвет вариантов не различает.
- Оборона решает только по проекции своей стороны (`projectSide`), не по истине.
- Цифры по противнику на этапе нанесения — оценка разведки (потенциал — диапазоном с достоверностью); в колонках результатов — из расчёта.
- Коэффициенты потенциала и новые параметры боя — строки-допущения в `packages/sim/data/rules/norms.json` (`modernEnvironment`), сверяемые тестом с кодом.
- Тексты интерфейса, документации и коммитов — русские; в описании системы нет дат и упоминаний ассистента (AGENTS.md).
- Проверки во время работы — точечно `npx vitest run <файл>`; перед коммитом задачи — `npm run typecheck 2>&1 | tail -3`; полный `npm test` — один раз в части 09. Изменённые бой и оборона меняют эталоны: упавшие из-за этого тесты пересчитываются в той же задаче с объяснением в сообщении коммита.

## Review Focus

- Принятый вариант без вмешательства командующего в проведении даёт тот же исход по рубежу, а время и потенциалы — в пределах допуска; тест сравнения в части 06.
- Оборона не «подглядывает»: при неизменной проекции стороны смена стрелки противника не меняет её первое решение; тест в части 03.
- Сценарий без задач с линией рубежа, стрелка вне листа, стрелка, начинающаяся вдали от своих войск, вторая стрелка-дубль — понятные русские сообщения, а не падение; тесты в части 04 и 07.
- Один из потоков расчёта упал или Rust-процесс не поднялся: остальные варианты досчитываются, упавший помечен, экран не висит; тест в части 05.
- Образец вооружения, которого нет в таблице классов, не обнуляет потенциал молча: строка «не учитывается» в развёртке; тест в части 01.
