# Часть 04. Построение по стрелке и огневая подготовка — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** по одной стрелке варианта направления главного удара система сама строит оперативное построение (ударная группировка, второй эшелон, сковывающие, резерв, огневая поддержка), определяет рубеж задачи дня и полосу огня, и затем в ходе суток ведёт его: выдвигает артиллерию на дальность, проводит огневую подготовку по известным позициям противника в полосе, выводит ударную группировку в атаку после подготовки, вводит второй эшелон, переносит огонь в глубину. Это работает и в расчёте вариантов (часть 05), и в проведении после «Принять» (часть 06).

**Architecture:** чистые функции в `packages/kshvi/src/command/planning/` (геометрия стрелки и полосы, рубеж задачи дня, `buildFormation`, проверка стрелки); план удара хранится в `OperationState.strikePlan`; ведение плана — в цикле командира стороны (`agents/strike-plan.ts`, вызывается из `planAgentCycle` для стороны со `strikePlan`, вместо блока «боевые задачи листа»), через обычные решения командира (путь `applyAgentPlan` → журнал); `applyStrikePlan(state, sideId, arrow)` — вход для частей 05 и 06.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-kshvi-strike-planning-design.md` (разделы «Построение и огневая подготовка», «Мои решения»). **Общий план:** `docs/superpowers/plans/2026-12-05-kshvi-strike-planning-roadmap.md`. Журналы частей 02–03 (`.superpowers/sdd/…-02-defense/`, `…-03-main-effort/progress.md`) — выводы о огне, боезапасе, секциях.

## Global Constraints

- Решения плана идут как решения командира (`assembledBy.role: 'AGENT'`, `userId: 'agent:<side>'`) через `applyAgentPlan`; новых бросков `rng` нет; повтор журнала сходится.
- В секции одновременно живёт одно принятое/исполняемое решение: новое решение в секции завершает прежнее (`finishPreviousActive`). Ведение плана выдаёт решения направлений по очереди и не обрывает свои же решения (тест).
- Части без связи (`comms: 'LOST'`) приказов не получают — в построение не берутся; это видно в причинах.
- Числа — в `PLANNING` (`planning/coefficients.ts`, `assumptionId: 'PLAN-COMMAND-V1'`) и в строках `kshvi-planning-*` (`modernEnvironment`), «калибровка не выполнена».
- Сообщения проверки стрелки — по-русски, для оператора.
- Проверки — только тесты задачи; набор предсуществующих падений (журналы частей 01–03) не растёт.

## Review Focus

- Стрелка у края листа, с началом вдали от своих войск, из одной точки, короче 3 км — понятное сообщение, а не падение (задача 1).
- В полосе огня нет известных позиций противника — огневая подготовка не стреляет в пустоту; в причинах — «в полосе не обнаружено целей» (задача 4).
- Артиллерия вне досягаемости полосы — сначала выдвижение, огонь — после прибытия (задача 4).
- Ведение плана не обрывает собственные решения: выдвижение артиллерии не завершает атаку ударной группировки (задача 4).
- План без ударной группировки (все части без связи или далеко) — `applyStrikePlan` возвращает понятную причину (задача 5).

---

### Task 0: Перенесённое из части 03 — своя часть не подменяется «противником»

**Files:** `packages/kshvi/src/command/indicators/belief-state.ts` (`proxyUnits`), `packages/kshvi/src/command/agents/main-effort.ts` (`hold` в `chooseMainEffort`); тесты `packages/kshvi/tests/command-indicator-belief-state.test.ts`, `command-agents-main-effort.test.ts`.

- Контакты, чей `unitId` есть среди своих частей стороны (`state.units[id].sideId === sideId` — это собственное состояние стороны, не истина противника), в заместители не превращаются.
- Память угрозы в `hold()` забывается, когда опускается ниже `minThreat / 10`.
- [ ] Тесты: (а) ложный контакт РЭБ-двоения своей части — своя часть в состоянии по сведениям остаётся своей, заместителя нет; (б) память угрозы ниже порога — направление не удерживается.
- [ ] Run (FAIL) → Implement → Run (PASS): эти два файла и `command-agents-defense.test.ts`.
- [ ] Commit — «Командиры КШВИ: двойник своей части не становится противником; память угрозы забывается».

---

### Task 1: Стрелка, полоса, рубеж задачи дня, проверка

**Files:**
- Create: `packages/kshvi/src/command/planning/coefficients.ts`, `planning/geometry.ts`, `planning/validate.ts`, `planning/types.ts`, `planning/index.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт), `packages/sim/data/rules/norms.json` (строки `kshvi-planning-arrow`, `kshvi-planning-formation`, `kshvi-planning-fires`)
- Test: `packages/kshvi/tests/command-planning-geometry.test.ts`, `command-planning-norms.test.ts`

**Interfaces — Produces:**
```ts
export const PLANNING = {
  assumptionId: 'PLAN-COMMAND-V1',
  arrow: { minLengthKm: 3, maxStartFromOwnKm: 10, maxVariants: 4, minVariants: 2 },
  formation: { strikeRadiusKm: 25, strikeShare: 0.5, secondEchelonShare: 0.2, reserveShare: 0.1,
    strikeAreaKm: 3, echelonTriggerKm: 6 },
  fires: { stripHalfWidthKm: 3, prepMinutes: 60, depthStepKm: 5, firesPerCycle: 3, airPerCycle: 1,
    artilleryStandoffKm: 12 },
} as const;
type StrikeArrow = Readonly<{ id: string; label: string; points: readonly LonLat[] }>;
type ArrowIssue = Readonly<{ arrowId: string; code: 'TOO_SHORT' | 'ONE_POINT' | 'OUTSIDE_SHEET' | 'FAR_FROM_OWN' | 'DUPLICATE' | 'TOO_MANY'; message: string }>;
function validateArrows(state: OperationState, sideId: string, arrows: readonly StrikeArrow[]): readonly ArrowIssue[];
function arrowLengthKm(arrow: StrikeArrow): number;
function stripPolygon(arrow: StrikeArrow, halfWidthKm: number): readonly LonLat[];   // буфер вдоль ломаной
function pointInStrip(point: LonLat, arrow: StrikeArrow, halfWidthKm: number): boolean;
function distanceAlongArrowKm(arrow: StrikeArrow, point: LonLat): number;          // проекция точки на ломаную
function dayTaskLine(state: OperationState, sideId: string, arrow: StrikeArrow): Readonly<{ line: readonly LonLat[]; objectiveId: string | null }>;
```
- `dayTaskLine`: линия задачи стороны (`state.flow.objectiveLines[objective.id]` для задач `scenario.objectives` этой стороны), которую пересекает стрелка; несколько — ближайшая к началу по ходу стрелки; ни одной — отрезок 6 км, перпендикулярный последнему звену стрелки, через её конец (`objectiveId: null`).
- Сообщения проверки, например: «Вариант 2: стрелка короче 3 км», «Вариант 3: начало стрелки дальше 10 км от своих войск», «Вариант 1 почти совпадает с вариантом 2» (концы и середины ближе 2 км), «Не больше 4 вариантов».

- [ ] Тесты на каждую функцию и каждое сообщение; тест норм (по образцу `command-defense-norms.test.ts`).
- [ ] Run (FAIL) → Implement → Run (PASS) + `packages/sim/tests/norms.test.ts`.
- [ ] Commit — «Планирование удара: стрелка, полоса огня, рубеж задачи дня, проверка вариантов».

---

### Task 2: Построение по стрелке

**Files:** Create `planning/formation.ts`; Test `packages/kshvi/tests/command-planning-formation.test.ts`.

**Interfaces — Produces** (тип `Formation` уточнить в блоке части 04 общего плана):
```ts
type Formation = Readonly<{ arrowId: string; sideId: string; dayTaskLine: readonly LonLat[]; objectiveId: string | null;
  strikeGroup: readonly string[]; secondEchelon: readonly string[]; pinning: readonly string[]; reserve: readonly string[];
  artillery: readonly string[]; air: readonly string[]; strip: readonly LonLat[];
  potential: Readonly<{ strike: number; secondEchelon: number; reserve: number; pinning: number }>;
  issues: readonly string[] }>;
function buildFormation(state: OperationState, sideId: string, arrow: StrikeArrow): Formation;
```
- Кандидаты — свои `GROUND`/`SPECIAL`, `strength > 0`, связь не `LOST`, не манёврирующие по чужому (не плана) решению.
- Ударная группировка — кандидаты в `strikeRadiusKm` от начала стрелки по возрастанию расстояния, пока их суммарный `unitPotential` не достигнет `strikeShare` от потенциала всех кандидатов стороны (минимум одна часть). Второй эшелон — следующие по расстоянию до `secondEchelonShare`; резерв — следующие до `reserveShare`; остальные — сковывающие (новых приказов не получают, держат позиции).
- Артиллерия — свои `ARTILLERY` со связью не `LOST` и боезапасом; авиация — свои `AIR` со связью не `LOST`.
- `issues` — по-русски: «Ударная группировка — одна часть: у начала стрелки мало сил», «Артиллерии с боезапасом нет», «N частей без связи не вошли в построение».
- Детерминированно (сортировка с разбором равенства по id).

- [ ] Тесты: доли по потенциалу; часть без связи не входит; далёкие от начала части — сковывающие; пустая артиллерия — причина; детерминизм при перестановке ключей.
- [ ] Run (FAIL) → Implement → Run (PASS).
- [ ] Commit — «Планирование удара: построение по стрелке».

---

### Task 3: План удара в состоянии; артиллерия не тратит залпы «в контакте»

**Files:**
- Modify: `operation/types.ts` (`strikePlan?: StrikePlan`), `planning/types.ts`, `agents/agent-cycle.ts` (сторона со `strikePlan` не выполняет блок «боевые задачи листа»)
- Modify: `operation/systems/combat.ts` (расход залпов в контакте — только для родов с `engagementRangeKm ≤ 10`; артиллерия тратит залпы только огневыми приказами), описание абзаца «Бой:» и генераторы
- Test: `packages/kshvi/tests/command-planning-state.test.ts`, `command-combat.test.ts`

```ts
type StrikePlan = Readonly<{ sideId: string; arrow: StrikeArrow; formation: Formation; acceptedAt: string;
  assaultAt: string;              // acceptedAt + prepMinutes
  phase: 'PREPARATION' | 'ASSAULT' | 'EXPLOITATION' | 'DONE';
  issuedDecisionIds: readonly string[] }>;
```
- [ ] Тесты: сторона со `strikePlan` не получает приказов по листу; артиллерия в 20 км от противника не теряет залпы за час без огневых приказов; наземная в 3 км — теряет как прежде.
- [ ] Run (FAIL) → Implement → Run (PASS) + `command-agents-cycle.test.ts`, `command-agents-roles.test.ts`, тесты базы знаний после описания; предсуществующие падения те же.
- [ ] Commit — «Планирование удара: план в состоянии операции; артиллерия тратит залпы только огнём».

---

### Task 4: Ведение плана удара командиром

**Files:** Create `packages/kshvi/src/command/agents/strike-plan.ts`; Modify `agents/agent-cycle.ts` (вызов для стороны со `strikePlan`), `agents/agent-tools.ts` (слоты `STRIKE_ADVANCE`, `STRIKE_ECHELON`, `FIRE_PREP`, `AIR_PREP`, `ARTY_MOVE`: `AGENT_TOOLS` — род, `cost: 'PROBE'`, действие `attack` / `commit-second-echelon` / `artillery-fire-area` / `air-strike` / `regroup`; в `TOOLS_BY_TARGET` не добавлять); Test `packages/kshvi/tests/command-agents-strike-plan.test.ts`.

**Interfaces — Produces:** `planStrikeCycle(state: OperationState, sideId: string, view: SideProjection): Readonly<{ decisions: readonly PlannedDecision[]; planAfter: StrikePlan; reasons: readonly string[] }>` — каждый цикл:
- **Фаза PREPARATION** (`now < assaultAt`):
  - артиллерия построения, у которой нет ни одной цели полосы в досягаемости (`artilleryReachKm`/`mlrsReachKm`), получает `regroup` к точке на стрелке в `artilleryStandoffKm` позади её начала (если ещё не идёт туда);
  - огонь: до `firesPerCycle` решений `artillery-fire-area` по контактам противника в полосе (`pointInStrip`, ближние к началу стрелки по `distanceAlongArrowKm` — первыми), точка — позиция контакта, стрелки — артиллерия построения в досягаемости с боезапасом; одна цель — не чаще раза за цикл;
  - авиация: до `airPerCycle` решений `air-strike` по контакту полосы (если есть `AIR` со связью);
  - решение атаки ударной группировки выдаётся сразу при принятии плана с `startAt = assaultAt` (часть 05/06 вызывает первый цикл сразу после `applyStrikePlan`).
- **Фаза ASSAULT** (`now ≥ assaultAt`): огонь переносится в глубину — цели полосы дальше от начала, чем передовая часть ударной группировки, на `depthStepKm` и глубже; второй эшелон — `commit-second-echelon` в район на стрелке, когда передовая часть ударной группировки в `echelonTriggerKm` от рубежа задачи дня или её решение атаки `DONE`/`FAILED` → фаза `EXPLOITATION`.
- **Фаза EXPLOITATION**: огонь сопровождения в глубину; рубеж задачи дня взят (передовая часть в 2 км от линии) → `DONE`.
- Секции: решение направления (`attack`, `commit-second-echelon`, `regroup`) не выдаётся в секцию, где живо другое решение плана; порядок — атака ударной группировки, затем второй эшелон после её завершения или в другой секции; `regroup` артиллерии — только если её секция не та, где живёт атака, иначе артиллерия не выдвигается и в причинах «артиллерия не выдвинута: секция занята атакой».
- Причины — короткие фразы: «Огневая подготовка: 3 удара по позициям в полосе варианта 2», «Ударная группировка (3 бригады) выходит в атаку в 08:00», «Огонь переносится в глубину на 5 км».
- `planAfter.issuedDecisionIds` — все id выданных решений; `phase` — новая фаза. План сохраняется в `memoryAfter`/факт `agent.intent` (переживает повтор) либо через отдельный применитель — исполнитель выбирает путь, который уже переносит память.

- [ ] Тесты: (а) артиллерия вне досягаемости — `regroup`, огня нет; после прибытия — огонь по позиции контакта; (б) огонь только по контактам в полосе, ближние первыми, не больше 3 за цикл; (в) в полосе нет целей — огня нет, причина; (г) атака выдана с `startAt = assaultAt`; (д) перенос огня в глубину после начала атаки; (е) второй эшелон по триггеру; (ж) ведение плана не обрывает собственную атаку (`regroup` в той же секции не выдаётся); (з) рубеж взят — `DONE`; (и) повтор журнала сохраняет `strikePlan`.
- [ ] Run (FAIL) → Implement → Run (PASS) + `command-agents-cycle.test.ts`, `command-agents-defense.test.ts`.
- [ ] Commit — «Командиры КШВИ: ведение плана удара — выдвижение артиллерии, огневая подготовка, атака, второй эшелон».

---

### Task 5: Вход `applyStrikePlan` и описание

**Files:** Create `planning/apply.ts`; Modify `docs/system.md` (новый подраздел в описании проведения: план удара по стрелке — построение, рубеж, полоса, фазы, огневая подготовка, второй эшелон, числа), генераторы; Test `packages/kshvi/tests/command-planning-apply.test.ts`.

**Interfaces — Produces:** `applyStrikePlan(state: OperationState, sideId: string, arrow: StrikeArrow): Readonly<{ state: OperationState; formation: Formation; issues: readonly string[] }>` — `buildFormation`; нет ударной группировки → состояние без изменений и причина; иначе `sideRoles = { [sideId]: 'ATTACK', [other]: 'DEFEND' }`, `strikePlan` (фаза `PREPARATION`, `assaultAt = now + prepMinutes`), и сразу один цикл ведения плана для стороны (решения применяются через `applyAgentPlan`), так что журнал содержит факт принятия (`agent.intent` с причиной «Принят вариант N: …»).

- [ ] Тесты: на фикстуре — после `applyStrikePlan` и `advanceOperation` на 6 ч с циклами командиров (как в `command-agents-e2e`/`cycle`): огонь по полосе был (`ARTILLERY_FIRE` ≥ 1), подавление у позиций противника в полосе > 0 до `assaultAt`, ударная группировка сдвинулась вдоль стрелки; без сил — причина и неизменное состояние; повтор журнала сходится.
- [ ] Run (FAIL) → Implement → Run (PASS) + тесты базы знаний.
- [ ] Commit — «Планирование удара: принятие плана по стрелке; описание».

---

### Task 6: Проверка части

- [ ] `npm run typecheck 2>&1 | tail -3`.
- [ ] Замер на «Белгороде» (`.tmp-measure.ts` или `.tmp-review-perf.ts` в корне рабочей копии): выбрать сторону и стрелку — от центра ударной группировки к ближайшему скоплению противника по сведениям на 20–30 км; `applyStrikePlan`, сутки с командирами. Вывести: время (база 27,7 с), фазы плана по времени, число `ARTILLERY_FIRE`/`AIR_RAID`/`FIRE_NO_TARGET`, подавление позиций противника в полосе до атаки (максимум), продвижение передовой части вдоль стрелки (км) и взят ли рубеж, отходы обороны, решения основных усилий обороны (угадала ли направление — по `sectorCenter` относительно полосы). Рост времени > 10 % — профилировать и ускорить ведение плана. `rm -rf` данных после.

---

## Дополнение после итоговой проверки (решения контролёра, журнал части 04)

### Task 7: Темп в соприкосновении

**Files:** `packages/kshvi/src/command/operation/systems/movement.ts` (`stepUnit` / скорость), `packages/kshvi/src/command/operation/coefficients.ts` (секция `movement.contact`), `packages/sim/data/rules/norms.json` (строка `kshvi-operation-movement`), `docs/system.md` (абзац о марше), генераторы описания; Test `packages/kshvi/tests/command-movement-contact.test.ts`.

**Interfaces — Produces:** `OPERATION_COEFFICIENTS.movement.contact = { stopBelowRatio: 1, fullAtRatio: 3, maxFactor: 0.5 }`; `contactSpeedFactor(unit: CommandUnit, state: OperationState): number` (экспорт из `systems/movement.ts`).
- Часть с непустым маршрутом, у которой в досягаемости прямого огня (`engagementRangeKm` противника, только рода с дальностью ≤ `directFireRangeKm`) есть части противника с `strength > 0`, движется со скоростью × `contactSpeedFactor`.
- `ratio = power(unit) / Σ power(противники в досягаемости)`, где `power = unitPotential × defenseMultiplier` (сила обороны — с позицией и подавлением, как в бою; своя — без позиции, т. к. часть манёврирует).
- `ratio < stopBelowRatio` → 0 (часть стоит); `ratio ≥ fullAtRatio` → `maxFactor`; между — линейно от 0 до `maxFactor`.
- Отходящая (после отхода под давлением, маршрут от противника) и части без противника рядом — без изменения.
- Расчёт по снимку до шага, детерминированно; кеш сил на шаг.

- [ ] Тесты: перевес 4:1 — скорость × 0,5; 2:1 — × 0,25; 0,8:1 — стоит; подавленная на 0,9 оборона на подготовленной позиции — наступающему проще (выше `ratio`), чем неподавленная; без противника — прежняя скорость; отход — прежняя скорость; детерминизм.
- [ ] Run (FAIL) → Implement → Run (PASS) + `command-combat.test.ts`, `command-operation-run.test.ts`, `command-operation-advance.test.ts`, `command-planning-apply.test.ts`, `command-agents-strike-plan.test.ts`, тесты базы знаний (предсуществующие падения — те же; ожидания, сдвинутые только скоростью, — пересчёт с перечнем).
- [ ] Commit — «Бой в проведении: темп наступления в соприкосновении зависит от соотношения сил».

### Task 8: Огонь подготовки по площади; остатки итоговой проверки

**Files:** `packages/kshvi/src/command/modern-war/fires.ts` (радиус поражения района), `agents/strike-plan.ts`, `planning/apply.ts`, `planning/geometry.ts`, `planning/coefficients.ts` + нормы; тесты `command-modern-war-fires.test.ts`, `command-agents-strike-plan.test.ts`, `command-planning-apply.test.ts`, `command-planning-geometry.test.ts`.

- **Огонь по площади:** для приказа `artillery-fire-area` с районом цели ищутся в радиусе `max(MODERN_WAR.fires.targetRadiusKm, половина диагонали района)` от центра; подавление — в том же радиусе. Огонь подготовки плана — район `PLANNING.fires.prepAreaKm` (новое, 3 км) вокруг центра группы контактов.
- **Свежие цели:** цели огня плана — контакты с возрастом ≤ `PLANNING.fires.maxContactAgeMinutes` (новое, 60) и уверенностью ≥ 0,5.
- **Атака не ждёт бесполезного выдвижения:** при `now ≥ attackDueMs` атака выдаётся, если хотя бы одно орудие достаёт или целей в полосе нет; новое выдвижение в секции атаки в этот момент не выдаётся.
- **Отмена приказов листа** при принятии — только у частей построения (ударная группировка, второй эшелон, резерв).
- **Рубеж:** признак задачи удержания — `/удерж|оборонять|организовать оборону/i` (а не любое «оборон»).
- [ ] Тесты на каждый пункт; Run (FAIL) → Implement → Run (PASS); описание и генераторы.
- [ ] Commit — «Планирование удара: огонь подготовки по площади и по свежим целям; атака не ждёт бесполезного выдвижения».

### Task 9: Повторная проверка на «Белгороде»
- [ ] `.tmp-review4-run.ts`: хорошая стрелка (через оборону) и плохая (по пустому месту) — фазы, огонь, подавление в полосе до атаки, потери, рубеж и время, второй эшелон, отходы обороны; время суток. Ожидание: подавление в полосе > 0 до атаки; хорошая стрелка медленнее и с большими потерями обеих сторон; плохая — быстрее, но поражение противника минимальное.
