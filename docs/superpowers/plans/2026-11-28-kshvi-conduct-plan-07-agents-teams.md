# Часть 07. Противник-агенты и две команды — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** в режиме «команда против компьютера» вторую сторону ведут агенты, которые видят только проекцию своей стороны, бьют туда, где командующему больнее, обманывают, копят давление между контрольными точками и записывают замысел для разбора; в режиме «команда против команды» две комнаты работают с двумя проекциями одной операции, чужие действия приходят только последствием с опозданием и искажением, а отключение одной комнаты не останавливает другую.

**Architecture:** агент — не система хода, а цикл сервиса: по интервалу и на контрольной точке `CommandAgentRunner` берёт `projectSide(state, agentSide)`, просит Rust-воркер (`crates/agents-kshvi` через `AgentProcess.runOpponentCycle`) оценить **позицию** (наступать, обороняться, отходить, просить подвоз), затем чистый TypeScript-планировщик `planAgentCycle` выбирает **цели** и **средства** по той же проекции, собирает `AssembledDecision` с ролью `AGENT` через `applyDecisionCommand` и пишет замысел фактом `agent.intent`. Обман и опоздание чужих действий — две системы хода (`deception`, `observation-lag`), работающие одинаково для агентов и людей. Для двух команд сервис привязывает участника к стороне, рассылает SSE по сторонам и ведёт присутствие комнат; логика боя об отключении не знает.

**Tech Stack:** TypeScript, Vitest, Rust (`crates/agents-kshvi`, только тест и данные профилей).

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 4.1, 4.2, 9 пп. 15–16, 12, 13, 14.1, 16, 18; этапы 61–70 раздела 21).

**Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md` (раздел «Общие интерфейсы» — имена дословно).

## Решение: дерзость — в TypeScript-адаптере, профиль Rust-оценщика не расширяется

Исходный код проверен: `evaluate_choices` в `crates/agents-kshvi/src/lib.rs` принимает **агрегированную скалярную** проекцию (`AgentProjection`: средняя угроза, средний запас, `routeOpen`, один `movementFactor`) и выбирает **позицию** из пяти типовых вариантов (`continue-order`, `defend`, `advance`, `request-support`, `withdraw`). В нём нет ни координат, ни целей, ни видов средств, а `ModernAgentProfile` уже содержит всё, что нужно для дерзости позиции: `risk`, `lossTolerance`, `initiative`, `minAdvanceConfidence`, `maxAdvanceThreat`, `weights.losses`, `onInsufficientData`. Поэтому:

1. **Дерзость позиции** — три новых файла профиля `packages/kshvi-agents/data/modern-profiles/command-{cautious,bold,reckless}.json` (данные, `src` крейта не меняется). Выбор профиля по `scenario.sides[].agentBoldness`.
2. **Дерзость целей** (стыки, тыл, подвоз, пункты управления, скопления), обман, средства, давление — чистый TypeScript в `packages/kshvi/src/command/agents/`. Перенос в Rust потребовал бы передать в воркер координаты, контакты и таблицу средств и дублировать их разбор на втором языке: расширение JSON-контракта воркера без выигрыша — воркер не знает карты. Чистый TS проще тестировать на воспроизводимость (`seed + tick`) и не тянет `cargo run` в каждый тест.
3. Контракт воркера (`{ id, request: { profile, seed, projection } }` → `{ id, ok, evaluation }`) **не меняется**; `crates/agents-kshvi/src` не правится, поэтому `npm run model:index` от крейта не зависит (выжимка читает `crates/agents-core/src` и `norms.json`; строки `norms.json` этой части — отдельный шаг в задаче 10). В крейт добавляется только интеграционный тест профилей.

## Входы от частей 02–06, которых нет в общем договоре

Части 01–06 считаются смерженными. Перед задачей 1 исполнитель находит имена одной командой и, если имя другое, меняет только указанное место:

- `createOperation`, `OPERATION_SYSTEMS`, система `knowledge`, `projectSide`: `rg -n "export function (createOperation|projectSide)|id: 'knowledge'" packages/kshvi/src/command`;
- типовые действия: `rg -n "ACTION_TYPES" packages/kshvi/src/command/decisions` — печатается список `id`, `area`, `resource`, `target` для таблицы слотов задачи 4;
- правила ролей в `applyDecisionCommand` (`assemble`, `accept`, `setBounds` для роли `AGENT`): `rg -n "'AGENT'" packages/kshvi/src/command/decisions`;
- плотность неба в точке — `skyDensityAt(sky, position)` (часть 06, `morale/morale-inputs.ts`); расстояние — `distanceKm(a, b)` оттуда же;
- фильтр донесений проекции по `receivedAt`: `rg -n "receivedAt" packages/kshvi/src/command/operation/projection.ts`;
- сервис: `CommandSessionService`, `CommandClock`, маршруты и SSE: `rg -n "class (CommandSessionService|CommandClock)|text/event-stream" services/kshvi/src/command`; ввод состояния — только через его очередь записи (ту же, что у шага часов).

## Global Constraints

- Агент читает **только** `SideProjection` своей стороны: функции планировщика принимают `SideProjection`, не `OperationState`; единственная точка, где виден `OperationState`, — `planAgentCycle` в первой строке вызывает `projectSide(state, sideId)` (спецификация, разделы 12, 16).
- Замысел агента (`agent.intent`) и память агента (`OperationState.agents`) никогда не попадают в проекцию любой стороны, SSE и ответы маршрутов; открываются только `revealIntents(state)` при `status === 'COMPLETED'` (разделы 3.2, 12, 14.1).
- Никакой языковой модели: решения агентов — правила и Rust-оценщик; разбор не вызывает ни модель, ни воркер (раздел 18).
- Детерминизм: все выборы агента — функция `(state.rng.seed, sideId, cycleIndex, проекция)`; случайные числа — `createRng`/чистый хеш `unitHash`, не `Math.random` и не часы (раздел 16).
- Каждый коэффициент части — учебное допущение `AGENT-COMMAND-V1` и строка `packages/sim/data/rules/norms.json` (массив `modernEnvironment`, `kind: "assumption"`, префикс `kshvi-agents-`); числа в коде и в строке сверяет тест.
- Режим `TEAM_VS_TEAM`: агенты вторую сторону не подменяют (`agentSides(state)` пуст).
- Уровни дерзости: `CAUTIOUS` «Осторожный», `BOLD` «Дерзкий», `RECKLESS` «Безрассудный» (часть 01).
- Русские причины и подписи; в донесениях и интерфейсе нет английских состояний.
- Проверки во время работы — `npx vitest run <файл>`; перед коммитом каждой задачи — `npm run typecheck 2>&1 | tail -3`. Коммиты на русском.

## Review Focus

- Агент никогда не читает истину: изменение того, что агент не видел (чужие части вне контактов, чужие решения, память другой стороны, будущие события), не меняет ни одного его решения; изменение видимого — меняет — задача 3 (метаморфический тест) и задача 6.
- `agent.intent` и память агентов не попадают ни в одну проекцию, SSE-кадр и маршрут до `COMPLETED` — задачи 1, 6, 9.
- Тот же `seed` и та же история воспроизводят те же решения агентов бит в бит, другой `seed` — другие; повтор после перезапуска цикла не удваивает решения — задачи 6 и 7.
- Отключённая комната не замораживает другую: часы идут, SSE другой стороны живёт, решения отключившейся продолжают исполняться, а недособранные и непринятые не исполняются сами — задача 9.
- Ложный контакт в проекции игрока неотличим от настоящего (нет `isFalse`, тот же вид полей), но в истине `isFalse: true`, и он гаснет по сроку — задача 5.
- Участник с `sideId` красных не получает проекцию, SSE и права решений синих; участник без стороны не подсматривает за режимом двух команд — задача 9.

---

### Task 1: Стороны под управлением агентов, память агента, класс контакта

**Files:**
- Modify: `packages/kshvi/src/command/operation/types.ts` — `Contact.observedClass`, `OperationState.sideControl`, `OperationState.agents`, член `'room'` в `OperationFact['type']`
- Modify: файл `createOperation` — вход `playerSideId?: string`, заполнение `sideControl`, `agents`, разрешающие границы агента
- Modify: система `knowledge` — заполнение `observedClass`
- Create: `packages/kshvi/src/command/agents/types.ts`
- Create: `packages/kshvi/src/command/agents/control.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт `./agents/*`)
- Test: `packages/kshvi/tests/command-agents-control.test.ts`
- Create: `packages/kshvi/tests/helpers/command-agents-fixture.ts`

**Interfaces:**
- Consumes: `OperationState`, `createOperation`, `projectSide`, `applyDecisionCommand`, `AreaBounds`, `STAFF_AREAS`, `AgentBoldness` (части 01–04); `testUnit`, `AT` (`tests/helpers/command-morale-fixture.ts`, часть 06)
- Produces (`types.ts`):

```ts
export type ContactClass = 'COMMAND_POST' | 'SUPPLY' | 'COMBAT' | 'UNKNOWN';   // Contact.observedClass: ContactClass (обязательное; у старых состояний 'UNKNOWN')
export type SideController = 'HUMAN' | 'AGENT';
export type AgentSideMemory = Readonly<{
  sideId: string; boldness: AgentBoldness; cycleIndex: number; nextCycleAt: string; lastCheckpointIndex: number;
  pressure: number;                      // 0..1
  lastOwnLosses: number;                 // killed + wounded своей стороны на прошлом цикле
  focusTargetId: string | null; activeDecisionIds: readonly string[]; decoyDecisionIds: readonly string[];
}>;
// OperationState.sideControl: Readonly<Record<string, SideController>>; OperationState.agents: Readonly<Record<string, AgentSideMemory>>
```

- Produces (`control.ts`):
  - `function agentSides(state: OperationState): readonly string[]` — стороны с `sideControl[side] === 'AGENT'`, по возрастанию id;
  - `function resolvePlayerSide(scenario: CommandScenario, participantSideId: string | null): string` — `participantSideId`, если она играбельна; иначе первая играбельная; иначе бросает `Error('Нет играбельной стороны')`;
  - `function permissiveBounds(sideId: string, area: StaffAreaId): AreaBounds` — `{ maxUnitShare: 1, maxResourceShare: 1, allowedActionTypeIds: ACTION_TYPES.map(a => a.id), maxHorizonMinutes: 1440 }`;
  - `createOperation` принимает `playerSideId?: string`: `TEAM_VS_TEAM` — все стороны `HUMAN`; `TEAM_VS_COMPUTER` — `playerSideId ?? resolvePlayerSide(...)` `HUMAN`, остальные `AGENT`; для каждой `AGENT`-стороны заводит `agents[side]` (`boldness` из `scenario.sides`, `cycleIndex: 0`, `nextCycleAt: clock.startAt`, `lastCheckpointIndex: 0`, `pressure: 0`) и применяет `setBounds` с `permissiveBounds` по всем `STAFF_AREAS` (роль `AGENT`; если часть 04 запрещает `AGENT` эту команду — расширить её проверку ролей и добавить тест в этом же файле).
- Фикстура `command-agents-fixture.ts`: `agentOperation(over?: { mode?: CommandMode; seed?: string; units?: readonly CommandUnit[]; playerSideId?: string }): OperationState` — эталонный сценарий (`referenceCommandScenario(AT)`), по умолчанию `TEAM_VS_COMPUTER`, игрок `blue`, агенты `red`; `withContacts(state, observerSideId, contacts: readonly Contact[]): OperationState`.

`knowledge` ставит `observedClass`: единица с `service: 'LOGISTICS'` → `'SUPPLY'`; `service: 'SIGNALS'` или эшелон `ARMY`/`CORPS` → `'COMMAND_POST'`; контакт с `source: 'RECON'` и `confidence < 0.5` → `'UNKNOWN'`; иначе `'COMBAT'`.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-agents-control.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { agentSides, permissiveBounds, projectSide, projectTruth } from '../src/command';
import { agentOperation } from './helpers/command-agents-fixture';

describe('стороны под управлением агентов', () => {
  it('против компьютера: игрок blue — человек, red — агент с памятью и границами', () => {
    const state = agentOperation();
    expect(state.sideControl).toEqual({ blue: 'HUMAN', red: 'AGENT' });
    expect(agentSides(state)).toEqual(['red']);
    expect(state.agents.red).toMatchObject({ boldness: 'BOLD', cycleIndex: 0, pressure: 0, nextCycleAt: state.clock.startAt });
    expect(state.areaBounds.red).toHaveLength(8);
    expect(state.areaBounds.red![0]).toEqual(permissiveBounds('red', state.areaBounds.red![0]!.area));
  });
  it('две команды: все стороны — люди, агентов нет, памяти агентов нет', () => {
    const state = agentOperation({ mode: 'TEAM_VS_TEAM' });
    expect(Object.values(state.sideControl)).toEqual(['HUMAN', 'HUMAN']);
    expect(agentSides(state)).toEqual([]);
    expect(state.agents).toEqual({});
  });
  it('проекция любой стороны не содержит памяти агентов, их замысла и класса истины', () => {
    const state = agentOperation();
    for (const side of ['red', 'blue']) {
      const json = JSON.stringify(projectSide(state, side));
      expect(json).not.toMatch(/"agents"|agent\.intent|sideControl|isFalse|pressure/);
    }
    expect(projectTruth(state).agents.red).toBeDefined();
  });
});
```

В тест знаний (рядом с тестами системы `knowledge` части 02) добавить: единица `LOGISTICS` на виду у противника даёт контакт `observedClass: 'SUPPLY'`, `SIGNALS` — `'COMMAND_POST'`, пехота — `'COMBAT'`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-agents-control.test.ts`
Expected: FAIL — `agentSides` не экспортирован.

- [ ] **Step 3: Implement** `types.ts`, `control.ts`, поля состояния, `createOperation(playerSideId)`, `observedClass` в `knowledge`, фикстуру. Старые сохранённые операции без `sideControl`/`agents`: чтение через `state.sideControl ?? {}` в `agentSides`, система хода ничего не требует.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-agents-control.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS. Тесты, сравнивающие состояние целиком, дополняются новыми полями.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-agents-control.test.ts packages/kshvi/tests/helpers/command-agents-fixture.ts
git commit -m "КШВИ: стороны под управлением агентов, память агента и класс контакта в операции"
```

---

### Task 2: Профили дерзости, коэффициенты агентов, вход Rust-оценщика

**Files:**
- Create: `packages/kshvi-agents/data/modern-profiles/command-cautious.json`, `command-bold.json`, `command-reckless.json`
- Create: `packages/kshvi/src/command/agents/coefficients.ts`
- Create: `packages/kshvi/src/command/agents/clusters.ts`
- Create: `services/kshvi/src/command/agents/engine-adapter.ts`
- Create: `crates/agents-kshvi/tests/command_boldness.rs`
- Modify: `packages/sim/data/rules/norms.json` — строки `kshvi-agents-*`
- Test: `packages/kshvi/tests/command-agents-coefficients.test.ts`, `services/kshvi/tests/command-agents-engine-adapter.test.ts`

**Interfaces:**
- Consumes: `AgentBoldness`, `SideProjection`, `LonLat` (части 01–02); `ModernAgentProfile`, `assertModernAgentProfile`, `AgentProjection` (`packages/kshvi-agents/src/ports/modern-choice.ts`); `skyDensityAt`, `distanceKm` (часть 06)
- Produces (`clusters.ts`): `function clusterContacts(contacts: SideProjection['contacts'], radiusKm: number): readonly (readonly SideProjection['contacts'][number][])[]` — жадно, контакты в порядке `id`, кластер растёт по соседям в радиусе (используют адаптер ниже и задача 3).
- Produces (`coefficients.ts`):

```ts
export const COMMAND_AGENTS = {   // as const, заморожено; учебное допущение AGENT-COMMAND-V1
  assumptionId: 'AGENT-COMMAND-V1',
  cycle: { baseMinutes: 30, jitter: 0.3 },                          // оперативные минуты; следующий цикл = base × (1 ± jitter) по unitHash
  pressure: { gainPerHour: { CAUTIOUS: 0.25, BOLD: 0.4, RECKLESS: 0.7 }, lossRelief: 1.5,
              blowThreshold: { CAUTIOUS: 0.8, BOLD: 0.6, RECKLESS: 0.35 }, afterBlowCarry: 0.4 },
  budget: { base: { CAUTIOUS: 3, BOLD: 5, RECKLESS: 8 }, cost: { PROBE: 1, STRIKE: 2, MAIN_BLOW: 4 },
            maxConcurrent: { CAUTIOUS: 1, BOLD: 2, RECKLESS: 3 } },
  targets: { clusterRadiusKm: 15, minClusterSize: 3, junctionGapKm: { min: 15, max: 60 }, junctionClearKm: 10,
             rearFactor: 1.5, riskRadiusKm: 25, depthKm: 100, staleMinutes: 240 },
  choice: {
    value: {   // ценность вида цели
      CAUTIOUS: { FRONT: 1.0, CONCENTRATION: 0.7, JUNCTION: 0.6, SUPPLY: 0.5, COMMAND_POST: 0.5, REAR: 0.3 },
      BOLD:     { FRONT: 0.6, CONCENTRATION: 1.0, JUNCTION: 1.2, SUPPLY: 1.1, COMMAND_POST: 1.2, REAR: 1.0 },
      RECKLESS: { FRONT: 0.3, CONCENTRATION: 1.0, JUNCTION: 1.3, SUPPLY: 1.2, COMMAND_POST: 1.4, REAR: 1.4 } },
    riskWeight: { CAUTIOUS: 1.5, BOLD: 0.8, RECKLESS: 0.3 }, noise: { CAUTIOUS: 0.05, BOLD: 0.15, RECKLESS: 0.3 },
    skyBonus: 1.15, skyRisk: { LOW: 0, HIGH: 0.2, SATURATED: 0.4 }, resourceShare: { CAUTIOUS: 0.05, BOLD: 0.1, RECKLESS: 0.2 } },
  deception: { share: { CAUTIOUS: 0.1, BOLD: 0.25, RECKLESS: 0.4 }, decoysPerDecision: 3, lifetimeMinutes: 90,
               confidence: { min: 0.5, max: 0.85 }, radiusKm: 12, feintOffsetKm: 40 },
  observationLag: { lagMinutes: { SATURATED: 10, HIGH: 25, LOW: 90 }, ewMultiplier: 2,
                    errorKm: { SATURATED: 2, HIGH: 6, LOW: 15 }, confidence: { SATURATED: 0.8, HIGH: 0.6, LOW: 0.4 } },
  engine: { fuelReferenceKm: 300, strengthCap: 2 },
} as const;
export const AGENT_NORM_ROWS: Readonly<Record<string, Exclude<keyof typeof COMMAND_AGENTS, 'assumptionId'>>>;
// kshvi-agents-cycle, -pressure, -budget, -targets, -choice, -deception, -observation-lag, -engine → одноимённые секции
export function unitHash(...parts: readonly (string | number)[]): number;   // чистый FNV-1a 32 бита → [0, 1); без Math.random и времени
export function agentCycleSeed(seed: string, sideId: string, cycleIndex: number): bigint;   // FNV-1a 64 бита по `${seed}|${sideId}|${cycleIndex}`, u64
```

Профили (источник: `{ era: 'modern', kind: 'ASSUMPTION', reference: 'Учебное допущение AGENT-COMMAND-V1: …', version: '1' }`, `version: 'modern-command-opponent-1'`; остальные поля — как в `balanced.json`; все значения ≤ 2,0 — иначе `ModernAgentProfile::validate` отклонит):

| Поле | cautious | bold | reckless |
|---|---|---|---|
| `risk` / `lossTolerance` / `initiative` / `ambition` | 0.25 / 0.20 / 0.35 / 0.30 | 0.75 / 0.55 / 0.75 / 0.65 | 0.95 / 0.80 / 0.95 / 0.85 |
| `weights.losses` / `weights.uncertainty` | 1.6 / 1.2 | 1.0 / 0.9 | 0.6 / 0.5 |
| `minAdvanceConfidence` / `maxAdvanceStress` / `maxAdvanceThreat` | 0.80 / 0.60 / 0.50 | 0.50 / 0.85 / 1.50 | 0.30 / 0.95 / 2.00 |
| `minSupplyFraction` / `minMovementFactor` | 0.50 / 0.60 | 0.30 / 0.35 | 0.15 / 0.20 |
| `onInsufficientData` | `HOLD` | `CONTINUE_ORDER` | `CONTINUE_ORDER` |

Адаптер (`engine-adapter.ts`):
  - `function commandAgentProfile(boldness: AgentBoldness): ModernAgentProfile` — читает JSON, `assertModernAgentProfile`;
  - `function buildEngineProjection(view: SideProjection, cycle: Readonly<{ agentId: string; cycleIndex: number; revision: number }>): AgentProjection` — правила полей: `instanceId = view.sessionId`; `tick = cycleIndex`; `ownOrders` — активные решения своей стороны (`id`, `kind` = `'ADVANCE'` для решений с типом `attack`, иначе `'DEFEND'`, `issuedTick = 0`); `observations` — по кластеру контактов (`clusterContacts`, выше): `strength = min(strengthCap, размер кластера / max(1, число своих частей в радиусе кластера))`, `confidence` — среднее, `source` — источник самого свежего контакта; `ownForces` — по своим частям: `mps.confidence = morale / 100`, `mps.stress = 1 − morale / 100`, при `morale === null` оба `null` (неизвестное остаётся неизвестным → безопасное поведение профиля), `operationalEquipment/totalEquipment` — сумма `ready` / `ready + damaged + destroyed`, `hqId = parentId ?? id`; `resources.supplyFraction` — среднее `min(1, fuelKm / fuelReferenceKm)`, `null` если у всех `fuelKm === null`; `terrain.routeOpen` — `false`, если в `view.events` есть событие вида `DAM_BREACH`, `NPP_ACCIDENT` или `GRID_COLLAPSE`, иначе `true`; `weather.movementFactor` — множитель проходимости из `view.terrain` (часть 05, поле проходимости; `rg -n "passab|trafficab|movementFactor" packages/kshvi/src/command`), `1` если поля нет.

- [ ] **Step 1: Write the failing tests**

`command-agents-coefficients.test.ts`: каждая секция `COMMAND_AGENTS` совпадает с `parameters` строки `kshvi-agents-*` из `norms.json` (по образцу `kshvi-morale-*`, `kind === 'assumption'`, заголовок содержит «учебное допущение»); `unitHash('a', 1) === unitHash('a', 1)`, значения в `[0, 1)`, `unitHash('a', 1) !== unitHash('a', 2)`; `agentCycleSeed('s', 'red', 3) === agentCycleSeed('s', 'red', 3)` и `!== agentCycleSeed('s', 'red', 4)`, результат `< 2n ** 64n`.

`command-agents-engine-adapter.test.ts`:

```ts
it('три профиля дерзости проходят проверку и упорядочены по риску', () => {
  const [c, b, r] = (['CAUTIOUS', 'BOLD', 'RECKLESS'] as const).map(commandAgentProfile);
  expect(c!.risk).toBeLessThan(b!.risk); expect(b!.risk).toBeLessThan(r!.risk);
  expect(c!.maxAdvanceThreat).toBeLessThan(r!.maxAdvanceThreat);
  expect(c!.onInsufficientData).toBe('HOLD');
});
it('неизвестное МПС и запас остаются null во входе оценщика', () => {
  const view = projectSide(agentOperation({ units: [testUnit({ id: 'r1', sideId: 'red', morale: null, stocks: { fuelKm: null, ammoSalvos: 5 } })] }), 'red');
  const input = buildEngineProjection(view, { agentId: 'agent-red', cycleIndex: 1, revision: 0 });
  expect(input.ownForces[0]!.mps).toEqual({ confidence: null, stress: null });
  expect(input.resources.supplyFraction).toBeNull();
});
it('вход не содержит ничего вне проекции: нет чужих идентификаторов и истины', () => {
  const state = agentOperation();   // у blue есть части, которых red не видит
  const json = JSON.stringify(buildEngineProjection(projectSide(state, 'red'), { agentId: 'agent-red', cycleIndex: 1, revision: 0 }));
  for (const unit of Object.values(state.units).filter(u => u.sideId === 'blue')) expect(json).not.toContain(unit.id);
});
```

`crates/agents-kshvi/tests/command_boldness.rs`:

```rust
#[test]
fn boldness_profiles_validate_and_change_which_options_exist() {
    // читает три command-*.json через include_str!, validate() всех трёх — Ok;
    // modern_fixture() с observations[0].strength = Some(1.2), mps.confidence = Some(0.6), stress = Some(0.3):
    // у reckless и bold в evaluate_choices(..).options есть "advance", у cautious — нет (угроза 1.2 > maxAdvanceThreat 0.5)
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-agents-coefficients.test.ts services/kshvi/tests/command-agents-engine-adapter.test.ts` и `cargo test --manifest-path crates/agents-kshvi/Cargo.toml command_boldness`
Expected: FAIL — файлов профилей и модулей нет.

- [ ] **Step 3: Implement** профили, `coefficients.ts`, строки `norms.json` (форма — как у `kshvi-morale-*` из части 06: `module: packages/kshvi/src/command/agents/coefficients.ts`, `source: "Учебное допущение AGENT-COMMAND-V1"`, `limitations: "Только системные участники проведения КШВИ; эмпирическая калибровка не выполнена"`), `engine-adapter.ts`, тест крейта.

- [ ] **Step 4: Run tests to verify they pass**

Run: те же команды + `npx vitest run services/kshvi/tests/opponent-worker.test.ts`
Expected: PASS; существующие тесты крейта и воркера — PASS без правок.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi-agents/data packages/kshvi/src/command/agents packages/kshvi/tests services/kshvi/src/command/agents services/kshvi/tests crates/agents-kshvi/tests packages/sim/data/rules/norms.json
git commit -m "КШВИ: профили дерзости агентов, коэффициенты как учебные допущения и вход Rust-оценщика"
```

---

### Task 3: Цели из проекции и дерзкий выбор

**Files:**
- Create: `packages/kshvi/src/command/agents/targets.ts`
- Create: `packages/kshvi/src/command/agents/target-choice.ts`
- Test: `packages/kshvi/tests/command-agents-targets.test.ts`

**Interfaces:**
- Consumes: `SideProjection`, `Contact`, `LonLat` (часть 02); `COMMAND_AGENTS`, `unitHash`, `clusterContacts` (задача 2); `skyDensityAt`, `distanceKm` (часть 06)
- Produces (`types.ts` дополняется):

```ts
export type AgentTargetKind = 'JUNCTION' | 'REAR' | 'SUPPLY' | 'COMMAND_POST' | 'CONCENTRATION' | 'FRONT';
export type AgentTarget = Readonly<{ id: string; kind: AgentTargetKind; position: LonLat; contactIds: readonly string[];
  confidence: number; ageMinutes: number; viaSky: boolean; nearestOwnKm: number }>;
export type ScoredTarget = Readonly<{ target: AgentTarget; score: number; risk: number; reasons: readonly string[] }>;
```

- `targets.ts`: `function classifyTargets(view: SideProjection): readonly AgentTarget[]` — каждый контакт относится к одному виду по приоритету: `COMMAND_POST` (`observedClass`), `SUPPLY`, `CONCENTRATION` (кластер ≥ `minClusterSize` с хотя бы одним контактом источника `SATELLITE` или `DRONE`; `viaSky = true`; позиция — центр), `JUNCTION` (два боевых кластера на расстоянии `junctionGapKm.min…max`, между которыми в `junctionClearKm` от середины нет контактов; позиция — середина), `REAR` (расстояние до ближайшей своей части ≥ `rearFactor × медиана расстояний`), остальное — `FRONT`; `id = `${kind}:${unitHash(позиция).toString(36)}`` стабилен между циклами; `ageMinutes = clock.now − observedAt` самого свежего контакта; результат упорядочен по `id`.
- `target-choice.ts`: `function chooseTargets(view: SideProjection, input: Readonly<{ boldness: AgentBoldness; cycleIndex: number; seed: string; noiseOverride?: number }>): readonly ScoredTarget[]` — по убыванию `score`; `risk = min(2, контактов в riskRadiusKm / 3) + skyRisk[плотность неба в точке] + min(1, nearestOwnKm / depthKm) + min(1, ageMinutes / staleMinutes) × 0.3`; `score = value[boldness][kind] × (0.5 + 0.5 × confidence) × (viaSky ? skyBonus : 1) − riskWeight × risk + (unitHash(seed, id, cycleIndex) − 0.5) × 2 × noise`; `reasons` — русские фразы: «Скопление замечено с неба и спутника: …», «Стык боевых порядков без прикрытия в … км», «Пункт управления выявлен радиоразведкой», «Склад/подвоз в тылу на … км от своих», «Глубокий тыл: слабое прикрытие, дальность … км».

- [ ] **Step 1: Write the failing tests** — фикстура: красные части в `[30, 50]`; синие контакты (confidence 1, `observedAt = now`, небо `LOW`): три контакта `FRONT` у `[30.3, 50]` (≈ 21 км, один кластер) и один одиночный контакт `[31.5, 50]` (≈ 107 км, класс `COMBAT`) как `REAR`.

```ts
it('классификация: спутниковое скопление, пункт управления, склад, стык, тыл', () => { /* по одному кейсу на вид, ожидаемые kind и viaSky */ });
it('риск и дерзость меняют выбор: осторожный — фронт, дерзкий и безрассудный — тыл (без шума)', () => {
  const pick = (boldness) => chooseTargets(view, { boldness, cycleIndex: 1, seed: 's', noiseOverride: 0 })[0]!.target.kind;
  expect(pick('CAUTIOUS')).toBe('FRONT');
  expect(pick('BOLD')).toBe('REAR');
  expect(pick('RECKLESS')).toBe('REAR');
});
it('Review Focus: изменение невидимого не меняет выбор, видимого — меняет', () => {
  const state = agentOperation({ /* то же */ });
  const baseline = chooseTargets(projectSide(state, 'red'), input);
  const hidden = { ...state, units: { ...state.units, 'blue-hidden': testUnit({ id: 'blue-hidden', sideId: 'blue', position: [30.05, 50.02] }) } };   // нет в knowledge.red
  expect(chooseTargets(projectSide(hidden, 'red'), input)).toEqual(baseline);
  expect(chooseTargets(projectSide(withContacts(state, 'red', [...extra]), 'red'), input)).not.toEqual(baseline);
});
it('без неба и спутника скопление не классифицируется как скопление', () => { /* три контакта RECON → FRONT */ });
it('одинаковый вход и зерно — одинаковый порядок; другой cycleIndex при шуме RECKLESS меняет оценки', () => {});
it('модули планировщика не импортируют истину', () => {
  for (const file of agentSourceFiles()) expect(readFileSync(file, 'utf8')).not.toMatch(/projectTruth|OperationState/);   // кроме agent-cycle.ts и control.ts
});
```

Арифметика ожидаемого выбора (для сверки исполнителем): `FRONT` — риск `1,0 + 0 + 0,21 ≈ 1,2`, `REAR` — риск `0,33 + 1,0 = 1,33`; осторожный: фронт `1,0 − 1,8 = −0,8`, тыл `0,3 − 2,0 = −1,7`; дерзкий: фронт `−0,36`, тыл `−0,06`; безрассудный: фронт `−0,06`, тыл `1,0`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-agents-targets.test.ts`
Expected: FAIL — `classifyTargets` не определена.

- [ ] **Step 3: Implement** `targets.ts` и `target-choice.ts` по Interfaces; чистые функции без ввода-вывода.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-agents-targets.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/agents packages/kshvi/tests/command-agents-targets.test.ts
git commit -m "КШВИ: цели агента из своей проекции и дерзкий выбор по уровню дерзости"
```

---

### Task 4: Средства современной войны и сборка решения агента

**Files:**
- Create: `packages/kshvi/src/command/agents/agent-tools.ts`
- Modify: `packages/kshvi/src/command/decisions/` — файл `ACTION_TYPES`: недостающие типы по слотам (см. ниже)
- Test: `packages/kshvi/tests/command-agents-tools.test.ts`

**Interfaces:**
- Consumes: `ACTION_TYPES`, `ActionType`, `DecisionCommand`, `SideProjection`, `CommandUnit` (части 02, 04); `ScoredTarget`, `AgentTargetKind` (задача 3)
- Produces:

```ts
export type AgentToolSlot = 'RECON_SKY' | 'STRIKE_NODE' | 'ARTILLERY_FIRE' | 'DRONE_STRIKE' | 'EW_SUPPRESS' | 'LAY_MINES' | 'SABOTAGE' | 'ATTACK' | 'DEMONSTRATE';
export type AgentToolCost = 'PROBE' | 'STRIKE' | 'MAIN_BLOW';
export const AGENT_TOOLS: Readonly<Record<AgentToolSlot, Readonly<{ service: CommandUnit['service']; cost: AgentToolCost; defaultActionTypeId: string }>>>;
// RECON_SKY: DRONES, PROBE, 'recon-by-drones'; STRIKE_NODE: MISSILE, MAIN_BLOW, 'strike-node'; ARTILLERY_FIRE: ARTILLERY, STRIKE, 'artillery-fire';
// DRONE_STRIKE: DRONES, STRIKE, 'drone-strike'; EW_SUPPRESS: EW, PROBE, 'suppress-ew'; LAY_MINES: ENGINEERS, STRIKE, 'lay-mines';
// SABOTAGE: SPECIAL, STRIKE, 'sabotage-rear'; ATTACK: GROUND, MAIN_BLOW, 'attack'; DEMONSTRATE: GROUND|EW|DRONES (EW), PROBE, 'demonstrate-false-position'
export const TOOLS_BY_TARGET: Readonly<Record<AgentTargetKind, readonly AgentToolSlot[]>>;
// JUNCTION: STRIKE_NODE, LAY_MINES, ATTACK; SUPPLY: SABOTAGE, DRONE_STRIKE, STRIKE_NODE; COMMAND_POST: STRIKE_NODE, EW_SUPPRESS, SABOTAGE;
// CONCENTRATION: STRIKE_NODE, ARTILLERY_FIRE, DRONE_STRIKE; REAR: SABOTAGE, DRONE_STRIKE, ATTACK; FRONT: ATTACK, ARTILLERY_FIRE
export const DEMONSTRATION_ACTION_TYPE_ID = 'demonstrate-false-position';
export function resolveActionType(slot: AgentToolSlot): ActionType;   // тип из ACTION_TYPES; бросает Error с русским текстом, если слот не разрешается
export function pickTool(view: SideProjection, target: ScoredTarget, busyUnitIds: ReadonlySet<string>): Readonly<{ slot: AgentToolSlot; unitIds: readonly string[]; actionType: ActionType }> | null;
export function assembleAgentCommand(view: SideProjection, input: Readonly<{ id: string; slot: AgentToolSlot; unitIds: readonly string[]; target: ScoredTarget; boldness: AgentBoldness; mainBlow: boolean }>): Extract<DecisionCommand, { type: 'assemble' }> | null;
```

- `pickTool` — первый слот из `TOOLS_BY_TARGET[kind]`, для которого есть своя часть нужного `service`, не из `busyUnitIds`, `activeDecisionId === null`, `comms !== 'LOST'`, с запасом (`stocks.ammoSalvos !== 0` для огневых слотов); до двух ближайших к цели частей. Нет такого — следующий слот; ни одного — `null` (причина «нет средств» попадает в замысел).
- `assembleAgentCommand` — `sectionId`: первая `OPEN` секция `view.sections` с `area === actionType.area` (нет — `null`, решение не собирается); `geometry`: `POINT` по позиции цели, для `DEMONSTRATE` — `AREA` квадрат со стороной `2 × radiusKm` вокруг позиции; `startAt = view.clock.now`; `resourceAmount = actionType.resource ? round(resourceShare[boldness] × Σ ammoSalvos выбранных частей × (mainBlow ? 2 : 1)) : null`; `assembledBy = { userId: 'agent:' + sideId, role: 'AGENT', area: actionType.area }`; `id` — из входа.
- Недостающие типы: если после `rg` в `ACTION_TYPES` нет типа с `id` из `defaultActionTypeId` и нет другого с тем же `area` и `resource`/`target`, что у слота, — добавить с этим `id` (`area`: `RECON_SKY` — `INTELLIGENCE`, `STRIKE_NODE`/`ARTILLERY_FIRE` — `FIRES`, `DRONE_STRIKE`/`EW_SUPPRESS` — `DRONES_AND_EW`, `LAY_MINES` — `ENGINEERING_AND_PROTECTION`, `SABOTAGE`/`ATTACK`/`DEMONSTRATE` — `DIRECTIONS`; `irreversible: true` для ударов, мин, диверсий). Если тип уже есть — использовать его, дубль не заводить; таблица `AGENT_TOOLS.defaultActionTypeId` исправляется на найденный `id`.

- [ ] **Step 1: Write the failing tests**

```ts
it('каждый слот разрешается ровно в один тип действия из ACTION_TYPES', () => {
  for (const slot of Object.keys(AGENT_TOOLS) as AgentToolSlot[]) expect(ACTION_TYPES.filter(a => a.id === resolveActionType(slot).id)).toHaveLength(1);
});
it('каждый вид цели покрыт слотами; РЭБ, удар, мины и диверсия достижимы из таблицы целей', () => {
  for (const kind of Object.keys(TOOLS_BY_TARGET)) expect(TOOLS_BY_TARGET[kind as AgentTargetKind].length).toBeGreaterThan(0);
  const all = new Set(Object.values(TOOLS_BY_TARGET).flat());
  for (const slot of ['EW_SUPPRESS', 'STRIKE_NODE', 'LAY_MINES', 'SABOTAGE'] as const) expect(all.has(slot)).toBe(true);   // RECON_SKY и DEMONSTRATE планировщик добавляет сам (задача 6)
});
it('пункт управления бьёт ракетчик, без ракетчиков — РЭБ, без РЭБ — спецназ', () => { /* три фикстуры своих частей */ });
it('занятые и без связи части не выбираются; нет средств — null', () => {});
it('собранная команда проходит applyDecisionCommand с ролью AGENT: статус не DRAFT, прогноз есть', () => {
  const state = agentOperation({ units: [/* ракетчик red */] });
  const command = assembleAgentCommand(/* … */)!;
  const next = applyDecisionCommand(state, command, { userId: 'agent:red', role: 'AGENT', sideId: 'red', area: command.draft.assembledBy.area });
  expect(next.decisions[command.draft.id!]).toMatchObject({ sideId: 'red', assembledBy: { role: 'AGENT' }, forecast: expect.anything() });
  expect(next.journal.some(f => f.type === 'decision.assembled' && f.sideId === 'red')).toBe(true);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-agents-tools.test.ts`
Expected: FAIL — `AGENT_TOOLS` не определена.

- [ ] **Step 3: Implement** `agent-tools.ts` и недостающие типы действий.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-agents-tools.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS (тесты каталога действий части 04 — тоже, с учётом новых типов).

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-agents-tools.test.ts
git commit -m "КШВИ: средства агента — небо, РЭБ, удары, мины, диверсии — и сборка его решения"
```

---

### Task 5: Обман — ложные позиции и демонстрации

**Files:**
- Create: `packages/kshvi/src/command/agents/deception.ts`
- Modify: файл `OPERATION_SYSTEMS` — вставить `DECEPTION_SYSTEM` сразу после `knowledge`
- Test: `packages/kshvi/tests/command-agents-deception.test.ts`

**Interfaces:**
- Consumes: `OperationSystem`, `Contact`, `AssembledDecision`, `OperationState` (часть 02/04); `COMMAND_AGENTS.deception`, `unitHash`, `DEMONSTRATION_ACTION_TYPE_ID` (задачи 2, 4)
- Produces:
  - `const DECEPTION_SYSTEM: OperationSystem` (`id: 'deception'`) — чистая функция `(decisions, clock.now)`, идемпотентна: на каждом шаге для каждого решения с `actionTypeId === DEMONSTRATION_ACTION_TYPE_ID`, статусом `DELIVERED | EXECUTING | DONE` и окном `startAt ≤ now < startAt + lifetimeMinutes` у **каждой другой стороны** обеспечивает ровно `decoysPerDecision` контактов с `id = 'decoy-' + decisionId + '-' + i`, `unitId` = тот же `id`, `isFalse: true`, `observedClass: 'COMBAT'`, `observedAt = now`; положение — внутри `radiusKm` вокруг центра геометрии решения, угол и расстояние `unitHash(seed, decisionId, i, 'pos')`; `confidence` в `[confidence.min, confidence.max]` по `unitHash(…, 'conf')`; `source` из `['RECON', 'DRONE', 'RADIO']` по `unitHash(…, 'src')`. Контакты вне окна удаляются. Системе не нужен ГСЧ — перезапись настоящими контактами системой `knowledge` не страшна: система ставится после неё и восстанавливает свои.
  - `function decoyContacts(state: OperationState, observerSideId: string): readonly Contact[]` — контакты-обманки стороны по истине (для разбора и тестов).

- [ ] **Step 1: Write the failing tests**

```ts
const demo = (over = {}) => testDecision({ id: 'd-demo', sideId: 'red', unitIds: ['r-ew'], actionTypeId: DEMONSTRATION_ACTION_TYPE_ID,
  geometry: { kind: 'AREA', coordinates: [[30.9, 50.4], [31.1, 50.4], [31.1, 50.6], [30.9, 50.6]] }, startAt: AT, status: 'EXECUTING', ...over });

it('демонстрация красных создаёт у синих три ложных контакта; у красных — ничего', () => {
  const state = step(withDecision(agentOperation(), demo()));
  expect(state.knowledge.blue!.filter(c => c.isFalse)).toHaveLength(3);
  expect(state.knowledge.red?.some(c => c.isFalse) ?? false).toBe(false);
});
it('проекция игрока не отличает ложный контакт: нет isFalse, тот же набор полей, что у настоящего', () => {
  const view = projectSide(state, 'blue');
  const fake = view.contacts.find(c => c.id.startsWith('decoy-'))!;
  expect(JSON.stringify(view)).not.toContain('isFalse');
  expect(Object.keys(fake).sort()).toEqual(Object.keys(realContact(view)).sort());
});
it('шаг идемпотентен и воспроизводим: два прогона и повтор шага дают те же положения', () => {});
it('ложные контакты гаснут через 90 минут и при отмене решения (статус REJECTED/FAILED)', () => {});
it('в истине isFalse: true, decoyContacts(state, "blue") видны разбору', () => {
  expect(projectTruth(state).knowledge.blue!.filter(c => c.isFalse)).toHaveLength(3);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-agents-deception.test.ts`
Expected: FAIL — `DECEPTION_SYSTEM` не определена.

- [ ] **Step 3: Implement** `deception.ts`; вставить систему в `OPERATION_SYSTEMS` после `knowledge`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-agents-deception.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS; тест порядка систем части 02 дополняется `deception`.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-agents-deception.test.ts
git commit -m "КШВИ: обман — ложные контакты от демонстраций, неотличимые в проекции игрока"
```

---

### Task 6: Давление, цикл агента и запись замысла

**Files:**
- Create: `packages/kshvi/src/command/agents/pressure.ts`
- Create: `packages/kshvi/src/command/agents/agent-cycle.ts`
- Create: `packages/kshvi/src/command/agents/intent.ts`
- Test: `packages/kshvi/tests/command-agents-cycle.test.ts`, `packages/kshvi/tests/command-agents-intent.test.ts`

**Interfaces:**
- Consumes: задачи 1–5; `applyDecisionCommand`, `projectSide`, `createRng` (части 02, 04)
- Produces (`types.ts` дополняется):

```ts
export type AgentPostureKind = 'CONTINUE_ORDER' | 'HOLD' | 'DEFEND' | 'ADVANCE' | 'WITHDRAW' | 'REQUEST_SUPPORT' | 'ESCALATE';
export type AgentPosture = Readonly<{ choiceId: string; kind: AgentPostureKind; inputHash: string | null;
  utilities: readonly Readonly<{ id: string; utility: number }>[]; unknown: readonly string[] }>;
export type PlannedDecision = Readonly<{ command: Extract<DecisionCommand, { type: 'assemble' }>; slot: AgentToolSlot; targetId: string;
  cost: number; deceptive: boolean; reasons: readonly string[] }>;
export type AgentIntent = Readonly<{
  sideId: string; cycleIndex: number; at: string; boldness: AgentBoldness; posture: AgentPosture;
  pressure: Readonly<{ before: number; after: number }>; budget: number; spent: number;
  considered: readonly Readonly<{ targetId: string; kind: AgentTargetKind; score: number; risk: number; reasons: readonly string[] }>[];
  decisions: readonly Readonly<{ decisionId: string; slot: AgentToolSlot; targetId: string; cost: number; deceptive: boolean; reasons: readonly string[] }>[];
  skipped: readonly string[];              // русские причины: «нет средств», «нет открытой секции», «цикл ждёт: давление ниже порога удара»
  summary: string;                          // одна русская фраза для разбора
}>;
export type AgentCyclePlan = Readonly<{ sideId: string; cycleIndex: number; at: string; memoryAfter: AgentSideMemory; decisions: readonly PlannedDecision[]; intent: AgentIntent }>;
```

- `pressure.ts`: `function nextPressure(prev: number, input: Readonly<{ boldness: AgentBoldness; intensity: number; dtMinutes: number; ownLossShare: number; blowStruck: boolean }>): number` — `clamp(prev + gainPerHour × intensity × dt/60 − lossRelief × ownLossShare, 0, 1)`, после удара `× afterBlowCarry`; `escalationIntensityAt(scenario.escalation, at)` — из части 03, здесь не определяется; `function effortBudget(boldness: AgentBoldness, pressure: number): number` — `floor(base × (0.5 + pressure))`; `function nextAgentCycleAt(seed: string, sideId: string, cycleIndex: number, now: string): string` — `now + baseMinutes × (1 + (unitHash(seed, sideId, cycleIndex, 'next') − 0.5) × 2 × jitter)` минут (нет расписания, которое можно выучить, и всё воспроизводимо).
- `agent-cycle.ts`:
  - `function planAgentCycle(state: OperationState, sideId: string, posture: AgentPosture): AgentCyclePlan` — первая строка `const view = projectSide(state, sideId)`; дальше только `view` и `state.agents[sideId]`/`state.rng.seed`/`state.clock.checkpointIndex` (память самого агента). Порядок: давление (`ownLossShare` — прирост `killed + wounded` своих частей из `view.ownUnits` с прошлого цикла к `authorized`); бюджет; позиция: `ADVANCE` — разрешены удары и главный удар при `pressure ≥ blowThreshold`; `DEFEND | WITHDRAW | REQUEST_SUPPORT` — только пробы (`PROBE`) и обман; `HOLD | CONTINUE_ORDER | ESCALATE` — решений нет, давление копится; цели — `chooseTargets`, сверху вниз, пока хватает бюджета и не превышен `maxConcurrent` активных решений агента; перед ударом по цели без `viaSky` или с `ageMinutes > 60` — проба `RECON_SKY` (небо); при `RECKLESS`/`BOLD` в тот же цикл с главным ударом по узлу добавляется `EW_SUPPRESS`, если есть часть РЭБ; обман: если `unitHash(seed, sideId, cycleIndex, 'deception') < deception.share[boldness]` и главный удар выбран — `DEMONSTRATE` на втором по оценке виде цели (или `feintOffsetKm` перпендикулярно), `deceptive: true`; идентификаторы решений `agent-${sideId}-${cycleIndex}-${n}`.
  - `function applyAgentPlan(state: OperationState, plan: AgentCyclePlan): OperationState` — идемпотентна: если `state.agents[side].cycleIndex >= plan.cycleIndex` — состояние без изменений; иначе для каждого решения `applyDecisionCommand(assemble)` и `accept` (роль `AGENT`; отказ `feasibility` — решение отменяется `reject`, причина в `skipped` замысла и в факте), затем записывает факт `agent.intent` (`sideId = агент`, `payload = intent`), обновляет `agents[side]` (`cycleIndex`, `pressure`, `nextCycleAt`, `lastCheckpointIndex = clock.checkpointIndex`, `lastOwnLosses`, `activeDecisionIds`, `decoyDecisionIds`, `focusTargetId`).
- `intent.ts`: `function revealIntents(state: OperationState): readonly AgentIntent[]` — `[]`, пока `status !== 'COMPLETED'`; иначе замыслы из журнала по `seq`; `function intentReasonsOf(state, decisionId): readonly string[]` — причины решения для разбора.

- [ ] **Step 1: Write the failing tests**

`command-agents-cycle.test.ts`:

```ts
const posture = (kind: AgentPostureKind): AgentPosture => ({ choiceId: kind.toLowerCase(), kind, inputHash: 'h', utilities: [], unknown: [] });

it('давление копится между контрольными точками и падает от собственных потерь', () => {
  const series = cycles(agentOperation(), 5, posture('ADVANCE')).map(s => s.agents.red!.pressure);
  for (let i = 1; i < series.length; i += 1) expect(series[i]).toBeGreaterThanOrEqual(series[i - 1]!);
  expect(series.at(-1)!).toBeGreaterThan(series[0]!);
  expect(nextPressure(0.5, { boldness: 'BOLD', intensity: 0.5, dtMinutes: 30, ownLossShare: 0.2, blowStruck: false })).toBeLessThan(0.5);
});
it('главный удар не в первом цикле: сначала пробы, удар — когда давление выше порога', () => {
  const plans = planSeries(agentOperation(), 12, posture('ADVANCE'));   // ≈ 10 циклов до порога 0,6 при интенсивности 0,3
  const firstBlow = plans.findIndex(p => p.decisions.some(d => d.cost === COMMAND_AGENTS.budget.cost.MAIN_BLOW));
  expect(firstBlow).toBeGreaterThan(0);
  expect(plans[0]!.decisions.every(d => d.cost === 1)).toBe(true);
});
it('безрассудный бьёт раньше дерзкого, осторожный — позже дерзкого или не доходит до удара за 12 циклов', () => { /* firstBlow(RECKLESS) < firstBlow(BOLD); CAUTIOUS === -1 || > BOLD */ });
it('позиция ограничивает средства: в обороне ударов нет, при HOLD решений нет', () => {});
it('перед ударом по цели без неба сначала проба RECON_SKY; с узлом — парный EW_SUPPRESS при наличии РЭБ', () => {});
it('Review Focus: тот же seed и история — те же решения; другой seed — другие', () => {
  expect(ids(runCycles(agentOperation({ seed: 's1' }), 12))).toEqual(ids(runCycles(agentOperation({ seed: 's1' }), 12)));
  expect(ids(runCycles(agentOperation({ seed: 's1' }), 12))).not.toEqual(ids(runCycles(agentOperation({ seed: 's2' }), 12)));
});
it('Review Focus: невидимое не меняет план, видимое меняет', () => { /* как в задаче 3, но для planAgentCycle целиком; чужая память, чужие решения, будущие события не влияют */ });
it('повторное применение плана не удваивает решения и факты', () => {
  const once = applyAgentPlan(state, plan); expect(applyAgentPlan(once, plan)).toEqual(once);
});
it('интервал цикла нерегулярен, но воспроизводим', () => {
  const gaps = [1, 2, 3, 4].map(i => minutesBetween(AT, nextAgentCycleAt('s', 'red', i, AT)));
  expect(new Set(gaps).size).toBeGreaterThan(1);
  expect(gaps.every(g => g >= 21 && g <= 39)).toBe(true);
});
```

`command-agents-intent.test.ts`:

```ts
it('каждое решение агента имеет причину в факте agent.intent с русским текстом, а замысел назван', () => {
  const intent = lastIntent(applied);
  expect(intent.decisions.every(d => d.reasons.length > 0 && /[а-яё]/i.test(d.reasons[0]!))).toBe(true);
  expect(intent.summary).toMatch(/[а-яё]/i);
});
it('Review Focus: замысел не виден ни в одной проекции и не раскрывается до окончания боя', () => {
  expect(JSON.stringify(projectSide(applied, 'blue'))).not.toContain('agent.intent');
  expect(JSON.stringify(projectSide(applied, 'red'))).not.toContain('agent.intent');
  expect(revealIntents(applied)).toEqual([]);
  expect(revealIntents({ ...applied, status: 'COMPLETED' }).length).toBeGreaterThan(0);
});
it('ложная позиция помечена в замысле: deceptive и ссылка на настоящую цель', () => {});
it('повтор операции по журналу не вызывает планировщик: replayOperation восстанавливает память и решения', () => {
  expect(replayOperation(initial, applied.journal).agents).toEqual(applied.agents);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-agents-cycle.test.ts packages/kshvi/tests/command-agents-intent.test.ts`
Expected: FAIL — `planAgentCycle` не определена.

- [ ] **Step 3: Implement** `pressure.ts`, `agent-cycle.ts`, `intent.ts`; `replayOperation` (часть 02) обязан восстанавливать `agents` из фактов `agent.intent` (поля памяти лежат в `payload.memoryAfter` — добавить в факт; в `AgentIntent` не выносить) — тест выше это проверяет.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-agents-cycle.test.ts packages/kshvi/tests/command-agents-intent.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/agents packages/kshvi/src/command/operation packages/kshvi/tests
git commit -m "КШВИ: цикл агента — давление между точками, бюджет усилий, замысел в журнал и воспроизводимость"
```

---

### Task 7: Сервис: цикл агентов по интервалу и на контрольной точке

**Files:**
- Create: `services/kshvi/src/command/agents/command-agents.ts`
- Modify: `services/kshvi/src/command/command-clock.ts` — необязательный обработчик `onStep(sessionId)`
- Modify: файл сборки сервиса проведения (`rg -n "new CommandClock" services/kshvi/src`) — создание `CommandAgentRunner` с `RustWorker`
- Test: `services/kshvi/tests/command-agents-runner.test.ts`

**Interfaces:**
- Consumes: `AgentProcess`, `OfficialCommandPort`, `CommunicationPort` (`services/kshvi/src/agents/agent-process.ts`); `RustWorker` (`services/kshvi/src/agents/rust-worker.ts`); `AgentEnginePort`, `createEvaluationRequest` (`packages/kshvi-agents`); `commandAgentProfile`, `buildEngineProjection` (задача 2); `planAgentCycle`, `applyAgentPlan`, `agentSides`, `agentCycleSeed` (задачи 1, 6); `CommandSessionService` (часть 02)
- Produces:

```ts
export type AgentCycleOutcome = Readonly<{ sessionId: string; sideId: string; cycleIndex: number; status: AgentCycleResult['status'] | 'ENGINE_FAILED' | 'SKIPPED'; decisions: number }>;
export type CommandAgentRunnerDeps = Readonly<{
  engine: AgentEnginePort;                                   // в проде RustWorker
  sessions: Pick<CommandSessionService, 'read' | 'update'>;  // имена методов — по rg из «Входов»
  onError?: (sessionId: string, error: unknown) => void;
}>;
export class CommandAgentRunner {
  constructor(deps: CommandAgentRunnerDeps);
  isDue(state: OperationState, sideId: string): boolean;     // clock.now ≥ agents[side].nextCycleAt ИЛИ clock.checkpointIndex > agents[side].lastCheckpointIndex
  runDue(sessionId: string): Promise<readonly AgentCycleOutcome[]>;
  close(): Promise<void>;
}
```

Порядок цикла `runDue`: на сессию — один активный запуск (повторный вызов во время работы возвращает `[]`); для каждой `agentSides` в порядке id, у которой `isDue`: `state = read`; `view = projectSide`; запрос `createEvaluationRequest({ profile: commandAgentProfile(boldness), seed: agentCycleSeed(state.rng.seed, side, cycleIndex + 1), projection: buildEngineProjection(view, { agentId: 'agent-' + side, cycleIndex: cycleIndex + 1, revision: lastSeq }) })`; `new AgentProcess({ engine, official: { submit: async c => ({ accepted: true, commandId: c.idempotencyKey }) }, communication: { deliver: async o => ({ ...o, status: 'DELIVERED' }) } }).runOpponentCycle(request)` (один `AgentProcess` на запуск раннера — его кэш идемпотентности защищает от повтора цикла после сбоя); из `evaluation.selected` и `evaluation.trace.inputHash` строится `AgentPosture`; `sessions.update(sessionId, s => applyAgentPlan(s, planAgentCycle(s, side, posture)))`. Дерзость задержки доведения агента — часть 04 (доведение через связь), раннер её не обходит. Сбой воркера: `status: 'ENGINE_FAILED'`, `onError`, **в журнал** факт `agent.intent` с позицией `HOLD`, `unknown: ['движок агентов недоступен']` без решений; следующий цикл — по интервалу. `CommandClock` вызывает `onStep` после каждого шага часов без ожидания результата.

- [ ] **Step 1: Write the failing tests** — движок-подделка `AgentEnginePort`, возвращающая `ADVANCE` с фиксированной оценкой; хранилище сеанса в памяти.

```ts
it('цикл идёт по интервалу и на контрольной точке, не чаще', async () => {
  // advanceOperation на 20 минут — runDue ничего не делает; на 45 — один цикл; смена checkpointIndex — цикл вне интервала
});
it('агент получает вход только из проекции: запрос к движку не содержит идентификаторов синей стороны', async () => {
  const frames: string[] = []; /* engine записывает JSON.stringify(request) */
  expect(frames.join()).not.toMatch(/blue-/);
});
it('Review Focus: тот же seed — те же решения агентов за 6 оперативных часов; другой seed — другие', async () => {});
it('повторный запуск цикла того же индекса идемпотентен: решения не удваиваются', async () => {});
it('сбой воркера не роняет сессию: факт agent.intent с «движок недоступен», часы идут', async () => {});
it('два одновременных runDue одной сессии не запускают два цикла', async () => {});
it('режим двух команд: runDue ничего не запускает', async () => {});
it('Rust-протокол: цикл через RustWorker с поддельным транспортом отправляет seed как "<n>n" и не отправляет hiddenTruth', async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-agents-runner.test.ts`
Expected: FAIL — `CommandAgentRunner` не определён.

- [ ] **Step 3: Implement** `command-agents.ts`, `onStep` в `CommandClock`, подключение `RustWorker` в сборке сервиса (воркер закрывается в `close()` сервиса).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-agents-runner.test.ts services/kshvi/tests/opponent-worker.test.ts services/kshvi/tests/production-workers.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src/command services/kshvi/tests/command-agents-runner.test.ts
git commit -m "КШВИ: сервис агентов — цикл по интервалу и контрольной точке через Rust-оценщик по проекции стороны"
```

---

### Task 8: Опоздание и искажение чужих действий

**Files:**
- Create: `packages/kshvi/src/command/agents/observation-lag.ts`
- Modify: файл `OPERATION_SYSTEMS` — вставить `OBSERVATION_LAG_SYSTEM` после `deception`
- Modify: `packages/kshvi/src/command/operation/projection.ts` — только если фильтра по `receivedAt` нет (см. «Входы»)
- Test: `packages/kshvi/tests/command-agents-observation-lag.test.ts`

**Interfaces:**
- Consumes: `OperationSystem`, `Report`, `AssembledDecision`, `skyDensityAt`, `distanceKm` (части 02, 05, 06); `COMMAND_AGENTS.observationLag`, `unitHash` (задача 2)
- Produces:
  - `const OBSERVATION_LAG_SYSTEM: OperationSystem` (`id: 'observation-lag'`) — для каждого решения стороны A с геометрией и статусом `DELIVERED | EXECUTING | DONE`, для которого у другой стороны B ещё нет донесения с `id = 'lag-' + decisionId + '-' + B` (идемпотентность), добавляет в `state.reports[B]` донесение `kind: 'enemy.activity'`, `area: 'INTELLIGENCE'`, `id` как выше, `at` — `startAt` решения, `receivedAt = at + lagMinutes[плотность неба над центром] × (ewMultiplier, если центр в зоне РЭБ)`, `severity` — `IMPORTANT` для необратимых типов, иначе `ROUTINE`, `unitIds: []`, `isFalse: false`, `contradictsReportId: null`, `facts`: `{ label: 'Район действий', value: 'ш. …, д. …' (центр со смещением), unit: null }`, `{ label: 'Погрешность района', value: errorKm, unit: 'км' }`, `{ label: 'Характер действий', value: 'Выдвижение' | 'Огневое воздействие' | 'Неопределённо', unit: null }`. Смещение центра — `unitHash(seed, decisionId, B, 'dx'|'dy') × errorKm` по плотности неба; с вероятностью `1 − confidence[плотность]` (по `unitHash(…, 'cls')`) характер — «Неопределённо». Зону РЭБ определяет функция части 05 (`rg -n "jam|ew" packages/kshvi/src/command`), оформленная одним адаптером `isJammedAt(state, position, sideId)` в этом файле.
  - Донесение есть в `state.reports[B]` сразу, но проекция показывает только `receivedAt ≤ clock.now`.
  - Решения стороны B донесениями стороны A не отражаются; сама сторона A донесения о своих решениях не получает.

- [ ] **Step 1: Write the failing tests**

```ts
it('над насыщенным небом синие узнают о выдвижении красных через 10 минут, с ошибкой не более 2 км', () => {
  const t0 = withSky(agentOperation({ mode: 'TEAM_VS_TEAM' }), 'SATURATED', over(goal));
  const s0 = deliver(t0, redDecision);   // факт decision.delivered в AT
  expect(projectSide(s0, 'blue').reports.filter(r => r.kind === 'enemy.activity')).toHaveLength(0);
  const s1 = advanceOperation(s0, plusMinutes(AT, 10));
  const report = projectSide(s1, 'blue').reports.find(r => r.kind === 'enemy.activity')!;
  expect(report.receivedAt).toBe(plusMinutes(AT, 10));
  expect(errorKmOf(report, goal)).toBeLessThanOrEqual(2);
});
it('над слабым небом — через 90 минут и с ошибкой до 15 км; в зоне РЭБ задержка вдвое больше', () => {});
it('Review Focus: красные не получают ни донесения о собственных решениях, ни решений синих; проекции не пересекаются по решениям', () => {
  const red = projectSide(final, 'red'), blue = projectSide(final, 'blue');
  expect(red.decisions.every(d => d.sideId === 'red')).toBe(true);
  expect(blue.decisions.every(d => d.sideId === 'blue')).toBe(true);
  expect(red.reports.some(r => r.kind === 'enemy.activity' && r.unitIds.length > 0)).toBe(false);
});
it('донесение не называет идентификаторы частей и тип решения противника, только район и характер', () => {});
it('шаг идемпотентен: повтор не создаёт второго донесения; два прогона дают те же смещения', () => {});
it('режим против компьютера: то же правило для донесений агенту (его проекция отстаёт так же)', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-agents-observation-lag.test.ts`
Expected: FAIL — `OBSERVATION_LAG_SYSTEM` не определена.

- [ ] **Step 3: Implement** `observation-lag.ts`; вставить в `OPERATION_SYSTEMS` после `deception`; фильтр по `receivedAt` в `projectSide`, если его нет, плюс тест в этом файле.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-agents-observation-lag.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-agents-observation-lag.test.ts
git commit -m "КШВИ: чужие действия приходят донесением с опозданием и погрешностью по небу и РЭБ"
```

---

### Task 9: Две команды — привязка к стороне, SSE по сторонам, отключение комнаты

**Files:**
- Create: `services/kshvi/src/command/command-side-access.ts`
- Create: `services/kshvi/src/command/command-stream-hub.ts`
- Create: `services/kshvi/src/command/room-presence.ts`
- Modify: `services/kshvi/src/command/command-routes.ts` — маршруты `projection`, `stream`, `decisions` берут сторону из `resolveCommandSide`; поток идёт через `CommandStreamHub`
- Test: `services/kshvi/tests/command-side-access.test.ts`, `services/kshvi/tests/command-stream-hub.test.ts`, `services/kshvi/tests/command-room-disconnect.test.ts`

**Interfaces:**
- Consumes: `ParticipantContext`, `authorize` (`services/kshvi/src/auth/authorize.ts`); `projectSide`, `agentSides`, `resolvePlayerSide` (части 02, задача 1); `HttpError` (`@def-ops/service-kit`); `CommandClock`, `CommandSessionService`
- Produces:
  - `function resolveCommandSide(actor: ParticipantContext, state: Pick<OperationState, 'mode' | 'scenario' | 'sideControl'>, requested: string | null): string` — правила: `TEAM_VS_TEAM`: `actor.sideId` обязателен и играбелен, иначе `HttpError(403, 'forbidden', '403: Действие недоступно')`; `requested` должен быть пуст или равен `actor.sideId`; участник без стороны (в том числе учётная запись разработки) в этом режиме отклоняется. `TEAM_VS_COMPUTER`: сторона — `actor.sideId` либо, если её нет, `requested`; сторона должна быть `HUMAN`, сторона агентов отклоняется (403); `requested`, не совпадающий с `actor.sideId`, — 403;
  - `function authorizeCommandAction(actor: ParticipantContext, action: 'command:area' | 'command:decide' | 'projection:read', organizationId: string, side: string): void` — `authorize(actor, { action, organizationId, sideId: side, objectExists: true })` для участника со стороной; для участника без стороны в `TEAM_VS_COMPUTER` — `scope: 'organization'`;
  - в `POST …/command/decisions`: `sideId` берётся из `resolveCommandSide`; `assemble.draft.sideId`, `actor.sideId` команды и `bounds.sideId` обязаны совпасть с ней, иначе 403; тело не может подменить сторону;
  - `class CommandStreamHub { subscribe(sessionId: string, sideId: string, writer: (event: 'projection', data: SideProjection) => void, current: OperationState): () => void; publish(sessionId: string, state: OperationState): void; unsubscribeAll(sessionId: string, sideId: string): void; subscriberCount(sessionId: string, sideId: string): number }` — `subscribe` сразу пишет текущую проекцию своей стороны (возвращение отключившегося экрана — в текущий момент); `publish` строит `projectSide` **по одному разу на сторону** и пишет только подписчикам этой стороны; исключение писателя отключает только его подписку; `publish` не бросает;
  - `class RoomPresence { connect(sessionId: string, sideId: string, roomId: string): void; disconnect(sessionId: string, sideId: string, roomId: string): void; connected(sessionId: string, sideId: string): boolean }` — при потере **последнего** подключения стороны в режиме двух команд пишет факт `room` `{ sideId, state: 'DISCONNECTED' }` через очередь записи сеанса, при возврате — `'RECONNECTED'`; больше ничего не меняет в операции: ни часы, ни решения, ни ГСЧ.

- [ ] **Step 1: Write the failing tests**

`command-side-access.test.ts`:

```ts
it('Review Focus: участник красных не получает проекцию, поток и права синих; запрос side=blue — 403', () => {
  expect(() => resolveCommandSide(participant({ sideId: 'red' }), tvt, 'blue')).toThrow(/403/);
  expect(resolveCommandSide(participant({ sideId: 'red' }), tvt, null)).toBe('red');
});
it('Review Focus: участник без стороны не подсматривает за режимом двух команд', () => {
  expect(() => resolveCommandSide(participant({ sideId: null }), tvt, 'red')).toThrow(/403/);
});
it('против компьютера: сторона агентов недоступна человеку, учётная запись без стороны выбирает свою', () => {
  expect(() => resolveCommandSide(participant({ sideId: null }), tvc, 'red')).toThrow(/403/);
  expect(resolveCommandSide(participant({ sideId: null }), tvc, 'blue')).toBe('blue');
});
it('команда решения с чужой стороной в теле отклоняется, даже если маршрут открыт', () => {});
it('офицер без command:area не собирает решение, но читает проекцию', () => {});
```

`command-stream-hub.test.ts`:

```ts
it('Review Focus: кадры красных не содержат истины синих, замысла, памяти агентов и isFalse', () => {
  const red: string[] = [], blue: string[] = [];
  hub.subscribe('s', 'red', (_e, d) => red.push(JSON.stringify(d)), state); hub.subscribe('s', 'blue', (_e, d) => blue.push(JSON.stringify(d)), state);
  hub.publish('s', stepped);
  for (const unit of Object.values(stepped.units).filter(u => u.sideId === 'blue' && !seenByRed(u))) expect(red.join()).not.toContain(unit.id);
  expect(red.join() + blue.join()).not.toMatch(/agent\.intent|"agents"|isFalse|sideControl/);
});
it('подписка сразу получает текущую проекцию своей стороны (возврат экрана без потери состояния)', () => {});
it('падение писателя одной стороны не мешает другой и не бросает из publish', () => {});
it('подписчик, отписавшись, больше кадров не получает; subscriberCount честный', () => {});
```

`command-room-disconnect.test.ts` (операция двух команд, поддельные часы):

```ts
it('Review Focus: отключение комнаты синих не останавливает часы и поток красных', () => {
  presence.disconnect('s', 'blue', 'room-b'); hub.unsubscribeAll('s', 'blue');
  const before = state.clock.tick; const after = stepClock(state, 12);
  expect(after.clock.tick).toBeGreaterThan(before);
  expect(redFrames.length).toBeGreaterThan(redFramesBefore);
  expect(after.journal.some(f => f.type === 'room' && f.payload.state === 'DISCONNECTED' && f.sideId === 'blue')).toBe(true);
});
it('исполняемые решения отключившейся стороны продолжаются; черновики и непринятые остаются как были', () => {
  // blue: EXECUTING-решение двигает часть (позиция изменилась), DRAFT и PROPOSED — статусы прежние, юниты не заняты
});
it('агенты вторую сторону не подменяют: за два часа без комнаты синих агентских решений нет', () => {});
it('возвращение комнаты: первый кадр содержит текущий момент и собственные решения, повторное подключение пишет RECONNECTED', () => {});
it('отключены обе комнаты — операция идёт до конца и завершается, разбор доступен', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-side-access.test.ts services/kshvi/tests/command-stream-hub.test.ts services/kshvi/tests/command-room-disconnect.test.ts`
Expected: FAIL — `resolveCommandSide` не определена.

- [ ] **Step 3: Implement** три модуля; в `command-routes.ts` заменить выбор стороны и рассылку; в `OperationFact['type']` член `'room'` объявлен в задаче 1.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-*.test.ts`
Expected: PASS; тесты маршрутов частей 02–04 дополняются заголовком стороны участника, остальное без правок.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src/command services/kshvi/tests
git commit -m "КШВИ: две команды — привязка участника к стороне, поток по сторонам, отключение комнаты"
```

---

### Task 10: Описание системы, нормативы, выжимка модели, полная проверка

**Files:**
- Modify: `docs/system.md` — раздел о проведении КШВИ (`rg -n "Проведение" docs/system.md`; после описания МПС из части 06)
- Modify: `docs/system.pdf`, `docs/system.docx`, `docs/norms-check.md`, `packages/knowledge/data/model-index.json`
- Test: `packages/kshvi/tests/command-agents-e2e.test.ts`

Интерфейс этой частью не меняется (экраны — части 08–11), снимки не переснимаются.

- [ ] **Step 1: Write the failing end-to-end test** `command-agents-e2e.test.ts`: эталонный сценарий, `TEAM_VS_COMPUTER`, `BOLD`, поддельный движок `ADVANCE`, 12 оперативных часов с циклами раннера (чистый прогон без HTTP):

```ts
it('за двенадцать оперативных часов агенты дерзки и разнообразны: ≥ 3 слота средств, есть проба неба, удар и обман', () => {
  const intents = journalIntents(run);
  expect(new Set(intents.flatMap(i => i.decisions.map(d => d.slot))).size).toBeGreaterThanOrEqual(3);
  expect(intents.some(i => i.decisions.some(d => d.deceptive))).toBe(true);
});
it('давление между контрольными точками возрастает, после удара падает', () => {});
it('игрок видит ложные контакты без isFalse; в истине они помечены; после COMPLETED revealIntents отдаёт замысел с причинами', () => {});
it('Review Focus: прогон дважды с одним seed — журнал решений и замыслов совпадает бит в бит', () => {});
it('режим двух команд: нигде за прогон нет agent.intent и решений агентов', () => {});
```

- [ ] **Step 2: Run test to verify it fails, then fix**

Run: `npx vitest run packages/kshvi/tests/command-agents-e2e.test.ts`
Expected: PASS после задач 1–9; падение показывает разрыв между частями — чинится в соответствующей задаче, не в тесте.

- [ ] **Step 3: Update `docs/system.md`**

Абзац о противнике в проведении: в режиме против компьютера вторую сторону ведут агенты по проекции своей стороны, без чтения истины; позиция оценивается Rust-оценщиком (`crates/agents-kshvi`) по профилю дерзости (три профиля), цели — стыки, тыл, подвоз, пункты управления, скопления, замеченные с неба и спутника — выбирает правило по уровню дерзости сценария («осторожный», «дерзкий», «безрассудный»); средства — разведка беспилотниками, РЭБ, ракетные и артиллерийские удары, мины, диверсии, демонстрации; давление копится между контрольными точками, главный удар наносится по достижении порога; следующий цикл — через неравномерный, но воспроизводимый интервал и на каждой контрольной точке; ложные контакты видны игроку как обычные, в разборе помечены; замысел и причины каждого решения пишутся в журнал и открываются только в разборе; языковая модель не участвует. Абзац о двух командах: две проекции одной операции, участник привязан к стороне, чужие действия приходят донесением с опозданием и погрешностью по плотности неба и РЭБ (10/25/90 мин и 2/6/15 км), поток событий идёт по сторонам, отключение комнаты не останавливает бой — её силы продолжают исполняемые решения. Все коэффициенты — учебное допущение `AGENT-COMMAND-V1`. Без дат и упоминаний ассистента.

- [ ] **Step 4: Нормативы, выжимка модели, PDF и Word**

Run: `npm run sim:norms -- --doc docs/norms-check.md 2>&1 | tail -3 && npm run model:index 2>&1 | tail -3 && npm run docs:system 2>&1 | tail -3`
Expected: без ошибок; `docs/norms-check.md` содержит строки `kshvi-agents-*`; `model-index.json` меняется, если выжимка читает новые строки `norms.json` (нет изменений — нормально, `crates/agents-core/src` и `packages/sim/src` не правились); строки `PDF:` и `Word:`. Часть II описания не менялась — `kb:seed` не нужен.

- [ ] **Step 5: Полная проверка**

Run: `npm run typecheck 2>&1 | tail -3 && npm test 2>&1 | grep -E "Test Files|Tests |FAIL" && cargo test --manifest-path crates/agents-kshvi/Cargo.toml 2>&1 | tail -3`
Expected: typecheck без ошибок; `Test Files` и `Tests` без `failed`; тесты крейта — `test result: ok`.

- [ ] **Step 6: Commit**

```bash
git add docs/system.md docs/system.pdf docs/system.docx docs/norms-check.md packages/knowledge/data/model-index.json packages/kshvi/tests/command-agents-e2e.test.ts
git commit -m "КШВИ: описание агентов и двух команд в проведении, отчёт нормативов и сквозная проверка"
```
