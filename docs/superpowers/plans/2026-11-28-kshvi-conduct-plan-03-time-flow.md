# Часть 03. Время, контрольные точки и поток событий — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** в сеансе с `commandMode` оперативное время идёт само по реальным часам сервера, между контрольными точками система непрерывно выдаёт события и поток донесений на все области штаба, шлюзы утверждения не останавливают поток, контрольная точка по расписанию или по событию приносит сдвиг времени, пачку нового и сломанный план даже без единого решения, бой завершается по условиям сценария, а решения могут прогнать будущее без записи в журнал.

**Architecture:** чистые системы хода `scheduler`, `reports`, `checkpoints`, `completion` в `packages/kshvi/src/command/time/` встают в `OPERATION_SYSTEMS` на места из общего договора; события выдаёт `scheduleOperationalRange` из `@def-ops/kshvi-events` по шаблонам областей штаба с кривой `scenario.escalation` и `AutonomyProfile` подготовки; всё, что меняет мир, пишется одним фактом `event`; состояние потока лежит в новом поле `OperationState.flow`. Часы `CommandClock` в сервисе считают оперативное время от монотонных часов процесса (не накоплением шагов), раз в секунду вызывают `advanceOperation`, сохраняют факты и рассылают проекции по SSE; техническую остановку делает только роль технической эксплуатации вне командной комнаты.

**Tech Stack:** TypeScript, Vitest, `@def-ops/kshvi-events`, Node HTTP-сервис `services/kshvi`.

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 3.4, 3.5, 5а.3, 6, 7, 9 п. 1–3 и 9, 13, 15а, 16; этапы 10а (шлюзы), 21–27 и 86д раздела 21).

**Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md` (раздел «Общие интерфейсы» — имена дословно; части 01 и 02 считаются смерженными).

## Входы от частей 01–02, которых нет в общем договоре

Перед задачей 1 исполнитель проверяет пять допущений одной командой каждое. Если имя или поведение другое — меняет только указанное место (в задаче 1, в файле части 02), не трогая остальной план.

- `advanceOperation(state, untilAt, stepMinutes)` делает шаги по `stepMinutes`, последний шаг укорачивает ровно до `untilAt` и не шагает, когда `status === 'COMPLETED'`: `rg -n "export function advanceOperation" -A25 packages/kshvi/src/command/operation`;
- система `clock` каждый шаг сначала сдвигает `clock.now` на `dtMinutes` и увеличивает `clock.tick` на 1; `createOperation` ставит `nextCheckpointAt = startAt + checkpointEveryOperationalMinutes`: `rg -n "id: 'clock'|nextCheckpointAt" packages/kshvi/src/command/operation`;
- `createRng(seed, n).state().seed === seed` и `advanceOperation` строит ГСЧ из `state.rng`: `rg -n "createRng" packages/kshvi/src/command/operation`;
- места, где части 02 строят `OperationEvent` (после задачи 1 поля стали обязательными): `rg -n "OperationEvent" packages/kshvi/src packages/kshvi/tests`;
- метод `CommandSessionService`, который сохраняет состояние с фактами и рассылает SSE `projection`: `rg -n "class CommandSessionService" -A40 services/kshvi/src/command`. Если шаг времени и рассылка там склеены с вызовом `advanceOperation`, они разделяются на `commitOperation(sessionId, state, newFacts, snapshot)` — это нужно задаче 10.

Импорты пакета `@def-ops/kshvi-events` внутри `packages/kshvi` — относительные, как в `packages/kshvi/src/scenario/preparation-draft.ts`: из `packages/kshvi/src/command/time/*.ts` это `'../../../../kshvi-events/src/index'`.

## Global Constraints

- Оперативное время идёт непрерывно с `tempo` сценария; командующий не управляет скоростью; пауза не инструмент командования; техническая остановка — только роль технической эксплуатации вне командной комнаты, в разборе отмечается как перерыв (разделы 3.5, 6, 7.1).
- Эталонный темп: `tempo = 24` оперативные минуты за минуту реального времени; контрольная точка — каждые `300` оперативных минут (план 01).
- `operationalNow = startAt + (realNow − realStartedAt) × tempo`; шаг часов — раз в 1 с реального времени (общий договор).
- Шлюзы `REVIEW_REQUIRED`, `APPROVAL_REQUIRED` и эскалация посреднику в сеансе с `commandMode` не останавливают поток; организатор вне комнаты вводные не утверждает (раздел 3.4).
- Одно событие — один факт журнала: карта, показатели и секции видят его в один и тот же шаг (раздел 7.4).
- Сервер — источник истины; каждая сторона видит только свою проекцию: ни `isFalse`, ни чужих событий, ни донесений, ещё не дошедших до штаба (раздел 16).
- Случайности записаны: каждая выдача планировщика пишет факт `random` с зерном, индексом интервала и контрольным хешем; разбор не порождает новых случайностей.
- «Неизвестно» не заменяется нулём: запас `null` остаётся `null` при любом событии.
- Каждое правило части — учебное допущение `FLOW-COMMAND-V1` и строка в `packages/sim/data/rules/norms.json` (массив `modernEnvironment`, `kind: "assumption"`, `id` с префиксом `kshvi-flow-`); числа в коде и в строке сверяет тест.
- Русские подписи названий событий, донесений и сообщений; без английских слов на экранах.
- Проверки во время работы — `npx vitest run <файл>`; перед коммитом каждой задачи — `npm run typecheck 2>&1 | tail -3`. Коммиты на русском.

## Review Focus

- **Дрейф часов на длинном бою.** Три часа реального времени с дрожанием тиков, пропущенными тиками, скачком настенных часов и зависанием процесса: оперативное время не копит ошибку, не идёт назад и не перепрыгивает минуты и часы за один тик — тесты в задаче 9.
- **Контрольная точка без единого решения всё равно наступает и ломает план.** Время сдвинулось, пачка новых донесений пришла, задача направления помечена сорванной — тест в задаче 6; полный прогон без решений — задача 8.
- **Шлюзы никогда не останавливают поток.** Профиль с `manualApprovalShare = 1`, досрочная вводная, вводная вне делегирования, цикл посредника в режиме `ADVISORY` — поток событий и донесений идёт без ожидания человека — тесты в задачах 2 и 4.
- **Длинный бой не пухнет.** Донесения, события и записи планировщика за три оперативных суток остаются в границах окна хранения, проекция не растёт — тесты в задачах 6 и 8.
- **Прогноз не открывает будущее.** `simulateAhead` не пишет журнал, не меняет входное состояние и не повторяет настоящие будущие события (другое зерно ГСЧ) — тест в задаче 8.

---

### Task 1: Коэффициенты, состояние потока, расширение события

**Files:**
- Create: `packages/kshvi/src/command/time/coefficients.ts`
- Create: `packages/kshvi/src/command/time/types.ts`
- Create: `packages/kshvi/src/command/time/flow-state.ts`
- Create: `packages/kshvi/src/command/time/index.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт `./time`)
- Modify: `packages/kshvi/src/command/operation/types.ts` — поля `OperationEvent`, поле `OperationState.flow`, член `'break'` в `OperationFact['type']`, поле `SideProjection.checkpoint` объявляется в задаче 6
- Modify: файл `createOperation` (части 02) — в конце `seedOperationFlow(state, draft)`
- Modify: `packages/sim/data/rules/norms.json` — пять строк `kshvi-flow-*` в `modernEnvironment`
- Create: `packages/kshvi/tests/helpers/command-flow-fixture.ts`
- Test: `packages/kshvi/tests/command-flow-state.test.ts`

**Interfaces:**
- Consumes: `OperationState`, `OperationEvent`, `OperationFact`, `Report`, `CommandUnit`, `LonLat`, `CommsState`, `createOperation`, `advanceOperation` (часть 02); `CommandScenario`, `StaffAreaId`, `MAJOR_EVENT_KIND_LABELS`, `referenceCommandScenario`, `REFERENCE_MARKER_IDS` (часть 01); `AutonomyProfile`, `createAutonomyProfile`, `SchedulerRuntimeState`, `EventCategory` (`@def-ops/kshvi-events`)
- Produces (`coefficients.ts`): `const COMMAND_FLOW` (значения ниже, `as const`, заморожено); `const FLOW_NORM_ROWS: Readonly<Record<string, Exclude<keyof typeof COMMAND_FLOW, 'assumptionId' | 'templateSetVersion'>>>`
- Produces (`types.ts`):

```ts
export type EventSeverity = Report['severity'];
export type EventMapMark = Readonly<{
  layer: 'STRIKES' | 'FORCES' | 'COMMS' | 'SUPPLY' | 'ENGINEERING' | 'RECON'; position: LonLat; radiusKm: number; label: string }>;
export type EventUnitChange = Readonly<{
  unitId: string; field: 'killed' | 'wounded' | 'equipmentDestroyed' | 'ammoSalvos' | 'fuelKm' | 'comms';
  key: string | null;                 // тип техники для equipmentDestroyed
  delta: number | null;               // для comms — null
  to: CommsState | null;              // только для comms
}>;
export type ObjectiveOutcome = Readonly<{ status: 'ACHIEVED' | 'FAILED' | 'UNDETERMINED'; at: string; reason: string }>;
export type CheckpointSideSummary = Readonly<{
  index: number; at: string; trigger: 'SCHEDULE' | 'MAJOR_EVENT';
  newReports: number; newEvents: number; contradictions: number;
  brokenObjectiveIds: readonly string[]; refutedReportIds: readonly string[];
}>;
export type CommandFlowState = Readonly<{
  autonomy: AutonomyProfile;                         // из подготовки или MEDIUM по умолчанию
  scheduler: SchedulerRuntimeState;
  schedulerCursorSecond: number;                     // конец последнего закрытого интервала, секунды от startAt
  pendingReports: readonly Report[];                 // ещё не дошли до штаба: receivedAt позже clock.now
  reportAccumulators: Readonly<Record<string, number>>;   // `${sideId}/${area}` — дробный остаток донесений
  reportSerial: number;
  lastCheckpointAt: string;
  lastCheckpoint: Readonly<Record<string, CheckpointSideSummary>>;   // по сторонам
  objectiveLines: Readonly<Record<string, readonly LonLat[]>>;       // objectiveId → рубеж
  outcomes: Readonly<Record<string, ObjectiveOutcome>>;
}>;
```

- Produces (`OperationEvent`, расширение): к полям части 02 добавляются обязательные `tick: number` (`clock.tick` шага, где событие создано), `templateId: string | null`, `areaId: StaffAreaId`, `directionId: string | null`, `severity: EventSeverity`, `affectedUnitIds: readonly string[]`, `changes: readonly EventUnitChange[]`, `mark: EventMapMark | null`, `causeEventIds: readonly string[]`. `OperationFact['type']` получает член `'break'` с `payload: { reason: 'TECHNICAL_STOP' | 'STALL' | 'RESTART'; phase: 'START' | 'END'; realGapMs?: number }`.
- Produces (`flow-state.ts`):
  - `function makeOperationEvent(state: OperationState, partial: Pick<OperationEvent, 'id' | 'kind' | 'at' | 'sideIds' | 'areaId'> & Partial<OperationEvent>): OperationEvent` — `tick = state.clock.tick`, остальное по умолчанию пусто/`null`/`'ROUTINE'`
  - `const MAJOR_EVENT_KINDS: readonly string[]` — ключи `MAJOR_EVENT_KIND_LABELS`; `function isMajorEvent(event: Pick<OperationEvent, 'kind'>): boolean`
  - `function appendFact(state: OperationState, fact: Omit<OperationFact, 'seq'>): OperationState` — `seq` = последний `seq` журнала + 1 (если в части 02 уже есть такая функция — реэкспортировать её)
  - `function markerLine(markers: readonly Readonly<{ id: string; geometry?: unknown }>[] | undefined, markerId: string | null): readonly LonLat[] | null` — `LineString` → координаты; `Polygon` → внешнее кольцо; `Point` → одна точка; нет знака, нет геометрии или `markerId === null` → `null`
  - `function seedOperationFlow(state: OperationState, draft: Pick<PreparationDraft, 'autonomy' | 'initialMap'>): OperationState` — `autonomy ?? createAutonomyProfile({ profileId: 'command-' + sessionId, level: 'MEDIUM' })`; `scheduler` — `{ stageId: 'command', scale: 'strategic', operationalSecond: 0, facts: {}, resources: [], availableObservationSourceIds: [], availableChannelIds: [], environmentCoverageAreaIds: scenario.staffAreas, occurrences: [], intervalEventCount: 0, stageEventCount: 0, stageSeverityCost: 0 }`; `lastCheckpointAt = clock.startAt`; `objectiveLines` — по `markerLine` для задач с `lineMarkerId`
  - `function ensureFlow(state: OperationState): OperationState` — состоянию без `flow` (сохранено до этой части) заводит поток с профилем `MEDIUM`, пустыми рубежами и `lastCheckpointAt = clock.now`; состоянию с `flow` возвращает его же

Коэффициенты (учебное допущение `FLOW-COMMAND-V1`; числа — решение плана, источника нет):

```ts
export const COMMAND_FLOW = {
  assumptionId: 'FLOW-COMMAND-V1',
  templateSetVersion: 'kshvi-command-flow-1',
  events: {
    intervalMinutes: 5, attemptsPerAreaPerOperationalHourAtFull: 2, referenceAttemptsPerHour: 8,   // 8 — уровень MEDIUM методического профиля
    minAreaWeight: 0.5, maxAreaWeight: 2,
    reactionPerExecutedDecision: 0.05, reactionMaxFactor: 1.3, reactionWindowMinutes: 60,
    personnelKilledShare: 0.3, cooldownSeconds: 300,
    occurrenceRetentionMinutes: 360, eventRetentionMinutes: 720,
  },
  reports: {
    perAreaPerOperationalHourBase: 15, intensityOffset: 0.5, minPerAreaPerOperationalHour: 4,
    lagMinutes: { CONNECTED: 2, DEGRADED: 15, LOST: 90 }, lagJitter: 0.5,          // лаг = база × (0.5 + u)
    contradictionProbability: 0.1, contradictionDeviation: { min: 0.3, max: 0.6 }, twinLagMinutes: { min: 5, max: 20 },
    retentionMinutes: 720, maxPerSide: 600,
  },
  checkpoints: { minMajorGapMinutes: 30, brokenStrengthShareBelow: 0.6, brokenCommsLostShareAtLeast: 0.5 },
  completion: { achieveRadiusKm: 10, achieveStrengthShare: 0.5 },
  clock: { tickMs: 1000, maxCatchUpRealMs: 10_000, persistEveryTicks: 10, stepMinutes: 5 },
} as const;
```

`FLOW_NORM_ROWS`: `kshvi-flow-events` → `events`, `kshvi-flow-reports` → `reports`, `kshvi-flow-checkpoints` → `checkpoints`, `kshvi-flow-completion` → `completion`, `kshvi-flow-clock` → `clock`. Строка norms.json: `{ "id", "kind": "assumption", "module": "packages/kshvi/src/command/time/coefficients.ts", "title": "… (учебное допущение)", "source": "Учебное допущение FLOW-COMMAND-V1", "parameters": <секция COMMAND_FLOW>, "description", "limitations": "Только проведение КШВИ; эмпирическая калибровка не выполнена" }`.

Фикстура `tests/helpers/command-flow-fixture.ts` (используется задачами 1–9):

```ts
export const AT = '2030-01-01T06:00:00Z';
export function flowUnit(over: Partial<CommandUnit> & Pick<CommandUnit, 'id' | 'sideId'>): CommandUnit;
// по умолчанию: echelon 'BRIGADE', parentId null, directionId 'dir-n', name = id, service 'GROUND', position [30, 50], route null,
// speedKmh null, personnel { strength: 3000, authorized: 3000, killed: 0, wounded: 0 }, equipment { tank: { ready: 40, damaged: 0, destroyed: 0 } },
// stocks { fuelKm: 300, ammoSalvos: 10 }, morale 70, comms 'CONNECTED', activeDecisionId null, battalions []
export function flowOperation(over?: Readonly<{ units?: readonly CommandUnit[]; scenario?: Partial<CommandScenario>; autonomy?: AutonomyProfile | null; seed?: string }>): OperationState;
// createOperation({ sessionId: 's', mode: 'TEAM_VS_COMPUTER', seed: over.seed ?? 'flow', draft }) на draft = emptyPreparationDraft(AT) с
// command = { ...referenceCommandScenario(AT), directions: [{ id:'dir-n', name:'Северное', sideId:'red' }, { id:'dir-s', name:'Южное', sideId:'blue' }],
//   objectives: obj-red (red, dir-n, lineMarkerId 'ref-line-north', дедлайн AT+1 сутки), obj-blue (blue, dir-s, lineMarkerId 'ref-line-south', тот же дедлайн),
//   time: { startAt: AT, endAt: '2030-01-04T06:00:00Z', tempo: 24, checkpointEveryOperationalMinutes: 300, checkpointsOnMajorEvents: true },
//   completion: { onObjectiveOutcome: true, combatIneffectivePercent: 40 }, ...over.scenario },
// initialMap.markers: ref-line-north = LineString [[29.9,50.5],[30.1,50.5]], ref-line-south = LineString [[29.9,49.5],[30.1,49.5]];
// units заменены переданными (по умолчанию: red a1, a2 в dir-n; blue b1 в dir-s), затем seedOperationFlow
export function runStep(state: OperationState, systemId: string, dtMinutes?: number): Readonly<{ state: OperationState; facts: readonly Omit<OperationFact, 'seq'>[] }>;
// при dtMinutes > 0 (по умолчанию 5) сдвигает clock.now на dtMinutes и clock.tick + 1; при 0 часы не трогает (тест сам готовит now и tick);
// вызывает систему из OPERATION_SYSTEMS с createRng(state.rng.seed, 0) и этим dtMinutes, собирает emit в журнал состояния и в facts
export function flatEscalation(value: number): CommandScenario['escalation'];   // две точки с одной интенсивностью на начало и конец
```

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-flow-state.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { COMMAND_FLOW, FLOW_NORM_ROWS, appendFact, ensureFlow, isMajorEvent, makeOperationEvent, markerLine } from '../src/command';
import { AT, flowOperation } from './helpers/command-flow-fixture';

describe('коэффициенты потока', () => {
  it('каждая секция — строка norms.json с теми же числами', () => {
    const rows = (norms.modernEnvironment as Array<Record<string, unknown>>).filter(row => String(row.id).startsWith('kshvi-flow-'));
    expect(rows.map(row => row.id).sort()).toEqual(Object.keys(FLOW_NORM_ROWS).sort());
    for (const row of rows) {
      expect(row.kind).toBe('assumption');
      expect(String(row.title)).toContain('учебное допущение');
      expect(row.parameters).toEqual(COMMAND_FLOW[FLOW_NORM_ROWS[String(row.id)]!]);
    }
  });
});

describe('состояние потока', () => {
  it('создание операции заводит поток: профиль MEDIUM, рубежи задач, курсор в нуле', () => {
    const state = flowOperation();
    expect(state.flow.autonomy.level).toBe('MEDIUM');
    expect(state.flow.schedulerCursorSecond).toBe(0);
    expect(state.flow.objectiveLines['obj-red']).toEqual([[29.9, 50.5], [30.1, 50.5]]);
    expect(state.flow.scheduler.environmentCoverageAreaIds).toEqual(state.scenario.staffAreas);
    expect(state.flow.lastCheckpointAt).toBe(state.clock.startAt);
  });
  it('состояние, сохранённое до части, продолжает ход: поток заводится из текущего времени', () => {
    const { flow: _flow, ...legacy } = flowOperation();
    const fixed = ensureFlow(legacy as never);
    expect(fixed.flow.autonomy.level).toBe('MEDIUM');
    expect(fixed.flow.lastCheckpointAt).toBe(fixed.clock.now);
    expect(fixed.flow.objectiveLines).toEqual({});
    expect(ensureFlow(fixed)).toBe(fixed);
  });
  it('рубеж из знака: линия, кольцо, точка; нет знака или геометрии — null', () => {
    const markers = [
      { id: 'l', geometry: { type: 'LineString', coordinates: [[1, 2], [3, 4]] } },
      { id: 'p', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
      { id: 'd', geometry: { type: 'Point', coordinates: [5, 6] } }, { id: 'n' },
    ];
    expect(markerLine(markers, 'l')).toEqual([[1, 2], [3, 4]]);
    expect(markerLine(markers, 'p')).toEqual([[0, 0], [1, 0], [1, 1], [0, 0]]);
    expect(markerLine(markers, 'd')).toEqual([[5, 6]]);
    expect([markerLine(markers, 'n'), markerLine(markers, 'нет'), markerLine(markers, null)]).toEqual([null, null, null]);
  });
  it('событие по умолчанию: тик шага, без изменений; крупными считаются виды сценария', () => {
    const state = flowOperation();
    const event = makeOperationEvent(state, { id: 'e1', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], areaId: 'DIRECTIONS' });
    expect(event).toMatchObject({ tick: state.clock.tick, changes: [], mark: null, affectedUnitIds: [], severity: 'ROUTINE', templateId: null });
    expect([isMajorEvent(event), isMajorEvent({ kind: 'cmd-red-dir-ambush' })]).toEqual([true, false]);
  });
  it('факт получает следующий seq', () => {
    const state = appendFact(appendFact(flowOperation(), { at: AT, type: 'tick', sideId: null, payload: {} }), { at: AT, type: 'tick', sideId: null, payload: {} });
    expect(state.journal.slice(-2).map(fact => fact.seq)).toEqual([state.journal.at(-2)!.seq, state.journal.at(-2)!.seq + 1]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-flow-state.test.ts`
Expected: FAIL — `COMMAND_FLOW is not exported`.

- [ ] **Step 3: Implement `coefficients.ts`, `types.ts`, `flow-state.ts`, extend `OperationEvent`, `OperationState.flow`, fact member `'break'`, call `seedOperationFlow` from `createOperation`, add norms rows, write the fixture.** Исправить компиляцию мест из «Входов» (обязательные поля события) через `makeOperationEvent`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-flow-state.test.ts && npx vitest run packages/kshvi/tests/command-*.test.ts`
Expected: PASS; существующие тесты частей 01–02, сравнивающие состояние целиком, дополняются полем `flow`.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/sim/data/rules/norms.json packages/kshvi/tests/helpers/command-flow-fixture.ts packages/kshvi/tests/command-flow-state.test.ts
git commit -m "КШВИ: состояние потока операции, расширение события и коэффициенты как учебные допущения"
```

---

### Task 2: Шлюзы не останавливают поток

**Files:**
- Modify: `packages/kshvi/src/runtime/input.ts` — `applyDelegation`, `proposeInput`
- Modify: `packages/kshvi/src/commands/conduct.ts` — `executeConductCommand` (`:197`), `ConductInputRecord` (`:46`)
- Modify: `packages/kshvi-agents/src/intermediary/cycle.ts` — `RunIntermediaryCycleInput`, `IntermediaryCycle`, ветки `ADVISORY` и `failure`
- Modify: `services/kshvi/src/instances/conduct-command-service.ts` — опция `commandModeOf`
- Modify: `services/kshvi/src/instances/command-service.ts` — проброс `commandModeOf` в конструктор
- Test: `packages/kshvi/tests/command-gates.test.ts`, `packages/kshvi-agents/tests/intermediary-cycle.test.ts` (добавить случаи), `services/kshvi/tests/command-gates-service.test.ts`

**Interfaces:**
- Produces:
  - `type GateOptions = Readonly<{ commandMode?: boolean }>`
  - `applyDelegation(delegation, input, options?: GateOptions)` — в режиме проведения вместо `APPROVAL_REQUIRED` возвращает `{ status: 'APPLIED', input, bypassedGate: 'APPROVAL_REQUIRED' }` (без `request`); без опции — как раньше
  - `proposeInput(input, options?: GateOptions)` — в режиме проведения досрочная вводная получает `approval.status = 'PLANNED'` и `bypassedGate: 'REVIEW_REQUIRED'`
  - `ConductInputRecord.bypassedGate?: 'REVIEW_REQUIRED' | 'APPROVAL_REQUIRED' | 'REQUIRES_REVIEW'`
  - `executeConductCommand(state, command, actor, operations?, options?: GateOptions)` — в режиме проведения: адаптивная вводная вне делегирования — `APPLIED` без заявки; реактивная с неразрешённым условием (`REQUIRES_REVIEW`) — `SUPPRESSED` с `bypassedGate: 'REQUIRES_REVIEW'`; команда `input.approve` отклоняется `В проведении вводные не утверждаются: шлюз не останавливает поток`; команды `time.pause`, `time.rate`, `time.resume`, `time.jump` отклоняются `В проведении время идёт само: пауза, темп и скачок недоступны`
  - `RunIntermediaryCycleInput.commandMode?: boolean`; `IntermediaryCycle.bypassedEscalation?: EscalationReason` — в режиме проведения ветка `ADVISORY` пропускается (команды подаются как у `DELEGATED`), отказ в праве или в команде не перехватывает назначение: статус `COMPLETED`, причина в `bypassedEscalation`; запрещённое действие по-прежнему не применяется
  - `new ConductCommandService({ …, commandModeOf?: (sessionId: string) => Promise<boolean> })`; `CommandService` принимает ту же опцию

- [ ] **Step 1: Write the failing tests**

`packages/kshvi/tests/command-gates.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { applyDelegation, proposeInput } from '../src/runtime/input';

const adaptive = { id: 'i1', kind: 'ADAPTIVE' as const, severity: 3, areaId: 'a', stageId: 's', effects: [] };
const narrow = { allowedSeverities: [1], allowedAreas: ['a'], allowedStages: ['s'], allowEffects: true };
const early = { kind: 'PLANNED' as const, sourceRole: 'leader', recipients: ['n'], scheduledAt: '2030-01-02T00:00:00Z', actualAt: '2030-01-01T00:00:00Z', channelId: 'c' };

describe('шлюзы вводных в проведении', () => {
  it('без режима проведения шлюзы прежние', () => {
    expect(applyDelegation(narrow, adaptive).status).toBe('APPROVAL_REQUIRED');
    expect(proposeInput(early).approval.status).toBe('REVIEW_REQUIRED');
  });
  it('вводная вне делегирования применяется, заявки нет, обход записан', () => {
    const result = applyDelegation(narrow, adaptive, { commandMode: true });
    expect(result).toMatchObject({ status: 'APPLIED', bypassedGate: 'APPROVAL_REQUIRED' });
    expect('request' in result).toBe(false);
  });
  it('досрочная плановая вводная не ждёт проверки', () => {
    const proposed = proposeInput(early, { commandMode: true });
    expect(proposed.deviation).toBe('EARLY');
    expect(proposed.approval.status).toBe('PLANNED');
    expect(proposed).toMatchObject({ bypassedGate: 'REVIEW_REQUIRED' });
  });
});
```

Дополнить тем же файлом три случая через `executeConductCommand` (состояние, актёр и `ConductOperations` — по образцу `services/kshvi/tests/e2e/conduct-cycle.test.ts`): адаптивная вводная вне делегирования с `{ commandMode: true }` даёт запись `status: 'APPLIED'`, `bypassedGate: 'APPROVAL_REQUIRED'`, `state.approvalRequests` пуст; `input.approve` и `time.pause` с `{ commandMode: true }` бросают русские сообщения из Interfaces; те же команды без опции работают как раньше.

`packages/kshvi-agents/tests/intermediary-cycle.test.ts` (два новых случая рядом с «ADVISORY готовит те же команды»):

```ts
it('в режиме проведения ADVISORY не ждёт человека и команды уходят', async () => {
  let submissions = 0;
  const server = serverFixture();
  const submit = server.submit;
  server.submit = async command => { submissions += 1; return submit(command); };
  const result = await runIntermediaryCycle({ assignment: assignmentFixture({ mode: 'ADVISORY' }), wake: wakeFixture, server, commandMode: true });
  expect(result.status).toBe('COMPLETED');
  expect(submissions).toBe(projectionFixture().requestedActions.length);
  expect(result.escalation).toBeUndefined();
});

it('в режиме проведения запрещённое действие не применяется и цикл не перехватывается', async () => {
  const projection = projectionFixture({ requestedActions: [...projectionFixture().requestedActions,
    { actionId: 'forbidden', kind: 'changeScenarioConcept', instanceId: 'higher', sectorId: 'north', payload: {} }] });
  const result = await runIntermediaryCycle({ assignment: assignmentFixture(), wake: wakeFixture, server: serverFixture(projection), commandMode: true });
  expect(result.status).toBe('COMPLETED');
  expect(result.assignment.status).not.toBe('INTERCEPTED');
  expect(result.bypassedEscalation).toBe('OUTSIDE_DELEGATION');
  expect(result.appliedForbiddenEffects).toEqual([]);
});
```

`services/kshvi/tests/command-gates-service.test.ts`: `ConductCommandService` с `commandModeOf: async id => id === 'cmd-session'` и делегированием `narrow`; адаптивная вводная в сеансе `cmd-session` — `APPLIED`, в сеансе `old-session` — `APPROVAL_REQUIRED` (остаётся ожидающая заявка).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-gates.test.ts packages/kshvi-agents/tests/intermediary-cycle.test.ts services/kshvi/tests/command-gates-service.test.ts`
Expected: FAIL — `bypassedGate` отсутствует, `commandMode` не принимается.

- [ ] **Step 3: Implement** `GateOptions` и ветки режима проведения в `input.ts`, `conduct.ts`, `cycle.ts`; `ConductCommandService.execute` вызывает `await this.commandModeOf?.(context.sessionId)` и передаёт `{ commandMode }` пятым аргументом `executeConductCommand`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-gates.test.ts packages/kshvi/tests/inputs.test.ts packages/kshvi-agents/tests/intermediary-cycle.test.ts services/kshvi/tests/command-gates-service.test.ts services/kshvi/tests/e2e/conduct-cycle.test.ts`
Expected: PASS (прежние тесты шлюзов без опции не меняются).

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/runtime/input.ts packages/kshvi/src/commands/conduct.ts packages/kshvi-agents/src/intermediary/cycle.ts services/kshvi/src/instances packages/kshvi/tests/command-gates.test.ts packages/kshvi-agents/tests/intermediary-cycle.test.ts services/kshvi/tests/command-gates-service.test.ts
git commit -m "КШВИ: шлюзы утверждения вводных и эскалации не останавливают поток в режиме проведения"
```

---

### Task 3: Шаблоны событий областей штаба и применение события к миру

**Files:**
- Create: `packages/kshvi/src/command/time/event-templates.ts`
- Create: `packages/kshvi/src/command/time/event-apply.ts`
- Create: `packages/kshvi/src/command/time/area-load.ts`
- Modify: `packages/kshvi/src/command/time/index.ts`
- Test: `packages/kshvi/tests/command-flow-events.test.ts`

**Interfaces:**
- Consumes: `COMMAND_FLOW`, `EventUnitChange`, `EventMapMark`, `makeOperationEvent` (задача 1); `EventTemplate`, `EventCategory`, `validateEventTemplate` (`@def-ops/kshvi-events`); `CommandScenario`, `StaffAreaId`, `STAFF_AREAS` (часть 01)
- Produces:
  - `const AREA_EVENT_CATEGORY: Readonly<Record<StaffAreaId, EventCategory>>` — одна категория на область (внутренний ярлык планировщика, на экран не выходит): `DIRECTIONS` → `maneuver`, `INTELLIGENCE` → `reconnaissance`, `FIRES` → `combat`, `AIR_AND_AIR_DEFENSE` → `interaction`, `DRONES_AND_EW` → `maintenance`, `LOGISTICS` → `logistics`, `COMMUNICATIONS` → `control`, `ENGINEERING_AND_PROTECTION` → `engineering`. Скорость событий области равна `λ × вес` ровно потому, что категория принадлежит одной области
  - `const AREA_UNIT_SERVICES: Readonly<Record<StaffAreaId, readonly CommandUnit['service'][]>>` — `DIRECTIONS` `['GROUND','NAVY']`, `INTELLIGENCE` `['SPECIAL']`, `FIRES` `['MISSILE','ARTILLERY']`, `AIR_AND_AIR_DEFENSE` `['AIR','AIR_DEFENSE']`, `DRONES_AND_EW` `['DRONES','EW']`, `LOGISTICS` `['LOGISTICS']`, `COMMUNICATIONS` `['SIGNALS']`, `ENGINEERING_AND_PROTECTION` `['ENGINEERS','PROTECTION']`
  - `function buildCommandEventTemplates(scenario: CommandScenario): readonly EventTemplate[]` — по шаблону на сторону × область × вид из таблицы ниже; `templateId = 'command-' + sideId + '-' + виду`; `sideIds = [sideId]` (кулдаун каждой стороны независим), `scales = ['strategic']`, `stageIds = ['command']`, `geography.areaIds = [область]`, `operationalWindows = [{ startMinute: 0, endMinute: 10_000_000 }]`, `limits = { cooldownSeconds: COMMAND_FLOW.events.cooldownSeconds, maxOccurrences: 1_000_000, maxPerStage: 1_000_000, mutuallyExclusiveGroupIds: [] }`, `cascade = { allowedTemplateIds: [], maxDepth: 1, maxEvents: 0 }`, `observations = []`, `reports = []`, `provenance` — `TRAINING_ASSUMPTION` с `FLOW-COMMAND-V1`, `effects` — один `catalog.effect` (операция из таблицы, `mechanism: 'KSHVI_FLOW_V1'`)
  - `function pickEventUnit(state: OperationState, sideId: string, area: StaffAreaId, eventId: string): CommandUnit | null` — лист (единица без подчинённых) стороны с нужной службой из `AREA_UNIT_SERVICES`, отсортированных по `id`; индекс — `canonicalHash(eventId)` по модулю числа кандидатов; нет кандидатов — `null`
  - `function buildEventChanges(unit: CommandUnit, template: EventTemplate, parameters: Readonly<Record<string, number>>): Readonly<{ changes: readonly EventUnitChange[]; mark: EventMapMark }>`
  - `function applyOperationEvent(state: OperationState, event: OperationEvent): OperationState` — применяет `event.changes` и дописывает событие в `state.events`
  - `function areaLoadWeights(state: OperationState, sideId: string): Readonly<Record<StaffAreaId, number>>`

Таблица видов (операция каталога; параметр — диапазон доли, единица `ratio`; `P` — потери личного состава, `E` — уничтоженная техника, `A` — расход боекомплекта, `F` — расход запаса хода, `D`/`L` — связь `DEGRADED`/`LOST`, `I` — только сведения):

| Область | Вид и русское название | Эффект |
|---|---|---|
| `DIRECTIONS` | `dir-counterattack` «Контратака противника на направлении»; `dir-ambush` «Засада на колонну»; `dir-flank` «Давление на стык объединений» | `P` 0,002–0,015; `E` 0,01–0,05; `P` 0,001–0,008 |
| `INTELLIGENCE` | `int-contact-lost` «Потеряно наблюдение за противником»; `int-false-position` «Ложное положение противника в донесениях»; `int-recon-loss` «Потеряна разведывательная группа» | `I`; `I` (признак `forceContradiction`); `P` 0,001–0,004 |
| `FIRES` | `fir-counterbattery` «Ответный огонь по батарее»; `fir-ammo-burn` «Перерасход боеприпасов»; `fir-strike-node` «Удар по узлу в глубине» | `E` 0,02–0,1; `A` 0,05–0,2; `P` 0,002–0,01 |
| `AIR_AND_AIR_DEFENSE` | `air-raid` «Налёт авиации»; `air-ad-gap` «Удар через дыру в ПВО»; `air-sortie-loss` «Потеря самолётов на вылете» | `P` 0,001–0,01; `E` 0,02–0,08; `E` 0,02–0,06 |
| `DRONES_AND_EW` | `ew-comms-jam` «Подавление связи»; `ew-nav-spoof` «Подмена навигации»; `drone-swarm-loss` «Потеря беспилотников» | `D`; `D`; `E` 0,05–0,2 |
| `LOGISTICS` | `log-convoy-delay` «Задержка колонны подвоза»; `log-depot-hit` «Удар по складу»; `log-road-closed` «Закрыта дорога подвоза» | `F` 0,05–0,15; `A` 0,1–0,3; `F` 0,05–0,2 |
| `COMMUNICATIONS` | `com-node-down` «Потеря узла связи»; `com-delay` «Задержка доведения приказов»; `com-radio-silence` «Подразделение не выходит на связь» | `L`; `D`; `L` |
| `ENGINEERING_AND_PROTECTION` | `eng-minefield` «Подрыв на минном поле»; `eng-bridge-damage` «Повреждена переправа»; `eng-obstacle` «Заграждение на маршруте» | `E` 0,01–0,04 (+ `P` 0,001–0,004 тем же событием); `I`; `F` 0,03–0,1 |

Операции каталога: `P` → `recordPersonnelChange` (параметр `lossShare`), `E` → `transitionEquipment` (`destroyShare`), `A` → `consumeResource` с `target.ref = 'ammoSalvos'` (`consumeShare`), `F` → `consumeResource` с `target.ref = 'fuelKm'`, `D`/`L` → `applyCommunicationFailure` со статическим параметром `mode` `'DEGRADED'`/`'LOST'`, `I` → `markObservationStale` (`int-false-position` — `recordInformationState`). Тяжесть: `severity.cost` 1 у `I`, `D`, `F`, `A`; 2 у `P` и `E` с верхней долей до 0,05; 3 у остальных; в донесениях 1 → `ROUTINE`, 2 → `IMPORTANT`, 3 → `CRITICAL`.

Правила `buildEventChanges` (учебное допущение, строка `kshvi-flow-events`): `P` — `loss = round(strength × share)`, убитые `round(loss × personnelKilledShare)`, раненые `loss − убитые`; `E` — тип техники с наибольшим `ready`, `round(ready × share)`, не меньше 1, если есть исправная; `A`/`F` — `−round(запас × share, 1)`, запас `null` не меняется и изменения не создаёт; `D`/`L` — `to` по `mode`; `I` — без изменений. Отметка карты: `DIRECTIONS` → `FORCES` 5 км; `INTELLIGENCE` → `RECON` 10; `FIRES`, `AIR_AND_AIR_DEFENSE` → `STRIKES` 5; `DRONES_AND_EW`, `COMMUNICATIONS` → `COMMS` 15; `LOGISTICS` → `SUPPLY` 3; `ENGINEERING_AND_PROTECTION` → `ENGINEERING` 3; подпись — название шаблона, позиция — позиция единицы.

`applyOperationEvent`: `killed`/`wounded` растут, `strength` убывает на их сумму, не ниже 0; `equipmentDestroyed` переводит `ready` → `destroyed` по типу; `ammoSalvos`/`fuelKm` не ниже 0 и `null` остаётся `null`; `comms` только ухудшается (`CONNECTED` < `DEGRADED` < `LOST`).

`areaLoadWeights`: доля листьев стороны в службах области × число областей сценария, зажатая в `[minAreaWeight, maxAreaWeight]`; область без единиц получает `minAreaWeight`, ни одна область не получает ноль.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-flow-events.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { validateEventTemplate } from '../../kshvi-events/src';
import { AREA_EVENT_CATEGORY, STAFF_AREAS, applyOperationEvent, areaLoadWeights, buildCommandEventTemplates, buildEventChanges, makeOperationEvent, pickEventUnit } from '../src/command';
import { AT, flowOperation, flowUnit } from './helpers/command-flow-fixture';

describe('шаблоны событий областей штаба', () => {
  const state = flowOperation();
  const templates = buildCommandEventTemplates(state.scenario);
  it('48 шаблонов: две стороны × восемь областей × три вида; все проходят проверку шаблона', () => {
    expect(templates).toHaveLength(48);
    expect(templates.filter(item => validateEventTemplate(item).valid)).toHaveLength(48);
    expect(new Set(templates.map(item => item.templateId)).size).toBe(48);
  });
  it('у каждой области одна категория, у каждого шаблона одна сторона', () => {
    for (const area of STAFF_AREAS) {
      const own = templates.filter(item => item.applicability.geography.areaIds[0] === area);
      expect(own).toHaveLength(6);
      expect(new Set(own.map(item => item.category))).toEqual(new Set([AREA_EVENT_CATEGORY[area]]));
    }
    expect(templates.every(item => item.applicability.sideIds.length === 1)).toBe(true);
  });
});

describe('применение события', () => {
  const unit = flowUnit({ id: 'a1', sideId: 'red' });
  const template = buildCommandEventTemplates(flowOperation().scenario).find(item => item.templateId === 'command-red-dir-counterattack')!;
  it('потери 1 %: 30 человек, из них 9 убитых и 21 раненый, отметка на карте', () => {
    const { changes, mark } = buildEventChanges(unit, template, { lossShare: 0.01 });
    expect(changes).toEqual([
      { unitId: 'a1', field: 'killed', key: null, delta: 9, to: null },
      { unitId: 'a1', field: 'wounded', key: null, delta: 21, to: null },
    ]);
    expect(mark).toEqual({ layer: 'FORCES', position: [30, 50], radiusKm: 5, label: 'Контратака противника на направлении' });
  });
  it('мир меняется: численность убывает, запас null остаётся null, связь только ухудшается', () => {
    const base = flowOperation({ units: [flowUnit({ id: 'a1', sideId: 'red', stocks: { fuelKm: null, ammoSalvos: 10 }, comms: 'LOST' })] });
    const event = makeOperationEvent(base, { id: 'e1', kind: 'x', at: AT, sideIds: ['red'], areaId: 'DIRECTIONS', changes: [
      { unitId: 'a1', field: 'killed', key: null, delta: 9, to: null }, { unitId: 'a1', field: 'wounded', key: null, delta: 21, to: null },
      { unitId: 'a1', field: 'fuelKm', key: null, delta: -5, to: null }, { unitId: 'a1', field: 'comms', key: null, delta: null, to: 'DEGRADED' },
      { unitId: 'a1', field: 'equipmentDestroyed', key: 'tank', delta: 4, to: null }] });
    const next = applyOperationEvent(base, event);
    expect(next.units.a1).toMatchObject({ personnel: { strength: 2970, killed: 9, wounded: 21 }, stocks: { fuelKm: null, ammoSalvos: 10 }, comms: 'LOST',
      equipment: { tank: { ready: 36, damaged: 0, destroyed: 4 } } });
    expect(next.events.at(-1)).toBe(event);
  });
  it('выбор единицы детерминирован и ограничен стороной и службами области', () => {
    const st = flowOperation({ units: [flowUnit({ id: 'f1', sideId: 'red', service: 'ARTILLERY' }), flowUnit({ id: 'f2', sideId: 'red', service: 'MISSILE' }),
      flowUnit({ id: 'g1', sideId: 'red' }), flowUnit({ id: 'x1', sideId: 'blue', service: 'ARTILLERY' })] });
    const picks = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'].map(id => pickEventUnit(st, 'red', 'FIRES', id)!.id);
    expect(picks.every(id => id === 'f1' || id === 'f2')).toBe(true);
    expect(pickEventUnit(st, 'red', 'FIRES', 'e1')!.id).toBe(picks[0]);
    expect(pickEventUnit(st, 'red', 'COMMUNICATIONS', 'e1')).toBeNull();
  });
});

describe('нагрузка по областям', () => {
  it('область с одной единицей из ста получает нижний вес 0,5, пустая область — тоже, никто не получает ноль', () => {
    const units = [...Array.from({ length: 99 }, (_, i) => flowUnit({ id: `g${i}`, sideId: 'red' })), flowUnit({ id: 'e1', sideId: 'red', service: 'ENGINEERS' })];
    const weights = areaLoadWeights(flowOperation({ units }), 'red');
    expect(weights.ENGINEERING_AND_PROTECTION).toBe(0.5);
    expect(weights.COMMUNICATIONS).toBe(0.5);
    expect(weights.DIRECTIONS).toBe(2);
    expect(Object.values(weights).every(value => value >= 0.5 && value <= 2)).toBe(true);
  });
});
```

Добавить случаи на `E` (тип с наибольшим `ready`, не меньше одной единицы) и на `A` с `ammoSalvos: null` (изменений нет).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-flow-events.test.ts`
Expected: FAIL — `buildCommandEventTemplates is not a function`.

- [ ] **Step 3: Implement** `event-templates.ts` (данные таблицы — один массив строк, шаблон строится одной функцией), `event-apply.ts`, `area-load.ts`. Если `validateEventTemplate` требует поля, которых нет в описании, — добавить их в сборщик шаблона, не ослабляя валидатор.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-flow-events.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/time packages/kshvi/tests/command-flow-events.test.ts
git commit -m "КШВИ: шаблоны событий областей штаба, применение события и нагрузка по областям"
```

---

### Task 4: Система `scheduler`: поток событий между контрольными точками

**Files:**
- Create: `packages/kshvi/src/command/time/profile.ts`
- Create: `packages/kshvi/src/command/time/scheduler-system.ts`
- Modify: `packages/kshvi/src/command/operation/` — `OPERATION_SYSTEMS`: вставить `SCHEDULER_SYSTEM` сразу после `clock`
- Modify: `packages/kshvi/src/command/time/index.ts`
- Test: `packages/kshvi/tests/command-flow-scheduler.test.ts`

**Interfaces:**
- Consumes: задачи 1 и 3; `scheduleOperationalRange`, `fixedOperationalIntervals`, `createAutonomyProfile`, `canonicalHash` (`@def-ops/kshvi-events`); `OperationSystem`, `StepContext`, `advanceOperation` (часть 02)
- Produces:
  - `function escalationIntensityAt(curve: CommandScenario['escalation'], at: string): number` — линейная интерполяция между точками, до первой точки — её значение, после последней — её значение, пустая кривая — `0`
  - `function commandModeProfile(base: AutonomyProfile, input: Readonly<{ intensity: number; sideFactors: Readonly<Record<string, number>> }>): AutonomyProfile` — `level: 'CUSTOM'`; настройки `base.settings`, кроме: `attemptsPerOperationalHour = attemptsPerAreaPerOperationalHourAtFull × intensity × base.settings.attemptsPerOperationalHour / referenceAttemptsPerHour`, `intervalMinutes = 5`, **`manualApprovalShare = 0`**, `maxEventsPerInterval = max(base, 40)`, `maxEventsPerStage = 1_000_000`, `maxSeverityCost = max(base, 3)`, `severityBudgetPerStage = 1_000_000_000`; оси интенсивности `base` сохраняются, `sides[side] = (base.sides[side] ?? 1) × sideFactors[side]`
  - `function reactionFactor(state: OperationState, sideId: string, at: string): number` — `1 + reactionPerExecutedDecision × n`, `n` — число фактов `decision.executed` стороны за последние `reactionWindowMinutes` до `at`, потолок `reactionMaxFactor`
  - `const SCHEDULER_SYSTEM: OperationSystem` (`id: 'scheduler'`)

Шаг системы:
1. `status === 'COMPLETED'` — вернуть состояние. `ensureFlow`. `toSecond = floor((clock.now − clock.startAt) / 1000)`.
2. Закрытые интервалы — `fixedOperationalIntervals(flow.schedulerCursorSecond, toSecond, 5)`. Обрабатываются именно от курсора, а не от `now − dt`, поэтому размер шага часов результат не меняет.
3. На каждый интервал: `intensity = escalationIntensityAt(scenario.escalation, середина интервала)`; `sideFactors[side] = reactionFactor(state, side, середина)`; `profile = commandModeProfile(flow.autonomy, …)`; цели — `{ sideId, areaId, weight: areaLoadWeights(state, sideId)[area] }` для каждой стороны сценария и каждой области `scenario.staffAreas`; `categories` — различные `AREA_EVENT_CATEGORY` включённых областей; `scheduleOperationalRange({ fromSecond: начало, toSecond: конец, profile, templates, state: flow.scheduler, targets, categories, seed: ctx.rng.state().seed, branchId: state.sessionId, snapshotHash: state.sessionId, templateSetVersion: COMMAND_FLOW.templateSetVersion })`. ГСЧ шага не тянется: все розыгрыши планировщика ключевые, зависят от зерна и номера интервала.
4. Каждое созданное событие (статус `PENDING_APPROVAL` не ждёт — применяется так же): единица — `pickEventUnit`, изменения — `buildEventChanges` по параметрам события, `at = начало интервала + floor(300 × доля)`, `доля` — первые 8 шестнадцатеричных знаков `canonicalHash(eventId)` как доля от `0xffffffff`; `id = eventId`, `kind = templateId`, `sideIds = [target.sideId]`, `severity` — по `severity.cost`, `tick = clock.tick`, `payload = { eventId, kind, areaId, severity, affectedUnitIds, templateId, parameters, traceHash }`, `forceContradiction: true` в `payload` у `int-false-position`. События интервала — по `(at, id)`: `applyOperationEvent`, затем **один** `ctx.emit({ type: 'event', sideId, payload: { …payload, changes, mark, directionId } })`.
5. На каждый закрытый интервал — `ctx.emit({ type: 'random', payload: { purpose: 'scheduler.interval', seed, intervalIndex, controlHash, createdEventIds } })`.
6. `flow.scheduler` — состояние диапазона без записей старше `occurrenceRetentionMinutes` от `toSecond`; `schedulerCursorSecond` — конец последнего интервала.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-flow-scheduler.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { createAutonomyProfile } from '../../kshvi-events/src';
import { advanceOperation, commandModeProfile, escalationIntensityAt, reactionFactor, STAFF_AREAS } from '../src/command';
import { AT, flatEscalation, flowOperation, flowUnit } from './helpers/command-flow-fixture';

const t = (hours: number) => new Date(Date.parse(AT) + hours * 3_600_000).toISOString();
const events = (state: ReturnType<typeof flowOperation>) => state.events.map(item => item.id);

describe('кривая наращивания и профиль', () => {
  const curve = [{ at: AT, intensity: 0.3 }, { at: t(10), intensity: 0.9 }];
  it('линейная интерполяция, края и пустая кривая', () => {
    expect(escalationIntensityAt(curve, t(5))).toBeCloseTo(0.6, 9);
    expect([escalationIntensityAt(curve, t(-1)), escalationIntensityAt(curve, t(20)), escalationIntensityAt([], t(1))]).toEqual([0.3, 0.9, 0]);
  });
  it('шлюз вычищен: ручное утверждение 0, интервал 5 минут; уровень OFF даёт ноль попыток', () => {
    const base = createAutonomyProfile({ profileId: 'p', level: 'CUSTOM', settings: { attemptsPerOperationalHour: 8, intervalMinutes: 60, maxEventsPerInterval: 2, maxEventsPerStage: 5,
      maxSeverityCost: 2, severityBudgetPerStage: 10, maxCascadeDepth: 1, maxCascadeEvents: 1, manualApprovalShare: 1 } });
    const profile = commandModeProfile(base, { intensity: 0.5, sideFactors: { red: 1.2 } });
    expect(profile.settings).toMatchObject({ manualApprovalShare: 0, intervalMinutes: 5, attemptsPerOperationalHour: 1, maxEventsPerInterval: 40, maxSeverityCost: 3 });
    expect(profile.intensity.sides.red).toBeCloseTo(1.2, 9);
    expect(commandModeProfile(createAutonomyProfile({ profileId: 'o', level: 'OFF' }), { intensity: 1, sideFactors: {} }).settings.attemptsPerOperationalHour).toBe(0);
  });
  it('реакция на действия стороны: 4 решения за час — 1,2, потолок 1,3, чужие и старые не считаются', () => {
    const facts = (n: number, side: string, at: string) => Array.from({ length: n }, () => ({ at, type: 'decision.executed' as const, sideId: side, payload: {} }));
    const base = flowOperation();
    const withFacts = (list: ReturnType<typeof facts>) => list.reduce((s, f) => ({ ...s, journal: [...s.journal, { ...f, seq: s.journal.length + 1 }] }), base);
    const at = t(2);
    expect(reactionFactor(base, 'red', at)).toBe(1);
    expect(reactionFactor(withFacts(facts(4, 'red', t(1.5))), 'red', at)).toBeCloseTo(1.2, 9);
    expect(reactionFactor(withFacts(facts(10, 'red', t(1.5))), 'red', at)).toBe(1.3);
    expect(reactionFactor(withFacts([...facts(4, 'blue', t(1.5)), ...facts(4, 'red', t(0.5))]), 'red', at)).toBe(1);
  });
});

describe('система scheduler', () => {
  const busy = () => flowOperation({ scenario: { escalation: flatEscalation(1) } });
  it('события идут: каждая область каждой стороны получает события за сутки', () => {
    const state = advanceOperation(busy(), t(24));
    for (const side of ['red', 'blue']) for (const area of STAFF_AREAS) {
      expect(state.events.filter(item => item.sideIds[0] === side && item.areaId === area).length).toBeGreaterThan(0);
    }
  });
  it('шлюзы не стопорят: профиль подготовки с ручным утверждением 100 % всё равно даёт применённые события', () => {
    const autonomy = createAutonomyProfile({ profileId: 'gate', level: 'CUSTOM', settings: { attemptsPerOperationalHour: 8, intervalMinutes: 15, maxEventsPerInterval: 6,
      maxEventsPerStage: 120, maxSeverityCost: 3, severityBudgetPerStage: 240, maxCascadeDepth: 2, maxCascadeEvents: 4, manualApprovalShare: 1 } });
    const state = advanceOperation(flowOperation({ autonomy, scenario: { escalation: flatEscalation(1) } }), t(12));
    expect(state.events.length).toBeGreaterThan(20);
    expect(state.journal.some(fact => /approval/i.test(JSON.stringify(fact)))).toBe(false);
  });
  it('размер шага часов не влияет: 24 секунды и 5 минут дают одни и те же события', () => {
    const fine = advanceOperation(busy(), t(2), 0.4);
    const coarse = advanceOperation(busy(), t(2), 5);
    expect(events(fine)).toEqual(events(coarse));
    expect(fine.flow.schedulerCursorSecond).toBe(coarse.flow.schedulerCursorSecond);
    expect(fine.flow.schedulerCursorSecond).toBe(7200);
  });
  it('повтор с тем же зерном даёт те же события, другое зерно — другие', () => {
    expect(events(advanceOperation(busy(), t(6)))).toEqual(events(advanceOperation(busy(), t(6))));
    expect(events(advanceOperation(flowOperation({ seed: 'other', scenario: { escalation: flatEscalation(1) } }), t(6)))).not.toEqual(events(advanceOperation(busy(), t(6))));
  });
  it('одно событие — один факт, в тот же шаг: мир, список событий и журнал согласованы', () => {
    const state = advanceOperation(busy(), t(6));
    const facts = state.journal.filter(fact => fact.type === 'event');
    expect(facts.map(fact => fact.payload.eventId)).toEqual(state.events.map(item => item.id));
    const hit = state.events.find(item => item.changes.length > 0)!;
    expect(facts.find(fact => fact.payload.eventId === hit.id)!.payload).toMatchObject({ areaId: hit.areaId, mark: hit.mark, changes: hit.changes });
    expect(hit.tick).toBeGreaterThan(0);
    expect(Date.parse(hit.at)).toBeLessThanOrEqual(Date.parse(state.clock.now));
  });
  it('на каждый закрытый интервал записана выдача планировщика', () => {
    const state = advanceOperation(busy(), t(1));
    expect(state.journal.filter(fact => fact.type === 'random' && fact.payload.purpose === 'scheduler.interval')).toHaveLength(12);
  });
  it('запас null остаётся null после суток событий', () => {
    const state = advanceOperation(flowOperation({ scenario: { escalation: flatEscalation(1) }, units: [flowUnit({ id: 'f1', sideId: 'red', service: 'ARTILLERY', stocks: { fuelKm: null, ammoSalvos: null } })] }), t(24));
    expect(state.units.f1!.stocks).toEqual({ fuelKm: null, ammoSalvos: null });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-flow-scheduler.test.ts`
Expected: FAIL — `escalationIntensityAt is not a function`.

- [ ] **Step 3: Implement** `profile.ts` и `scheduler-system.ts` по шагам выше; вставить `SCHEDULER_SYSTEM` в `OPERATION_SYSTEMS` после `clock`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-flow-scheduler.test.ts && npx vitest run packages/kshvi/tests/command-*.test.ts`
Expected: PASS; тест порядка систем части 02, если он перечисляет id, дополняется `scheduler` после `clock`.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-flow-scheduler.test.ts
git commit -m "КШВИ: поток событий между контрольными точками — планировщик с кривой наращивания и реакцией на действия"
```

---

### Task 5: Система `reports`: поток донесений, противоречия, устаревание

**Files:**
- Create: `packages/kshvi/src/command/time/reports-system.ts`
- Modify: `packages/kshvi/src/command/operation/` — `OPERATION_SYSTEMS`: вставить `REPORTS_SYSTEM` сразу после `knowledge`
- Modify: `packages/kshvi/src/command/time/index.ts`
- Test: `packages/kshvi/tests/command-flow-reports.test.ts`

**Interfaces:**
- Consumes: задачи 1, 3 и 4; `Report`, `Contact`, `projectSide` (часть 02)
- Produces:
  - `const REPORTS_SYSTEM: OperationSystem` (`id: 'reports'`)
  - `function reportFactsFor(state: OperationState, area: StaffAreaId, unit: CommandUnit | null): Report['facts']` — снимок на момент вызова (устаревание — потому что донесение доходит позже):
    - `DIRECTIONS`: «Личный состав в строю» `strength` чел., «Потери убитыми и ранеными» `killed + wounded` чел.
    - `INTELLIGENCE`: «Обнаруженных целей противника» `state.knowledge[sideId].length` ед.
    - `FIRES`: «Боекомплект» `stocks.ammoSalvos` залп
    - `AIR_AND_AIR_DEFENSE`: «Исправная техника» сумма `ready` ед.
    - `DRONES_AND_EW`, `COMMUNICATIONS`: «Связь с подразделением» `comms` (строка, единицы нет)
    - `LOGISTICS`: «Запас хода» `stocks.fuelKm` км
    - `ENGINEERING_AND_PROTECTION`: «Повреждённая техника» сумма `damaged` ед.
    - единицы нет или значение неизвестно — `value: null`, строка «Нет данных» не подставляется
  - Донесение `Report`: `id = 'rep-' + sessionId + '-' + serial`, `area`, `sideId`, `kind` — русское название события или «Доклад о состоянии области», `severity` события или `ROUTINE`, `unitIds`

Шаг системы:
1. `status === 'COMPLETED'` — вернуть состояние. `ensureFlow`.
2. **События шага.** По каждому событию с `tick === clock.tick` и каждой стороне из `sideIds`: донесение с `at = event.at`, `facts` — `reportFactsFor` по единице события; система идёт после применения события планировщиком, поэтому снимок — состояние единицы после события, то есть то, что видит штаб в момент доклада; `kind` — название шаблона по `event.templateId ?? event.kind` в `buildCommandEventTemplates`, иначе сам `kind`; `severity` события.
3. **Фон.** По каждой стороне и области `scenario.staffAreas`: `rate = max(minPerAreaPerOperationalHour, perAreaPerOperationalHourBase × (intensityOffset + intensity))` в час, `intensity` — `escalationIntensityAt(…, clock.now)`; `reportAccumulators[side/area] += rate × dt / 60`; на каждую целую единицу — донесение с `at = clock.now`, единица — `pickEventUnit` по `'bg-' + serial` (нет единицы — `facts: [{ label: 'Состояние области', value: null, unit: null }]`).
4. **Лаг.** Для каждого донесения одна выборка `ctx.rng.next('report.lag')`: `lag = lagMinutes[comms единицы] × (1 − lagJitter + 2 × lagJitter × u)`; при `lagJitter = 0,5` это от `0,5` до `1,5` базы (исправная связь с базой 2 мин — 1–3 мин, потерянная с базой 90 — 45–135); нет единицы — база `CONNECTED`. `receivedAt = at + lag`.
5. **Противоречие.** Выборка `ctx.rng.next('report.contradiction')`: если меньше `contradictionProbability × (intensityOffset + intensity)` или у события `payload.forceContradiction` — парное донесение: тот же `kind`, `area`, `unitIds`, `contradictsReportId` = id первого, числовые значения сдвинуты на `±(min…max)` доли (знак и величина — выборки `report.twin`), `receivedAt` позже первого на `twinLagMinutes` (выборка), ровно одно из пары `isFalse: true` (выборка `report.false`). Строковые значения пары различаются заменой состояния связи на соседнее.
6. Каждое донесение — факт `report` (`payload: { report, pending: receivedAt > now }`), в очередь `flow.pendingReports`. Дошедшие (`receivedAt ≤ clock.now`) переносятся в `state.reports[sideId]` в порядке `receivedAt`; очередь остаётся отсортированной.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-flow-reports.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { REPORTS_SYSTEM, STAFF_AREAS, advanceOperation, applyOperationEvent, makeOperationEvent, projectSide } from '../src/command';
import { AT, flatEscalation, flowOperation, flowUnit, runStep } from './helpers/command-flow-fixture';

const t = (hours: number) => new Date(Date.parse(AT) + hours * 3_600_000).toISOString();
const created = (state: ReturnType<typeof flowOperation>) => state.journal.filter(fact => fact.type === 'report').map(fact => fact.payload.report as { id: string; sideId: string; area: string; at: string; receivedAt: string; isFalse: boolean; contradictsReportId: string | null; facts: { value: unknown }[]; kind: string });

describe('донесения о событиях', () => {
  const inject = (comms: 'CONNECTED' | 'LOST') => {
    const base = flowOperation({ units: [flowUnit({ id: 'a1', sideId: 'red', comms })] });
    const stepped = { ...base, clock: { ...base.clock, tick: 1, now: '2030-01-01T06:05:00.000Z' } };
    const event = makeOperationEvent(stepped, { id: 'e1', kind: 'command-red-dir-ambush', at: '2030-01-01T06:03:00.000Z', sideIds: ['red'], areaId: 'DIRECTIONS', severity: 'IMPORTANT', affectedUnitIds: ['a1'] });
    return runStep(applyOperationEvent(stepped, event), 'reports', 0);
  };
  it('донесение о событии идёт стороне и приходит с лагом связи: исправная — 1–3 минуты, потерянная — 45–135', () => {
    for (const [comms, min, max] of [['CONNECTED', 1, 3], ['LOST', 45, 135]] as const) {
      const report = created(inject(comms).state).find(item => item.kind !== 'Доклад о состоянии области')!;
      const lag = (Date.parse(report.receivedAt) - Date.parse(report.at)) / 60_000;
      expect(lag).toBeGreaterThanOrEqual(min);
      expect(lag).toBeLessThanOrEqual(max);
      expect(report.sideId).toBe('red');
    }
  });
  it('до receivedAt донесения нет у штаба, после — есть; снимок устарел: значения из момента события', () => {
    const { state } = inject('LOST');
    const report = created(state).find(item => item.kind !== 'Доклад о состоянии области')!;
    expect(state.reports.red?.some(item => item.id === report.id) ?? false).toBe(false);
    const changed = { ...state, units: { ...state.units, a1: { ...state.units.a1!, personnel: { ...state.units.a1!.personnel, strength: 100 } } } };
    const later = advanceOperation({ ...changed, clock: { ...changed.clock, now: t(3) } }, t(4));
    const delivered = later.reports.red!.find(item => item.id === report.id)!;
    expect(delivered.facts.find(fact => fact.label === 'Личный состав в строю')!.value).toBe(3000);
  });
});

describe('противоречия', () => {
  it('принудительное противоречие: пара с общей единицей, ровно одно ложное, значения различаются', () => {
    const base = flowOperation({ units: [flowUnit({ id: 'a1', sideId: 'red' })] });
    const stepped = { ...base, clock: { ...base.clock, tick: 1, now: '2030-01-01T06:05:00.000Z' } };
    const event = makeOperationEvent(stepped, { id: 'e2', kind: 'command-red-int-false-position', at: stepped.clock.now, sideIds: ['red'], areaId: 'DIRECTIONS', affectedUnitIds: ['a1'], payload: { forceContradiction: true } });
    const reports = created(runStep(applyOperationEvent(stepped, event), 'reports', 0).state);
    const twin = reports.find(item => item.contradictsReportId)!;
    const first = reports.find(item => item.id === twin.contradictsReportId)!;
    expect([first.isFalse, twin.isFalse].filter(Boolean)).toHaveLength(1);
    expect(twin.facts[0]!.value).not.toBe(first.facts[0]!.value);
    expect(Date.parse(twin.receivedAt)).toBeGreaterThan(Date.parse(first.receivedAt));
  });
  it('в фоне противоречий немного, но они есть', () => {
    const all = created(advanceOperation(flowOperation({ scenario: { escalation: flatEscalation(1) } }), t(6)));
    const share = all.filter(item => item.contradictsReportId).length / all.length;
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(0.4);
  });
});

describe('поток по областям', () => {
  it('ни одна область не простаивает: в каждом получасе шести часов у каждой стороны и области есть донесение', () => {
    const all = created(advanceOperation(flowOperation({ scenario: { escalation: flatEscalation(0) } }), t(6)));
    for (const side of ['red', 'blue']) for (const area of STAFF_AREAS) {
      for (let window = 0; window < 12; window += 1) {
        const from = Date.parse(t(window / 2)); const to = Date.parse(t((window + 1) / 2));
        expect(all.some(item => item.sideId === side && item.area === area && Date.parse(item.at) >= from && Date.parse(item.at) < to)).toBe(true);
      }
    }
  });
  it('неизвестное остаётся неизвестным: запас null и область без единиц дают value null', () => {
    const state = advanceOperation(flowOperation({ units: [flowUnit({ id: 'f1', sideId: 'red', service: 'ARTILLERY', stocks: { fuelKm: null, ammoSalvos: null } })] }), t(2));
    const fires = created(state).filter(item => item.sideId === 'red' && item.area === 'FIRES');
    const logistics = created(state).filter(item => item.sideId === 'red' && item.area === 'LOGISTICS');
    expect(fires.length).toBeGreaterThan(0);
    expect(fires.every(item => item.facts[0]!.value === null)).toBe(true);
    expect(logistics.every(item => item.facts[0]!.value === null)).toBe(true);
  });
  it('проекция стороны: только свои донесения, без isFalse и без ещё не дошедших', () => {
    const state = advanceOperation(flowOperation({ scenario: { escalation: flatEscalation(1) } }), t(3));
    const red = projectSide(state, 'red');
    expect(red.reports.every(item => item.sideId === 'red' && Date.parse(item.receivedAt) <= Date.parse(state.clock.now))).toBe(true);
    expect(JSON.stringify(red.reports)).not.toContain('isFalse');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-flow-reports.test.ts`
Expected: FAIL — `REPORTS_SYSTEM is not exported`.

- [ ] **Step 3: Implement `reports-system.ts`** по шагам выше; вставить `REPORTS_SYSTEM` в `OPERATION_SYSTEMS` после `knowledge`. Если `projectSide` части 02 не отдаёт `reports` стороны как есть (без `isFalse`), поправить проекцию в части 02, не здесь.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-flow-reports.test.ts packages/kshvi/tests/command-flow-scheduler.test.ts`
Expected: PASS; затем `npx vitest run packages/kshvi/tests/command-*.test.ts` — PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-flow-reports.test.ts
git commit -m "КШВИ: поток донесений по областям штаба, противоречия и устаревание по лагу доставки"
```

---

### Task 6: Система `checkpoints`: контрольная точка по расписанию и по событию

**Files:**
- Create: `packages/kshvi/src/command/time/checkpoints-system.ts`
- Create: `packages/kshvi/src/command/time/retention.ts`
- Modify: `packages/kshvi/src/command/operation/` — `OPERATION_SYSTEMS`: вставить `CHECKPOINTS_SYSTEM` сразу после `sections`; `projection.ts` — поле `SideProjection.checkpoint: CheckpointSideSummary | null`
- Modify: `packages/kshvi/src/command/time/index.ts`
- Test: `packages/kshvi/tests/command-flow-checkpoints.test.ts`

**Interfaces:**
- Consumes: задачи 1, 4 и 5; `CheckpointSummary` из общего договора (поля дословно: `index`, `at`, `newReports`, `contradictions`, `brokenObjectiveIds`)
- Produces:
  - `function brokenObjectiveIds(state: OperationState, sideId: string, sinceAt: string): readonly string[]` — задачи стороны, которые уже не сходятся с местностью: по листьям стороны с `directionId` задачи
    - численность в строю < `brokenStrengthShareBelow` от штатной (`Σ strength / Σ authorized`), или
    - доля единиц со связью `LOST` ≥ `brokenCommsLostShareAtLeast`, или
    - с `sinceAt` по `clock.now` было событие большого размера (`isMajorEvent`), у которого `payload.affectedUnitIds` содержит единицу направления;
    - направление без листьев задачу не ломает (нет оснований — не «сорвана»)
  - `function checkpointSummary(state: OperationState, index: number, at: string): CheckpointSummary` — сумма по сторонам (`brokenObjectiveIds` — объединение)
  - `function pruneFlowHistory(state: OperationState): OperationState` — донесения: оставить с `receivedAt` не старше `reports.retentionMinutes`, не больше `reports.maxPerSide` новейших на сторону; события: не старше `events.eventRetentionMinutes`, крупные события остаются всегда; журнал не трогается
  - `const CHECKPOINTS_SYSTEM: OperationSystem` (`id: 'checkpoints'`)
  - `SideProjection.checkpoint` — `flow.lastCheckpoint[sideId] ?? null`

Шаг системы (после всех систем хода шага):
1. `status === 'COMPLETED'` — вернуть состояние. Точка наступает, если `clock.now ≥ clock.nextCheckpointAt` (`SCHEDULE`) или в шаге создано событие большого размера (`tick === clock.tick`), `scenario.time.checkpointsOnMajorEvents` и с прошлой точки прошло не меньше `minMajorGapMinutes` (`MAJOR_EVENT`).
2. На каждую сторону `CheckpointSideSummary`: `newReports` — донесения стороны, дошедшие в `(flow.lastCheckpointAt, now]`; `newEvents` — события стороны за тот же промежуток; `contradictions` — из них с `contradictsReportId`; `brokenObjectiveIds` — `brokenObjectiveIds(state, side, lastCheckpointAt)`; `refutedReportIds` — ложные донесения тех пар, обе половины которых дошли до штаба в этом промежутке (штаб узнаёт о ложности на точке, раньше `isFalse` не видно).
3. `clock.checkpointIndex += 1`, `clock.nextCheckpointAt = now + checkpointEveryOperationalMinutes`; `flow.lastCheckpointAt = now`, `flow.lastCheckpoint = bySide`; факт `checkpoint` (`sideId: null`, `payload: { ...CheckpointSummary, trigger, bySide }`); решений для наступления точки не требуется.
4. В конце каждого шага — `pruneFlowHistory`.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-flow-checkpoints.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { advanceOperation, applyOperationEvent, brokenObjectiveIds, makeOperationEvent, projectSide, pruneFlowHistory } from '../src/command';
import { AT, flatEscalation, flowOperation, flowUnit } from './helpers/command-flow-fixture';

// без случайных событий и без окончания боя по потерям: проверяем только точки
const quiet = (over = {}) => flowOperation({ ...over, scenario: { escalation: flatEscalation(0), completion: { onObjectiveOutcome: false, combatIneffectivePercent: null } } });

const kill = (state: ReturnType<typeof flowOperation>, unitId: string, killed: number, wounded: number, over = {}) => applyOperationEvent(state, makeOperationEvent(state, {
  id: `hit-${unitId}`, kind: 'command-red-dir-counterattack', at: AT, sideIds: ['red'], areaId: 'DIRECTIONS', directionId: 'dir-n', affectedUnitIds: [unitId], ...over,
  changes: [{ unitId, field: 'killed', key: null, delta: killed, to: null }, { unitId, field: 'wounded', key: null, delta: wounded, to: null }] }));

describe('контрольная точка по расписанию', () => {
  it('без единого решения наступает, сдвигает время, приносит пачку нового и срывает задачу', () => {
    const hit = kill(quiet(), 'a1', 1000, 2000);     // a1 потеряна целиком: в строю 3000 из 6000 штатных
    const state = advanceOperation(hit, '2030-01-01T11:00:00Z');
    const fact = state.journal.find(item => item.type === 'checkpoint')!;
    expect(state.journal.some(item => item.type.startsWith('decision.'))).toBe(false);
    expect(state.clock).toMatchObject({ checkpointIndex: 1, nextCheckpointAt: '2030-01-01T16:00:00.000Z' });
    expect(state.clock.now).toBe('2030-01-01T11:00:00.000Z');
    expect(fact.payload).toMatchObject({ index: 1, at: '2030-01-01T11:00:00.000Z', trigger: 'SCHEDULE' });
    expect(fact.payload.newReports as number).toBeGreaterThan(0);
    expect(fact.payload.brokenObjectiveIds as string[]).toContain('obj-red');
    expect(projectSide(state, 'red').checkpoint).toMatchObject({ index: 1, brokenObjectiveIds: expect.arrayContaining(['obj-red']) });
  });
  it('целая группировка задачу не срывает', () => {
    expect(brokenObjectiveIds(flowOperation(), 'red', AT)).toEqual([]);
  });
  it('связь потеряна у половины единиц направления — задача сорвана', () => {
    const state = flowOperation({ units: [flowUnit({ id: 'a1', sideId: 'red', comms: 'LOST' }), flowUnit({ id: 'a2', sideId: 'red' })] });
    expect(brokenObjectiveIds(state, 'red', AT)).toEqual(['obj-red']);
  });
  it('проекция противоположной стороны не видит чужой точки', () => {
    const state = advanceOperation(kill(quiet(), 'a1', 1000, 2000), '2030-01-01T11:00:00Z');
    expect(projectSide(state, 'blue').checkpoint!.brokenObjectiveIds).not.toContain('obj-red');
  });
});

describe('контрольная точка по событию', () => {
  // событие создано «в следующем шаге»: tick = текущий + 1, как у события, которое породит планировщик
  const major = (state: ReturnType<typeof flowOperation>, at: string) => ({ ...state, events: [...state.events, makeOperationEvent(state, { id: 'dam', kind: 'DAM_BREACH', at, tick: state.clock.tick + 1, sideIds: ['red', 'blue'], areaId: 'ENGINEERING_AND_PROTECTION', severity: 'CRITICAL', affectedUnitIds: ['a1'], payload: { affectedUnitIds: ['a1'] } })] });
  it('событие большого размера вызывает точку раньше расписания и ломает задачу направления', () => {
    const base = quiet();
    const before = { ...base, clock: { ...base.clock, now: '2030-01-01T07:00:00.000Z', tick: 12 } };
    const state = advanceOperation(major(before, '2030-01-01T07:00:00.000Z'), '2030-01-01T08:00:00Z');
    const fact = state.journal.find(item => item.type === 'checkpoint')!;
    expect(fact.payload.trigger).toBe('MAJOR_EVENT');
    expect(state.clock.checkpointIndex).toBeGreaterThanOrEqual(1);
    expect(fact.payload.brokenObjectiveIds as string[]).toContain('obj-red');
  });
  it('при выключенных точках на событиях расписание не нарушается', () => {
    const base = flowOperation({ scenario: { escalation: flatEscalation(0), time: { ...flowOperation().scenario.time, checkpointsOnMajorEvents: false } } });
    const moved = { ...base, clock: { ...base.clock, now: '2030-01-01T07:00:00.000Z' } };
    const state = advanceOperation(major(moved, moved.clock.now), '2030-01-01T08:00:00Z');
    expect(state.clock.checkpointIndex).toBe(0);
  });
});

describe('окно хранения', () => {
  it('донесений не больше 600 на сторону и не старше 12 часов, крупные события остаются', () => {
    const base = quiet();
    const reports = Array.from({ length: 900 }, (_, i) => ({ id: `r${i}`, sideId: 'red', area: 'DIRECTIONS' as const, at: AT, receivedAt: new Date(Date.parse(AT) + i * 60_000).toISOString(),
      severity: 'ROUTINE' as const, kind: 'k', facts: [], unitIds: [], contradictsReportId: null, isFalse: false }));
    const late = { ...base, clock: { ...base.clock, now: new Date(Date.parse(AT) + 900 * 60_000).toISOString() }, reports: { red: reports },
      events: [makeOperationEvent(base, { id: 'old-dam', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], areaId: 'DIRECTIONS' }), makeOperationEvent(base, { id: 'old', kind: 'x', at: AT, sideIds: ['red'], areaId: 'DIRECTIONS' })] };
    const pruned = pruneFlowHistory(late);
    expect(pruned.reports.red!.length).toBeLessThanOrEqual(600);
    expect(Date.parse(late.clock.now) - Date.parse(pruned.reports.red![0]!.receivedAt)).toBeLessThanOrEqual(720 * 60_000);
    expect(pruned.events.map(item => item.id)).toEqual(['old-dam']);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-flow-checkpoints.test.ts`
Expected: FAIL — `brokenObjectiveIds is not a function`.

- [ ] **Step 3: Implement** `checkpoints-system.ts`, `retention.ts`, поле `SideProjection.checkpoint`; вставить `CHECKPOINTS_SYSTEM` в `OPERATION_SYSTEMS` после `sections`. Если части 04 ещё нет в списке — сразу после `reports`: часть 04 вставит `sections` перед `checkpoints`, как требует общий договор.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-flow-checkpoints.test.ts && npx vitest run packages/kshvi/tests/command-*.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-flow-checkpoints.test.ts
git commit -m "КШВИ: контрольные точки по расписанию и по событию, сорванные задачи и окно хранения"
```

---

### Task 7: Система `completion`: окончание боя

**Files:**
- Create: `packages/kshvi/src/command/time/completion-system.ts`
- Modify: `packages/kshvi/src/command/operation/` — `OPERATION_SYSTEMS`: вставить `COMPLETION_SYSTEM` последней
- Modify: `packages/kshvi/src/command/time/index.ts`
- Test: `packages/kshvi/tests/command-flow-completion.test.ts`

**Interfaces:**
- Consumes: задачи 1 и 6; `distanceKm` — локальная равнопромежуточная проекция (функция части 02 или 06; если её нет в пакете — добавить `distanceKm(a: LonLat, b: LonLat): number` в `time/geo.ts` и `distanceToLineKm(point: LonLat, line: readonly LonLat[]): number`)
- Produces:
  - `type CompletionReason = 'TIME_OVER' | 'OBJECTIVES_RESOLVED' | 'COMBAT_INEFFECTIVE'`
  - `function sideCombatIneffective(state: OperationState, sideId: string): boolean` — `Σ(killed + wounded) / Σ authorized` по листьям стороны ≥ `completion.combatIneffectivePercent / 100`; процент `null` — всегда `false`
  - `function evaluateObjective(state: OperationState, objective: CommandScenario['objectives'][number]): ObjectiveOutcome | null` — `null` пока не решена:
    - потеряна боеспособность направления (потери листьев направления ≥ процента) — `FAILED`, причина «Потеряна боеспособность направления»;
    - `now ≥ deadlineAt`, рубеж не задан или геометрии нет — `UNDETERMINED`, причина «Рубеж не задан на карте» (не `FAILED` и не `ACHIEVED`);
    - `now ≥ deadlineAt`, доля численности листьев направления в `achieveRadiusKm` от рубежа ≥ `achieveStrengthShare` — `ACHIEVED`, иначе `FAILED`, причина «Рубеж не достигнут к сроку»
  - `const COMPLETION_SYSTEM: OperationSystem` (`id: 'completion'`)

Шаг системы: решённые задачи пишутся в `flow.outcomes` один раз и дальше не меняются; бой завершается, когда `now ≥ endAt` (`TIME_OVER`), или `onObjectiveOutcome` и решены все задачи сценария (хотя бы одна задача есть) (`OBJECTIVES_RESOLVED`), или `sideCombatIneffective` у любой стороны (`COMBAT_INEFFECTIVE`, в факте `sideId` этой стороны). При завершении `status = 'COMPLETED'` и факт `completed` (`payload: { reason, sideId, outcomes }`); дальше системы состояние не меняют (каждая начинается с проверки `status`).

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-flow-completion.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { advanceOperation, evaluateObjective, sideCombatIneffective } from '../src/command';
import { AT, flatEscalation, flowOperation, flowUnit } from './helpers/command-flow-fixture';

const day = '2030-01-02T06:00:00Z';
const near = [30, 50.45] as const;     // 5,5 км от рубежа ref-line-north
const far = [30, 49] as const;
// без случайных событий: исход зависит только от положения и потерь, заданных в тесте
const withUnits = (red: readonly [number, number], over: { scenario?: object } = {}) => flowOperation({
  units: [flowUnit({ id: 'a1', sideId: 'red', position: red }), flowUnit({ id: 'b1', sideId: 'blue', directionId: 'dir-s', position: [30, 49.5] })],
  scenario: { escalation: flatEscalation(0), ...over.scenario } });

describe('исход задачи', () => {
  it('к сроку у рубежа — достигнута, вдали — провалена, рубежа нет — не определена', () => {
    const objective = flowOperation().scenario.objectives[0]!;
    const atDeadline = (state: ReturnType<typeof flowOperation>) => ({ ...state, clock: { ...state.clock, now: '2030-01-02T06:00:00.000Z' } });
    expect(evaluateObjective(atDeadline(withUnits(near)), objective)).toMatchObject({ status: 'ACHIEVED' });
    expect(evaluateObjective(atDeadline(withUnits(far)), objective)).toMatchObject({ status: 'FAILED', reason: 'Рубеж не достигнут к сроку' });
    expect(evaluateObjective(atDeadline(withUnits(near)), { ...objective, lineMarkerId: null })).toMatchObject({ status: 'UNDETERMINED', reason: 'Рубеж не задан на карте' });
    expect(evaluateObjective(withUnits(near), objective)).toBeNull();
  });
  it('потеря боеспособности направления проваливает задачу до срока', () => {
    const state = flowOperation({ units: [flowUnit({ id: 'a1', sideId: 'red', personnel: { strength: 1500, authorized: 3000, killed: 600, wounded: 900 } })] });
    expect(evaluateObjective(state, state.scenario.objectives[0]!)).toMatchObject({ status: 'FAILED', reason: 'Потеряна боеспособность направления' });
  });
});

describe('завершение боя', () => {
  it('по времени: факт completed, дальше состояние не меняется', () => {
    const base = withUnits(near, { scenario: { time: { ...flowOperation().scenario.time, endAt: '2030-01-01T07:00:00Z' }, completion: { onObjectiveOutcome: false, combatIneffectivePercent: null } } });
    const done = advanceOperation(base, '2030-01-01T08:00:00Z');
    expect(done.status).toBe('COMPLETED');
    expect(done.journal.filter(fact => fact.type === 'completed')).toHaveLength(1);
    expect(done.journal.at(-1)!.payload).toMatchObject({ reason: 'TIME_OVER' });
    expect(advanceOperation(done, '2030-01-01T09:00:00Z').journal).toHaveLength(done.journal.length);
  });
  it('все задачи решены — бой окончен досрочно; с выключенным условием — идёт до конца', () => {
    const early = advanceOperation(withUnits(near), day);
    expect(early.journal.at(-1)!.payload).toMatchObject({ reason: 'OBJECTIVES_RESOLVED' });
    expect(Object.keys(early.flow.outcomes).sort()).toEqual(['obj-blue', 'obj-red']);
    const off = advanceOperation(withUnits(near, { scenario: { completion: { onObjectiveOutcome: false, combatIneffectivePercent: 40 } } }), day);
    expect(off.status).toBe('RUNNING');
  });
  it('сторона потеряла 40 % — бой окончен, названа сторона; процент null условие выключает', () => {
    const lost = flowOperation({ units: [flowUnit({ id: 'a1', sideId: 'red', personnel: { strength: 1800, authorized: 3000, killed: 400, wounded: 800 } }), flowUnit({ id: 'b1', sideId: 'blue', directionId: 'dir-s' })] });
    expect(sideCombatIneffective(lost, 'red')).toBe(true);
    expect(advanceOperation(lost, '2030-01-01T06:30:00Z').journal.at(-1)!.payload).toMatchObject({ reason: 'COMBAT_INEFFECTIVE', sideId: 'red' });
    const off = { ...lost, scenario: { ...lost.scenario, completion: { onObjectiveOutcome: false, combatIneffectivePercent: null } } };
    expect(sideCombatIneffective(off, 'red')).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-flow-completion.test.ts`
Expected: FAIL — `evaluateObjective is not a function`.

- [ ] **Step 3: Implement `completion-system.ts`**; вставить `COMPLETION_SYSTEM` в конец `OPERATION_SYSTEMS`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-flow-completion.test.ts && npx vitest run packages/kshvi/tests/command-*.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-flow-completion.test.ts
git commit -m "КШВИ: окончание боя — срок, исход задач и потеря боеспособности"
```

---

### Task 8: `simulateAhead` и длинный бой без решений

**Files:**
- Create: `packages/kshvi/src/command/time/simulate-ahead.ts`
- Modify: `packages/kshvi/src/command/time/index.ts`
- Test: `packages/kshvi/tests/command-flow-ahead.test.ts`, `packages/kshvi/tests/command-flow-longrun.test.ts`

**Interfaces:**
- Consumes: задачи 1–7; `advanceOperation`, `replayOperation`, `AssembledDecision` (части 02 и 04)
- Produces:
  - `function simulateAhead(state: OperationState, minutes: number, overrides?: readonly AssembledDecision[]): OperationState` — из общего договора; равна `simulateAheadSample(state, minutes, 0, overrides)`
  - `function simulateAheadSample(state: OperationState, minutes: number, sampleIndex: number, overrides?: readonly AssembledDecision[]): OperationState` — выборка с номером для полосы неопределённости: форк ГСЧ `rng = { seed: state.rng.seed + ':ahead:' + sampleIndex + ':' + state.rng.counter, counter: 0 }` (планировщик берёт зерно из `ctx.rng.state().seed`, поэтому будущие события прогноза не совпадают с настоящими); `overrides` кладутся в `decisions` по `id` как есть; `advanceOperation` до `min(endAt, now + minutes)`; в результате `journal` и `rng` — как во входном состоянии, входное состояние не меняется

- [ ] **Step 1: Write the failing tests**

`packages/kshvi/tests/command-flow-ahead.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { advanceOperation, simulateAhead, simulateAheadSample } from '../src/command';
import { AT, flatEscalation, flowOperation } from './helpers/command-flow-fixture';

const busy = () => flowOperation({ scenario: { escalation: flatEscalation(1) } });
const until = (state: ReturnType<typeof flowOperation>, minutes: number) => new Date(Date.parse(state.clock.now) + minutes * 60_000).toISOString();

describe('прогноз вперёд', () => {
  it('журнал и входное состояние не меняются, время сдвинуто', () => {
    const state = advanceOperation(busy(), '2030-01-01T07:00:00Z');
    const snapshot = JSON.stringify(state);
    const ahead = simulateAhead(state, 120);
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(ahead.journal).toEqual(state.journal);
    expect(ahead.rng).toEqual(state.rng);
    expect(ahead.clock.now).toBe('2030-01-01T09:00:00.000Z');
    expect(ahead.events.length).toBeGreaterThan(state.events.length);
  });
  it('повторный вызов даёт то же, другая выборка — другие события', () => {
    const state = advanceOperation(busy(), '2030-01-01T07:00:00Z');
    const ids = (s: ReturnType<typeof simulateAhead>) => s.events.map(item => item.id);
    expect(ids(simulateAhead(state, 180))).toEqual(ids(simulateAhead(state, 180)));
    expect(ids(simulateAheadSample(state, 180, 1))).not.toEqual(ids(simulateAheadSample(state, 180, 0)));
  });
  it('прогноз не открывает будущее: события прогноза не совпадают с настоящими', () => {
    const state = advanceOperation(busy(), '2030-01-01T07:00:00Z');
    const real = new Set(advanceOperation(state, until(state, 180)).events.map(item => item.id));
    const forecast = simulateAhead(state, 180).events.map(item => item.id).filter(id => !state.events.some(item => item.id === id));
    expect(forecast.length).toBeGreaterThan(0);
    expect(forecast.filter(id => real.has(id))).toEqual([]);
  });
  it('решение-замена попадает в прогноз, прогноз не выходит за конец боя', () => {
    const state = flowOperation();
    const decision = { id: 'd-test', sideId: 'red', sectionId: 's', actionTypeId: 'a', unitIds: ['a1'], geometry: null, startAt: AT, resourceAmount: null,
      assembledBy: { userId: 'u', role: 'STAFF_OFFICER' as const, area: 'DIRECTIONS' as const }, status: 'ACCEPTED' as const, forecast: null, feasibility: [], conflictsWith: [], escalationReasons: [], acceptedBy: 'u' };
    expect(simulateAhead(state, 10, [decision]).decisions['d-test']).toMatchObject({ id: 'd-test' });
    expect(Date.parse(simulateAhead(state, 100_000).clock.now)).toBeLessThanOrEqual(Date.parse(state.scenario.time.endAt));
  });
});
```

`packages/kshvi/tests/command-flow-longrun.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { advanceOperation, replayOperation } from '../src/command';
import { AT, flowOperation } from './helpers/command-flow-fixture';

describe('трое оперативных суток без единого решения', () => {
  const run = () => advanceOperation(flowOperation({ scenario: { completion: { onObjectiveOutcome: false, combatIneffectivePercent: null } } }), '2030-01-04T06:00:00Z');
  it('точки идут по расписанию, бой окончен по времени, решений в журнале нет', { timeout: 120_000 }, () => {
    const state = run();
    const checkpoints = state.journal.filter(fact => fact.type === 'checkpoint');
    expect(checkpoints.length).toBeGreaterThanOrEqual(13);
    expect(state.clock.checkpointIndex).toBe(checkpoints.length);
    expect(state.status).toBe('COMPLETED');
    expect(state.journal.at(-1)!.payload).toMatchObject({ reason: 'TIME_OVER' });
    expect(state.journal.some(fact => fact.type.startsWith('decision.'))).toBe(false);
  });
  it('память не пухнет: донесения, события и записи планировщика остаются в окне хранения', { timeout: 120_000 }, () => {
    const state = run();
    for (const list of Object.values(state.reports)) expect(list.length).toBeLessThanOrEqual(600);
    const horizon = Date.parse(state.clock.now) - 720 * 60_000;
    expect(state.events.every(item => Date.parse(item.at) >= horizon || ['DAM_BREACH', 'NPP_ACCIDENT', 'SABOTAGE', 'CHEMICAL_PLANT', 'GRID_COLLAPSE', 'OTHER'].includes(item.kind))).toBe(true);
    expect(state.flow.pendingReports.length).toBeLessThan(2_000);
    expect(state.flow.scheduler.occurrences.every(item => item.operationalSecond >= state.flow.schedulerCursorSecond - 360 * 60)).toBe(true);
  });
  it('повтор по журналу даёт то же состояние потока', { timeout: 120_000 }, () => {
    const state = run();
    const initial = flowOperation({ scenario: { completion: { onObjectiveOutcome: false, combatIneffectivePercent: null } } });
    const replayed = replayOperation(initial, state.journal);
    expect(replayed.flow).toEqual(state.flow);
    expect(replayed.events.map(item => item.id)).toEqual(state.events.map(item => item.id));
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-flow-ahead.test.ts`
Expected: FAIL — `simulateAhead is not a function`.

- [ ] **Step 3: Implement `simulate-ahead.ts`.** Если длинный прогон выявляет рост, не предусмотренный окнами хранения, чинится окном хранения в `retention.ts`, а не ослаблением теста.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-flow-ahead.test.ts packages/kshvi/tests/command-flow-longrun.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/time packages/kshvi/tests/command-flow-ahead.test.ts packages/kshvi/tests/command-flow-longrun.test.ts
git commit -m "КШВИ: прогноз вперёд без записи в журнал и проверка длинного боя без решений"
```

---

### Task 9: `CommandClock` — часы реального времени

**Files:**
- Create: `services/kshvi/src/command/command-clock.ts`
- Test: `services/kshvi/tests/command-clock.test.ts`

**Interfaces:**
- Consumes: `OperationState`, `OperationFact`, `advanceOperation`, `appendFact`, `COMMAND_FLOW.clock` (`@def-ops/kshvi/command`)
- Produces:

```ts
export function operationalNowAt(input: Readonly<{ startAt: string; realStartedAt: number; realNow: number; tempo: number; endAt: string }>): string;
// startAt + (realNow − realStartedAt) × tempo, мс, не позже endAt
export type ClockTimers = Readonly<{ setInterval(handler: () => void, ms: number): unknown; clearInterval(handle: unknown): void }>;
export type CommandClockPort = Readonly<{
  commit(input: Readonly<{ state: OperationState; newFacts: readonly OperationFact[]; snapshot: boolean }>): Promise<void>;   // сохранить факты (и снимок при snapshot) и разослать SSE
}>;
export type CommandClockOptions = Readonly<{
  port: CommandClockPort;
  onCompleted(state: OperationState): Promise<void>;
  onError?(error: unknown): void;
  realNow?: () => number;            // монотонные миллисекунды; по умолчанию performance.now()
  timers?: ClockTimers;              // по умолчанию setInterval/clearInterval
  advance?: (state: OperationState, untilAt: string) => OperationState;   // по умолчанию advanceOperation(state, untilAt, 5)
  tickMs?: number; maxCatchUpRealMs?: number; persistEveryTicks?: number; // по умолчанию 1000, 10000, 10
}>;
export class CommandClock {
  constructor(initial: OperationState, options: CommandClockOptions);
  start(): void;                                   // привязка от clock.now состояния; перезапуск сервера прыжка не даёт
  stop(): Promise<void>;                           // остановка с последним снимком
  pause(reason: 'TECHNICAL_STOP'): Promise<void>;  // факт break START
  resume(): void;                                  // факт break END, время идёт с того же места
  tickOnce(): Promise<void>;
  state(): OperationState;
  isRunning(): boolean;
}
```

Правила:
- `realStartedAt` вычисляется при `start()` и `resume()`: `realNow() − (Date.parse(clock.now) − Date.parse(clock.startAt)) / tempo`; в каждый тик `operationalNow = operationalNowAt(...)` от абсолютного `realNow()`, шаги не накапливаются — дрейфа нет.
- Тики не перекрываются: тик, застающий предыдущий незавершённым, пропускается (время считается абсолютно, пропуск дрейфа не даёт).
- Зависание: если с прошлого тика прошло больше `maxCatchUpRealMs`, оперативное время в этот тик продвигается только на `maxCatchUpRealMs × tempo`, остальное сдвигает `realStartedAt` вперёд, пишется факт `break` (`reason: 'STALL'`, `phase: 'END'`, `realGapMs`).
- `advance` вызывается с `untilAt = operationalNow`; новые факты — хвост журнала после вызова; `port.commit` каждый тик (`snapshot` — раз в `persistEveryTicks` тиков, при `pause`, `stop` и завершении). Подписчиков может быть ноль — часы идут без них.
- `status === 'COMPLETED'` после тика: остановить таймер, `commit` со снимком, один раз `onCompleted`.
- Ошибка тика не роняет процесс: `onError`, следующий тик пробует снова.
- Настенные часы (`Date.now`) не используются.

- [ ] **Step 1: Write the failing tests** в `services/kshvi/tests/command-clock.test.ts`

```ts
import { describe, expect, it, vi } from 'vitest';
import { CommandClock, operationalNowAt, type ClockTimers, type CommandClockPort } from '../src/command/command-clock';
import { flowOperation } from '../../../packages/kshvi/tests/helpers/command-flow-fixture';

const startAt = '2030-01-01T06:00:00.000Z';
function harness(over: Partial<ConstructorParameters<typeof CommandClock>[1]> = {}, initial = flowOperation()) {
  let real = 5_000;
  let handler: (() => void) | null = null;
  const timers: ClockTimers = { setInterval: fn => { handler = fn; return 1; }, clearInterval: () => { handler = null; } };
  const commits: Parameters<CommandClockPort['commit']>[0][] = [];
  const port: CommandClockPort = { commit: async input => { commits.push(input); } };
  const completed: unknown[] = [];
  const advance = (state: typeof initial, untilAt: string) => ({ ...state, clock: { ...state.clock, now: untilAt, tick: state.clock.tick + 1 } });
  const clock = new CommandClock(initial, { port, timers, realNow: () => real, advance, onCompleted: async s => { completed.push(s); }, ...over });
  return { clock, commits, completed, setReal: (ms: number) => { real = ms; }, advanceReal: (ms: number) => { real += ms; }, running: () => handler !== null };
}

describe('оперативное время', () => {
  it('формула: startAt + (realNow − realStartedAt) × tempo, не позже endAt', () => {
    expect(operationalNowAt({ startAt, realStartedAt: 1_000, realNow: 61_000, tempo: 24, endAt: '2030-01-04T06:00:00Z' })).toBe('2030-01-01T06:24:00.000Z');
    expect(operationalNowAt({ startAt, realStartedAt: 0, realNow: 1e12, tempo: 24, endAt: '2030-01-04T06:00:00Z' })).toBe('2030-01-04T06:00:00.000Z');
  });
  it('тик продвигает на 24 секунды оперативного времени за секунду реального', async () => {
    const h = harness(); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:24.000Z');
    expect(h.commits).toHaveLength(1);
  });
});

describe('дрейф на длинном бою', () => {
  it('три часа реального времени с дрожанием ±150 мс и пропущенными тиками: ошибка не копится, время не идёт назад', async () => {
    const h = harness(); h.clock.start();
    let jitter = 7; let last = h.clock.state().clock.now; let idealReal = 0;
    for (let second = 1; second <= 10_800; second += 1) {
      jitter = (jitter * 48271) % 2147483647;
      idealReal = second * 1000;
      if (jitter % 50 === 0) continue;                                       // пропущенный тик
      h.setReal(5_000 + idealReal + (jitter % 301) - 150);
      await h.clock.tickOnce();
      expect(Date.parse(h.clock.state().clock.now)).toBeGreaterThanOrEqual(Date.parse(last));
      last = h.clock.state().clock.now;
    }
    h.setReal(5_000 + idealReal); await h.clock.tickOnce();
    expect(Date.parse(h.clock.state().clock.now) - (Date.parse(startAt) + idealReal * 24)).toBe(0);
  });
  it('скачок настенных часов на сутки вперёд часы не трогает', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const h = harness(); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce();
    vi.setSystemTime(Date.now() + 86_400_000);
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:48.000Z');
    vi.useRealTimers();
  });
  it('зависание на 5 минут: за тик не больше 10 с × темп, факт перерыва, дальше обычный ход', async () => {
    const h = harness(); h.clock.start();
    h.advanceReal(300_000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:04:00.000Z');     // 10 с × 24
    expect(h.clock.state().journal.at(-1)).toMatchObject({ type: 'break', payload: { reason: 'STALL', phase: 'END', realGapMs: 300_000 } });
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:04:24.000Z');
  });
  it('перезапуск от сохранённого состояния привязывается к его clock.now, прыжка нет', async () => {
    const base = flowOperation();
    const restored = { ...base, clock: { ...base.clock, now: '2030-01-01T10:00:00.000Z', tick: 600 } };
    const h = harness({}, restored); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T10:00:24.000Z');
  });
});

describe('остановка и завершение', () => {
  it('техническая остановка: время стоит, факты перерыва начало и конец, после возобновления — с того же места', async () => {
    const h = harness(); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce();
    await h.clock.pause('TECHNICAL_STOP');
    h.advanceReal(3_600_000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:24.000Z');
    h.clock.resume(); h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:48.000Z');
    const breaks = h.clock.state().journal.filter(fact => fact.type === 'break').map(fact => [fact.payload.reason, fact.payload.phase]);
    expect(breaks).toEqual([['TECHNICAL_STOP', 'START'], ['TECHNICAL_STOP', 'END']]);
    const snapshot = h.commits.find(item => item.snapshot)!;     // первый снимок — на паузе (тик 1 снимка не требует)
    expect(snapshot.newFacts.map(fact => fact.type)).toEqual(['break']);
  });
  it('тики не перекрываются: второй тик во время первого пропускается, время не теряется', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    let advanceCalls = 0;
    const h = harness({
      advance: (state, untilAt) => { advanceCalls += 1; return { ...state, clock: { ...state.clock, now: untilAt, tick: state.clock.tick + 1 } }; },
      port: { commit: async () => { await gate; } },
    });
    h.clock.start(); h.advanceReal(1000);
    const first = h.clock.tickOnce();
    const second = h.clock.tickOnce();
    release();
    await Promise.all([first, second]);
    expect(advanceCalls).toBe(1);
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:48.000Z');
  });
  it('снимок раз в десять тиков', async () => {
    const h = harness(); h.clock.start();
    for (let i = 0; i < 20; i += 1) { h.advanceReal(1000); await h.clock.tickOnce(); }
    expect(h.commits.filter(item => item.snapshot)).toHaveLength(2);
  });
  it('конец боя: таймер остановлен, onCompleted один раз, снимок записан', async () => {
    const h = harness({ advance: (s, u) => ({ ...s, status: 'COMPLETED' as const, clock: { ...s.clock, now: u, tick: s.clock.tick + 1 } }) }); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.completed).toHaveLength(1);
    expect(h.running()).toBe(false);
    expect(h.commits.at(-1)!.snapshot).toBe(true);
    h.advanceReal(1000); await h.clock.tickOnce();
    expect(h.completed).toHaveLength(1);
  });
  it('ошибка тика уходит в onError, следующий тик идёт', async () => {
    const errors: unknown[] = []; let fail = true;
    const h = harness({ onError: e => errors.push(e), advance: (s, u) => { if (fail) { fail = false; throw new Error('сбой'); } return { ...s, clock: { ...s.clock, now: u } }; } }); h.clock.start();
    h.advanceReal(1000); await h.clock.tickOnce(); h.advanceReal(1000); await h.clock.tickOnce();
    expect(errors).toHaveLength(1);
    expect(h.clock.state().clock.now).toBe('2030-01-01T06:00:48.000Z');
  });
});
```

Факт `break` перерыва пишется до вызова `advance` (в тесте зависания `advance` — заглушка без фактов, поэтому `break` остаётся последним в журнале); комнаты без подписчиков ход не останавливают: порт сам решает, кому рассылать, часы от подписчиков не зависят.

Добавить один интеграционный тест с настоящим `advanceOperation`: пять тиков по 1000 мс на `flowOperation()` — `clock.now` = `startAt + 120 с`, `clock.tick` вырос, журнал содержит факты `tick`, `state()` совпадает с последним `commit`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-clock.test.ts`
Expected: FAIL — `Cannot find module '../src/command/command-clock'`.

- [ ] **Step 3: Implement `CommandClock` и `operationalNowAt`** по правилам выше. Образец таймера и защиты от повторного входа — `ProductionWorkerSupervisor.schedule` (`services/kshvi/src/runtime/production-workers.ts`), но время считается абсолютно, а не по счёту вызовов.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-clock.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src/command/command-clock.ts services/kshvi/tests/command-clock.test.ts
git commit -m "КШВИ: часы реального времени проведения — абсолютный расчёт, перерывы и завершение"
```

---

### Task 10: Жизненный цикл часов, техническая остановка и запуск боя

**Files:**
- Create: `services/kshvi/src/command/technical-stop.ts`
- Create: `services/kshvi/src/command/command-lifecycle.ts`
- Modify: `services/kshvi/src/auth/command-roles.ts` (часть 01) — объявить `COMMAND_TECHNICAL_STOP`, `TECHNICAL_OPS_ROLE`, `TECHNICAL_OPS_AUTHORITIES`; `technical-stop.ts` реэкспортирует их
- Modify: `services/kshvi/src/auth/development-account.ts` — ещё одна роль учётной записи разработки
- Modify: `services/kshvi/src/runtime/official-session-service.ts` — `command(...)` (`:240`)
- Modify: `services/kshvi/src/command/command-routes.ts` (часть 02) — `POST …/command/start`
- Modify: `services/kshvi/src/app.ts` — сборка `CommandSessionLifecycle`, `commandModeOf: id => lifecycle.isCommandSession(id)`, `lifecycle.restoreActive` при старте
- Modify: `services/kshvi/src/http/exercise-routes.ts` — после `createSession` вызвать `lifecycle.registerSession(session)`
- Modify: `apps/editor/src/modern/kshvi/LoginPanel.tsx` — подпись роли
- Test: `services/kshvi/tests/command-technical-stop.test.ts`, `services/kshvi/tests/command-lifecycle.test.ts`

**Interfaces:**
- Consumes: `CommandClock`, `CommandClockPort` (задача 9); `ExerciseSession.commandMode`, `SessionCommand` (часть 01 и `exercise-store.ts`); `COMMAND_DECIDE` (часть 01)
- Produces:
  - `const COMMAND_TECHNICAL_STOP = 'command:technical-stop'`, `const TECHNICAL_OPS_ROLE = 'TECHNICAL_OPS'`, `const TECHNICAL_OPS_AUTHORITIES = ['exercise:read', 'exercise:conduct', COMMAND_TECHNICAL_STOP] as const`; роль учётной записи разработки `{ id: 'local-tech-ops-role', role: 'TECHNICAL_OPS', sideId: null, authorities: TECHNICAL_OPS_AUTHORITIES }`; подпись в редакторе «Техническая эксплуатация»
  - `function assertSessionCommandAllowed(session: Readonly<{ commandMode: CommandMode | null }>, command: SessionCommand, actor: Readonly<{ activeRole: string | null; authorities: readonly string[] }>): void` — сеанс без режима: ничего; сеанс с режимом: `JUMP` — `HttpError(403)` «Скачок времени в проведении недоступен»; `PAUSE`, `RESUME`, `PRIVATE_STOP`, `GENERAL_STOP`, `COMPLETE`, `ABORT` — только при `COMMAND_TECHNICAL_STOP` в полномочиях и активной роли не `COMMANDER`/`STAFF_OFFICER`, иначе `HttpError(403)` «Остановка проведения недоступна: её делает роль технической эксплуатации вне командной комнаты»
  - `class CommandSessionLifecycle` (опции: `loadOperation(sessionId): Promise<OperationState | null>`, `createPort(sessionId): CommandClockPort`, `completeSession(sessionId): Promise<void>`, `clockFactory?`): `registerSession(session)`, `isCommandSession(sessionId): boolean`, `start(sessionId): Promise<{ started: boolean; operationalNow: string }>` (идемпотентно), `onTransition(session)`, `restoreActive(sessions): Promise<number>`, `stopAll(): Promise<void>`
  - `POST /kshvi/exercises/:id/sessions/:sessionId/command/start` — полномочие `command:decide`; вход в комнату после проверки трёх окон (часть 08) запускает часы; второй вызов отвечает `{ started: false }`

Правила жизненного цикла: часы одного сеанса одни; `start` создаёт и запускает `CommandClock` от сохранённого состояния; `onTransition`: `PAUSED` → `pause('TECHNICAL_STOP')`, `ACTIVE` после паузы → `resume()`, `COMPLETED` и `ABORTED` → `stop()`; `restoreActive` запускает часы только у сеансов `ACTIVE` с `commandMode`, у которых `clock.tick > 0` (бой уже начался), и пишет факт `break` (`reason: 'RESTART'`, `phase: 'END'`); завершение боя часами вызывает `completeSession` — переход сеанса `COMPLETE` от системного исполнителя `{ organizationId, userId: 'system:command-clock' }`.

- [ ] **Step 1: Write the failing tests**

`services/kshvi/tests/command-technical-stop.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { COMMANDER_AUTHORITIES, STAFF_OFFICER_AUTHORITIES } from '../src/auth/command-roles';
import { COMMAND_TECHNICAL_STOP, TECHNICAL_OPS_AUTHORITIES, assertSessionCommandAllowed } from '../src/command/technical-stop';

const commandSession = { commandMode: 'TEAM_VS_COMPUTER' as const };
const commander = { activeRole: 'COMMANDER', authorities: COMMANDER_AUTHORITIES };
const tech = { activeRole: 'TECHNICAL_OPS', authorities: TECHNICAL_OPS_AUTHORITIES };

describe('остановка проведения', () => {
  it.each(['PAUSE', 'RESUME', 'PRIVATE_STOP', 'GENERAL_STOP', 'COMPLETE', 'ABORT'] as const)('командующий не делает %s', command => {
    expect(() => assertSessionCommandAllowed(commandSession, command, commander)).toThrow('Остановка проведения недоступна');
    expect(() => assertSessionCommandAllowed(commandSession, command, { activeRole: 'STAFF_OFFICER', authorities: STAFF_OFFICER_AUTHORITIES })).toThrow('Остановка проведения недоступна');
  });
  it('роль с правом остановки вне комнаты — может; право при роли командующего не помогает', () => {
    expect(() => assertSessionCommandAllowed(commandSession, 'PAUSE', tech)).not.toThrow();
    expect(() => assertSessionCommandAllowed(commandSession, 'PAUSE', { activeRole: 'COMMANDER', authorities: [...COMMANDER_AUTHORITIES, COMMAND_TECHNICAL_STOP] })).toThrow();
  });
  it('скачок времени недоступен никому', () => {
    expect(() => assertSessionCommandAllowed(commandSession, 'JUMP', tech)).toThrow('Скачок времени в проведении недоступен');
  });
  it('сеанс без режима проведения живёт как раньше', () => {
    expect(() => assertSessionCommandAllowed({ commandMode: null }, 'PAUSE', commander)).not.toThrow();
    expect(() => assertSessionCommandAllowed({ commandMode: null }, 'JUMP', commander)).not.toThrow();
  });
});
```

`services/kshvi/tests/command-lifecycle.test.ts` (фиктивная фабрика часов записывает вызовы `start`, `pause`, `resume`, `stop`):

```ts
import { describe, expect, it } from 'vitest';
import { CommandSessionLifecycle } from '../src/command/command-lifecycle';
import { flowOperation } from '../../../packages/kshvi/tests/helpers/command-flow-fixture';

function setup(tickOf: (sessionId: string) => number = () => 1) {
  const calls: string[] = []; const created: string[] = []; const completed: string[] = [];
  const captured: { options?: { onCompleted(state: unknown): Promise<void> }; initial?: ReturnType<typeof flowOperation> } = {};
  const fakeClock = { start: () => { calls.push('start'); }, stop: async () => { calls.push('stop'); }, pause: async (reason: string) => { calls.push(`pause:${reason}`); }, resume: () => { calls.push('resume'); }, tickOnce: async () => {}, state: () => flowOperation(), isRunning: () => true };
  const lifecycle = new CommandSessionLifecycle({
    loadOperation: async sessionId => { const base = flowOperation(); return { ...base, clock: { ...base.clock, tick: tickOf(sessionId) } }; },
    createPort: () => ({ commit: async () => {} }),
    completeSession: async sessionId => { completed.push(sessionId); },
    clockFactory: (initial, options) => { created.push('clock'); captured.initial = initial as never; captured.options = options as never; return fakeClock as never; },
  });
  return { lifecycle, calls, created, completed, captured };
}
const team = { id: 's1', state: 'ACTIVE' as const, commandMode: 'TEAM_VS_COMPUTER' as const };

describe('жизненный цикл часов проведения', () => {
  it('start идемпотентен: часы создаются и запускаются один раз', async () => {
    const { lifecycle, calls, created } = setup();
    expect((await lifecycle.start('s1')).started).toBe(true);
    expect((await lifecycle.start('s1')).started).toBe(false);
    expect(created).toHaveLength(1);
    expect(calls).toEqual(['start']);
  });
  it('техническая остановка и возобновление управляют часами', async () => {
    const { lifecycle, calls } = setup();
    await lifecycle.start('s1');
    await lifecycle.onTransition({ ...team, state: 'PAUSED' });
    await lifecycle.onTransition(team);
    expect(calls).toEqual(['start', 'pause:TECHNICAL_STOP', 'resume']);
  });
  it('COMPLETED и ABORTED останавливают и забывают часы: следующий start создаёт новые', async () => {
    for (const state of ['COMPLETED', 'ABORTED'] as const) {
      const { lifecycle, calls, created } = setup();
      await lifecycle.start('s1');
      await lifecycle.onTransition({ ...team, state });
      expect(calls).toEqual(['start', 'stop']);
      await lifecycle.start('s1');
      expect(created).toHaveLength(2);
    }
  });
  it('завершение боя часами переводит сеанс в COMPLETED один раз', async () => {
    const { lifecycle, completed, captured } = setup();
    await lifecycle.start('s1');
    await captured.options!.onCompleted(flowOperation());
    expect(completed).toEqual(['s1']);
  });
  it('после перезапуска часы идут только у активных командных сеансов начатого боя, перерыв записан', async () => {
    const { lifecycle, created, captured } = setup(sessionId => (sessionId === 'd' ? 0 : 5));
    const restored = await lifecycle.restoreActive([
      { id: 'a', state: 'ACTIVE', commandMode: 'TEAM_VS_COMPUTER' },
      { id: 'b', state: 'PAUSED', commandMode: 'TEAM_VS_COMPUTER' },
      { id: 'c', state: 'ACTIVE', commandMode: null },
      { id: 'd', state: 'ACTIVE', commandMode: 'TEAM_VS_TEAM' },
    ]);
    expect(restored).toBe(1);
    expect(created).toHaveLength(1);
    expect(captured.initial!.journal.at(-1)).toMatchObject({ type: 'break', payload: { reason: 'RESTART', phase: 'END' } });
  });
  it('isCommandSession помнит сеансы с режимом с момента создания, а не запуска', () => {
    const { lifecycle } = setup();
    lifecycle.registerSession({ id: 'x', commandMode: 'TEAM_VS_TEAM' });
    lifecycle.registerSession({ id: 'y', commandMode: null });
    expect(lifecycle.isCommandSession('x')).toBe(true);
    expect(lifecycle.isCommandSession('y')).toBe(false);
  });
});
```

В `official-session-service` дополнить существующие тесты (`services/kshvi/tests/official-commands.test.ts`): `PAUSE` командующего в командном сеансе — 403 с русским сообщением и сеанс остаётся `ACTIVE`; тот же `PAUSE` от `TECHNICAL_OPS` — сеанс `PAUSED`, `lifecycle.onTransition` вызван.

Маршрут `POST …/command/start`: по образцу `services/kshvi/tests/official-command-sse.test.ts` — без `command:decide` 403, с ним `{ started: true }`, повторно `{ started: false }`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-technical-stop.test.ts services/kshvi/tests/command-lifecycle.test.ts`
Expected: FAIL — `Cannot find module '../src/command/technical-stop'`.

- [ ] **Step 3: Implement** роли, `assertSessionCommandAllowed`, `CommandSessionLifecycle`, вызов проверки в начале `OfficialSessionService.command` (после чтения сеанса через `this.store.getSession`) и вызов `onTransition` после перехода, маршрут `start`, сборку в `app.ts`; `createPort(sessionId)` — обёртка над методом `commitOperation` части 02 из «Входов».

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-technical-stop.test.ts services/kshvi/tests/command-lifecycle.test.ts services/kshvi/tests/command-clock.test.ts services/kshvi/tests/command-roles.test.ts services/kshvi/tests/official-commands.test.ts services/kshvi/tests/official-command-sse.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src services/kshvi/tests/command-technical-stop.test.ts services/kshvi/tests/command-lifecycle.test.ts apps/editor/src/modern/kshvi/LoginPanel.tsx
git commit -m "КШВИ: часы проведения привязаны к сеансу, остановка только у технической эксплуатации"
```

---

### Task 11: Описание системы, отчёт нормативов, выжимка модели, полная проверка

**Files:**
- Modify: `docs/system.md` — раздел о вкладке «Проведение» КШВИ (найти `rg -n "Проведение" docs/system.md`) и раздел 10 «Архитектура» (серверные часы)
- Modify: `docs/system.pdf`, `docs/system.docx`, `docs/norms-check.md`, `packages/knowledge/data/model-index.json`

Интерфейс этой частью не меняется (экраны — части 08–11), поэтому снимки не переснимаются, часть II описания не правится, `kb:seed` не нужен.

- [ ] **Step 1: Update `docs/system.md`**

Абзац о времени и потоке в проведении: оперативное время идёт по серверным часам с темпом сценария и не зависит от окон; командующий и штаб им не управляют; техническая остановка — только роль технической эксплуатации вне комнаты, в разборе отмечена перерывом; события выдаёт планировщик пакета событий по шаблонам областей штаба с кривой наращивания и реакцией на действия, все области штаба получают поток, ни одна не простаивает; донесения идут с лагом связи, часть противоречит друг другу, часть устарела к приходу, ложность открывает контрольная точка; контрольная точка по расписанию или по событию большого размера приносит сдвиг времени, пачку нового и перечень сорванных задач даже без решений; шлюзы утверждения вводных и эскалации не останавливают поток; бой завершается по сроку, по исходу всех задач или по потере боеспособности стороны; одно событие меняет карту, показатели и область штаба в одном факте журнала; все коэффициенты — учебное допущение `FLOW-COMMAND-V1`. Без дат.

- [ ] **Step 2: Отчёт нормативов и выжимка модели**

Run: `npm run sim:norms -- --doc docs/norms-check.md 2>&1 | tail -3 && npm run model:index 2>&1 | tail -3`
Expected: без ошибок; `git diff --stat` показывает `docs/norms-check.md` и, если выжимка изменилась, `packages/knowledge/data/model-index.json`.

- [ ] **Step 3: Собрать PDF и Word**

Run: `npm run docs:system 2>&1 | tail -3`
Expected: строки `PDF:` и `Word:` с путями `docs/system.pdf` и `docs/system.docx`.

- [ ] **Step 4: Полная проверка**

Run: `npm run typecheck 2>&1 | tail -3 && npm test 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: typecheck без ошибок; `Test Files` и `Tests` без `failed`.

- [ ] **Step 5: Commit**

```bash
git add docs/system.md docs/system.pdf docs/system.docx docs/norms-check.md packages/knowledge/data/model-index.json
git commit -m "КШВИ: описание времени, контрольных точек и потока проведения, отчёт нормативов"
```
