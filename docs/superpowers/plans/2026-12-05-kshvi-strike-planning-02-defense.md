# Часть 02. Позиции, подавление, плотность обороны — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** в бою проведения появляются позиции обороны (часть, стоящая на месте, окапывается; подготовленная позиция усиливает её; позиция теряется, когда часть ушла или погибла, а в районе противник), подавление огнём (огонь артиллерии, РСЗО, авиации и ударных БПЛА подавляет части в районе удара; подавление спадает со временем и временно ослабляет часть и её позицию) и плотность обороны (свои части рядом, не связанные боем, подпирают обороняющуюся); огневая подготовка и выбор основных усилий обороны меняют исход.

**Architecture:** новый модуль `packages/kshvi/src/command/defense/` — коэффициенты, состояние `OperationState.defense`, система `DEFENSE_SYSTEM` (между движением и боем: позиции, подготовка, захват, спад подавления), функция `applySuppression` (вызывается из огня, авиации и ударных БПЛА современного боя) и множители боя `defenseMultiplier` и `densitySupport`, которые `combat.ts` применяет к потенциалу. Новых бросков случайности нет.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-kshvi-strike-planning-design.md` (раздел «Бой в модели — доработка»). **Общий план:** `docs/superpowers/plans/2026-12-05-kshvi-strike-planning-roadmap.md` (в этой части уточнён блок интерфейсов части 02 — см. задачу 1).

## Global Constraints

- Все числа — в `DEFENSE` (`defense/coefficients.ts`, `assumptionId: 'DEF-COMMAND-V1'`) и дословно в строках `kshvi-defense-*` блока `modernEnvironment` (`packages/sim/data/rules/norms.json`): `kind: 'assumption'`, `source` — «Учебное допущение DEF-COMMAND-V1», `limitations` содержит «калибровка не выполнена», `module` — `packages/kshvi/src/command/defense/coefficients.ts`.
- Новых бросков `rng` нет; число и порядок бросков боя (`combat:<id>`) не меняются.
- Обороняющейся считается часть, занимающая позицию (`DefensePosition.occupiedBy === unit.id`); манёврирующая (непустой `route` или активное решение `attack`, `commit-second-echelon`, `commit-strategic-reserve`, `regroup`, `withdraw`) позицию не занимает.
- Сохранённые операции без `defense` работают: отсутствие поля = нет позиций и подавления.
- Язык — русский. Проверки — только тесты задачи (`export TMPDIR=$PWD/.tmp-prof/tmp`), перед коммитом — `npm run typecheck 2>&1 | tail -3`. Предсуществующие падения записаны в журнале части 01 (`.superpowers/sdd/2026-12-05-kshvi-strike-planning-01-potential/progress.md`) — набор падений затронутых файлов не должен расти.

## Review Focus

- Часть, вышедшая из позиции в атаку, не уносит множитель позиции с собой — тест в задаче 2.
- Подавление не уходит в минус и не растёт выше `max` при серии залпов; спад за 45 минут — ровно вдвое — тест в задаче 3.
- Свой огонь не подавляет свои части (подавляются только части стороны, по которой бьют) — тест в задаче 3.
- Подпора плотности не считает части, которые сами в бою (иначе двойной счёт с суммой противников) — тест в задаче 4.
- Пустая операция и операция без `defense` проходят шаг без ошибок — тест в задаче 2.

---

### Task 1: Коэффициенты и состояние обороны

**Files:**
- Create: `packages/kshvi/src/command/defense/coefficients.ts`, `packages/kshvi/src/command/defense/types.ts`, `packages/kshvi/src/command/defense/index.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт `./defense`), `packages/kshvi/src/command/operation/types.ts` (поле `defense?: DefenseState`, `import type`)
- Modify: `packages/sim/data/rules/norms.json` (три строки)
- Modify: `docs/superpowers/plans/2026-12-05-kshvi-strike-planning-roadmap.md` (блок части 02 «Общих интерфейсов» — привести к типам ниже)
- Test: `packages/kshvi/tests/command-defense-norms.test.ts`

**Interfaces — Produces:**
```ts
export const DEFENSE = {
  assumptionId: 'DEF-COMMAND-V1',
  positions: { radiusKm: 2.5, prepHoursToFull: 6, initialPreparation: 0.5, maxMultiplier: 1.8,
    engineerBoost: 2, engineerRadiusKm: 3, captureRadiusKm: 2.5,
    services: ['GROUND', 'SPECIAL'] },
  suppression: { artilleryPerSalvo: 0.25, mlrsFactor: 1.5, airHit: 0.2, droneHit: 0.1,
    radiusKm: 2, max: 0.9, halfLifeMinutes: 45, powerLossAtFull: 0.6, prepLossAtFull: 1.0 },
  density: { radiusKm: 6, supportShare: 0.3, maxSupportRatio: 0.5 },
} as const;
export const DEFENSE_NORM_ROWS = { 'kshvi-defense-positions': 'positions', 'kshvi-defense-suppression': 'suppression', 'kshvi-defense-density': 'density' } as const;
export type DefensePosition = Readonly<{ id: string; sideId: string; center: LonLat; radiusKm: number;
  occupiedBy: string | null; preparation: number; lost: boolean; since: string }>;
export type DefenseState = Readonly<{
  positions: Readonly<Record<string, DefensePosition>>;
  suppression: Readonly<Record<string, number>>; // unitId → 0..max
  nextPositionN: number;
}>;
```
Блок части 02 в общем плане заменить этими типами и сигнатурами `defenseMultiplier(unit, state): number`, `densitySupport(unit, state, engaged: ReadonlySet<string>): number`, `applySuppression(state, input): OperationState` (задачи 3–4).

- [ ] **Step 1: Write the failing test** — по образцу `command-potential-norms.test.ts`: для каждой пары `DEFENSE_NORM_ROWS` строка есть, `kind === 'assumption'`, `source` содержит `DEF-COMMAND-V1`, `parameters` равны `JSON.parse(JSON.stringify(DEFENSE[key]))`, `limitations` содержит «калибровка не выполнена», `module` начинается с `packages/kshvi/src/command/defense/`.
- [ ] **Step 2: Run** `npx vitest run packages/kshvi/tests/command-defense-norms.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** файлы, поле состояния, строки норм (`title` — «Позиции обороны (учебное допущение)», «Подавление огнём (учебное допущение)», «Плотность обороны (учебное допущение)»), правку общего плана.
- [ ] **Step 4: Run** тот же тест и `packages/sim/tests/norms.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** — «Оборона: коэффициенты и состояние позиций и подавления».

---

### Task 2: Система позиций

**Files:**
- Create: `packages/kshvi/src/command/defense/positions.ts`, `packages/kshvi/src/command/defense/system.ts`
- Modify: `packages/kshvi/src/command/operation/systems/index.ts:19-36` (`DEFENSE_SYSTEM` сразу после `movementSystem`, до `combatSystem`)
- Modify: `packages/kshvi/src/command/operation/create.ts` (начальные позиции)
- Modify: тест порядка систем в `packages/kshvi/tests/command-operation-advance.test.ts` (список id систем)
- Test: `packages/kshvi/tests/command-defense-positions.test.ts`

**Interfaces:**
- Produces:
  - `isManeuvering(unit: CommandUnit, state: OperationState): boolean` — `unit.route` непуст или активное решение (`state.decisions[unit.activeDecisionId]`) с `actionTypeId` из `['attack', 'commit-second-echelon', 'commit-strategic-reserve', 'regroup', 'withdraw']`.
  - `seedDefense(state: OperationState): OperationState` — каждой части из `DEFENSE.positions.services` с `strength > 0`, не манёврирующей, создаёт позицию `pos-1`, `pos-2`, … (`nextPositionN`) в её `position`, `preparation = initialPreparation`, `occupiedBy = unit.id`, `since = clock.now`; `suppression = {}`. Вызывается в `createOperation` после `seedAgentControl` и до расчёта `potentialStart`.
  - `DEFENSE_SYSTEM: OperationSystem` (`id: 'defense'`), за шаг по порядку id частей:
    1. **Освобождение:** часть, занимающая позицию, освобождает её, если она манёврирует (`isManeuvering`), или `distanceKm(position, center) > radiusKm`, или `strength <= 0`.
    2. **Занятие:** не манёврирующая часть из `services` без позиции занимает ближайшую свободную не потерянную позицию своей стороны в пределах `radiusKm` (её `preparation` сохраняется), иначе создаёт новую с `preparation = 0`.
    3. **Подготовка:** `preparation += dtHours / prepHoursToFull × (engineerBoost, если в engineerRadiusKm есть своя часть ENGINEERS с активным решением fortify-line, иначе 1)`, предел 1.
    4. **Захват:** свободная позиция, в `captureRadiusKm` которой есть часть противника с `strength > 0` и нет своей, — `lost = true` (больше не занимается).
    5. **Спад подавления:** `s × 0.5^(dtMinutes / halfLifeMinutes)`; значения `< 0.01` удаляются.
  - Без `state.defense` система сначала вызывает `seedDefense` (старые операции) — в журнал ничего не пишет.

- [ ] **Step 1: Write the failing tests**
```ts
it('стоящая часть окапывается: за 3 ч подготовка растёт на 0,5', () => { /* fixtureOperation; часть без route; runSystem 'defense' 36 шагов по 5 мин от preparation 0 → 0,5 ± 1e-9 */ });
it('часть, ушедшая в атаку, освобождает позицию; подготовка позиции сохраняется', () => { /* activeDecision attack → occupiedBy null, preparation прежняя */ });
it('свободную позицию с противником рядом — захвачена (lost)', () => {});
it('вернувшаяся часть занимает свою прежнюю позицию с прежней подготовкой', () => {});
it('инженеры с fortify-line удваивают темп подготовки', () => {});
it('операция без defense: первый шаг засевает позиции и не падает', () => {});
it('createOperation: у стоящих наземных частей — позиции с подготовкой 0,5', () => {});
```
- [ ] **Step 2: Run** `npx vitest run packages/kshvi/tests/command-defense-positions.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `positions.ts`, `system.ts`, вставку в порядок систем и `seedDefense` в `createOperation`; поправить список id в тесте порядка систем.
- [ ] **Step 4: Run** тот же файл и `packages/kshvi/tests/command-operation-advance.test.ts` — Expected: новый файл PASS; в `advance` набор падений тот же, что в журнале (7 предсуществующих в run/advance).
- [ ] **Step 5: Commit** — «Оборона: позиции — занятие, подготовка, захват».

---

### Task 3: Подавление огнём

**Files:**
- Create: `packages/kshvi/src/command/defense/suppression.ts`
- Modify: `packages/kshvi/src/command/modern-war/fires.ts:116-171` (`executeArtilleryFireOrder`), `packages/kshvi/src/command/modern-war/air.ts:211-292` (`executeAirSortieOrder`, на попадании), `packages/kshvi/src/command/modern-war/systems.ts:117` (`executeStrikeDroneOrder`, на попадании по части)
- Test: `packages/kshvi/tests/command-defense-suppression.test.ts`

**Interfaces — Produces:**
- `applySuppression(state: OperationState, input: Readonly<{ center: LonLat; radiusKm: number; amount: number; targetSideId: string }>): OperationState` — каждой части `targetSideId` с `strength > 0` в радиусе: `s = min(max, s + amount)`; без `state.defense` — сначала `seedDefense`.
- Вызовы: артиллерия — после урона по целям `applySuppression(next, { center: order.point, radiusKm: DEFENSE.suppression.radiusKm, amount: artilleryPerSalvo × (mlrs ? mlrsFactor : 1), targetSideId: <сторона целей> })`; авиация — на каждом попадании `amount: airHit`, центр — точка цели; ударный БПЛА — на попадании по части `amount: droneHit`.
- `suppressionOf(unit: CommandUnit, state: OperationState): number` — `state.defense?.suppression[unit.id] ?? 0`.

- [ ] **Step 1: Write the failing tests** (фикстура `tests/helpers/modern-war-fixture.ts`: `mwUnit`, `mwOperation`, `mwDecision` с `geometry: { kind: 'AREA', coordinates }`, `runSystem(state, 'strikes')`)
```ts
it('залп артиллерии подавляет части противника в 2 км на 0,25; РСЗО — на 0,375', () => {});
it('серия залпов не поднимает подавление выше 0,9', () => {});
it('свои части в районе удара не подавляются', () => {});
it('спад: через 45 мин подавление вдвое меньше (система defense)', () => {});
it('попадание авиации +0,2, ударного БПЛА +0,1', () => {});
```
- [ ] **Step 2: Run** `npx vitest run packages/kshvi/tests/command-defense-suppression.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `suppression.ts` и три вызова.
- [ ] **Step 4: Run** новый файл и `packages/kshvi/tests/command-modern-war-fires.test.ts packages/kshvi/tests/command-modern-war-air.test.ts packages/kshvi/tests/command-modern-war-drones.test.ts` — Expected: PASS (тесты, сравнивающие состояние целиком, допускается поправить на появившееся `defense` — с перечнем в отчёте).
- [ ] **Step 5: Commit** — «Оборона: подавление огнём артиллерии, авиации и БПЛА».

---

### Task 4: Множители боя: позиция, подавление, плотность

**Files:**
- Create: `packages/kshvi/src/command/defense/multipliers.ts`
- Modify: `packages/kshvi/src/command/operation/systems/combat.ts` (сила части в бою)
- Modify: `packages/kshvi/tests/command-combat.test.ts` (новые тесты; пересчёт ожиданий, сдвинутых начальными позициями)
- Modify: `docs/system.md` (абзац «Бой:» — добавить позиции, подавление, плотность с числами; описание системы «оборона» в перечне систем шага), затем `npm run kb:seed`, `npm run model:index`, `npm run docs:system` (с `CHROMIUM_PATH` — см. отчёт задачи 4 части 01)
- Test: `packages/kshvi/tests/command-defense-combat.test.ts`

**Interfaces — Produces:**
- `defenseMultiplier(unit: CommandUnit, state: OperationState): number` = `(1 − powerLossAtFull · s) × positionFactor`, где `s = suppressionOf(unit, state)`, `positionFactor = 1 + (maxMultiplier − 1) · preparation · (1 − prepLossAtFull · s)` для части, занимающей непотерянную позицию, иначе 1.
- `densitySupport(unit: CommandUnit, state: OperationState, engaged: ReadonlySet<string>): number` — только для части, занимающей позицию: `supportShare × Σ unitPotential(o) × defenseMultiplier(o)` по своим частям `o ≠ unit` в `density.radiusKm`, с `strength > 0`, рода из `positions.services`, не входящим в `engaged` (части, чьё оружие достаёт противника); результат не больше `maxSupportRatio × unitPotential(unit) × defenseMultiplier(unit)`.
- `combat.ts`: множество `engaged` — части, для которых `canStrikeEnemy` (по снимку до шага); сила части `power(u) = unitPotential(u, state) × defenseMultiplier(u, state) + densitySupport(u, state, engaged)`; та же `power` для суммы противников. Потенциалы и множители считаются один раз на шаг (кеш `Map` по id) — так требует замер.

- [ ] **Step 1: Write the failing tests**
```ts
it('часть на полностью подготовленной позиции несёт меньше потерь, чем та же часть в чистом поле', () => {});
it('подавленная на 0,9 обороняющаяся — слабее неподавленной; её позиция почти ничего не даёт', () => {});
it('свой резерв в 6 км, не в бою, уменьшает потери обороняющейся; резерв, сам ведущий бой, — нет', () => {});
it('атакующая часть множителя позиции не получает', () => {});
it('порядок и число бросков combat:<id> не изменились', () => {});
```
- [ ] **Step 2: Run** `npx vitest run packages/kshvi/tests/command-defense-combat.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `multipliers.ts`, правку `combat.ts`.
- [ ] **Step 4: Run** новый файл, `packages/kshvi/tests/command-combat.test.ts`, `command-operation-run.test.ts`, `command-operation-advance.test.ts`, `command-morale-system.test.ts`, `command-flow-longrun.test.ts` — Expected: новые PASS; ожидания, сдвинутые только величиной потерь (начальные позиции у обороняющихся), пересчитываются из прогона с перечнем в теле коммита; набор предсуществующих падений не растёт.
- [ ] **Step 5: Update description** и сгенерированные файлы; `npx vitest run` по тестам базы знаний на seed и выжимку (`packages/knowledge/tests/seed*.test.ts`, `model-index.test.ts`).
- [ ] **Step 6: Commit** — «Бой в проведении: позиции, подавление и плотность обороны».

---

### Task 5: Показатели обороны

**Files:**
- Modify: `packages/kshvi/src/command/indicator-catalog.ts` (две строки в существующих группах), `packages/kshvi/src/command/indicators/base-indicators.ts` (три вычислителя), `packages/kshvi/tests/command-indicators.test.ts` (счётчик 14 → 17)
- Test: `packages/kshvi/tests/command-defense-indicators.test.ts`

**Interfaces — Produces:**
- `engineering.fortifications` (есть в каталоге, «Укреплённые позиции», ед.) — число непотерянных позиций своей стороны с `preparation ≥ 0.5`.
- новый `{ id: 'engineering.positions-lost', group: 'Инженерия', title: 'Потерянные позиции', unit: 'ед.' }` — число `lost` позиций своей стороны.
- новый `{ id: 'fires.suppressed-units', group: 'Огонь', title: 'Подавленные свои части', unit: 'ед.' }` — свои части с подавлением `≥ 0.3`.
Часть 05 считает те же величины для противника по истине.

- [ ] **Step 1: Write the failing test** — три показателя на операции с подготовленной, потерянной позицией и подавленной частью.
- [ ] **Step 2: Run** `npx vitest run packages/kshvi/tests/command-defense-indicators.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement**; счётчик в `command-indicators.test.ts`.
- [ ] **Step 4: Run** новый файл и `command-indicators.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** — «Оборона: показатели позиций и подавления».

---

### Task 6: Проверка части

- [ ] **Step 1:** `npm run typecheck 2>&1 | tail -3` — без ошибок.
- [ ] **Step 2:** Замер суток «Белгорода» (`.tmp-measure.ts` в корне рабочей копии, без командиров и с ними; после — `rm -rf .tmp-measure`). База после части 01: 17,4 с / 32,7 с. Рост больше 10 % — оптимизировать `DEFENSE_SYSTEM` (поиск ближайшей позиции — по сетке или по сторонам) и повторить замер.
