# Проведение КШВИ: общий план разработки

> **For agentic workers:** этот документ — общий план из тринадцати частей. Каждая часть исполняется по своему подробному плану `docs/superpowers/plans/2026-11-28-kshvi-conduct-plan-NN-*.md` с помощью superpowers:subagent-driven-development (рекомендуется) или superpowers:executing-plans. Подробный план следующей части пишется по superpowers:writing-plans после того, как предыдущая часть смержена: её фактические имена и типы становятся входом следующей.

**Goal:** построить раздел «Проведение» КШВИ — командный пункт стратегического уровня на трёх телевизорах, где команда ведёт современную операцию против агентов или против другой команды, а после боя получает профессиональный разбор со скрытым.

**Architecture:** сервер КШВИ остаётся источником истины: новая модель операции считает мир, время, контрольные точки, события, решения и проекции сторон поверх существующих `WorldState`, журнала сеанса, пакета событий и агентов. Редактор получает новую комнату из трёх окон, синхронизированных по шаблону шины выставки, с одной клавиатурой и мышью на всю команду. Подготовка получает раздел сценария проведения, который заполняют организаторы.

**Tech Stack:** TypeScript, React, MapLibre, Vitest, Playwright, Node HTTP-сервис `services/kshvi`, PostgreSQL, Rust-воркер `crates/agents-kshvi`.

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md`

## Global Constraints

- Язык интерфейса, сообщений и коммитов — русский; на экранах нет английских подписей состояний (спецификация, разделы 2 и 17).
- Каждая цифра на экранах имеет единицу измерения; «неизвестно» не заменяется нулём (разделы 2, 8.1, 11).
- Каждое новое правило модели — строка в `packages/sim/data/rules/norms.json`: норматив с источником или учебное допущение; отчёт `npm run sim:norms -- --doc docs/norms-check.md` (AGENTS.md, спецификация раздел 16).
- Сервер — источник истины; клиент не объявляет состояние официальным до подтверждения (раздел 16).
- Каждая сторона получает только свою проекцию; истина открывается только в разборе (разделы 3.2, 14).
- Случайности записываются в журнал; разбор не порождает новых случайностей и не вызывает языковую модель (разделы 16, 18).
- Закрытый контур без внешней сети; агенты не зависят от языковой модели (раздел 18).
- Оборудование комнаты: три обычных телевизора не меньше 1920×1080, одна клавиатура и одна мышь на всю команду, сенсора нет (разделы 5а.2, 8, 18).
- Пауза не является действием командующего; техническая остановка — только роль технической эксплуатации вне комнаты (разделы 3.5, 6).
- Решения собираются конструктором: тип, силы, карта, срок, ресурс, прогноз, исполнимость; пустых текстовых полей в бою нет (разделы 5а.5, 8.3).
- Показ — только целый бой по разделу 20; промежуточные части не показываются (разделы 2, 21).
- Приложение смотрят и принимают командой `npm run desktop:app` из корня репозитория. Это настольное окно. Отдельный `npm run dev` и `npm start` для просмотра проведения не используются.
- После каждой части, меняющей поведение системы: `docs/system.md`, снимки в `docs/img/` (Playwright, 1440×900, JPEG), `npm run docs:system`; при правке модели — `npm run model:index`; при правке части II — `npm run kb:seed` (AGENTS.md).
- Проверки: во время работы — `npx vitest run <файл>`; перед коммитом — `npm run typecheck 2>&1 | tail -3` и `npm test 2>&1 | grep -E "Test Files|Tests |FAIL"` (AGENTS.md).

## Review Focus

- Старые черновики подготовки без раздела проведения продолжают открываться, сохраняться и запечатываться без ошибок.
- Отключение и повторное подключение одного из трёх окон возвращает его в текущий момент боя без потери состояния.
- Передача единственной мыши между офицерами не теряет недособранное решение области.
- В режиме двух команд ни один ответ сервера одной стороне не содержит истины другой стороны до разбора.
- Длинный бой (два–три часа показа) не деградирует: память и частота кадров карты и графиков держатся на трёх окнах до конца.

Каждая строка закреплена тестом в части, которая владеет соответствующим кодом (указано ниже в «Проверки части»).

---

## Общие интерфейсы

Договор между частями. Подробные планы обязаны использовать эти имена, пути и типы дословно. Новая часть может добавлять поля и функции, но не переименовывать и не менять смысл существующих.

### Где живёт код

- `packages/kshvi/src/command/` — чистая модель без ввода-вывода: сценарий (часть 01), операция, системы хода, решения, современная война, МПС, показатели, прогнозы, разбор. Экспорт пакета `@def-ops/kshvi/command`.
- `services/kshvi/src/command/` — сервис: хранение операции, часы, маршруты HTTP и SSE, цикл агентов.
- `apps/editor/src/modern/kshvi/command/` — командная комната в редакторе: три экрана, шина окон, конструктор.
- Тесты: `packages/kshvi/tests/command-*.test.ts`, `services/kshvi/tests/command-*.test.ts`, `apps/editor/tests/kshvi-command-*.test.tsx`, сквозной `apps/editor/tests/kshvi-command-room.spec.ts`.

### Модель операции (часть 02, `packages/kshvi/src/command/operation/types.ts`)

```ts
export type Echelon = 'ARMY' | 'CORPS' | 'DIVISION' | 'BRIGADE' | 'REGIMENT';
export type LonLat = readonly [number, number];
export type CommsState = 'CONNECTED' | 'DEGRADED' | 'LOST';

export type CommandUnit = Readonly<{
  id: string; sideId: string; echelon: Echelon; parentId: string | null; directionId: string | null;
  name: string; service: 'GROUND' | 'AIR' | 'AIR_DEFENSE' | 'MISSILE' | 'ARTILLERY' | 'DRONES' | 'EW' | 'SPECIAL' | 'NAVY' | 'LOGISTICS' | 'ENGINEERS' | 'SIGNALS' | 'PROTECTION';
  position: LonLat; route: readonly LonLat[] | null; speedKmh: number | null;
  personnel: Readonly<{ strength: number; authorized: number; killed: number; wounded: number }>;
  equipment: Readonly<Record<string, Readonly<{ ready: number; damaged: number; destroyed: number }>>>;
  stocks: Readonly<{ fuelKm: number | null; ammoSalvos: number | null }>;
  morale: number | null;           // 0..100, null — неизвестно (часть 06 считает)
  comms: CommsState;
  activeDecisionId: string | null;
  battalions: readonly Readonly<{ id: string; strengthShare: number }>[];
}>;

export type Contact = Readonly<{
  id: string; observerSideId: string; unitId: string; position: LonLat; observedAt: string;
  confidence: number; source: 'RECON' | 'SATELLITE' | 'DRONE' | 'RADIO' | 'REPORT'; isFalse: boolean;
}>;

export type Report = Readonly<{
  id: string; sideId: string; area: StaffAreaId; at: string; receivedAt: string;
  severity: 'ROUTINE' | 'IMPORTANT' | 'CRITICAL'; kind: string;
  facts: readonly Readonly<{ label: string; value: number | string | null; unit: string | null }>[];
  unitIds: readonly string[]; contradictsReportId: string | null; isFalse: boolean;
}>;

export type OperationFact = Readonly<{
  seq: number; at: string;
  type: 'tick' | 'checkpoint' | 'event' | 'report' | 'random' | 'decision.assembled' | 'decision.proposed'
    | 'decision.accepted' | 'decision.rejected' | 'decision.delivered' | 'decision.executed' | 'decision.failed'
    | 'agent.intent' | 'section.opened' | 'section.closed' | 'area.bounds' | 'completed';
  sideId: string | null; payload: Readonly<Record<string, unknown>>;
}>;

export type OperationClock = Readonly<{
  startAt: string; now: string; endAt: string; tempo: number; tick: number;
  nextCheckpointAt: string; checkpointIndex: number;
}>;

export type OperationState = Readonly<{
  schemaVersion: 1; sessionId: string; mode: CommandMode; scenario: CommandScenario;
  status: 'RUNNING' | 'COMPLETED';
  clock: OperationClock;
  units: Readonly<Record<string, CommandUnit>>;
  terrain: TerrainOverlay;          // часть 02 — пустой; часть 05 наполняет
  sky: SkyState;                    // часть 02 — пустой; часть 05 наполняет
  knowledge: Readonly<Record<string, readonly Contact[]>>;
  reports: Readonly<Record<string, readonly Report[]>>;
  events: readonly OperationEvent[];         // часть 03
  sections: Readonly<Record<string, readonly DecisionSection[]>>;   // часть 04
  decisions: Readonly<Record<string, AssembledDecision>>;           // часть 04
  areaBounds: Readonly<Record<string, readonly AreaBounds[]>>;      // часть 04
  rng: Readonly<{ seed: string; counter: number }>;
  journal: readonly OperationFact[];
}>;
```

`TerrainOverlay`, `SkyState`, `OperationEvent` объявляются в части 02 минимальными (`{ zones: [] }`, `{ areas: [] }`, `{ id; kind; at; sideIds; payload }`) и расширяются в частях 03 и 05 добавлением полей.

### Ход операции (часть 02, `packages/kshvi/src/command/operation/`)

```ts
export type Rng = Readonly<{ next(purpose: string): number; state(): Readonly<{ seed: string; counter: number }> }>;
export function createRng(seed: string, counter: number): Rng;           // детерминированно; каждый вызов пишет факт 'random'

export type StepContext = Readonly<{ dtMinutes: number; rng: Rng; emit(fact: Omit<OperationFact, 'seq'>): void }>;
export type OperationSystem = Readonly<{ id: string; step(state: OperationState, ctx: StepContext): OperationState }>;
export const OPERATION_SYSTEMS: readonly OperationSystem[];               // упорядоченный список; части добавляют свои системы

export function createOperation(input: Readonly<{ sessionId: string; mode: CommandMode; draft: PreparationDraft; seed: string }>): OperationState;
export function advanceOperation(state: OperationState, untilAt: string, stepMinutes?: number): OperationState;   // stepMinutes по умолчанию 5
export function replayOperation(initial: OperationState, facts: readonly OperationFact[]): OperationState;
```

Порядок систем в `OPERATION_SYSTEMS` (каждая часть вставляет свои на своё место): `clock`, `scheduler` (03), `major-events` (05), `sky` (05), `strikes` (05), `mines` (05), `ew` (05), `satellite` (05), `sabotage` (05), `decision-execution` (04), `movement` (02), `combat` (02), `supply` (02), `comms` (02), `morale` (06), `knowledge` (02), `deception` (07), `observation-lag` (07), `reports` (03), `sections` (04), `checkpoints` (03), `completion` (03).

### Проекции (часть 02, `packages/kshvi/src/command/operation/projection.ts`)

```ts
export type SideProjection = Readonly<{
  sessionId: string; sideId: string; mode: CommandMode; status: OperationState['status']; clock: OperationClock;
  ownUnits: readonly CommandUnit[]; contacts: readonly Omit<Contact, 'isFalse'>[];
  terrain: TerrainOverlay; sky: SkyState; reports: readonly Omit<Report, 'isFalse'>[];
  events: readonly OperationEvent[]; sections: readonly DecisionSection[]; decisions: readonly AssembledDecision[];
  areaBounds: readonly AreaBounds[]; indicators: readonly IndicatorValue[]; plan: CommandScenario['plannedIndicators'];
  objectives: CommandScenario['objectives']; directions: CommandScenario['directions'];
}>;
export function projectSide(state: OperationState, sideId: string): SideProjection;
export function projectTruth(state: OperationState): OperationState;      // только для разбора и тестов
```

Проекция стороны никогда не содержит `isFalse`, чужих `ownUnits`, чужих решений, чужих секций и фактов `agent.intent`.

### Показатели (часть 02 — основа, части 05, 06, 09 — расширение, `packages/kshvi/src/command/indicators/`)

```ts
export type IndicatorValue = Readonly<{ indicatorId: string; value: number | null; unit: string; at: string }>;
export function computeIndicators(state: OperationState, sideId: string): readonly IndicatorValue[];   // по всем COMMAND_INDICATORS; неизвестное — null
```

### Время, точки, поток (часть 03)

```ts
export type CheckpointSummary = Readonly<{ index: number; at: string; newReports: number; contradictions: number; brokenObjectiveIds: readonly string[] }>;
export function simulateAhead(state: OperationState, minutes: number, overrides?: readonly AssembledDecision[]): OperationState;   // форк ГСЧ, журнал не пишет
```

Сервис: `services/kshvi/src/command/command-clock.ts` — `CommandClock` ведёт операцию по реальному времени: `operationalNow = startAt + (realNow − realStartedAt) × tempo`, шаг раз в 1 с реального времени.

### Решения (часть 04, `packages/kshvi/src/command/decisions/`)

```ts
export type ActionType = Readonly<{ id: string; area: StaffAreaId; title: string;
  needsUnits: boolean; target: 'POINT' | 'AREA' | 'ROUTE' | 'LINE' | null; resource: 'MISSILES' | 'SORTIES' | 'DRONES' | 'SUPPLY_TONS' | 'AMMO_SALVOS' | null; irreversible: boolean }>;
export const ACTION_TYPES: readonly ActionType[];

export type DecisionGeometry = Readonly<{ kind: 'POINT' | 'AREA' | 'ROUTE' | 'LINE'; coordinates: readonly LonLat[] }>;
export type DecisionForecast = Readonly<{ successProbability: number; lossesPersonnel: number; resourceSpent: number;
  durationMinutes: number; affectedIndicatorIds: readonly string[]; affectedSectionIds: readonly string[] }>;
export type FeasibilityIssue = Readonly<{ code: 'NO_UNITS' | 'UNIT_BUSY' | 'NO_RESOURCE' | 'NO_COMMS' | 'OUT_OF_BOUNDS' | 'TOO_LATE'; text: string }>;
export type EscalationReason = 'DEADLINE' | 'CONFLICT' | 'OUT_OF_BOUNDS' | 'HIGH_LOSSES' | 'JUNCTION_THREAT';

export type AssembledDecision = Readonly<{
  id: string; sideId: string; sectionId: string; actionTypeId: string; unitIds: readonly string[];
  geometry: DecisionGeometry | null; startAt: string; resourceAmount: number | null;
  assembledBy: Readonly<{ userId: string; role: 'COMMANDER' | 'STAFF_OFFICER' | 'AGENT'; area: StaffAreaId | null }>;
  status: 'DRAFT' | 'PROPOSED' | 'ACCEPTED' | 'REJECTED' | 'SENT' | 'DELIVERED' | 'EXECUTING' | 'DONE' | 'NOT_DELIVERED' | 'FAILED';
  forecast: DecisionForecast | null; feasibility: readonly FeasibilityIssue[]; conflictsWith: readonly string[];
  escalationReasons: readonly EscalationReason[]; acceptedBy: string | null;
}>;

export type DecisionSection = Readonly<{
  id: string; sideId: string; area: StaffAreaId; directionId: string | null; title: string;
  activeDecisionId: string | null; situation: readonly Readonly<{ label: string; value: number | string | null; unit: string | null }>[];
  deadlineAt: string | null; irreversibleAt: string | null; decisionIds: readonly string[];
  status: 'OPEN' | 'DECIDED' | 'DEAD'; decider: 'OFFICER' | 'COMMANDER'; urgency: number;
}>;

export type AreaBounds = Readonly<{ sideId: string; area: StaffAreaId; maxUnitShare: number; maxResourceShare: number;
  allowedActionTypeIds: readonly string[]; maxHorizonMinutes: number }>;

export type DecisionCommand =
  | Readonly<{ type: 'assemble'; draft: Omit<AssembledDecision, 'id' | 'status' | 'forecast' | 'feasibility' | 'conflictsWith' | 'acceptedBy'> & { id?: string } }>
  | Readonly<{ type: 'propose'; decisionId: string; reasons: readonly EscalationReason[] }>
  | Readonly<{ type: 'accept'; decisionId: string }>
  | Readonly<{ type: 'reject'; decisionId: string }>
  | Readonly<{ type: 'return'; decisionId: string; bounds: AreaBounds }>
  | Readonly<{ type: 'setBounds'; bounds: AreaBounds }>;
export function applyDecisionCommand(state: OperationState, command: DecisionCommand,
  actor: Readonly<{ userId: string; role: 'COMMANDER' | 'STAFF_OFFICER' | 'AGENT'; sideId: string; area: StaffAreaId | null }>): OperationState;
```

Черновик решения (`DRAFT`) хранится на сервере: недособранное решение области переживает передачу мыши и переподключение окна.

### HTTP и поток (части 02–04, `services/kshvi/src/command/command-routes.ts`)

- `GET  /kshvi/exercises/:id/sessions/:sessionId/command/projection?side=` — `SideProjection` стороны участника;
- `GET  /kshvi/exercises/:id/sessions/:sessionId/command/stream?side=` — SSE, событие `projection` с полной `SideProjection` при каждом шаге часов;
- `POST /kshvi/exercises/:id/sessions/:sessionId/command/decisions` — тело `DecisionCommand`, полномочие `command:area` или `command:decide`;
- `GET  /kshvi/exercises/:id/sessions/:sessionId/command/debrief` — разбор после `COMPLETED` (часть 12).

Хранение: `services/kshvi/src/store/migrations/012-command-operations.sql` — таблицы `command_operations (organization_id, session_id, state jsonb, updated_at)` и `command_facts (organization_id, session_id, seq, fact jsonb)`.

### Комната (часть 08, `apps/editor/src/modern/kshvi/command/`)

- `CommandRoom.tsx` — вкладка «Проведение»: выбор режима, затем экран 1 в главном окне;
- `command-windows.ts` — открывает окна экранов 2 и 3 (`?kshviCommandScreen=2|3&session=…`) по шаблону `apps/editor/src/expo/windows.ts`;
- `command-bus.ts` — `commandBus(): CommandBus` на `BroadcastChannel('def_ops.command')`; сообщения `CommandBusMsg`: `{ type: 'focusArea'; area }`, `{ type: 'pickOnMap'; requestId; kind: DecisionGeometry['kind'] }`, `{ type: 'picked'; requestId; geometry }`, `{ type: 'highlightIndicators'; ids }`, `{ type: 'selectUnit'; unitId }`, `{ type: 'openDraft'; decisionId }`;
- `useSideProjection(sessionId, sideId)` — каждое окно само подписано на SSE своей стороны;
- экраны: `screens/IndicatorsScreen.tsx` (часть 09), `screens/OperationMapScreen.tsx` (часть 10), `screens/DecisionsScreen.tsx` (часть 11);
- клавиши: `Alt+1…Alt+8` — панели областей в порядке `STAFF_AREAS`, `Alt+0` — панель командующего, `Alt+F1…Alt+F3` — перевод фокуса на экран.

### Разбор (часть 12, `packages/kshvi/src/command/debrief/`)

```ts
export function buildCommandDebrief(state: OperationState): CommandDebrief;   // только из истины и журнала, без новых случайностей
```

---

## Согласование между подробными планами

Это правила, по которым планы сведены после написания. При расхождении планы уступают этому списку.

| Что | Единственное место | Остальные планы |
|-----|--------------------|-----------------|
| `distanceKm`, `pointInPolygon`, `offsetKm` | `operation/geo.ts` (часть 02) | 04 и 05 берут оттуда; у 05 нет `geoDistanceKm`; экран 2 (часть 10) считает расстояния на клиенте своей функцией движения и серверную не подменяет |
| `escalationIntensityAt(curve, at)` | часть 03 | 05 и 07 вызывают `escalationIntensityAt(scenario.escalation, at)` |
| `brokenObjectiveIds(state, sideId, sinceAt)` | часть 03 | у 04 функция по журналу называется `checkpointBrokenObjectiveIds` |
| `SkyState`, `SkyArea`, `TerrainOverlay`, `TerrainZone` | `operation/types.ts` (часть 02) | 05 расширяет на месте, поля `speedFactor`, `impassable` сохраняются |
| закрепление областей за офицерами | сервер: `assignAreas`, `OperationState.areaAssignments`, `SideProjection.areaAssignments` (часть 04) | в окнах комнаты (часть 08) — производное `RoomAreaAssignment`, меняется командой `assignAreas` |
| отправка решения с клиента | `ExerciseClient.commandDecision` (часть 08) | часть 11 её потребляет, своей `sendCommandDecision` нет |
| исход цели | `ObjectiveOutcome` (часть 03) | в разборе — `ObjectiveDebriefOutcome` (часть 12) |
| миграции | 011 — часть 01, 012 — часть 02, 013 — часть 12 | остальные части состояние хранят в `command_operations` |
| строки допущений модели | массив `modernEnvironment` в `packages/sim/data/rules/norms.json` | во всех частях одинаково |
| порядок систем | см. «Порядок систем» выше | `deception`, `observation-lag` (07) стоят после `knowledge` |

Дополнения к чужим частям, которые обязаны выполнить владельцы:
- часть 12 добавляет в факты `decision-execution` (часть 04) поля `actual` и `baselineCasualties`; тесты частей 04 и 06, сверяющие payload целиком, дополняются;
- часть 10 добавляет в `CommandBusMsg` сообщение `pickCancelled`, часть 12 — `debriefCursor`; часть 11 обязана принять `pickCancelled`;
- часть 11 берёт цвета областей из `area-colors.ts` части 10.

---

## Части и порядок

Части идут строго по порядку. Колонка «Этапы спецификации» ссылается на раздел 21 спецификации.

| № | Часть | Этапы спецификации | Зависит от |
|---|-------|--------------------|-----------|
| 01 | Сценарий проведения и роли | 3–10, 10а (роли), 10б (данные эталона), 10г (области штаба) | — |
| 02 | Модель операции на сервере | 1–2, 10в, 11–20 | 01 |
| 03 | Время, контрольные точки и поток событий | 10а (шлюзы), 21–27 | 02 |
| 04 | Решения: секции, конструктор, доведение (сервер) | 28–37 | 03 |
| 05 | Современная война | 38–55 | 04 |
| 06 | Морально-психологическое состояние | 56–60 | 05 |
| 07 | Противник-агенты и две команды | 61–70 | 06 |
| 08 | Комната трёх экранов и ввод одной мышью | 10а (замена прежних рабочих мест), 71–73, 86, 86ж–86и | 04 |
| 09 | Экран 1: показатели, графики, прогнозы | 74–78 | 08, 06 |
| 10 | Экран 2: живая карта | 79–83 | 08, 05 |
| 11 | Экран 3: решения и конструктор | 84–86е, 87 | 08, 04 |
| 12 | Разбор | 88–96 | 07, 11 |
| 13 | Доведение до показа | 97–101 | все |

Части 08–11 можно начинать после 04 параллельно с 05–07, но приёмка 09 и 10 требует данных 05 и 06.

---

### Часть 01. Сценарий проведения и роли

Подробный план: `docs/superpowers/plans/2026-11-28-kshvi-conduct-plan-01-scenario.md`.

**Даёт:** раздел `command` в черновике подготовки (`CommandScenario`), каталог показателей `COMMAND_INDICATORS`, проверку `commandScenarioReadiness`, эталонный сценарий `referenceCommandScenario()`, роли `COMMANDER` и `STAFF_OFFICER` с полномочиями `command:decide` и `command:area`, шаг подготовки «Проведение», запуск сеанса с режимом `CreateSessionInput.commandMode` и полем `ExerciseSession.commandMode`.

**Проверки части:** старые черновики без `command` проходят `validatePreparationDraft` (Review Focus 1).

### Часть 02. Модель операции на сервере

**Даёт:**
- первый кадр стороны из подготовки и отделение скрытого (замысел другой стороны, будущие события, заготовки агентов) — этапы 1–2;
- структуру группировки стратегического уровня: направления, объединения, соединения и части как единицы модели, состояние батальонов внутри частей — этап 10в;
- `services/kshvi/src/command/operation-state.ts` — `OperationState`: мир `WorldState`, оперативное время, силы стратегического уровня (объединения, соединения, части), направления, связь, осведомлённость сторон, журнал фактов;
- `packages/kshvi/src/command/operation-model/` — чистые функции хода: движение по маршрутам с местностью и погодой, бой в соприкосновении и потери, расход и подвоз, связь и задержка доведения, возраст и достоверность сведений;
- `services/kshvi/src/command/command-session-service.ts` — `CommandSessionService`: создание операции из запечатанной редакции и `CommandScenario`, шаг времени, проекции `projectSide(state, sideId)` и `projectTruth(state)`;
- HTTP `GET /kshvi/exercises/:id/sessions/:sessionId/command/projection` и SSE-поток проекции стороны.

**Проверки части:** проекция стороны не содержит истины другой стороны (Review Focus 4); повтор операции по журналу даёт то же состояние.

### Часть 03. Время, контрольные точки и поток событий

**Даёт:** шлюзы утверждения вводных (`REVIEW_REQUIRED`, `APPROVAL_REQUIRED`, эскалация посреднику) не останавливают поток в сеансе с `commandMode`; непрерывный ход оперативного времени с `tempo` сценария; контрольную точку по расписанию `checkpointEveryOperationalMinutes` и по событиям большого размера; поток событий между точками через `scheduleOperationalRange` из `@def-ops/kshvi-events` с кривой наращивания `escalation`; противоречивые и устаревшие донесения; одно событие меняет карту, показатели и задетые секции в одном факте журнала.

### Часть 04. Решения на сервере

**Даёт:** модель секции (`DecisionSection`: действующее решение, обстановка, срок, варианты, столкновения, кто решает, доведение); генерацию секций по направлениям и составляющим операции; типовые действия областей; конструктор решения как серверную команду `decision.assemble` с прогнозом и проверкой исполнимости; принятие офицером в границах и передачу командующему; столкновения решений; сроки короче контрольной точки; необратимость; доведение через связь; гашение секций.

### Часть 05. Современная война

**Даёт:** плотность неба по районам и обнаружение движения, пунктов управления, позиций и скоплений; свои беспилотники; ракетные удары по узлам; артиллерию и ответный огонь по батарее; барражирующие боеприпасы; удары вне досягаемости ПВО; авиацию и ПВО в одном небе; спутниковые пролёты; минные поля, в том числе дистанционные; РЭБ и двоение отметок; радиоразведку; диверсионные группы; ночь и погоду; события большого размера `DAM_BREACH`, `NPP_ACCIDENT`, `SABOTAGE`, `CHEMICAL_PLANT`, `GRID_COLLAPSE` с перерисовкой местности и состава. Каждое явление — строка `norms.json`.

### Часть 06. Морально-психологическое состояние

**Даёт:** МПС по соединениям и частям поверх `packages/kshvi/src/forces/morale-model.ts`; причины падения и роста; влияние на темп, исполнение и потери; крайние состояния; сводку по направлениям.

### Часть 07. Противник-агенты и две команды

**Даёт:** цикл противника через `runOpponentCycle` и `crates/agents-kshvi` по проекции стороны агента; дерзкий выбор целей, обман, использование неба и РЭБ; уровни `agentBoldness`; запись замысла в журнал; режим `TEAM_VS_TEAM` с двумя проекциями одной операции, опозданием чужих действий и продолжением последних решений отключившейся стороны.

### Часть 08. Комната трёх экранов

**Даёт:** вкладка «Проведение» открывает командную комнату вместо прежних рабочих мест руководителя, группы розыгрыша, посредника и обучаемого; выбор режима перед комнатой; три окна по шаблону `apps/editor/src/expo/windows.ts` и шине `apps/editor/src/expo/bus.ts` с новым каналом `def_ops.command`; синхронизацию с проекцией стороны; восстановление окна; ввод одной мышью и клавиатурой: курсор через три окна, клавиши областей, сохранение недособранного решения области.

**Проверки части:** повторное подключение окна возвращает текущий момент (Review Focus 2); передача мыши не теряет недособранное решение (Review Focus 3).

### Часть 09. Экран 1

**Даёт:** группы показателей из `COMMAND_INDICATORS` (не меньше 40 показателей), не меньше 24 графиков пяти и более видов, план против факта с выделением срыва, прогнозы с полосой неопределённости, подсветку показателей, задетых собираемым решением.

### Запуск настольного приложения

Делается сразу после части 09, до части 10.

`npm run desktop:app` открывает окно Tauri и внутри запускает `npm run dev -w @def-ops/editor` (`apps/desktop/src-tauri/tauri.conf.json`, `beforeDevCommand`). В этой сборке редактор не загружает КШВИ: в граф разработки попадает `node:crypto` из `packages/kshvi-events/src/scheduler/weighted-choice.ts`. Собранный редактор КШВИ открывает. Задача — чтобы та же командная комната открывалась командой `npm run desktop:app`, без подмены на `npm start` и без `vite preview`.

Критерий: из корня репозитория `npm run desktop:app`, в окне редактор, вкладка проведения загружает КШВИ и не падает на `node:crypto`. Сервисы, которые окно поднимает само, остаются.

### Часть 10. Экран 2

**Даёт:** карту на движке «Карты и погоды» (`EnvironmentMapPreview`, `weatherRasters`) по снимку сценария; насыщенный исходный лист; все слои современной войны; непрерывное движение; старение сведений; старый и новый приказ; указание целей, районов и маршрутов из конструктора; отметку области, которая указывает.

### Часть 11. Экран 3

**Даёт:** панели областей и панель командующего; секции по срочности; конструктор решения без текстовых полей; сравнение собранных вариантов; передачу командующему с отметками причин; принятие, правку, отклонение, возврат с границами; столкновения; одновременность события на трёх экранах.

### Часть 12. Разбор

**Даёт:** разбор по контрольным точкам; план против факта с причинами; открытие скрытого; точки перелома; прогноз варианта против исхода; доведение и его цена; МПС; кто собирал и кто принимал каждое решение; разбор двух команд рядом; сохранение в архив, реплей и экспозицию.

### Часть 13. Доведение до показа

**Даёт:** полный эталонный сценарий показа по разделу 15а на реальной местности из каталога атласов; единый язык, единицы, знаки, цвета и звук; производительность на трёх окнах весь бой (Review Focus 5); полный прогон обоих режимов по разделу 20; `docs/system.md`, снимки, база знаний и выжимка модели; финальная проверка всей ветки.
