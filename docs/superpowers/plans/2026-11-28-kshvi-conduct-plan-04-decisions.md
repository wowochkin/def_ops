# Часть 04. Решения на сервере — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** в операции проведения у каждой стороны есть живые секции решений по направлениям и областям штаба; офицер и командующий собирают решение на сервере (черновик с прогнозом, исполнимостью и столкновениями), офицер принимает его в границах области, остальное передаёт командующему; принятое решение доходит до войск через связь с задержкой, может не дойти, необратимо после начала, а сорванная задача оголяет стык соседей; всё идёт по маршруту `POST /command/decisions` с проверкой полномочий и записью в журнал.

**Architecture:** чистая модель `packages/kshvi/src/command/decisions/` поверх `OperationState` (часть 02) и `simulateAhead` (часть 03): каталог типовых действий, границы областей, проверка исполнимости, прогноз, поиск столкновений, система хода `sections` (открывает, упорядочивает по срочности и гасит секции, готовит типовые варианты) и система `decision-execution` (отправка, доведение, начало исполнения, завершение, цепочка поломок). Единственная точка входа команд — `applyDecisionCommand`: всё, что собирается, принимается и отклоняется, меняет только `state.decisions`, `state.sections`, `state.areaBounds` и журнал. Сервис `DecisionCommandService` выполняет команду под блокировкой сеанса, запись черновика — часть состояния операции, поэтому он переживает передачу мыши и переподключение окна.

**Tech Stack:** TypeScript, Vitest, Node HTTP-сервис `services/kshvi`.

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 5а.4–5а.6, 8.3, 9.4–9.12; этапы 28–37 раздела 21).

**Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md` (раздел «Общие интерфейсы» — имена дословно; всё добавляемое ниже — только добавление).

## Входы от частей 01–03, которых нет в общем договоре

Части 01–03 считаются смерженными. Перед задачей 1 исполнитель одной командой находит имена и, если они иные, меняет только указанное место (адаптер или точку подключения), не трогая остальной план:

- заготовка типов решений и точка вставки в `OPERATION_SYSTEMS`: `rg -n "AssembledDecision|DecisionSection|AreaBounds|OPERATION_SYSTEMS" packages/kshvi/src/command` — если часть 02 оставила заготовки в `decisions/types.ts`, задача 1 дополняет файл на месте, текст договора сохраняется дословно;
- запись факта в журнал вне системы хода: `rg -n "export function (appendFact|appendOperationFact|emitFact)" packages/kshvi/src/command/operation`; если такой функции нет, задача 6 создаёт `appendOperationFact(state: OperationState, fact: Omit<OperationFact, 'seq'>): OperationState` (`seq` = последний + 1) в `operation/facts.ts`;
- задержка и потеря связи: `rg -n "delay|Delay|comms" packages/kshvi/src/command/operation-model` — `DELIVERY` в `delivery.ts` (задача 7) вызывает эту функцию, а при её отсутствии берёт `CommandUnit.comms` и числа `DECISION_RULES.delivery`;
- расстояние на сфере: `rg -n "haversine|distanceKm" packages/kshvi/src packages/core/src` — если есть, `geo.ts` (задача 2) её реэкспортирует;
- разбор побочных значений: событие `OperationEvent` несёт `payload.affectedUnitIds`, `payload.destroyedUnitIds`, `payload.destroyedNodeIds` (те же имена, что ожидает часть 06) и необязательное `payload.section: SectionHint` (задача 3); контрольная точка пишет факт `checkpoint` с `payload.summary: CheckpointSummary` (часть 03, поле `brokenObjectiveIds` читает задача 8);
- выбор стороны участника в маршрутах проведения: `rg -n "side" services/kshvi/src/command/command-routes.ts` — задача 9 использует ту же функцию, что маршрут `projection`;
- последовательное изменение состояния сеанса: `rg -n "async \w+\(" services/kshvi/src/command/command-session-service.ts` — задача 9 использует существующий метод сериализованной записи, а если его нет, добавляет `mutate`.

## Global Constraints

- Решения собираются выбором: тип действия, силы, геометрия, срок, ресурс; **в командах нет ни одного свободного текстового поля** — только идентификаторы из каталогов, числа, перечисления и даты (раздел 5а.5, 8.3, Global Constraints общего плана).
- Сервер — источник истины: сторону, автора и роль команды определяет сессия участника, а не тело запроса.
- Офицер действует только в своей области и в границах `AreaBounds`; решение, выходящее за них, затрагивающее другую область или угрожающее стыку, принимает только командующий (раздел 5а.4).
- Пустых строк-заглушек нет: неизвестное остаётся `null`, не нулём (раздел 8.1).
- Случайности только через `ctx.rng` с записью в журнал; прогноз использует форк ГСЧ части 03 и ничего не пишет.
- Каждое число правила — часть `DECISION_RULES` и строка `packages/sim/data/rules/norms.json` (массив `modernEnvironment`, `kind: "assumption"`, идентификатор допущения `DEC-COMMAND-V1`, `id` с префиксом `kshvi-decisions-`).
- Новые поля в типах договора — только необязательные, чтобы фикстуры других частей собирались без правок.
- Ошибки команд — русские, с префиксом, по которому `routeHandler` выбирает код: `403: …` — запрещено, `… не найден…` — 404, `… состоян…` — 409, остальное — 422.
- Проверки во время работы — `npx vitest run <файл>`; перед коммитом каждой задачи — `npm run typecheck 2>&1 | tail -3`. Коммиты на русском.

## Review Focus

- **Офицер не может принять решение вне границ:** `OUT_OF_BOUNDS`, столкновение с чужой областью, угроза стыку и высокие потери при `accept` офицером дают `403`; командующий принимает то же решение — тесты в задаче 6.
- **Черновик переживает переподключение:** `DRAFT` лежит в состоянии операции, виден проекцией стороны после новой подписки и после хода времени, пока секция не погасла — тесты в задачах 6 и 9.
- **Два офицера собирают одну часть — столкновение:** оба черновика получают `conflictsWith` друг на друга до принятия любого — тест в задаче 4; принятие второго при уже принятом первом блокируется `UNIT_BUSY` — тест в задаче 6.
- **Свободного текста в командах нет:** лишнее поле, строка с пробелами в идентификаторе и подмена `assembledBy.userId` не проходят — тесты в задачах 6 и 9.
- **Чужая сторона и чужая область:** команда к решению другой стороны отвечает «не найдено», офицер чужой области получает `403`, офицер без закреплённой области — `403` — тесты в задачах 6 и 9.
- **Срок короче контрольной точки:** после `deadlineAt` принятие в секции события невозможно, действующее решение продолжается, черновики погашены с названной причиной — тест в задаче 3 и 7.
- **Недоведённое решение не исполняется:** при `LOST` на момент доведения решение `NOT_DELIVERED`, секция продолжает действующее решение, ресурс не списан — тест в задаче 7.

---

## Структура файлов

`packages/kshvi/src/command/decisions/` (экспорт через `packages/kshvi/src/command/index.ts`):

| Файл | Ответственность |
|------|-----------------|
| `types.ts` | типы договора и необязательные добавления |
| `rules.ts` | `DECISION_RULES`, `DECISION_NORM_ROWS` |
| `action-types.ts` | `ACTION_TYPES`, `actionTypeById`, `AREA_TYPICAL_ACTION_IDS` |
| `geo.ts` | расстояния, центр, пересечение геометрий |
| `bounds.ts` | границы по умолчанию, пулы ресурсов, проверка границ |
| `feasibility.ts` | `decisionFeasibility` |
| `escalation.ts` | `requiredEscalation` |
| `conflicts.ts` | `detectConflicts` |
| `forecast.ts` | `forecastDecision` через `simulateAhead` |
| `evaluate.ts` | `evaluateDecision` — конвейер «столкновения → исполнимость → прогноз», `refreshOpenDecisions` |
| `section-generator.ts` | секции по направлениям, областям и событиям |
| `typical-variants.ts` | типовые варианты секции |
| `sections-system.ts` | система `sections` |
| `delivery.ts` | задержка и потеря связи при доведении |
| `execution-system.ts` | система `decision-execution` |
| `chain-failures.ts` | стык при сорванной задаче |
| `parse-command.ts` | `parseDecisionCommand` — строгий разбор тела без свободного текста |
| `actor.ts` | `resolveDecisionActor` — область и полномочия |
| `apply-command.ts` | `applyDecisionCommand` |

`services/kshvi/src/command/decision-service.ts` — `DecisionCommandService`; маршрут добавляется в `command-routes.ts`.

---

### Task 1: Типы, нормативы, каталог типовых действий

**Files:**
- Create: `packages/kshvi/src/command/decisions/types.ts` (или дополнить заготовку части 02)
- Create: `packages/kshvi/src/command/decisions/rules.ts`
- Create: `packages/kshvi/src/command/decisions/action-types.ts`
- Create: `packages/kshvi/src/command/decisions/index.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт `./decisions`)
- Modify: `packages/kshvi/src/command/operation/types.ts` — поле `areaAssignments` в `OperationState`; члены `'area.assigned'` в `OperationFact['type']`; в `createOperation` — `areaAssignments: {}`; в `SideProjection` — необязательное поле `areaAssignments: readonly AreaAssignment[]` своей стороны (закрепления не секрет; `projectSide` заполняет его, окна комнаты части 08 читают закрепления отсюда)
- Modify: `packages/sim/data/rules/norms.json` — восемь строк `kshvi-decisions-*` в `modernEnvironment`
- Test: `packages/kshvi/tests/command-decisions-catalog.test.ts`

**Interfaces:**
- Consumes: `StaffAreaId`, `STAFF_AREAS` (часть 01); `OperationState`, `OperationFact`, `LonLat` (часть 02)
- Produces:
  - все типы раздела «Решения» договора дословно (`ActionType`, `DecisionGeometry`, `DecisionForecast`, `FeasibilityIssue`, `EscalationReason`, `AssembledDecision`, `DecisionSection`, `AreaBounds`, `DecisionCommand`)
  - добавления: `FeasibilityIssue.code` получает `'NO_TARGET'`; `DecisionCommand` получает член `Readonly<{ type: 'assignAreas'; userId: string; areas: readonly StaffAreaId[] }>`; необязательные поля — `AssembledDecision.dispatch?: DecisionDispatch | null`, `AssembledDecision.conflictKinds?: Readonly<Record<string, readonly ConflictKind[]>>`; `DecisionSection.kind?: SectionKind`, `DecisionSection.scope?: SectionScope`, `DecisionSection.closedReason?: 'LAPSED' | 'DEAD' | null`
  - `type SectionKind = 'STANDING' | 'EVENT' | 'JUNCTION'`; `type SectionScope = Readonly<{ unitIds: readonly string[]; nodeId: string | null }>`; `type ConflictKind = 'UNITS' | 'RESOURCE' | 'SKY' | 'ROAD'`
  - `type DecisionDispatch = Readonly<{ sentAt: string; deliverAt: string; deliveredAt: string | null; deliveredUnitIds: readonly string[]; distortedUnitIds: readonly string[]; executingSince: string | null; resourceSpent: number | null }>`
  - `type SectionHint = Readonly<{ area: StaffAreaId; directionId: string | null; title: string; deadlineAfterMinutes: number; irreversibleAfterMinutes: number | null; target: LonLat | null }>`
  - `type AreaAssignment = Readonly<{ userId: string; areas: readonly StaffAreaId[] }>`; `OperationState.areaAssignments: Readonly<Record<string, readonly AreaAssignment[]>>` — по `sideId`
  - `type DecisionActor = Readonly<{ userId: string; role: 'COMMANDER' | 'STAFF_OFFICER' | 'AGENT'; sideId: string; area: StaffAreaId | null }>` — тип параметра `actor` из договора, вынесенный в имя
  - `const TYPICAL_VARIANT_USER = 'system:typical'`, `const STANDING_DECISION_USER = 'system:standing'`
  - `const ACTION_TYPES: readonly ActionType[]`; `function actionTypeById(id: string): ActionType | null`; `function actionTypesOfArea(area: StaffAreaId): readonly ActionType[]`; `const AREA_TYPICAL_ACTION_IDS: Readonly<Record<StaffAreaId, readonly string[]>>`; `const AREA_SERVICES: Readonly<Record<StaffAreaId, readonly CommandUnit['service'][]>>`
  - `const DECISION_RULES`; `const DECISION_NORM_ROWS: Readonly<Record<string, Exclude<keyof typeof DECISION_RULES, 'assumptionId'>>>`

Каталог (id — титул — нужны силы — цель — ресурс — необратимо). Титулы по-русски, без латиницы:

| Область | Типы |
|---------|------|
| `DIRECTIONS` | `attack` Наступление на район да AREA — нет; `defend` Переход к обороне района да AREA — нет; `regroup` Перегруппировка по маршруту да ROUTE — нет; `commit-second-echelon` Ввод второго эшелона да AREA — **да**; `cross-river` Форсирование реки да POINT — **да**; `withdraw` Отход на рубеж да LINE — нет; `cover-flank` Прикрытие фланга и стыка да AREA — нет; `commit-strategic-reserve` Ввод стратегического резерва да AREA — **да** |
| `INTELLIGENCE` | `recon-area` Разведка района да AREA; `recon-route` Разведка маршрута да ROUTE; `satellite-tasking` Задание космической разведке **нет** AREA; `confirm-contact` Подтверждение сведений о противнике да POINT; `counter-recon` Противодействие разведке противника да AREA |
| `FIRES` | `missile-strike-node` Ракетный удар по узлу да POINT `MISSILES` **да**; `artillery-fire-area` Огонь артиллерии по району да AREA `AMMO_SALVOS` **да**; `counter-battery` Контрбатарейная борьба да AREA `AMMO_SALVOS` **да**; `mlrs-salvo` Залп реактивных систем да AREA `AMMO_SALVOS` **да** |
| `AIR_AND_AIR_DEFENSE` | `air-strike` Удар авиации да POINT `SORTIES` **да**; `combat-air-patrol` Боевое патрулирование да AREA `SORTIES`; `air-cover` Прикрытие войск с воздуха да AREA `SORTIES`; `air-defense-cover` Прикрытие района средствами ПВО да AREA; `air-defense-redeploy` Перемещение средств ПВО да ROUTE; `air-defense-infrastructure` Прикрытие объекта инфраструктуры да POINT |
| `DRONES_AND_EW` | `drone-recon-sweep` Воздушная разведка беспилотниками да AREA `DRONES`; `drone-strike` Удар беспилотниками да POINT `DRONES` **да**; `loitering-strike` Удар барражирующими боеприпасами да POINT `DRONES` **да**; `drone-cover` Прикрытие войск беспилотниками да AREA `DRONES`; `ew-suppress` Подавление связи и навигации да AREA; `ew-protect` Защита своей связи да AREA |
| `LOGISTICS` | `supply-convoy` Подвоз по маршруту да ROUTE `SUPPLY_TONS`; `fuel-resupply` Пополнение ГСМ да ROUTE `SUPPLY_TONS`; `ammo-resupply` Подвоз боеприпасов да ROUTE `SUPPLY_TONS`; `redistribute-stocks` Перераспределение запасов да цель нет `SUPPLY_TONS`; `evacuate-wounded` Эвакуация раненых да ROUTE; `rotate-for-recovery` Вывод на отдых и ротация да AREA; `repair-equipment` Ремонт и эвакуация техники да AREA |
| `COMMUNICATIONS` | `relay-restore` Восстановление связи да AREA; `comms-reroute` Переход на резервный канал да цель нет; `command-post-relocate` Перенос пункта управления да POINT; `command-post-camouflage` Маскировка пункта управления да AREA; `radio-silence` Режим радиомолчания да AREA |
| `ENGINEERING_AND_PROTECTION` | `build-crossing` Наведение переправы да POINT; `demine-route` Разминирование маршрута да ROUTE; `lay-obstacles` Установка заграждений да LINE **да**; `fortify-line` Оборудование рубежа да LINE; `disaster-response` Ликвидация последствий катастрофы да AREA; `radiation-chemical-protection` Защита от заражения да AREA; `evacuate-zone` Вывод сил из опасной зоны да AREA; `demolish-bridge` Подрыв моста да POINT **да** |

Всего 49 типов. Идентификаторы `evacuate-wounded` и `rotate-for-recovery` обязательны: на них опирается часть 06.

`AREA_TYPICAL_ACTION_IDS` (три типа без `ROUTE` и `LINE`): `DIRECTIONS` — `defend`, `attack`, `cover-flank`; `INTELLIGENCE` — `recon-area`, `satellite-tasking`, `confirm-contact`; `FIRES` — `artillery-fire-area`, `counter-battery`, `missile-strike-node`; `AIR_AND_AIR_DEFENSE` — `air-defense-cover`, `combat-air-patrol`, `air-strike`; `DRONES_AND_EW` — `drone-recon-sweep`, `ew-protect`, `ew-suppress`; `LOGISTICS` — `rotate-for-recovery`, `repair-equipment`, `redistribute-stocks`; `COMMUNICATIONS` — `relay-restore`, `comms-reroute`, `command-post-camouflage`; `ENGINEERING_AND_PROTECTION` — `disaster-response`, `radiation-chemical-protection`, `evacuate-zone`.

`AREA_SERVICES`: `DIRECTIONS` — `GROUND`, `SPECIAL`; `INTELLIGENCE` — `DRONES`, `SPECIAL`; `FIRES` — `MISSILE`, `ARTILLERY`; `AIR_AND_AIR_DEFENSE` — `AIR`, `AIR_DEFENSE`; `DRONES_AND_EW` — `DRONES`, `EW`; `LOGISTICS` — `LOGISTICS`; `COMMUNICATIONS` — `SIGNALS`; `ENGINEERING_AND_PROTECTION` — `ENGINEERS`, `PROTECTION`.

`DECISION_RULES` (учебное допущение `DEC-COMMAND-V1`; числа — решение плана, источника нет, поэтому строки `kind: "assumption"`):

```ts
export const DECISION_RULES = {
  assumptionId: 'DEC-COMMAND-V1',
  bounds:    { maxUnitShare: 0.25, maxResourceShare: 0.3, maxHorizonMinutes: 480 },          // по умолчанию, каждой области
  pools:     { sortiesPerReadyAircraft: 1, tonsPerReadyTruck: 10 },
  deadlines: { urgencyHorizonMinutes: 360, markDeadlineWithinMinutes: 30,
               eventTemplates: {
                 DAM_BREACH:    { area: 'ENGINEERING_AND_PROTECTION', title: 'Прорыв плотины и затопление района', deadlineAfterMinutes: 120, irreversibleAfterMinutes: 60 },
                 NPP_ACCIDENT:  { area: 'ENGINEERING_AND_PROTECTION', title: 'Авария на атомной станции', deadlineAfterMinutes: 90, irreversibleAfterMinutes: null },
                 SABOTAGE:      { area: 'LOGISTICS', title: 'Диверсия в тылу', deadlineAfterMinutes: 60, irreversibleAfterMinutes: null },
                 CHEMICAL_PLANT:{ area: 'ENGINEERING_AND_PROTECTION', title: 'Разрушение химического предприятия', deadlineAfterMinutes: 90, irreversibleAfterMinutes: null },
                 GRID_COLLAPSE: { area: 'COMMUNICATIONS', title: 'Обрушение энергосистемы', deadlineAfterMinutes: 120, irreversibleAfterMinutes: null },
               } },
  delivery:  { connectedMinutes: 5, degradedMinutes: 30, distortionProbability: 0.2, distortionOffsetDeg: 0.1 },
  forecast:  { maxHorizonMinutes: 480, arrivalRadiusKm: 2, defaultSpeedKmh: 20, degradedCommsFactor: 0.7, highLossesShare: 0.05, maxIndicators: 8 },
  conflicts: { roadProximityKm: 1, skyProximityKm: 20 },
  chain:     { junctionDeadlineMinutes: 120, neighborUrgencyBoost: 0.3 },
  variants:  { perSection: 3, resourceShare: 0.1 },
} as const;
```

`DECISION_NORM_ROWS`: `kshvi-decisions-bounds` → `bounds`, `kshvi-decisions-pools` → `pools`, `kshvi-decisions-deadlines` → `deadlines`, `kshvi-decisions-delivery` → `delivery`, `kshvi-decisions-forecast` → `forecast`, `kshvi-decisions-conflicts` → `conflicts`, `kshvi-decisions-chain` → `chain`, `kshvi-decisions-variants` → `variants`. Строка norms.json: `{ "id", "kind": "assumption", "module": "packages/kshvi/src/command/decisions/rules.ts", "title": "… (учебное допущение)", "source": "Учебное допущение DEC-COMMAND-V1", "parameters": <секция DECISION_RULES>, "description", "limitations": "Только проведение КШВИ; эмпирическая калибровка не выполнена" }`. Каталог типовых действий — не числовое правило и в norms.json не входит.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-decisions-catalog.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { ACTION_TYPES, AREA_TYPICAL_ACTION_IDS, DECISION_NORM_ROWS, DECISION_RULES, STAFF_AREAS, actionTypeById, actionTypesOfArea } from '../src/command';

describe('каталог типовых действий', () => {
  it('49 типов, идентификаторы уникальны, у каждой области не меньше четырёх', () => {
    expect(ACTION_TYPES).toHaveLength(49);
    expect(new Set(ACTION_TYPES.map(item => item.id)).size).toBe(49);
    for (const area of STAFF_AREAS) expect(actionTypesOfArea(area).length).toBeGreaterThanOrEqual(4);
  });
  it('титулы русские, без латиницы', () => {
    for (const item of ACTION_TYPES) expect(item.title).toMatch(/^[А-ЯЁ][^A-Za-z]*$/);
  });
  it('необратимые — ровно двенадцать', () => {
    expect(ACTION_TYPES.filter(item => item.irreversible).map(item => item.id).sort()).toEqual([
      'air-strike', 'artillery-fire-area', 'commit-second-echelon', 'commit-strategic-reserve', 'counter-battery', 'cross-river',
      'demolish-bridge', 'drone-strike', 'lay-obstacles', 'loitering-strike', 'missile-strike-node', 'mlrs-salvo',
    ]);
  });
  it('ракетный запас — только у ракетного удара; вылеты — только в авиации; подвоз — только в тыле', () => {
    expect(ACTION_TYPES.filter(item => item.resource === 'MISSILES').map(item => item.id)).toEqual(['missile-strike-node']);
    expect(ACTION_TYPES.filter(item => item.resource === 'SORTIES').every(item => item.area === 'AIR_AND_AIR_DEFENSE')).toBe(true);
    expect(ACTION_TYPES.filter(item => item.resource === 'SUPPLY_TONS').every(item => item.area === 'LOGISTICS')).toBe(true);
  });
  it('типы, на которые опирается часть 06, есть', () => {
    expect(actionTypeById('evacuate-wounded')).toMatchObject({ area: 'LOGISTICS', target: 'ROUTE' });
    expect(actionTypeById('rotate-for-recovery')).toMatchObject({ area: 'LOGISTICS', target: 'AREA' });
    expect(actionTypeById('нет-такого')).toBeNull();
  });
  it('типовые варианты области: три существующих типа своей области с целью точка, район или без цели', () => {
    for (const area of STAFF_AREAS) {
      const ids = AREA_TYPICAL_ACTION_IDS[area];
      expect(ids).toHaveLength(3);
      for (const id of ids) {
        const item = actionTypeById(id)!;
        expect(item.area).toBe(area);
        expect([null, 'POINT', 'AREA']).toContain(item.target);
      }
    }
  });
});

describe('нормативы решений', () => {
  it('каждая секция правил — строка norms.json с теми же числами', () => {
    const rows = (norms.modernEnvironment as Array<Record<string, unknown>>).filter(row => String(row.id).startsWith('kshvi-decisions-'));
    expect(rows.map(row => row.id).sort()).toEqual(Object.keys(DECISION_NORM_ROWS).sort());
    for (const row of rows) {
      expect(row.kind).toBe('assumption');
      expect(row.parameters).toEqual(DECISION_RULES[DECISION_NORM_ROWS[String(row.id)]!]);
    }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-decisions-catalog.test.ts`
Expected: FAIL — `ACTION_TYPES` не экспортирован.

- [ ] **Step 3: Implement `types.ts`, `rules.ts`, `action-types.ts`, `index.ts`** по таблицам выше; `ACTION_TYPES` — один массив в порядке таблицы, `actionTypeById` — по `Map`.

- [ ] **Step 4: Add `areaAssignments` and `'area.assigned'` to `OperationState`/`OperationFact`; add eight rows to `norms.json`.**

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-decisions-catalog.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS (фикстуры частей 01–03 не ломаются: новые поля необязательные, `areaAssignments` заводит `createOperation`).

- [ ] **Step 6: Commit**

```bash
git add packages/kshvi/src/command packages/sim/data/rules/norms.json packages/kshvi/tests/command-decisions-catalog.test.ts
git commit -m "КШВИ: типы решений, нормативы и каталог типовых действий областей штаба"
```

---

### Task 2: Границы областей, ресурсы, исполнимость, основания передачи

**Files:**
- Create: `packages/kshvi/src/command/decisions/geo.ts`, `bounds.ts`, `feasibility.ts`, `escalation.ts`
- Create: `packages/kshvi/tests/helpers/command-decisions-fixture.ts`
- Modify: `packages/kshvi/src/command/decisions/index.ts`
- Test: `packages/kshvi/tests/command-decisions-feasibility.test.ts`

**Interfaces:**
- Consumes: `ACTION_TYPES`, `AREA_SERVICES`, `DECISION_RULES` (задача 1); `OperationState`, `CommandUnit` (часть 02)
- Produces:
  - `geo.ts`: `distanceKm` не определяется здесь — это реэкспорт из `operation/geo.ts` части 02 (одна реализация на пакет); `function centroid(points: readonly LonLat[]): LonLat | null`; `function geometryPoints(geometry: DecisionGeometry | null): readonly LonLat[]`; `function geometryDistanceKm(a: DecisionGeometry, b: DecisionGeometry): number` — наименьшее расстояние между вершинами и отрезками (для `POINT`/`AREA` — по вершинам)
  - `bounds.ts`: `function defaultAreaBounds(sideId: string, area: StaffAreaId): AreaBounds` (доли и горизонт из `DECISION_RULES.bounds`, `allowedActionTypeIds` — все типы области); `function getAreaBounds(state: OperationState, sideId: string, area: StaffAreaId): AreaBounds` (записанные, иначе по умолчанию); `function resourcePool(state: OperationState, sideId: string, resource: NonNullable<ActionType['resource']>): number` — `MISSILES`: сумма `stocks.ammoSalvos` частей службы `MISSILE` (`null` считается 0 в сумме, но если у всех `null` — пул 0); `AMMO_SALVOS`: то же для `ARTILLERY`; `SORTIES`: сумма `equipment[*].ready` службы `AIR` × `pools.sortiesPerReadyAircraft`; `DRONES`: сумма `equipment[*].ready` службы `DRONES`; `SUPPLY_TONS`: сумма `equipment[*].ready` службы `LOGISTICS` × `pools.tonsPerReadyTruck`; `function resourceAvailable(state, sideId, resource, excludeDecisionId?: string): number` — пул минус `resourceAmount` решений стороны в статусах `ACCEPTED`…`EXECUTING` с тем же ресурсом; `function boundsIssues(state, decision): readonly FeasibilityIssue[]` — `OUT_OF_BOUNDS`, если тип не в `allowedActionTypeIds`, доля сил (`unitIds.length` / число частей стороны со службой из `AREA_SERVICES[area]`, а для `DIRECTIONS` — только части того же `directionId` секции) выше `maxUnitShare`, доля ресурса (`resourceAmount` / `resourcePool`) выше `maxResourceShare`, либо `forecast?.durationMinutes` выше `maxHorizonMinutes`
  - `feasibility.ts`: `const HARD_ISSUE_CODES: readonly FeasibilityIssue['code'][] = ['NO_UNITS', 'UNIT_BUSY', 'NO_RESOURCE', 'TOO_LATE', 'NO_TARGET']`; `function decisionFeasibility(state: OperationState, decision: AssembledDecision): readonly FeasibilityIssue[]` — проверки в порядке: `NO_UNITS` (пусто или единицы нет/не своей стороны/уничтожены: `personnel.strength <= 0`, при `needsUnits`), `NO_TARGET` (`target !== null` и `geometry === null` либо вид геометрии не совпал), `UNIT_BUSY` (часть в другом решении стороны в статусах `ACCEPTED`…`EXECUTING`, не в этом самом), `NO_RESOURCE` (`resourceAmount` пуст или > `resourceAvailable`), `NO_COMMS` (хоть одна часть `LOST`), `TOO_LATE` (секция `EVENT`/`JUNCTION` и `clock.now` + задержка доведения > `irreversibleAt ?? deadlineAt`, либо срок уже прошёл), затем `boundsIssues`. Тексты — по-русски с названием части или ресурса, например `Часть «1-я бригада» занята решением «Переход к обороне района»`
  - `escalation.ts`: `function requiredEscalation(state: OperationState, decision: AssembledDecision): readonly EscalationReason[]` — `OUT_OF_BOUNDS` (есть такая проблема исполнимости), `CONFLICT` (`conflictsWith` содержит решение **другой области**), `HIGH_LOSSES` (`forecast.lossesPersonnel` > `forecast.highLossesShare` × сумма `personnel.strength` частей решения), `JUNCTION_THREAT` (в стороне открыта секция `JUNCTION` с тем же `directionId`, что у секции решения); `DEADLINE` системой не требуется — только отметка офицера
- Фикстура `tests/helpers/command-decisions-fixture.ts` (задачи 2–9):

```ts
export const AT = '2030-01-01T06:00:00Z';
export function dUnit(over: Partial<CommandUnit> & Pick<CommandUnit, 'id' | 'sideId'>): CommandUnit;
// по умолчанию: BRIGADE, parentId null, directionId 'dir-n', service 'GROUND', position [30, 50], route null, speedKmh 20,
// personnel { strength: 3000, authorized: 3000, killed: 0, wounded: 0 }, equipment {}, stocks { fuelKm: 300, ammoSalvos: 10 }, morale 70, comms 'CONNECTED'
export function decisionOperation(units?: readonly CommandUnit[]): OperationState;
// createOperation({ sessionId: 's', mode: 'TEAM_VS_COMPUTER', seed: 'd', draft: { ...emptyPreparationDraft(AT), command } }), где command = defaultCommandScenario с directions
// dir-n, dir-s (red), dir-b (blue), objectives obj-n (dir-n), obj-s (dir-s), obj-b (dir-b) с deadlineAt 2030-01-02T06:00:00Z, tempo 24, checkpointEveryOperationalMinutes 300;
// единицы по умолчанию: red — r-n1, r-n2 (dir-n), r-s1 (dir-s), r-m1 (MISSILE, directionId null, ammoSalvos 10), r-a1 (AIR, equipment { su: { ready: 12, damaged: 0, destroyed: 0 } }), r-sig (SIGNALS);
// blue — b-1 (dir-b); units заменяются переданными целиком
export function officer(userId: string, area: StaffAreaId, sideId = 'red'): DecisionActor;   // role 'STAFF_OFFICER'
export const commander: DecisionActor;                                                     // userId 'cmd', role 'COMMANDER', sideId 'red', area null
export function withAssignment(state: OperationState, userId: string, areas: readonly StaffAreaId[], sideId = 'red'): OperationState;
export function draftOf(over: Partial<AssembledDecision> & Pick<AssembledDecision, 'sectionId' | 'actionTypeId' | 'unitIds'>): AssembledDecision;   // DRAFT, sideId 'red', startAt AT, geometry null, assembledBy officer 'o1' DIRECTIONS
export function stepMinutes(state: OperationState, minutes: number): OperationState;       // advanceOperation до clock.now + minutes
```

Фикстура `decisionOperation` в задаче 2 ещё не открывает секции (они приходят в задаче 3), поэтому тесты задачи 2 задают `sections` вручную через `draftOf` и `withSections(state, sections)`; фикстура объявляет и эту функцию.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-decisions-feasibility.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { decisionFeasibility, defaultAreaBounds, getAreaBounds, requiredEscalation, resourceAvailable, resourcePool } from '../src/command';
import { dUnit, decisionOperation, draftOf, withSections } from './helpers/command-decisions-fixture';

const dirSection = { id: 'sec:red:dir:dir-n', sideId: 'red', area: 'DIRECTIONS', directionId: 'dir-n', title: 'Направление «dir-n»', activeDecisionId: null,
  situation: [], deadlineAt: null, irreversibleAt: null, decisionIds: [], status: 'OPEN', decider: 'OFFICER', urgency: 0, kind: 'STANDING' } as const;

describe('границы и ресурсы', () => {
  it('по умолчанию: доли 0,25 и 0,3, горизонт 480 мин, все типы области', () => {
    expect(defaultAreaBounds('red', 'FIRES')).toMatchObject({ maxUnitShare: 0.25, maxResourceShare: 0.3, maxHorizonMinutes: 480 });
    expect(defaultAreaBounds('red', 'FIRES').allowedActionTypeIds).toContain('missile-strike-node');
    expect(getAreaBounds(decisionOperation(), 'red', 'FIRES')).toEqual(defaultAreaBounds('red', 'FIRES'));
  });
  it('пулы: ракеты — залпы ракетных частей; вылеты — исправные самолёты; пул вычитает принятые решения', () => {
    const state = decisionOperation();
    expect(resourcePool(state, 'red', 'MISSILES')).toBe(10);
    expect(resourcePool(state, 'red', 'SORTIES')).toBe(12);
    const busy = { ...state, decisions: { d1: draftOf({ id: 'd1', sectionId: 's', actionTypeId: 'missile-strike-node', unitIds: ['r-m1'], resourceAmount: 4, status: 'EXECUTING' }) } };
    expect(resourceAvailable(busy, 'red', 'MISSILES')).toBe(6);
    expect(resourceAvailable(busy, 'red', 'MISSILES', 'd1')).toBe(10);
  });
});

describe('исполнимость', () => {
  const base = () => withSections(decisionOperation(), [dirSection]);
  it('чистое решение — без проблем', () => {
    const decision = draftOf({ id: 'a', sectionId: dirSection.id, actionTypeId: 'defend', unitIds: ['r-n1'], geometry: { kind: 'AREA', coordinates: [[30, 50], [30.1, 50], [30.1, 50.1]] } });
    expect(decisionFeasibility(base(), decision)).toEqual([]);
  });
  it('нет сил, нет цели, часть занята, не хватает ресурса, нет связи', () => {
    const state = withSections({ ...decisionOperation([dUnit({ id: 'u1', sideId: 'red' }), dUnit({ id: 'u2', sideId: 'red', comms: 'LOST' }), dUnit({ id: 'm', sideId: 'red', service: 'MISSILE', stocks: { fuelKm: null, ammoSalvos: 2 } })]),
      decisions: { x: draftOf({ id: 'x', sectionId: dirSection.id, actionTypeId: 'attack', unitIds: ['u1'], status: 'EXECUTING' }) } }, [dirSection]);
    const codes = (d: Parameters<typeof decisionFeasibility>[1]) => decisionFeasibility(state, d).map(item => item.code);
    expect(codes(draftOf({ id: 'n', sectionId: dirSection.id, actionTypeId: 'defend', unitIds: [] }))).toContain('NO_UNITS');
    expect(codes(draftOf({ id: 't', sectionId: dirSection.id, actionTypeId: 'defend', unitIds: ['u2'] }))).toEqual(expect.arrayContaining(['NO_TARGET', 'NO_COMMS']));
    expect(codes(draftOf({ id: 'b', sectionId: dirSection.id, actionTypeId: 'attack', unitIds: ['u1'] }))).toContain('UNIT_BUSY');
    expect(codes(draftOf({ id: 'r', sectionId: dirSection.id, actionTypeId: 'missile-strike-node', unitIds: ['m'], resourceAmount: 5, geometry: { kind: 'POINT', coordinates: [[30, 50]] } }))).toContain('NO_RESOURCE');
  });
  it('выход за границы: доля сил выше предела — OUT_OF_BOUNDS и основание передачи', () => {
    const state = base();
    const decision = draftOf({ id: 'w', sectionId: dirSection.id, actionTypeId: 'defend', unitIds: ['r-n1', 'r-n2'], geometry: { kind: 'AREA', coordinates: [[30, 50], [30.1, 50], [30.1, 50.1]] } });
    expect(decisionFeasibility(state, decision).map(item => item.code)).toContain('OUT_OF_BOUNDS');   // 2 из 2 частей направления > 0,25
    expect(requiredEscalation(state, { ...decision, feasibility: decisionFeasibility(state, decision) })).toContain('OUT_OF_BOUNDS');
  });
  it('столкновение с другой областью и высокие потери требуют командующего; с той же областью — нет', () => {
    const state = base();
    const other = draftOf({ id: 'o', sectionId: dirSection.id, actionTypeId: 'defend', unitIds: ['r-n1'], assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' } });
    const withOther = { ...state, decisions: { o: other } };
    const mine = draftOf({ id: 'm', sectionId: dirSection.id, actionTypeId: 'defend', unitIds: ['r-n1'], conflictsWith: ['o'] });
    expect(requiredEscalation(withOther, mine)).toContain('CONFLICT');
    expect(requiredEscalation(withOther, { ...mine, conflictsWith: ['m2'] })).not.toContain('CONFLICT');
    expect(requiredEscalation(state, { ...mine, conflictsWith: [], forecast: { successProbability: 0.5, lossesPersonnel: 400, resourceSpent: 0, durationMinutes: 60, affectedIndicatorIds: [], affectedSectionIds: [] } })).toContain('HIGH_LOSSES');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-decisions-feasibility.test.ts`
Expected: FAIL — `defaultAreaBounds is not a function`.

- [ ] **Step 3: Implement `geo.ts`, `bounds.ts`, `feasibility.ts`, `escalation.ts` and the fixture.** Доля сил в `boundsIssues` берёт знаменатель по пулу сил области, как описано в Produces; `TOO_LATE` использует `deliveryDelayMinutes` из задачи 7 — в этой задаче принять задержку `DECISION_RULES.delivery.connectedMinutes`, в задаче 7 заменить вызовом `deliveryDelayMinutes(state, decision)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-decisions-feasibility.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/helpers/command-decisions-fixture.ts packages/kshvi/tests/command-decisions-feasibility.test.ts
git commit -m "КШВИ: границы областей, пулы ресурсов, проверка исполнимости и основания передачи"
```

---

### Task 3: Секции: генерация, срочность, сроки, гашение

**Files:**
- Create: `packages/kshvi/src/command/decisions/section-generator.ts`, `sections-system.ts`
- Modify: `packages/kshvi/src/command/operation/systems.ts` (вставка `SECTIONS_SYSTEM` с id `sections` на место, указанное в договоре: после `reports`, до `checkpoints`)
- Modify: файл `createOperation` — в конце `reconcileSections(state)`, чтобы первая секунда уже содержала секции
- Test: `packages/kshvi/tests/command-decisions-sections.test.ts`

**Interfaces:**
- Consumes: типы и `DECISION_RULES` (задача 1); `OperationEvent`, `StepContext` (части 02–03)
- Produces:
  - `function sectionId(sideId: string, kind: 'dir' | 'area' | 'event' | 'junction', key: string): string` — `sec:{sideId}:{kind}:{key}`
  - `function reconcileSections(state: OperationState, emit?: StepContext['emit']): OperationState` — один проход: открывает недостающие секции, обновляет `situation`, `deadlineAt`, `urgency`, `decider`, гасит, упорядочивает; пишет факты `section.opened` и `section.closed`
  - `const SECTIONS_SYSTEM: OperationSystem` (`id: 'sections'`, `step` вызывает `reconcileSections`)
  - `function eventSectionHint(event: OperationEvent): SectionHint | null` — `payload.section`, если это корректный `SectionHint`; иначе строка `DECISION_RULES.deadlines.eventTemplates[event.kind]`; иначе `null`
  - `function sectionUrgency(section: DecisionSection, now: string): number` — `0` у закрытых; иначе `clamp01(1 − minutesLeft / urgencyHorizonMinutes)`, `1` при `minutesLeft ≤ 0`, `0` при `deadlineAt === null`

Правила прохода (решения плана, спецификация 8.3):
1. **Секции направлений** (`kind: 'STANDING'`, область `DIRECTIONS`): по одной на каждое направление стороны из `scenario.directions`; `scope.unitIds` — части стороны с этим `directionId`; `situation`: «Частей на направлении» (ед.), «Укомплектованность» (%, среднее `strength/authorized`, `null` если нет частей), «Частей без связи» (ед.), «Срок задачи» (ISO ближайшего `objectives[].deadlineAt` направления, единица `null`). `deadlineAt` — `clock.nextCheckpointAt`. В секции заводится **действующее решение** `dec:{sideId}:standing:{directionId}` (статус `EXECUTING`, тип `attack`, `unitIds` = scope, `assembledBy: { userId: STANDING_DECISION_USER, role: 'AGENT', area: 'DIRECTIONS' }`, `startAt: clock.startAt`), его id — `activeDecisionId`.
2. **Секции областей** (`STANDING`): по одной на каждую область из `scenario.staffAreas`, кроме `DIRECTIONS`: `situation` по области — `FIRES`: «Ракетный запас» (`resourcePool MISSILES`, залп), «Артиллерийский запас» (`AMMO_SALVOS`, залп); `AIR_AND_AIR_DEFENSE`: «Вылетов в запасе» (`SORTIES`, вылет); `DRONES_AND_EW`: «Беспилотников в строю» (`DRONES`, ед.); `LOGISTICS`: «Запас хода» (среднее `fuelKm` известных, км; `null`, если ни у кого неизвестно); `INTELLIGENCE`: «Донесений без подтверждения» (число `Report` стороны с `contradictsReportId !== null` или `severity` не `ROUTINE`… — принять `contradictsReportId !== null`, ед.); `COMMUNICATIONS`: «Частей без связи» (ед.); `ENGINEERING_AND_PROTECTION`: «Открытых секций событий» (ед.). `deadlineAt` — `nextCheckpointAt`.
3. **Секции событий** (`kind: 'EVENT'`): для каждого события из `state.events` с `sideIds`, содержащим сторону, и `eventSectionHint(event) !== null`, если секции `sec:{side}:event:{event.id}` ещё нет: открывается с `area`, `directionId`, `title` из подсказки, `deadlineAt = event.at + deadlineAfterMinutes`, `irreversibleAt = event.at + irreversibleAfterMinutes` или `null`, `scope.unitIds = payload.affectedUnitIds ?? []`, `scope.nodeId = payload.nodeId ?? null`. Секция события, у которой `status` ещё `OPEN` и `clock.now > deadlineAt`, закрывается (`DECIDED`, `closedReason: 'LAPSED'`), а черновики и передачи в ней (`DRAFT`, `PROPOSED`, не типовые варианты) получают `REJECTED` с фактом `decision.rejected` (`payload.reason: 'LAPSED'`); действующее решение секции не трогается. Типовые варианты закрытой секции удаляются из `decisions`.
4. **Гашение:** секция становится `DEAD` (`closedReason: 'DEAD'`), если `scope.unitIds` непусто и все части уничтожены (`personnel.strength <= 0`), либо `scope.nodeId` входит в `payload.destroyedNodeIds` любого события стороны. Черновики `DEAD`-секции — `REJECTED` (`payload.reason: 'DEAD'`); действующее решение `FAILED`, если не завершено. Факт `section.closed` с `payload: { sectionId, reason }` пишется один раз.
5. **Кто решает:** `decider: 'COMMANDER'`, если в секции есть решение `PROPOSED` или секция `JUNCTION`; иначе `'OFFICER'`. `urgency` пересчитывается. Секции упорядочены: `urgency` по убыванию, затем `id`.
6. `STANDING`-секции не гаснут по сроку: после `nextCheckpointAt` срок просто сдвигается, черновики остаются.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-decisions-sections.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { eventSectionHint, reconcileSections, sectionUrgency } from '../src/command';
import { AT, decisionOperation, dUnit, draftOf, stepMinutes } from './helpers/command-decisions-fixture';

describe('секции', () => {
  it('первая секунда: секция на каждое направление стороны и на каждую область, кроме направлений', () => {
    const red = decisionOperation().sections.red!;
    expect(red.filter(item => item.area === 'DIRECTIONS').map(item => item.directionId).sort()).toEqual(['dir-n', 'dir-s']);
    expect(red.filter(item => item.kind === 'STANDING' && item.area !== 'DIRECTIONS')).toHaveLength(7);
    expect(decisionOperation().sections.blue!.filter(item => item.area === 'DIRECTIONS')).toHaveLength(1);
  });
  it('секция направления несёт действующее решение и обстановку с единицами', () => {
    const state = decisionOperation();
    const north = state.sections.red!.find(item => item.id === 'sec:red:dir:dir-n')!;
    expect(north.activeDecisionId).toBe('dec:red:standing:dir-n');
    expect(state.decisions['dec:red:standing:dir-n']).toMatchObject({ status: 'EXECUTING', unitIds: ['r-n1', 'r-n2'] });
    expect(north.situation).toContainEqual({ label: 'Частей на направлении', value: 2, unit: 'ед.' });
    expect(north.situation).toContainEqual({ label: 'Укомплектованность', value: 100, unit: '%' });
  });
  it('неизвестное остаётся неизвестным: нет сведений о ГСМ — запас хода null', () => {
    const state = decisionOperation([dUnit({ id: 'l', sideId: 'red', service: 'LOGISTICS', stocks: { fuelKm: null, ammoSalvos: null } })]);
    expect(state.sections.red!.find(item => item.area === 'LOGISTICS')!.situation).toContainEqual({ label: 'Запас хода', value: null, unit: 'км' });
  });
  it('событие открывает секцию со сроками; повторный проход её не дублирует', () => {
    const event = { id: 'ev1', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { affectedUnitIds: ['r-n1'] } };
    const state = reconcileSections({ ...decisionOperation(), events: [event] });
    const section = state.sections.red!.find(item => item.id === 'sec:red:event:ev1')!;
    expect(section).toMatchObject({ kind: 'EVENT', area: 'ENGINEERING_AND_PROTECTION', deadlineAt: '2030-01-01T08:00:00.000Z', irreversibleAt: '2030-01-01T07:00:00.000Z', status: 'OPEN' });
    expect(reconcileSections(state).sections.red!.filter(item => item.id === section.id)).toHaveLength(1);
    expect(eventSectionHint({ ...event, kind: 'нет-в-таблице' })).toBeNull();
  });
  it('срок короче контрольной точки: после deadlineAt секция события закрыта, черновик отклонён, действующее решение живёт', () => {
    const event = { id: 'ev1', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { affectedUnitIds: ['r-n1'] } };
    let state = reconcileSections({ ...decisionOperation(), events: [event] });
    state = { ...state, decisions: { ...state.decisions, dr: draftOf({ id: 'dr', sectionId: 'sec:red:event:ev1', actionTypeId: 'disaster-response', unitIds: ['r-sig'] }) } };
    state = stepMinutes(state, 130);   // до 08:10 — раньше контрольной точки в 11:00
    expect(state.sections.red!.find(item => item.id === 'sec:red:event:ev1')).toMatchObject({ status: 'DECIDED', closedReason: 'LAPSED' });
    expect(state.decisions.dr!.status).toBe('REJECTED');
    expect(state.journal).toContainEqual(expect.objectContaining({ type: 'decision.rejected', payload: expect.objectContaining({ decisionId: 'dr', reason: 'LAPSED' }) }));
    expect(state.sections.red!.find(item => item.id === 'sec:red:dir:dir-n')!.activeDecisionId).toBe('dec:red:standing:dir-n');
  });
  it('узел уничтожен — секция DEAD один раз, факт section.closed', () => {
    const event = { id: 'ev2', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { nodeId: 'bridge-1', destroyedNodeIds: ['bridge-1'] } };
    const state = stepMinutes(reconcileSections({ ...decisionOperation(), events: [event] }), 10);
    expect(state.sections.red!.find(item => item.id === 'sec:red:event:ev2')).toMatchObject({ status: 'DEAD', closedReason: 'DEAD' });
    expect(state.journal.filter(fact => fact.type === 'section.closed' && fact.payload.sectionId === 'sec:red:event:ev2')).toHaveLength(1);
  });
  it('стоячие секции не гаснут по сроку и сдвигают срок за контрольной точкой; порядок — по срочности', () => {
    const state = stepMinutes(decisionOperation(), 320);   // за точку в 11:00
    const dir = state.sections.red!.find(item => item.id === 'sec:red:dir:dir-n')!;
    expect(dir.status).toBe('OPEN');
    expect(Date.parse(dir.deadlineAt!)).toBeGreaterThan(Date.parse(state.clock.now));
    const urgencies = state.sections.red!.map(item => item.urgency);
    expect(urgencies).toEqual([...urgencies].sort((a, b) => b - a));
  });
  it('срочность: час до срока из шести — 0,83; срок прошёл — 1; срока нет — 0', () => {
    const section = { deadlineAt: '2030-01-01T07:00:00Z', status: 'OPEN' } as never;
    expect(sectionUrgency(section, AT)).toBeCloseTo(0.8333, 3);
    expect(sectionUrgency(section, '2030-01-01T07:30:00Z')).toBe(1);
    expect(sectionUrgency({ deadlineAt: null, status: 'OPEN' } as never, AT)).toBe(0);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-decisions-sections.test.ts`
Expected: FAIL — `reconcileSections is not a function`.

- [ ] **Step 3: Implement `section-generator.ts` (чистые построители секций и `situation`) и `sections-system.ts` (`reconcileSections`, `SECTIONS_SYSTEM`, `sectionUrgency`, `eventSectionHint`); вставить систему в `OPERATION_SYSTEMS`; вызвать `reconcileSections` из `createOperation`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-decisions-sections.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS (прежние тесты частей 02–03 не требуют, чтобы `sections` были пусты; если требуют — исправить ожидание на «пустое до первой секунды» и записать в сообщении коммита).

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-decisions-sections.test.ts
git commit -m "КШВИ: секции решений по направлениям, областям и событиям со сроками и гашением"
```

---

### Task 4: Столкновения решений

**Files:**
- Create: `packages/kshvi/src/command/decisions/conflicts.ts`
- Modify: `packages/kshvi/src/command/decisions/index.ts`
- Test: `packages/kshvi/tests/command-decisions-conflicts.test.ts`

**Interfaces:**
- Consumes: `resourceAvailable`, `resourcePool`, `geometryDistanceKm` (задача 2); `ConflictKind`, `TYPICAL_VARIANT_USER` (задача 1)
- Produces:
  - `type DecisionConflict = Readonly<{ otherId: string; kinds: readonly ConflictKind[] }>`
  - `function detectConflicts(state: OperationState, decision: AssembledDecision): readonly DecisionConflict[]` — сравнение с решениями **той же стороны** в статусах `DRAFT`, `PROPOSED`, `ACCEPTED`, `SENT`, `DELIVERED`, `EXECUTING`, кроме себя, типовых вариантов (`assembledBy.userId === TYPICAL_VARIANT_USER`) и действующих решений секций (`STANDING_DECISION_USER`); порядок — по `otherId`

Виды столкновения (раздел 5а.3, 9 п. 4):
- `UNITS` — общие `unitIds`;
- `RESOURCE` — у обоих `resourceAmount` и один `resource` типа действия, и сумма `resourceAmount` обоих больше `resourceAvailable(state, side, resource, исключая оба id)`;
- `SKY` — оба типа действия из группы неба (`resource` `SORTIES` или `DRONES`, либо id `air-defense-cover`, `air-defense-infrastructure`, `ew-suppress`), геометрии обоих есть и `geometryDistanceKm ≤ conflicts.skyProximityKm`, а окна `startAt … startAt + forecast.durationMinutes` (без прогноза — `forecast.maxHorizonMinutes`) пересекаются;
- `ROAD` — геометрии обоих `ROUTE` и `geometryDistanceKm ≤ conflicts.roadProximityKm`, окна пересекаются.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-decisions-conflicts.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { detectConflicts } from '../src/command';
import { decisionOperation, draftOf } from './helpers/command-decisions-fixture';

const area = { kind: 'AREA', coordinates: [[30, 50], [30.1, 50], [30.1, 50.1]] } as const;
const route = (lat: number) => ({ kind: 'ROUTE', coordinates: [[30, lat], [30.5, lat]] }) as const;
const state = decisionOperation();
const at = (list: ReturnType<typeof draftOf>[]) => ({ ...state, decisions: Object.fromEntries(list.map(item => [item.id, item])) });

describe('столкновения', () => {
  it('два офицера собирают одну часть — оба черновика видят друг друга по UNITS', () => {
    const a = draftOf({ id: 'a', sectionId: 's', actionTypeId: 'defend', unitIds: ['r-n1'], assembledBy: { userId: 'o1', role: 'STAFF_OFFICER', area: 'DIRECTIONS' } });
    const b = draftOf({ id: 'b', sectionId: 's', actionTypeId: 'cover-flank', unitIds: ['r-n1', 'r-n2'], assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'DIRECTIONS' } });
    expect(detectConflicts(at([a, b]), a)).toEqual([{ otherId: 'b', kinds: ['UNITS'] }]);
    expect(detectConflicts(at([a, b]), b)).toEqual([{ otherId: 'a', kinds: ['UNITS'] }]);
  });
  it('один ракетный запас на два удара — RESOURCE; влезают оба — нет', () => {
    const strike = (id: string, amount: number) => draftOf({ id, sectionId: 's', actionTypeId: 'missile-strike-node', unitIds: [], resourceAmount: amount, geometry: { kind: 'POINT', coordinates: [[31, 50]] } });
    expect(detectConflicts(at([strike('m1', 6), strike('m2', 6)]), strike('m1', 6)).map(item => item.kinds)).toEqual([['RESOURCE']]);
    expect(detectConflicts(at([strike('m1', 4), strike('m2', 4)]), strike('m1', 4))).toEqual([]);
  });
  it('одно небо: два вылета над близкими районами в одно окно — SKY; далеко — нет', () => {
    const sortie = (id: string, g: typeof area) => draftOf({ id, sectionId: 's', actionTypeId: 'combat-air-patrol', unitIds: [], resourceAmount: 1, geometry: g });
    const far = { kind: 'AREA', coordinates: [[40, 50], [40.1, 50], [40.1, 50.1]] } as const;
    expect(detectConflicts(at([sortie('s1', area), sortie('s2', area)]), sortie('s1', area)).map(item => item.kinds)).toEqual([['SKY']]);
    expect(detectConflicts(at([sortie('s1', area), sortie('s2', far)]), sortie('s1', area))).toEqual([]);
  });
  it('одна дорога: два маршрута в километре — ROAD', () => {
    const convoy = (id: string, lat: number) => draftOf({ id, sectionId: 's', actionTypeId: 'supply-convoy', unitIds: [], resourceAmount: 10, geometry: route(lat) });
    expect(detectConflicts(at([convoy('c1', 50), convoy('c2', 50.005)]), convoy('c1', 50)).map(item => item.kinds)).toEqual([['ROAD']]);
    expect(detectConflicts(at([convoy('c1', 50), convoy('c2', 50.5)]), convoy('c1', 50))).toEqual([]);
  });
  it('не сравниваются: отклонённые, чужая сторона, типовые варианты, действующие решения', () => {
    const me = draftOf({ id: 'a', sectionId: 's', actionTypeId: 'defend', unitIds: ['r-n1'] });
    const others = [
      draftOf({ id: 'r', sectionId: 's', actionTypeId: 'defend', unitIds: ['r-n1'], status: 'REJECTED' }),
      draftOf({ id: 'e', sectionId: 's', actionTypeId: 'defend', unitIds: ['r-n1'], sideId: 'blue' }),
      draftOf({ id: 't', sectionId: 's', actionTypeId: 'defend', unitIds: ['r-n1'], assembledBy: { userId: 'system:typical', role: 'AGENT', area: 'DIRECTIONS' } }),
      draftOf({ id: 'st', sectionId: 's', actionTypeId: 'attack', unitIds: ['r-n1'], status: 'EXECUTING', assembledBy: { userId: 'system:standing', role: 'AGENT', area: 'DIRECTIONS' } }),
    ];
    expect(detectConflicts(at([me, ...others]), me)).toEqual([]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-decisions-conflicts.test.ts`
Expected: FAIL — `detectConflicts is not a function`.

- [ ] **Step 3: Implement `detectConflicts` in `conflicts.ts`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-decisions-conflicts.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-decisions-conflicts.test.ts
git commit -m "КШВИ: столкновения решений по силам, ресурсу, небу и дороге"
```

---

### Task 5: Прогноз решения и типовые варианты секции

**Files:**
- Create: `packages/kshvi/src/command/decisions/forecast.ts`, `evaluate.ts`, `typical-variants.ts`
- Modify: `packages/kshvi/src/command/decisions/sections-system.ts` (после `reconcileSections` — `ensureTypicalVariants`)
- Test: `packages/kshvi/tests/command-decisions-forecast.test.ts`

**Interfaces:**
- Consumes: `simulateAhead`, `computeIndicators` (часть 03, 02); `decisionFeasibility`, `detectConflicts`, `getAreaBounds` (задачи 2, 4); `reconcileSections` (задача 3)
- Produces:
  - `function forecastDecision(state: OperationState, decision: AssembledDecision, conflictsWith: readonly string[]): DecisionForecast` — два прогона `simulateAhead(state, H, …)`: базовый (без решения) и с решением `{ ...decision, status: 'ACCEPTED' }`; `H = min(bounds.maxHorizonMinutes, forecast.maxHorizonMinutes)`; ГСЧ и журнал `simulateAhead` не трогают состояние
    - `lossesPersonnel` = рост `killed + wounded` по частям решения (с решением) минус тот же рост (без), не меньше 0;
    - `resourceSpent` = `resourceAmount ?? 0`;
    - `durationMinutes` = `round(max по частям distanceKm(position, ближайшая точка геометрии) / (speedKmh ?? defaultSpeedKmh) × 60 + задержка доведения)`, без геометрии — `delivery.connectedMinutes`;
    - `successProbability` = `clamp01(arrivalShare × commsFactor × (1 − lossShare))`: `arrivalShare` — доля частей, у которых в прогоне с решением положение в `arrivalRadiusKm` от геометрии (без геометрии или без сил — 1); `commsFactor` — среднее по частям: `CONNECTED` 1, `DEGRADED` `degradedCommsFactor`, `LOST` 0 (без сил — 1); `lossShare` — потери / сумма `personnel.strength` частей;
    - `affectedIndicatorIds` — до `maxIndicators` показателей стороны с наибольшим относительным отличием `computeIndicators` двух прогонов (только отличающиеся, известные в обоих);
    - `affectedSectionIds` — секции стороны, чьи `scope.unitIds` пересекают `unitIds`, плюс секции решений из `conflictsWith`, без секции самого решения; по порядку id
  - `function evaluateDecision(state: OperationState, decision: AssembledDecision): AssembledDecision` — конвейер: `conflictsWith`/`conflictKinds` (`detectConflicts`) → `feasibility` (`decisionFeasibility` по решению с новыми `conflictsWith`) → `forecast` (`forecastDecision`, затем `feasibility` пересчитывается ещё раз, потому что `boundsIssues` читает `durationMinutes`); `escalationReasons` не меняет
  - `function typicalVariantId(sectionId: string, actionTypeId: string): string` — `var:{sectionId}:{actionTypeId}`
  - `function ensureTypicalVariants(state: OperationState): OperationState` — для каждой `OPEN` секции стороны без закрытия: до `variants.perSection` решений `DRAFT` (id `typicalVariantId`, `assembledBy: { userId: TYPICAL_VARIANT_USER, role: 'AGENT', area: section.area }`) по `AREA_TYPICAL_ACTION_IDS[section.area]` в порядке списка; `unitIds` — части `scope.unitIds` (для `STANDING`-секции области — части стороны со службой из `AREA_SERVICES[area]`), не превышающие `maxUnitShare` (первые по `id`) при `needsUnits`; `geometry`: `POINT` — точка (`hint.target` либо центр `unitIds`), `AREA` — квадрат ±0,05° вокруг этой точки, иначе `null`; `startAt = clock.now`; `resourceAmount` = `floor(resourceAvailable × variants.resourceShare)` для типов с ресурсом, иначе `null`; затем `evaluateDecision`. Уже существующие варианты не пересоздаются; варианты вымершей или закрытой секции удалены (задача 3). Секция получает варианты в `decisionIds`

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-decisions-forecast.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { ensureTypicalVariants, evaluateDecision, forecastDecision, typicalVariantId } from '../src/command';
import { decisionOperation, dUnit, draftOf } from './helpers/command-decisions-fixture';

const target = { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] } as const;

describe('прогноз решения', () => {
  it('часть, успевающая к цели, даёт вероятность выше, чем часть без связи', () => {
    const state = decisionOperation([dUnit({ id: 'ok', sideId: 'red', position: [30, 50.1] }), dUnit({ id: 'dead', sideId: 'red', position: [30, 50.1], comms: 'LOST' })]);
    const make = (id: string) => draftOf({ id: `d-${id}`, sectionId: 'sec:red:dir:dir-n', actionTypeId: 'attack', unitIds: [id], geometry: target });
    const good = forecastDecision(state, make('ok'), []);
    const bad = forecastDecision(state, make('dead'), []);
    expect(good.successProbability).toBeGreaterThan(0.5);
    expect(bad.successProbability).toBe(0);
    expect(good.durationMinutes).toBeGreaterThan(0);
  });
  it('прогноз не меняет состояние и не пишет журнал', () => {
    const state = decisionOperation();
    const before = JSON.stringify(state);
    forecastDecision(state, draftOf({ id: 'd', sectionId: 'sec:red:dir:dir-n', actionTypeId: 'attack', unitIds: ['r-n1'], geometry: target }), []);
    expect(JSON.stringify(state)).toBe(before);
  });
  it('секции из столкновения попадают в задетые; сама секция — нет', () => {
    const state = decisionOperation();
    const other = draftOf({ id: 'o', sectionId: 'sec:red:area:FIRES', actionTypeId: 'artillery-fire-area', unitIds: ['r-n1'], assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' } });
    const forecast = forecastDecision({ ...state, decisions: { ...state.decisions, o: other } }, draftOf({ id: 'd', sectionId: 'sec:red:dir:dir-n', actionTypeId: 'attack', unitIds: ['r-n1'], geometry: target }), ['o']);
    expect(forecast.affectedSectionIds).toContain('sec:red:area:FIRES');
    expect(forecast.affectedSectionIds).not.toContain('sec:red:dir:dir-n');
  });
  it('конвейер: столкновение, исполнимость и прогноз заполнены; границы читают прогноз', () => {
    const state = decisionOperation();
    const other = draftOf({ id: 'o', sectionId: 'sec:red:dir:dir-n', actionTypeId: 'defend', unitIds: ['r-n1'], geometry: target });
    const result = evaluateDecision({ ...state, decisions: { ...state.decisions, o: other } }, draftOf({ id: 'd', sectionId: 'sec:red:dir:dir-n', actionTypeId: 'attack', unitIds: ['r-n1'], geometry: target }));
    expect(result.conflictsWith).toEqual(['o']);
    expect(result.conflictKinds).toEqual({ o: ['UNITS'] });
    expect(result.forecast).not.toBeNull();
  });
});

describe('типовые варианты', () => {
  it('у каждой открытой секции — три варианта своей области, собранные системой и с прогнозом', () => {
    const state = ensureTypicalVariants(decisionOperation());
    const fires = state.sections.red!.find(item => item.id === 'sec:red:area:FIRES')!;
    expect(fires.decisionIds).toEqual(expect.arrayContaining(['artillery-fire-area', 'counter-battery', 'missile-strike-node'].map(id => typicalVariantId(fires.id, id))));
    const variant = state.decisions[typicalVariantId(fires.id, 'missile-strike-node')]!;
    expect(variant).toMatchObject({ status: 'DRAFT', resourceAmount: 1, assembledBy: { userId: 'system:typical', area: 'FIRES' } });   // floor(10 × 0,1)
    expect(variant.forecast).not.toBeNull();
  });
  it('повторный вызов варианты не дублирует', () => {
    const once = ensureTypicalVariants(decisionOperation());
    expect(Object.keys(ensureTypicalVariants(once).decisions)).toEqual(Object.keys(once.decisions));
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-decisions-forecast.test.ts`
Expected: FAIL — `forecastDecision is not a function`.

- [ ] **Step 3: Implement `forecast.ts`, `evaluate.ts`, `typical-variants.ts`; вызвать `ensureTypicalVariants` в конце `reconcileSections`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-decisions-*.test.ts`
Expected: PASS (тесты задач 1–4 не ломаются присутствием типовых вариантов: `detectConflicts` их пропускает; тест порядка ключей `decisions` в задаче 3 сверяет только `dec:red:standing:*`).

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-decisions-forecast.test.ts
git commit -m "КШВИ: прогноз решения через simulateAhead и типовые варианты секций"
```

---

### Task 6: Команды решений: сборка, передача, принятие, возврат, границы

**Files:**
- Create: `packages/kshvi/src/command/decisions/parse-command.ts`, `actor.ts`, `apply-command.ts`
- Create (если нет, см. «Входы»): `packages/kshvi/src/command/operation/facts.ts`
- Modify: `replayOperation` (часть 02) — факты решений применяются как входы
- Modify: `packages/kshvi/src/command/decisions/evaluate.ts` — `refreshOpenDecisions`
- Test: `packages/kshvi/tests/command-decisions-apply.test.ts`

**Interfaces:**
- Consumes: `evaluateDecision`, `requiredEscalation`, `HARD_ISSUE_CODES`, `getAreaBounds`, `reconcileSections` (задачи 2–5)
- Produces:
  - `function parseDecisionCommand(body: unknown): DecisionCommand` — строгий разбор: неизвестное поле на любом уровне — `Error('Неизвестное поле «…» в команде решения')`; строки — только идентификаторы `/^[\p{L}\p{N}:_.\-]{1,96}$/u` (пробел и перевод строки отклоняются), даты — ISO с `Z`, координаты — `[lon, lat]` в `[-180, 180] × [-90, 90]`, не больше 64 точек, числа конечные и неотрицательные; `assembledBy` принимается с ключами `userId`, `role`, `area` (значения заменяет сервер, но форма проверяется); `AreaBounds` — доли в `[0, 1]`, `maxHorizonMinutes` в `[5, 1440]`, `allowedActionTypeIds` из `ACTION_TYPES`
  - `type DecisionIdentity = Readonly<{ userId: string; role: string | null; sideId: string }>`; `function resolveDecisionActor(state: OperationState, command: DecisionCommand, identity: DecisionIdentity): DecisionActor` — `role` `COMMANDER` → актёр с `area: null`; `STAFF_OFFICER` → область: для `assemble` — `draft.assembledBy.area`, для остальных — `decisions[decisionId].assembledBy.area`; область должна входить в `areaAssignments[sideId]` пользователя, иначе `Error('403: Область не закреплена за офицером')`; любая другая роль — `Error('403: Роль не участвует в командовании')`; команды `return`, `setBounds`, `assignAreas` офицеру — `Error('403: Команда доступна только командующему')`
  - `function applyDecisionCommand(state, command, actor, meta?: Readonly<{ requestId?: string }>): OperationState` — сигнатура договора плюс необязательный `meta`; всё ниже — поведение
  - `function refreshOpenDecisions(state: OperationState, sideId: string): OperationState` — `evaluateDecision` для каждого решения стороны в `DRAFT`/`PROPOSED` (включая типовые варианты) и пересчёт `sections.*.decider`/`urgency`
  - `function appendOperationFact(state, fact)` (если нет)

Поведение `applyDecisionCommand` (везде: решение другой стороны — `Error('Решение не найдено')`; операция `COMPLETED` — `Error('Операция завершена: состояние не изменяется')`; после каждой команды — `refreshOpenDecisions`; факт пишется с `at = clock.now`, `sideId = actor.sideId`, `payload: { command, actor, requestId, … }`):
- **`assemble`** → `decision.assembled`. `assembledBy` перезаписывается: `userId` и `role` из `actor`, `area` — `draft.assembledBy.area` (офицер — только своя, она проверена в `resolveDecisionActor`; командующий — `section.area`). Секция должна существовать, быть стороны актёра и `OPEN`; её область должна совпасть с `assembledBy.area` офицера (`403: Секция другой области`). Тип действия — из каталога и области секции. `id` не задан — `dec:{sideId}:{n}` (n — следующий по номеру среди `dec:{sideId}:*`). `id` задан и существует: допустимо только пока `DRAFT`, не типовой вариант и область актёра совпадает с областью автора — решение пересобирается на месте (`Error('Решение в состоянии … не редактируется')` иначе). Результат — `DRAFT`, `evaluateDecision`, `escalationReasons: []`; секция получает id в `decisionIds`.
- **`propose`** → `decision.proposed`. Только `DRAFT` (не типовой вариант), только офицер-автор области. `reasons` непусты, из набора `EscalationReason`; хранятся `reasons ∪ requiredEscalation`. Статус `PROPOSED`; `section.decider = 'COMMANDER'`. Командующий передавать не может (`403`).
- **`accept`** → `decision.accepted`. Из `DRAFT` или `PROPOSED`; `acceptedBy = actor.userId`. Для секций `EVENT`/`JUNCTION` после `deadlineAt` — `Error('Срок выбора истёк: состояние секции не позволяет принять решение')`. Жёсткие проблемы исполнимости (`HARD_ISSUE_CODES`) блокируют принятие для всех: `Error('Решение неисполнимо: …тексты проблем…')`. Офицер: принимает только решение своей области, не типовой вариант чужой области, и только если `requiredEscalation` пуст, иначе `Error('403: Решение выходит за границы области: передайте командующему')`. Командующий принимает всё, включая `OUT_OF_BOUNDS`. Принятие типового варианта: `assembledBy` остаётся системным (в разборе видно «типовой вариант»), `acceptedBy` — принявший. Статус `ACCEPTED`; `PROPOSED`-решения того же автора и секции с теми же `unitIds` не отклоняются — столкновения покажет `refreshOpenDecisions`.
- **`reject`** → `decision.rejected`. Офицер — только `DRAFT`/`PROPOSED` своей области (не типовой вариант); командующий — любое решение стороны до `DONE`, кроме необратимого: решение `EXECUTING` типа с `irreversible` либо действующее решение секции после её `irreversibleAt` — `Error('Решение необратимо: состояние не позволяет отменить')`. Исполняемое решение отменяется со статусом `REJECTED`, `dispatch` сохраняется, силы освобождает система `decision-execution` (задача 7).
- **`return`** → `decision.rejected` с `payload.returned = true`. Командующий, `PROPOSED` → `DRAFT`, `escalationReasons = []`, границы `bounds` записываются как при `setBounds`; `bounds.sideId` обязан совпасть с `actor.sideId` (`403` иначе) и `bounds.area` — с областью секции решения.
- **`setBounds`** → `area.bounds`. Командующий; `bounds.sideId === actor.sideId`; запись заменяет прежнюю границу той же области в `areaBounds[sideId]`.
- **`assignAreas`** → `area.assigned`. Командующий; заменяет закреплённые области пользователя в `areaAssignments[sideId]`; пустой список снимает закрепление; области — из `scenario.staffAreas`.
- Повтор по журналу: факты `decision.assembled`, `decision.proposed`, `decision.accepted`, `decision.rejected`, `area.bounds`, `area.assigned` — входы `replayOperation`: она вызывает `applyDecisionCommand(state, payload.command, payload.actor, { requestId })` в порядке журнала между шагами времени и сверяет, что записанные факты совпали.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-decisions-apply.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { advanceOperation, applyDecisionCommand, parseDecisionCommand, replayOperation, resolveDecisionActor } from '../src/command';
import { AT, commander, decisionOperation, draftOf, officer, stepMinutes, withAssignment } from './helpers/command-decisions-fixture';

const area = { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] } as const;
const north = 'sec:red:dir:dir-n';
const o1 = officer('o1', 'DIRECTIONS');
const setup = () => withAssignment(withAssignment(decisionOperation(), 'o1', ['DIRECTIONS']), 'o2', ['FIRES']);
const assemble = (state: ReturnType<typeof setup>, actor = o1, over: Record<string, unknown> = {}) => applyDecisionCommand(state, { type: 'assemble', draft: {
  sectionId: north, actionTypeId: 'defend', unitIds: ['r-n1'], geometry: area, startAt: AT, resourceAmount: null,
  assembledBy: { userId: 'ignored', role: 'COMMANDER', area: 'DIRECTIONS' }, escalationReasons: [], ...over } } as never, actor);

describe('сборка', () => {
  it('черновик собирается на сервере с прогнозом и исполнимостью; автор — из актёра, не из тела', () => {
    const state = assemble(setup());
    const decision = Object.values(state.decisions).find(item => item.assembledBy.userId === 'o1')!;
    expect(decision).toMatchObject({ status: 'DRAFT', sideId: 'red', assembledBy: { userId: 'o1', role: 'STAFF_OFFICER', area: 'DIRECTIONS' }, feasibility: [] });
    expect(decision.forecast).not.toBeNull();
    expect(state.sections.red!.find(item => item.id === north)!.decisionIds).toContain(decision.id);
    expect(state.journal.at(-1)).toMatchObject({ type: 'decision.assembled', sideId: 'red', payload: { decisionId: decision.id } });
  });
  it('черновик переживает ход времени и пересборку на месте', () => {
    let state = assemble(setup());
    const id = Object.values(state.decisions).find(item => item.assembledBy.userId === 'o1')!.id;
    state = stepMinutes(state, 60);
    expect(state.decisions[id]!.status).toBe('DRAFT');
    state = assemble(state, o1, { id, unitIds: ['r-n2'] });
    expect(state.decisions[id]).toMatchObject({ status: 'DRAFT', unitIds: ['r-n2'] });
  });
  it('два офицера собирают одну часть — конфликт у обоих до принятия любого', () => {
    let state = withAssignment(setup(), 'o3', ['DIRECTIONS']);
    state = assemble(state, o1, { id: 'dec:red:a' });
    state = assemble(state, officer('o3', 'DIRECTIONS'), { id: 'dec:red:b', actionTypeId: 'cover-flank' });
    expect(state.decisions['dec:red:a']!.conflictsWith).toEqual(['dec:red:b']);
    expect(state.decisions['dec:red:b']!.conflictsWith).toEqual(['dec:red:a']);
  });
  it('секция другой области и чужая область офицера — 403; офицер без закрепления — 403', () => {
    const state = setup();
    expect(() => assemble(state, officer('o2', 'FIRES'), { assembledBy: { userId: 'x', role: 'STAFF_OFFICER', area: 'FIRES' } })).toThrow('403');
    expect(() => resolveDecisionActor(state, { type: 'assemble', draft: { assembledBy: { area: 'FIRES' } } } as never, { userId: 'o1', role: 'STAFF_OFFICER', sideId: 'red' })).toThrow('403: Область не закреплена');
    expect(() => resolveDecisionActor(state, { type: 'setBounds' } as never, { userId: 'o1', role: 'STAFF_OFFICER', sideId: 'red' })).toThrow('403: Команда доступна только командующему');
    expect(() => resolveDecisionActor(state, { type: 'accept', decisionId: 'x' } as never, { userId: 'o1', role: 'DIRECTOR', sideId: 'red' })).toThrow('403: Роль не участвует');
  });
});

describe('передача и принятие', () => {
  it('офицер принимает решение в границах', () => {
    let state = assemble(setup(), o1, { id: 'dec:red:a' });
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:a' }, o1);
    expect(state.decisions['dec:red:a']).toMatchObject({ status: 'ACCEPTED', acceptedBy: 'o1' });
  });
  it('офицер не может принять решение вне границ; передаёт командующему с основаниями; командующий принимает', () => {
    let state = assemble(setup(), o1, { id: 'dec:red:w', unitIds: ['r-n1', 'r-n2'] });   // 2 из 2 частей направления
    expect(state.decisions['dec:red:w']!.feasibility.map(item => item.code)).toContain('OUT_OF_BOUNDS');
    expect(() => applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:w' }, o1)).toThrow('403: Решение выходит за границы области');
    state = applyDecisionCommand(state, { type: 'propose', decisionId: 'dec:red:w', reasons: ['DEADLINE'] }, o1);
    expect(state.decisions['dec:red:w']).toMatchObject({ status: 'PROPOSED', escalationReasons: expect.arrayContaining(['DEADLINE', 'OUT_OF_BOUNDS']) });
    expect(state.sections.red!.find(item => item.id === north)!.decider).toBe('COMMANDER');
    expect(() => applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:w' }, o1)).toThrow('403');
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:w' }, commander);
    expect(state.decisions['dec:red:w']).toMatchObject({ status: 'ACCEPTED', acceptedBy: 'cmd' });
  });
  it('столкновение с чужой областью и высокие потери — тоже 403 для офицера', () => {
    let state = assemble(setup(), o1, { id: 'dec:red:a' });
    state = { ...state, decisions: { ...state.decisions, 'dec:red:f': draftOf({ id: 'dec:red:f', sectionId: 'sec:red:area:FIRES', actionTypeId: 'artillery-fire-area', unitIds: ['r-n1'], assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' } }) } };
    state = assemble(state, o1, { id: 'dec:red:a' });   // пересборка пересчитывает столкновения
    expect(state.decisions['dec:red:a']!.conflictsWith).toEqual(['dec:red:f']);
    expect(() => applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:a' }, o1)).toThrow('403');
  });
  it('второе решение на ту же часть после принятия первого неисполнимо (UNIT_BUSY) даже для командующего', () => {
    let state = assemble(setup(), o1, { id: 'dec:red:a' });
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:a' }, o1);
    state = assemble(state, o1, { id: 'dec:red:b', actionTypeId: 'cover-flank' });
    expect(state.decisions['dec:red:b']!.feasibility.map(item => item.code)).toContain('UNIT_BUSY');
    expect(() => applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:b' }, commander)).toThrow('Решение неисполнимо');
  });
  it('решение другой стороны — не найдено', () => {
    const state = assemble(setup(), o1, { id: 'dec:red:a' });
    expect(() => applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:a' }, { ...commander, sideId: 'blue' })).toThrow('не найдено');
  });
});

describe('отклонение, возврат, границы, закрепление', () => {
  it('командующий возвращает с новыми границами; офицер видит границы и решение снова DRAFT', () => {
    let state = assemble(setup(), o1, { id: 'dec:red:w', unitIds: ['r-n1', 'r-n2'] });
    state = applyDecisionCommand(state, { type: 'propose', decisionId: 'dec:red:w', reasons: ['OUT_OF_BOUNDS'] }, o1);
    const wide = { sideId: 'red', area: 'DIRECTIONS', maxUnitShare: 1, maxResourceShare: 0.3, allowedActionTypeIds: ['defend'], maxHorizonMinutes: 480 } as const;
    state = applyDecisionCommand(state, { type: 'return', decisionId: 'dec:red:w', bounds: wide }, commander);
    expect(state.decisions['dec:red:w']).toMatchObject({ status: 'DRAFT', escalationReasons: [] });
    expect(state.decisions['dec:red:w']!.feasibility).toEqual([]);
    expect(state.areaBounds.red).toContainEqual(wide);
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:w' }, o1);
    expect(state.decisions['dec:red:w']!.status).toBe('ACCEPTED');
  });
  it('границы и закрепление меняет только командующий и только своей стороны', () => {
    const state = setup();
    const bounds = { sideId: 'blue', area: 'FIRES', maxUnitShare: 1, maxResourceShare: 1, allowedActionTypeIds: [], maxHorizonMinutes: 60 } as const;
    expect(() => applyDecisionCommand(state, { type: 'setBounds', bounds }, commander)).toThrow('403');
    const next = applyDecisionCommand(state, { type: 'assignAreas', userId: 'o9', areas: ['LOGISTICS', 'COMMUNICATIONS'] }, commander);
    expect(next.areaAssignments.red).toContainEqual({ userId: 'o9', areas: ['LOGISTICS', 'COMMUNICATIONS'] });
    expect(next.journal.at(-1)!.type).toBe('area.assigned');
  });
  it('офицер отбрасывает свой черновик; командующий отменяет принятое, пока оно обратимо', () => {
    let state = assemble(setup(), o1, { id: 'dec:red:a' });
    state = applyDecisionCommand(state, { type: 'reject', decisionId: 'dec:red:a' }, o1);
    expect(state.decisions['dec:red:a']!.status).toBe('REJECTED');
    state = assemble(state, o1, { id: 'dec:red:b' });
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:b' }, o1);
    expect(applyDecisionCommand(state, { type: 'reject', decisionId: 'dec:red:b' }, commander).decisions['dec:red:b']!.status).toBe('REJECTED');
  });
  it('принятое и необратимо исполняемое решение отменить нельзя', () => {
    const state = { ...setup(), decisions: { 'dec:red:x': draftOf({ id: 'dec:red:x', sectionId: north, actionTypeId: 'cross-river', unitIds: ['r-n1'], status: 'EXECUTING' }) } };
    expect(() => applyDecisionCommand(state, { type: 'reject', decisionId: 'dec:red:x' }, commander)).toThrow('Решение необратимо');
  });
});

describe('разбор тела и повтор по журналу', () => {
  const ok = { type: 'assemble', draft: { sectionId: north, actionTypeId: 'defend', unitIds: ['r-n1'], geometry: { kind: 'AREA', coordinates: [[30, 50], [30.1, 50], [30.1, 50.1]] }, startAt: AT, resourceAmount: null, assembledBy: { userId: 'u', role: 'STAFF_OFFICER', area: 'DIRECTIONS' }, escalationReasons: [] } };
  it('корректное тело проходит', () => expect(parseDecisionCommand(ok).type).toBe('assemble'));
  it('лишнее поле — в том числе «комментарий» и «название» — отклоняется', () => {
    expect(() => parseDecisionCommand({ ...ok, draft: { ...ok.draft, comment: 'прошу' } })).toThrow('Неизвестное поле «comment»');
    expect(() => parseDecisionCommand({ ...ok, title: 'Приказ' })).toThrow('Неизвестное поле «title»');
  });
  it('идентификатор со свободным текстом, чужая дата, плохие координаты и размер горизонта отклоняются', () => {
    expect(() => parseDecisionCommand({ ...ok, draft: { ...ok.draft, sectionId: 'атаковать на рассвете' } })).toThrow();
    expect(() => parseDecisionCommand({ ...ok, draft: { ...ok.draft, startAt: 'завтра' } })).toThrow();
    expect(() => parseDecisionCommand({ ...ok, draft: { ...ok.draft, geometry: { kind: 'POINT', coordinates: [[300, 50]] } } })).toThrow();
    expect(() => parseDecisionCommand({ type: 'setBounds', bounds: { sideId: 'red', area: 'FIRES', maxUnitShare: 2, maxResourceShare: 0.3, allowedActionTypeIds: [], maxHorizonMinutes: 60 } })).toThrow();
  });
  it('повтор по журналу даёт то же состояние', () => {
    const initial = setup();
    let state = assemble(initial, o1, { id: 'dec:red:a' });
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:a' }, o1);
    state = advanceOperation(state, '2030-01-01T07:00:00Z');
    expect(replayOperation(initial, state.journal)).toEqual(state);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-decisions-apply.test.ts`
Expected: FAIL — `applyDecisionCommand is not a function`.

- [ ] **Step 3: Implement `parse-command.ts`, `actor.ts`, `apply-command.ts`, `refreshOpenDecisions`, `appendOperationFact` (если нужен) и ветку повтора в `replayOperation`.** Один шаблон на команду: проверка прав → проверка состояния → изменение → факт → `refreshOpenDecisions`; общие проверки (сторона, `COMPLETED`, поиск решения) — в одной функции `loadDecision`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-decisions-apply.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-decisions-apply.test.ts
git commit -m "КШВИ: команды решений — сборка, передача командующему, принятие в границах, возврат"
```

---

### Task 7: Исполнение: доведение через связь, необратимость, действующее решение

**Files:**
- Create: `packages/kshvi/src/command/decisions/delivery.ts`, `execution-system.ts`
- Modify: `packages/kshvi/src/command/operation/systems.ts` (вставка `DECISION_EXECUTION_SYSTEM` с id `decision-execution` — после `sabotage`, до `movement`)
- Modify: `packages/kshvi/src/command/decisions/feasibility.ts` — `TOO_LATE` через `deliveryDelayMinutes`
- Test: `packages/kshvi/tests/command-decisions-execution.test.ts`

**Interfaces:**
- Consumes: `DecisionDispatch` (задача 1); `StepContext.rng`, `StepContext.emit` (часть 02); `reconcileSections` (задача 3)
- Produces:
  - `delivery.ts`: `function unitDeliveryDelayMinutes(unit: CommandUnit): number | null` — `CONNECTED` → `delivery.connectedMinutes`, `DEGRADED` → `delivery.degradedMinutes`, `LOST` → `null` (если в части 02 есть собственная функция задержки доведения, вызывается она, а это правило остаётся запасным); `function deliveryDelayMinutes(state: OperationState, decision: Pick<AssembledDecision, 'unitIds'>): number` — максимум по доступным частям, `connectedMinutes` без частей; `function executeNotBefore(state: OperationState, decision: AssembledDecision): string` — `max(startAt, dispatch.deliveredAt)` (единственная точка, куда часть 06 добавляет задержку МПС)
  - `execution-system.ts`: `const DECISION_EXECUTION_SYSTEM: OperationSystem`; `function isIrreversible(state: OperationState, decision: AssembledDecision): boolean` — `true`, если тип действия `irreversible` и статус `EXECUTING`/`DONE`, либо решение — действующее решение секции и `clock.now ≥ section.irreversibleAt`

Ход системы для решений в порядке `id` (`ctx.emit` пишет факты; `at = state.clock.now`):
1. `ACCEPTED` → `SENT`: `dispatch = { sentAt: now, deliverAt: now + deliveryDelayMinutes, deliveredAt: null, deliveredUnitIds: [], distortedUnitIds: [], executingSince: null, resourceSpent: null }`.
2. `SENT`, `now ≥ deliverAt`: части с `comms !== 'LOST'` на этот момент доведены, остальные — нет. Никто не доведён — `NOT_DELIVERED`, факт `decision.failed` с `payload: { decisionId, cause: 'NOT_DELIVERED', unitIds: все }`, ресурс не списывается, `activeDecisionId` секции не меняется. Иначе `DELIVERED`, `deliveredAt = now`, `deliveredUnitIds` — доведённые; факт `decision.delivered` с `payload: { decisionId, unitIds, missedUnitIds, distortedUnitIds }`. **Искажение:** для каждой доведённой части в `DEGRADED` `ctx.rng.next('decision.distortion:' + decisionId + ':' + unitId) < distortionProbability` — часть попадает в `distortedUnitIds`.
3. `DELIVERED`, `now ≥ executeNotBefore`: `EXECUTING`, `executingSince = now`; доведённым частям — `activeDecisionId = id`, `route` по геометрии: `ROUTE` — её точки; иначе `[position, ближайшая точка геометрии]`; для `distortedUnitIds` конечная точка смещена на `distortionOffsetDeg` по долготе и широте с знаком от `ctx.rng.next('decision.distortion.dir:' + …)`; `speedKmh ?? defaultSpeedKmh`. Ресурс: для `MISSILES` и `AMMO_SALVOS` — `resourceAmount` списывается из `stocks.ammoSalvos` частей нужной службы поровну, не ниже 0, `resourceSpent` записывается; для остальных ресурсов остаётся только занятость пула. Решение становится действующим решением секции (`activeDecisionId = id`), прежнее действующее — `DONE`, его части (кроме вошедших в новое) освобождаются. Факт `decision.executed` с `payload: { decisionId, phase: 'STARTED', unitIds, resourceSpent }`.
4. `EXECUTING`, `now ≥ executingSince + durationMinutes` (`forecast?.durationMinutes ?? connectedMinutes`): `DONE`, `activeDecisionId = null` у частей, чей текущий id совпадает; факт `decision.executed` с `payload.phase: 'DONE'`. Если все доведённые части уничтожены (`strength <= 0`) — `FAILED`, факт `decision.failed` с `cause: 'UNITS_LOST'`.
5. `REJECTED` решение с непустым `dispatch` и `executingSince !== null`: части освобождены (`activeDecisionId = null`, `route = null`), ресурс не возвращается; `activeDecisionId` секции возвращается к предыдущему действующему решению (последнее `DONE`/`EXECUTING`, ссылка в `dispatch`-истории секции не нужна: берётся решение секции с наибольшим `dispatch.executingSince`, не отклонённое).
6. Сроки: решение, принятое после `deadlineAt` секции события, невозможно (задача 6); сорвать решение срок не может — если до `deadlineAt` ничего не принято, действующее решение секции просто продолжается.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-decisions-execution.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { applyDecisionCommand, isIrreversible } from '../src/command';
import { AT, commander, decisionOperation, dUnit, draftOf, officer, stepMinutes, withAssignment } from './helpers/command-decisions-fixture';

const area = { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] } as const;
const north = 'sec:red:dir:dir-n';
const accepted = (state: ReturnType<typeof decisionOperation>, over: Record<string, unknown> = {}) => {
  const o1 = officer('o1', 'DIRECTIONS');
  let next = withAssignment(state, 'o1', ['DIRECTIONS']);
  next = applyDecisionCommand(next, { type: 'assemble', draft: { sectionId: north, actionTypeId: 'defend', unitIds: ['r-n1'], geometry: area, startAt: AT, resourceAmount: null, assembledBy: { userId: 'o1', role: 'STAFF_OFFICER', area: 'DIRECTIONS' }, escalationReasons: [], id: 'dec:red:a', ...over } } as never, o1);
  return applyDecisionCommand(next, { type: 'accept', decisionId: 'dec:red:a' }, o1);
};

describe('доведение и исполнение', () => {
  it('принято → отправлено → доведено с задержкой связи → исполняется → выполнено; факты в журнале', () => {
    let state = accepted(decisionOperation());
    state = stepMinutes(state, 5);
    expect(state.decisions['dec:red:a']).toMatchObject({ status: 'SENT', dispatch: { deliverAt: '2030-01-01T06:05:00.000Z' } });
    state = stepMinutes(state, 5);
    expect(state.decisions['dec:red:a']!.status).toBe('EXECUTING');   // доведено в 06:05, startAt = 06:00 — начало сразу
    expect(state.units['r-n1']).toMatchObject({ activeDecisionId: 'dec:red:a' });
    expect(state.units['r-n1']!.route).not.toBeNull();
    expect(state.sections.red!.find(item => item.id === north)!.activeDecisionId).toBe('dec:red:a');
    state = stepMinutes(state, 600);
    expect(state.decisions['dec:red:a']!.status).toBe('DONE');
    expect(state.units['r-n1']!.activeDecisionId).toBeNull();
    expect(state.journal.map(fact => fact.type)).toEqual(expect.arrayContaining(['decision.accepted', 'decision.delivered', 'decision.executed']));
  });
  it('DEGRADED связь: задержка 30 минут вместо пяти', () => {
    const state = accepted(decisionOperation([dUnit({ id: 'r-n1', sideId: 'red', comms: 'DEGRADED' })]));
    expect(stepMinutes(state, 5).decisions['dec:red:a']!.dispatch!.deliverAt).toBe('2030-01-01T06:30:00.000Z');
  });
  it('LOST связь на момент доведения: NOT_DELIVERED, ресурс не списан, секция продолжает действующее решение', () => {
    const lost = dUnit({ id: 'r-n1', sideId: 'red', comms: 'LOST' });
    const base = decisionOperation([lost, dUnit({ id: 'm', sideId: 'red', service: 'MISSILE', directionId: null })]);
    const strike = { sectionId: 'sec:red:area:FIRES', actionTypeId: 'missile-strike-node', unitIds: ['r-n1'], resourceAmount: 2, geometry: { kind: 'POINT', coordinates: [[30.3, 50.2]] }, assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' } };
    let state = withAssignment(base, 'o2', ['FIRES']);
    state = applyDecisionCommand(state, { type: 'assemble', draft: { ...strike, startAt: AT, escalationReasons: [], id: 'dec:red:s' } } as never, officer('o2', 'FIRES'));
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:s' }, commander);
    state = stepMinutes(state, 10);
    expect(state.decisions['dec:red:s']!.status).toBe('NOT_DELIVERED');
    expect(state.units.m!.stocks.ammoSalvos).toBe(10);
    expect(state.journal).toContainEqual(expect.objectContaining({ type: 'decision.failed', payload: expect.objectContaining({ decisionId: 'dec:red:s', cause: 'NOT_DELIVERED' }) }));
    expect(state.sections.red!.find(item => item.id === north)!.activeDecisionId).toBe('dec:red:standing:dir-n');
  });
  it('искажение при ухудшенной связи записано в факт доведения и меняет конечную точку маршрута', () => {
    const base = decisionOperation([dUnit({ id: 'r-n1', sideId: 'red', comms: 'DEGRADED' }), dUnit({ id: 'r-n2', sideId: 'red', comms: 'DEGRADED', position: [31, 50] })]);
    const hits = ['x1', 'x2', 'x3', 'x4', 'x5', 'x6'].map(seed => {
      const state = stepMinutes(accepted({ ...base, rng: { seed, counter: 0 } }), 40);
      return state.journal.find(fact => fact.type === 'decision.delivered')!.payload.distortedUnitIds as string[];
    });
    expect(hits.some(list => list.length > 0)).toBe(true);
    expect(hits.some(list => list.length === 0)).toBe(true);
  });
  it('ракетный запас списывается при начале исполнения и не возвращается отменой; необратимое не отменяется', () => {
    const base = decisionOperation();
    const strike = { sectionId: 'sec:red:area:FIRES', actionTypeId: 'missile-strike-node', unitIds: ['r-m1'], resourceAmount: 3, geometry: { kind: 'POINT', coordinates: [[30.3, 50.2]] }, assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' } };
    let state = withAssignment(base, 'o2', ['FIRES']);
    state = applyDecisionCommand(state, { type: 'assemble', draft: { ...strike, startAt: AT, escalationReasons: [], id: 'dec:red:s' } } as never, officer('o2', 'FIRES'));
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:s' }, commander);
    state = stepMinutes(state, 10);
    expect(state.units['r-m1']!.stocks.ammoSalvos).toBe(7);
    expect(isIrreversible(state, state.decisions['dec:red:s']!)).toBe(true);
    expect(() => applyDecisionCommand(state, { type: 'reject', decisionId: 'dec:red:s' }, commander)).toThrow('Решение необратимо');
  });
  it('обратимое решение командующий отменяет — части свободны, действующее решение секции возвращается', () => {
    let state = stepMinutes(accepted(decisionOperation()), 10);
    state = applyDecisionCommand(state, { type: 'reject', decisionId: 'dec:red:a' }, commander);
    state = stepMinutes(state, 5);
    expect(state.units['r-n1']).toMatchObject({ activeDecisionId: null, route: null });
    expect(state.sections.red!.find(item => item.id === north)!.activeDecisionId).toBe('dec:red:standing:dir-n');
  });
  it('начало не раньше startAt: доведённое решение ждёт срока', () => {
    const state = stepMinutes(accepted(decisionOperation(), { startAt: '2030-01-01T09:00:00Z' }), 30);
    expect(state.decisions['dec:red:a']!.status).toBe('DELIVERED');
  });
  it('если до deadlineAt ничего не принято, действующее решение секции продолжает исполняться', () => {
    const event = { id: 'ev1', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { affectedUnitIds: ['r-n1'] } };
    const state = stepMinutes({ ...decisionOperation(), events: [event] }, 200);
    expect(state.decisions['dec:red:standing:dir-n']!.status).toBe('EXECUTING');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-decisions-execution.test.ts`
Expected: FAIL — статус остаётся `ACCEPTED`.

- [ ] **Step 3: Implement `delivery.ts`, `execution-system.ts`; вставить систему в `OPERATION_SYSTEMS`; заменить задержку в `TOO_LATE` на `deliveryDelayMinutes`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-decisions-execution.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS. Тест повтора по журналу из задачи 6 остаётся зелёным: ГСЧ системы идёт через `ctx.rng` и пишет факты `random`.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-decisions-execution.test.ts
git commit -m "КШВИ: доведение решений через связь, необратимость и действующее решение секции"
```

---

### Task 8: Цепочка поломок — стык при сорванной задаче

**Files:**
- Create: `packages/kshvi/src/command/decisions/chain-failures.ts`
- Modify: `packages/kshvi/src/command/decisions/sections-system.ts` (проход `reconcileJunctions` внутри `reconcileSections`)
- Modify: `packages/kshvi/src/command/decisions/escalation.ts` — уже читает `JUNCTION`-секции (задача 2), здесь только проверка тестом
- Test: `packages/kshvi/tests/command-decisions-chain.test.ts`

**Interfaces:**
- Consumes: `CheckpointSummary` из факта `checkpoint` (часть 03); `sectionId`, `reconcileSections` (задача 3)
- Produces:
  - `function checkpointBrokenObjectiveIds(state: OperationState): readonly string[]` (не путать с `brokenObjectiveIds(state, sideId, sinceAt)` части 03, который считает одну контрольную точку) — объединение `payload.summary.brokenObjectiveIds` всех фактов `checkpoint` журнала, без повторов
  - `function neighborDirections(state: OperationState, sideId: string, directionId: string): readonly string[]` — соседи по порядку `scenario.directions` той же стороны (предыдущее и следующее; допущение «направления перечислены вдоль фронта» — строка `kshvi-decisions-chain`)
  - `function reconcileJunctions(state: OperationState, emit?: StepContext['emit']): OperationState`

Правило: для каждой сорванной задачи стороны и каждого соседа её направления открывается секция `JUNCTION` (`sectionId(side, 'junction', '{failedDirId}:{neighborDirId}')`, область `DIRECTIONS`, `directionId` соседа, титул `Стык «{имя сорванного}» — «{имя соседа}»: фланг открыт`, `deadlineAt = now + chain.junctionDeadlineMinutes`, `decider: 'COMMANDER'`, `scope.unitIds` — части соседа, `situation`: «Сорвана задача» (значение — титул задачи, единица `null`), «Частей на стыке» (ед.)). Один раз на пару (повторный проход не дублирует). Секция направления соседа получает `urgency = min(1, urgency + neighborUrgencyBoost)` пока `JUNCTION`-секция `OPEN`, а `situation` — строку «Угроза стыку» (значение `1`, единица `ед.`). Действующее решение направления сорванной задачи — `FAILED` с фактом `decision.failed` (`cause: 'OBJECTIVE_FAILED'`, `objectiveId`). Секция `JUNCTION` закрывается по сроку как `EVENT` (`LAPSED`).

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-decisions-chain.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { neighborDirections, reconcileSections, requiredEscalation } from '../src/command';
import { AT, decisionOperation, draftOf } from './helpers/command-decisions-fixture';

const broken = (state: ReturnType<typeof decisionOperation>, ids: string[]) => reconcileSections({ ...state, journal: [...state.journal,
  { seq: state.journal.length + 1, at: AT, type: 'checkpoint', sideId: null, payload: { summary: { index: 1, at: AT, newReports: 0, contradictions: 0, brokenObjectiveIds: ids } } }] });

describe('цепочка поломок', () => {
  it('соседи — по порядку направлений стороны', () => {
    const state = decisionOperation();
    expect(neighborDirections(state, 'red', 'dir-n')).toEqual(['dir-s']);
    expect(neighborDirections(state, 'blue', 'dir-b')).toEqual([]);
  });
  it('сорванная задача открывает стык соседа: секция JUNCTION у командующего, действующее решение сорвано', () => {
    const state = broken(decisionOperation(), ['obj-n']);
    const junction = state.sections.red!.find(item => item.kind === 'JUNCTION')!;
    expect(junction).toMatchObject({ area: 'DIRECTIONS', directionId: 'dir-s', decider: 'COMMANDER', status: 'OPEN' });
    expect(junction.title).toContain('фланг открыт');
    expect(junction.situation).toContainEqual({ label: 'Сорвана задача', value: expect.any(String), unit: null });
    expect(state.decisions['dec:red:standing:dir-n']!.status).toBe('FAILED');
    expect(state.journal).toContainEqual(expect.objectContaining({ type: 'decision.failed', payload: expect.objectContaining({ cause: 'OBJECTIVE_FAILED', objectiveId: 'obj-n' }) }));
  });
  it('сосед срочнее и помечен угрозой стыку; секция одна на пару', () => {
    const quiet = decisionOperation();
    const state = broken(broken(quiet, ['obj-n']), ['obj-n']);
    expect(state.sections.red!.filter(item => item.kind === 'JUNCTION')).toHaveLength(1);
    const before = quiet.sections.red!.find(item => item.id === 'sec:red:dir:dir-s')!.urgency;
    const after = state.sections.red!.find(item => item.id === 'sec:red:dir:dir-s')!;
    expect(after.urgency).toBeCloseTo(Math.min(1, before + 0.3), 5);
    expect(after.situation).toContainEqual({ label: 'Угроза стыку', value: 1, unit: 'ед.' });
  });
  it('решение в секции соседа теперь требует командующего (JUNCTION_THREAT)', () => {
    const state = broken(decisionOperation(), ['obj-n']);
    const decision = draftOf({ id: 'd', sectionId: 'sec:red:dir:dir-s', actionTypeId: 'cover-flank', unitIds: ['r-s1'] });
    expect(requiredEscalation(state, decision)).toContain('JUNCTION_THREAT');
  });
  it('чужая сторона цепочки не затронута', () => {
    expect(broken(decisionOperation(), ['obj-n']).sections.blue!.some(item => item.kind === 'JUNCTION')).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-decisions-chain.test.ts`
Expected: FAIL — `neighborDirections is not a function`.

- [ ] **Step 3: Implement `chain-failures.ts` и вызвать `reconcileJunctions` из `reconcileSections` до расчёта срочности.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-decisions-chain.test.ts packages/kshvi/tests/command-decisions-sections.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-decisions-chain.test.ts
git commit -m "КШВИ: цепочка поломок — сорванная задача открывает стык соседних направлений"
```

---

### Task 9: Сервис и маршрут `POST /command/decisions`

**Files:**
- Create: `services/kshvi/src/command/decision-service.ts`
- Modify: `services/kshvi/src/command/command-routes.ts` — маршрут `POST /kshvi/exercises/:id/sessions/:sessionId/command/decisions`
- Modify: `services/kshvi/src/command/command-session-service.ts` — метод `mutate`, если нет (см. «Входы»)
- Test: `services/kshvi/tests/command-decisions-routes.test.ts`

**Interfaces:**
- Consumes: `parseDecisionCommand`, `resolveDecisionActor`, `applyDecisionCommand`, `projectSide` (задачи 6, часть 02); `routeParticipant`, `routeHandler` (`services/kshvi/src/http/route-auth.ts`); `authorize`, `ParticipantContext` (`services/kshvi/src/auth/authorize.ts`); `COMMAND_AREA`, `COMMAND_DECIDE`, `COMMANDER_ROLE`, `STAFF_OFFICER_ROLE` (часть 01, `services/kshvi/src/auth/command-roles.ts`)
- Produces:
  - `type DecisionCommandResult = Readonly<{ decisionId: string | null; status: AssembledDecision['status'] | null; seq: number; idempotent: boolean }>`
  - `class DecisionCommandService { constructor(options: { sessions: CommandSessionService }); execute(input: Readonly<{ sessionId: string; participant: ParticipantContext; side: string; command: DecisionCommand; requestId: string }>): Promise<DecisionCommandResult> }`
  - `const COMMANDER_ONLY_TYPES: ReadonlySet<DecisionCommand['type']>` — `return`, `setBounds`, `assignAreas`
  - `CommandSessionService.mutate<T>(sessionId: string, fn: (state: OperationState) => OperationState): Promise<OperationState>` — загрузка, применение, сохранение и рассылка проекции подписчикам SSE под блокировкой сеанса (если метод уже есть под другим именем — использовать его)

Поведение маршрута: тело — `DecisionCommand` (без обёртки); заголовок `Idempotency-Key` обязателен (`422 invalid_request` без него); `routeParticipant(ctx, sessions, 'command:area', true)` (CSRF обязателен); для типов из `COMMANDER_ONLY_TYPES` дополнительно `authorize(participant, { action: 'command:decide', organizationId, scope: 'organization' })`; сторона — функцией выбора стороны из маршрута `projection` (участник со `sideId` работает только за свою сторону — чужая даёт `403`; участник без `sideId` указывает `?side=` из сторон сценария); `identity = { userId, role: participant.activeRole, sideId }`; `parseDecisionCommand(body)` → `resolveDecisionActor` → `mutate(applyDecisionCommand(…, { requestId }))`. Ответ — `DecisionCommandResult`. **Идемпотентность через журнал:** до применения сервис ищет в `journal` факт с `payload.requestId === requestId` и тем же `sideId`; нашёл и `sha256(canonicalJson(command))` совпал с записанным в факт `payload.commandHash` — возвращает прежний результат с `idempotent: true` без нового факта; хеш другой — `HttpError(409, 'idempotency_conflict', 'Идемпотентный ключ уже использован с другой командой')`. Ключ переживает перезапуск, потому что лежит в журнале операции. Ошибки команд переводит `routeHandler`.

- [ ] **Step 1: Write the failing tests** в `services/kshvi/tests/command-decisions-routes.test.ts` по образцу `services/kshvi/tests/command-routes.test.ts` (часть 02): тот же запуск сервера и вход, роли командующего, офицера и посторонних участников создаются как в `services/kshvi/tests/command-roles.test.ts` (часть 01). Помощник `post(session, command, key, side?)` ставит `Idempotency-Key` и `X-CSRF-Token`.

```ts
it('офицер с закреплённой областью собирает черновик, командующий видит его в проекции', async () => {
  await post(commanderSession, { type: 'assignAreas', userId: officerUserId, areas: ['DIRECTIONS'] }, 'k1');
  const reply = await post(officerSession, assembleDirections(), 'k2');
  expect(reply).toMatchObject({ status: 'DRAFT', idempotent: false });
  const projection = await getProjection(commanderSession, 'red');
  expect(projection.decisions.find(item => item.id === reply.decisionId)).toMatchObject({ status: 'DRAFT', assembledBy: { userId: officerUserId, role: 'STAFF_OFFICER', area: 'DIRECTIONS' } });
});
it('черновик переживает переподключение: новая подписка и ход часов возвращают его', async () => {
  const reply = await post(officerSession, assembleDirections(), 'k3');
  await clock.tick(60_000);
  const projection = await getProjection(officerSession, 'red');   // новая подписка = новый запрос проекции
  expect(projection.decisions.find(item => item.id === reply.decisionId)!.status).toBe('DRAFT');
});
it('перезапуск сервиса: черновик в состоянии операции, повтор запроса с тем же ключом идемпотентен', async () => {
  const first = await post(officerSession, assembleDirections(), 'k4');
  await restartService();
  expect(await post(officerSession, assembleDirections(), 'k4')).toEqual({ ...first, idempotent: true });
  await expect(post(officerSession, { ...assembleDirections(), draft: { ...assembleDirections().draft, unitIds: ['r-n2'] } }, 'k4')).rejects.toMatchObject({ status: 409 });
});
it('офицер не может командовать за командующего: setBounds и return — 403, accept вне границ — 403', async () => {
  await expect(post(officerSession, { type: 'setBounds', bounds: someBounds }, 'k5')).rejects.toMatchObject({ status: 403 });
  const wide = await post(officerSession, assembleDirections({ unitIds: ['r-n1', 'r-n2'] }), 'k6');
  await expect(post(officerSession, { type: 'accept', decisionId: wide.decisionId }, 'k7')).rejects.toMatchObject({ status: 403 });
  expect(await post(commanderSession, { type: 'accept', decisionId: wide.decisionId }, 'k8')).toMatchObject({ status: 'ACCEPTED' });
});
it('офицер чужой области и без закрепления — 403; сторона из запроса не подменяет сторону участника', async () => {
  await expect(post(fireOfficerSession, assembleDirections(), 'k9')).rejects.toMatchObject({ status: 403 });
  await expect(post(blueOfficerSession, assembleDirections(), 'k10', 'red')).rejects.toMatchObject({ status: 403 });
});
it('в теле нет свободного текста и подменить автора нельзя', async () => {
  await expect(post(officerSession, { ...assembleDirections(), comment: 'прошу утвердить' } as never, 'k11')).rejects.toMatchObject({ status: 422 });
  const forged = assembleDirections(); forged.draft.assembledBy = { userId: 'cmd', role: 'COMMANDER', area: 'DIRECTIONS' };
  const reply = await post(officerSession, forged, 'k12');
  expect((await getProjection(officerSession, 'red')).decisions.find(item => item.id === reply.decisionId)!.assembledBy).toMatchObject({ userId: officerUserId, role: 'STAFF_OFFICER' });
});
it('без ключа идемпотентности и без CSRF — 422 и 403; роль без command:area — 403', async () => {
  await expect(postRaw(officerSession, assembleDirections(), { key: null })).rejects.toMatchObject({ status: 422 });
  await expect(postRaw(officerSession, assembleDirections(), { key: 'k13', csrf: null })).rejects.toMatchObject({ status: 403 });
  await expect(post(traineeSession, assembleDirections(), 'k14')).rejects.toMatchObject({ status: 403 });
});
it('завершённая операция — 409', async () => {
  await completeOperation();
  await expect(post(commanderSession, { type: 'accept', decisionId: 'dec:red:a' }, 'k15')).rejects.toMatchObject({ status: 409 });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-decisions-routes.test.ts`
Expected: FAIL — маршрут отвечает `404`.

- [ ] **Step 3: Implement `DecisionCommandService`, добавить маршрут и `mutate`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-decisions-routes.test.ts services/kshvi/tests/command-routes.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src/command services/kshvi/tests/command-decisions-routes.test.ts
git commit -m "КШВИ: маршрут команд решений с проверкой полномочий, области и идемпотентностью по журналу"
```

---

### Task 10: Описание системы, отчёт нормативов, выжимка модели, полная проверка

**Files:**
- Modify: `docs/system.md` — раздел о проведении КШВИ (найти `rg -n "Проведение" docs/system.md`; абзац после описания контрольных точек и потока, добавленного частью 03)
- Modify: `docs/system.pdf`, `docs/system.docx`, `docs/norms-check.md`, `packages/knowledge/data/model-index.json`

Интерфейс этой частью не меняется (экран 3 — часть 11), поэтому снимки в `docs/img/` не переснимаются.

- [ ] **Step 1: Update `docs/system.md`**

Абзац о решениях в проведении: секции по направлениям, областям штаба и событиям, их срок, необратимость и срочность; действующее решение продолжается, если новое не принято; решение собирается из типа действия (49 типов по восьми областям), сил, геометрии, срока и ресурса, без текстовых полей; сервер сам считает прогноз, исполнимость и столкновения по силам, ресурсу, небу и дороге; офицер принимает решения своей области в границах, остальное — выход за границы, столкновение с другой областью, высокие потери, угроза стыку — собирает и передаёт командующему; командующий принимает, отклоняет, возвращает с новыми границами и закрепляет области; черновик хранится в операции и переживает передачу мыши и переподключение окна; доведение идёт через связь с задержкой, при потере связи решение не доходит, при ухудшенной — может дойти искажённым; израсходованный ракетный запас и необратимые действия не отменяются; сорванная задача открывает стык соседних направлений; все решения пишутся в журнал фактами `decision.*` с автором, прогнозом и принявшим; все числа — учебное допущение `DEC-COMMAND-V1`. Без дат, без упоминаний ассистента.

- [ ] **Step 2: Отчёт нормативов и выжимка модели**

Run: `npm run sim:norms -- --doc docs/norms-check.md 2>&1 | tail -3 && npm run model:index 2>&1 | tail -3`
Expected: без ошибок; `git diff --stat` показывает `docs/norms-check.md` (восемь новых строк `kshvi-decisions-*`); `model-index.json` меняется, если выжимка зависит от `packages/kshvi/src/command`, иначе остаётся прежним — это нормально.

- [ ] **Step 3: Собрать PDF и Word**

Run: `npm run docs:system 2>&1 | tail -3`
Expected: строки `PDF:` и `Word:` с путями `docs/system.pdf` и `docs/system.docx`.

- [ ] **Step 4: Полная проверка**

Run: `npm run typecheck 2>&1 | tail -3 && npm test 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: typecheck без ошибок; `Test Files` и `Tests` без `failed`.

- [ ] **Step 5: Commit**

```bash
git add docs/system.md docs/system.pdf docs/system.docx docs/norms-check.md packages/knowledge/data/model-index.json
git commit -m "КШВИ: описание решений проведения, отчёт нормативов и выжимка модели"
```

---

## Самопроверка плана

- **Покрытие спецификации:** 5а.4 (кто решает) — задачи 2, 6; 5а.5 (как собирается: что/кем/куда/когда/сколько/риск/исполнимость) — задачи 1, 2, 5, 6; 5а.6 (принять, поменять параметры, вернуть, отклонить, столкновения) — задачи 4, 6; 8.3 (секции, срок, варианты, столкновения, кто решает, доведение, гашение, отсутствие свободного текста) — задачи 3, 5, 7; 9.4 (выборы мешают) — задача 4; 9.6–9.8 (все секции не успеть, срок короче точки, выбор и исполнение расходятся) — задачи 3, 7; 9.11–9.12 (необратимость, цепочка) — задачи 7, 8; этапы 28–37 — задачи 3 (28, 29, 36), 5 (30), 4 и 6 (31), 7 (32–35), 8 (37). Пункты 9.5, 9.9, 9.10 — части 05 и 10.
- **Согласованность имён:** `sectionId`, `reconcileSections`, `evaluateDecision`, `requiredEscalation`, `HARD_ISSUE_CODES`, `deliveryDelayMinutes`, `executeNotBefore`, `isIrreversible`, `TYPICAL_VARIANT_USER`, `STANDING_DECISION_USER` объявлены в задаче-владельце и используются в последующих с теми же именами; `TOO_LATE` в задаче 2 временно берёт `connectedMinutes` и переключается в задаче 7.
- **Совместимость с частью 06:** идентификаторы `evacuate-wounded` и `rotate-for-recovery` в каталоге; решения доводятся статусами `DELIVERED`/`EXECUTING`, факт `decision.delivered` несёт `decisionId`; факт `decision.failed` всегда несёт `cause` (`NOT_DELIVERED`, `OBJECTIVE_FAILED`, `UNITS_LOST`; `MORALE_REFUSAL` добавляет часть 06) — часть 06 учитывает в причине `DECISION_FAILED` только `OBJECTIVE_FAILED`; точка подключения задержки МПС — `executeNotBefore`.
