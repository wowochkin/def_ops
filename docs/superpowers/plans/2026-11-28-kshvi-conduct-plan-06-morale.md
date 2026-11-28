# Часть 06. Морально-психологическое состояние — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** в операции проведения у каждого соединения и части есть МПС (0..100 или «неизвестно»), которое падает и растёт по причинам боя, замедляет темп, задерживает и урезает исполнение решений, повышает потери, в крайнем состоянии срывает задачу отказом, сводится по направлениям и стороне, видно в показателях, проекции и прогнозе решения, а каждая его перемена с причинами лежит в журнале для разбора.

**Architecture:** чистая модель `packages/kshvi/src/command/morale/` поверх шкалы, диапазонов и весов `packages/kshvi/src/forces/morale-model.ts` и `morale-profile.ts`; исходное значение — из `ScenarioForce.state.moralePsych` подготовки. Система хода `morale` (место в `OPERATION_SYSTEMS` — после `comms`) считает причины и пишет факты `morale.changed`; системы `movement`, `combat` (часть 02) и `decision-execution` (часть 04) спрашивают влияние МПС у одной функции; прогноз решения (часть 04) и показатели (часть 02) получают вклад МПС. Система МПС не использует ГСЧ — всё детерминировано.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 11, 8.1 группа «Морально-психологическое состояние», 9 п. 13, 10.4, 14.1, 16; этапы 56–60 раздела 21).

**Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md` (раздел «Общие интерфейсы» — имена дословно).

## Входы от частей 02–05, которых нет в общем договоре

Части 01–05 считаются смерженными. Ниже — места, где план опирается на их внутренние имена. Перед задачей 1 исполнитель находит их одной командой и, если имя другое, меняет только указанное место (адаптер `morale-inputs.ts` или точку подключения), не трогая остальной план:

- `createOperation`, системы `movement`, `combat`, `decision-execution` и сборка прогноза в `applyDecisionCommand` для `assemble`: `rg -n "export function createOperation|id: '(movement|combat|decision-execution)'|forecast:" packages/kshvi/src/command`;
- плотность неба в точке (часть 05): `rg -n "export function \w*[Ss]ky\w*" packages/kshvi/src/command` — используется в `skyDensityAt`;
- затронутые подразделения события большого размера (часть 05): поле `payload.affectedUnitIds` факта `event` с `payload.kind` из `MajorEventKind` — проверить `rg -n "affectedUnitIds|affectedUnits" packages/kshvi/src/command`;
- момент доведения решения — `at` факта `decision.delivered` с `payload.decisionId`.

## Global Constraints

- МПС единицы — `CommandUnit.morale: number | null`, шкала 0..100 (дробное, на экране — целое с `%`); `null` — неизвестно. Ни одна функция не превращает `null` в 0, 50 или «норму»; неизвестное не меняется по причинам и не даёт влияния (раздел 11, Global Constraints общего плана).
- Каждый коэффициент части — учебное допущение с идентификатором `MPS-COMMAND-V1` и строкой в `packages/sim/data/rules/norms.json` (массив `modernEnvironment`, `kind: "assumption"`, `id` с префиксом `kshvi-morale-`); числа в коде и в строке сверяет тест.
- Исходное значение из преднастройки подготовки сохраняет её `assumptionId` (`mps-preset-…`) — допущение видно в разборе (раздел 11: «пресеты подготовки остаются учебными допущениями и так помечаются»).
- МПС ведётся только для моделируемых сил; это не психологическая диагностика людей (существующая область применимости `MPS-SCALE-V1`).
- Диапазоны — `MORALE_SCALE_V1.ranges` × 100: `CRITICAL` [0, 20), `LOW` [20, 45), `STABLE` [45, 75), `HIGH` [75, 100].
- Проекция стороны содержит МПС только своих единиц; чужое МПС открывается только в разборе.
- Русские подписи причин, диапазонов и сообщений; без английских слов на экранах.
- Проверки во время работы — `npx vitest run <файл>`; перед коммитом каждой задачи — `npm run typecheck 2>&1 | tail -3`. Коммиты на русском.

## Review Focus

- Неизвестное МПС остаётся `null` весь бой: потери, обрыв связи, событие большого размера и отказ не делают из него число; сводки и показатели считают только известное, доля неизвестного видна — тесты в задачах 3 и 7.
- Отказ от задачи ниже порога виден в решении: статус `FAILED`, причина `MORALE_REFUSAL` с русским текстом, факт `decision.failed` в журнале, в проекции своей стороны — тест в задаче 5.
- Расхождение плана и факта приписывается МПС: при равных прочих единица с низким МПС отстаёт, а в решении и факте исполнения записаны задержка, доля исполнения и множитель темпа от МПС — тест в задаче 4.
- Одно событие или решение не роняет МПС дважды: повторный проход журнала и повтор операции по журналу дают то же значение — тест в задаче 3.
- Операция, сохранённая до этой части (в состоянии нет поля `morale`), продолжает ход: книга МПС заводится из текущих значений единиц — тест в задаче 3.

---

### Task 1: Коэффициенты, исходное МПС и книга МПС операции

**Files:**
- Create: `packages/kshvi/src/command/morale/types.ts`
- Create: `packages/kshvi/src/command/morale/coefficients.ts`
- Create: `packages/kshvi/src/command/morale/initial-morale.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт `./morale/*`)
- Modify: `packages/kshvi/src/command/operation/types.ts` — поле `morale: CommandMoraleState` в `OperationState`; член `'morale.changed'` в `OperationFact['type']`
- Modify: файл `createOperation` (см. «Входы») — в конце вызвать `seedOperationMorale(state, draft.forces)`
- Modify: `packages/sim/data/rules/norms.json` — шесть строк `kshvi-morale-*` в `modernEnvironment`
- Create: `packages/kshvi/tests/helpers/command-morale-fixture.ts`
- Test: `packages/kshvi/tests/command-morale-initial.test.ts`

**Interfaces:**
- Consumes: `CommandUnit`, `OperationState`, `OperationFact`, `createOperation`, `OPERATION_SYSTEMS`, `createRng` (часть 02); `referenceCommandScenario` (часть 01); `MORALE_SCALE_V1`, `MoraleRangeId`, `MoralePsychState` (`forces/morale-model.ts`); `MORALE_PROFILE_V1.componentWeights` (`forces/morale-profile.ts`)
- Produces (`types.ts`):

```ts
export type MoraleBandId = MoraleRangeId;   // 'CRITICAL' | 'LOW' | 'STABLE' | 'HIGH'
export type MoraleCauseId = 'LOSSES' | 'FATIGUE' | 'SKY' | 'COMMS' | 'ENCIRCLEMENT' | 'MAJOR_EVENT'
  | 'DECISION_FAILED' | 'SUCCESS' | 'REST' | 'ROTATION' | 'MEDEVAC';
export const MORALE_CAUSE_LABELS: Readonly<Record<MoraleCauseId, string>>;
// 'Потери', 'Непрерывный бой', 'Давление неба', 'Нарушение связи', 'Окружение', 'Событие большого размера',
// 'Сорванная задача', 'Успех', 'Отдых', 'Ротация', 'Своевременная эвакуация раненых'
export const MORALE_BAND_LABELS: Readonly<Record<MoraleBandId, string>>;
// HIGH 'Высокое', STABLE 'Устойчивое', LOW 'Сниженное', CRITICAL 'Критическое'

export type UnitMoraleTrack = Readonly<{
  unitId: string;
  initial: number | null;
  initialAssumptionId: string | null;      // assumptionId источника из подготовки
  combatMinutes: number; quietMinutes: number;
  lastLosses: number;                      // killed + wounded на прошлом шаге
  lastWoundedRiseAt: string | null;
  belowRefusalSince: string | null;
  pending: Readonly<Partial<Record<MoraleCauseId, number>>>;          // вклады после последнего факта
  sinceCheckpoint: Readonly<Partial<Record<MoraleCauseId, number>>>;  // вклады после последней контрольной точки
  atCheckpoint: number | null;
  lastEmitted: number | null;
  appliedRefs: readonly string[];          // eventId / decisionId — учитываются один раз
}>;
export type CommandMoraleState = Readonly<{
  tracks: Readonly<Record<string, UnitMoraleTrack>>;
  lastSeenSeq: number;
  checkpointIndex: number;
  refusals: Readonly<Record<string, number>>;   // по sideId
}>;
```

- Produces (`coefficients.ts`): `const COMMAND_MORALE` (значения ниже, `as const`, заморожено); `const MORALE_NORM_ROWS: Readonly<Record<string, Exclude<keyof typeof COMMAND_MORALE, 'assumptionId'>>>`
- Produces (`initial-morale.ts`):
  - `function initialMoraleFromPsych(value: unknown): Readonly<{ value: number | null; assumptionId: string | null }>` — если `value` не объект с `components.morale|cohesion|stress` в статусе `KNOWN` — `{ value: null, assumptionId: null }`; иначе `Math.round(100 × (w.morale·morale + w.cohesion·cohesion + w.stress·(1 − stress)))` с весами `MORALE_PROFILE_V1.componentWeights`, `assumptionId` — из `components.morale.source.assumptionId` (пустая строка → `null`)
  - `function isMoraleLeaf(state: OperationState, unitId: string): boolean` — нет единицы с `parentId === unitId`
  - `function aggregateParentMorale(state: OperationState): OperationState` — для каждой нелистовой единицы `morale` = среднее известных листьев-потомков, взвешенное по `personnel.strength`, округлено до 0,1; нет известных — `null`
  - `function seedOperationMorale(state: OperationState, forces: readonly Readonly<{ id: string; state: Readonly<{ moralePsych?: unknown }> }>[]): OperationState` — листу с `force.id === unit.id` ставит `initialMoraleFromPsych`, листу без силы подготовки — `null`; заводит `tracks` (счётчики 0, `atCheckpoint = lastEmitted = initial`), `lastSeenSeq` = последний `seq` журнала или 0, `checkpointIndex = clock.checkpointIndex`, `refusals = {}`; затем `aggregateParentMorale`
  - `function emptyMoraleTrack(unit: CommandUnit): UnitMoraleTrack` — для старых состояний (задача 3), `initial = unit.morale`

Коэффициенты (учебное допущение `MPS-COMMAND-V1`; числа — решение плана, источника нет):

```ts
export const COMMAND_MORALE = {
  assumptionId: 'MPS-COMMAND-V1',
  initial: { morale: 0.45, cohesion: 0.35, stress: 0.2, percentScale: 100 },     // веса = MORALE_PROFILE_V1.componentWeights
  down: { lossPointsPerPercent: 1.5, fatigueAfterHours: 12, fatiguePointsPerHour: 0.5,
          skySaturatedPointsPerHour: 0.8, skyHighPointsPerHour: 0.3,
          commsLostPointsPerHour: 0.6, commsDegradedPointsPerHour: 0.2,
          encirclementPointsPerHour: 1.5, majorEventPoints: 10, decisionFailedPoints: 5 },
  up: { successPoints: 4, restAfterHours: 6, restPointsPerHour: 0.5, restCeiling: 75,
        rotationPoints: 15, medevacPoints: 3, medevacTimelyHours: 6,
        rotationActionTypeIds: ['rotate-for-recovery'], medevacActionTypeIds: ['evacuate-wounded'] },
  step: { maxChangePerStep: 15 },
  encirclement: { radiusKm: 20, minQuadrants: 3 },
  bands: {
    HIGH:     { min: 75, tempoFactor: 1.0, delayMinutes: 0,   executionShare: 1.0, lossesFactor: 1.0 },
    STABLE:   { min: 45, tempoFactor: 0.9, delayMinutes: 30,  executionShare: 1.0, lossesFactor: 1.1 },
    LOW:      { min: 20, tempoFactor: 0.7, delayMinutes: 90,  executionShare: 0.6, lossesFactor: 1.3 },
    CRITICAL: { min: 0,  tempoFactor: 0.4, delayMinutes: 180, executionShare: 0.3, lossesFactor: 1.6 },
  },
  refusal: { threshold: 15, minMinutes: 60 },
} as const;
```

`MORALE_NORM_ROWS`: `kshvi-morale-initial` → `initial`, `kshvi-morale-down` → `down`, `kshvi-morale-up` → `up`, `kshvi-morale-step` → `step`, `kshvi-morale-encirclement` → `encirclement`, `kshvi-morale-bands` → `bands`, `kshvi-morale-refusal` → `refusal` (семь строк). Строка norms.json: `{ "id", "kind": "assumption", "module": "packages/kshvi/src/command/morale/coefficients.ts", "title": "… (учебное допущение)", "source": "Учебное допущение MPS-COMMAND-V1", "parameters": <секция COMMAND_MORALE>, "description", "limitations": "Только моделируемые силы проведения КШВИ; эмпирическая калибровка не выполнена" }`.

Фикстура `tests/helpers/command-morale-fixture.ts` (используется задачами 1–7):

```ts
export const AT = '2030-01-01T06:00:00Z';
export function testUnit(over: Partial<CommandUnit> & Pick<CommandUnit, 'id' | 'sideId'>): CommandUnit;
// по умолчанию: echelon 'BRIGADE', parentId null, directionId 'dir-n', name = id, service 'GROUND', position [30, 50],
// route null, speedKmh null, personnel { strength: 3000, authorized: 3000, killed: 0, wounded: 0 }, equipment {},
// stocks { fuelKm: 300, ammoSalvos: 10 }, morale: 70, comms 'CONNECTED', activeDecisionId null, battalions []
export function testDecision(over: Partial<AssembledDecision> & Pick<AssembledDecision, 'id' | 'sideId' | 'unitIds'>): AssembledDecision;
export function moraleOperation(units: readonly CommandUnit[]): OperationState;
// createOperation({ sessionId: 's', mode: 'TEAM_VS_COMPUTER', draft: { ...emptyPreparationDraft(AT), command: referenceCommandScenario(AT) }, seed: 'm' }),
// units заменены переданными, затем seedOperationMorale(state, []) с сохранением переданных unit.morale как initial
export function withFacts(state: OperationState, facts: readonly Omit<OperationFact, 'seq'>[]): OperationState;   // дописывает в journal с seq подряд
export function runMoraleStep(state: OperationState, dtMinutes?: number): Readonly<{ state: OperationState; facts: readonly Omit<OperationFact, 'seq'>[] }>;
// сдвигает clock.now на dtMinutes (по умолчанию 5), вызывает систему id 'morale' из OPERATION_SYSTEMS с rng createRng('t', 0), собирает emit
```

`runMoraleStep` работает с задачи 3; в задаче 1 фикстура уже объявляет её, но тесты задачи 1 её не вызывают.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-morale-initial.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { createMoralePsychState } from '../src/forces/morale-state';
import { MORALE_COMPONENT_NAMES, MORALE_SCALE_V1 } from '../src/forces/morale-model';
import { COMMAND_MORALE, MORALE_NORM_ROWS, initialMoraleFromPsych, seedOperationMorale } from '../src/command';
import { AT, moraleOperation, testUnit } from './helpers/command-morale-fixture';

const psych = (forceId: string, values: Record<string, number> | null) => createMoralePsychState({
  subject: { kind: 'SIMULATED_FORCE', forceId }, at: AT,
  components: Object.fromEntries(MORALE_COMPONENT_NAMES.map(name => [name, values
    ? { status: 'KNOWN', value: values[name], uncertainty: 'ESTIMATED', observedAt: AT,
        source: { kind: 'EDUCATIONAL_ASSUMPTION', reference: 'Преднастройка', assumptionId: `mps-preset-x-${forceId}`, approvedBy: 'Автор сценария', applicability: 'Сценарий' } }
    : { status: 'UNKNOWN', reason: 'Фактический доклад о состоянии ещё не внесён', observedAt: AT }])) as never,
});
const HIGH = { morale: .85, cohesion: .85, stress: .15, fatigue: .15, commandTrust: .85, recoveryCapacity: .80 };
const CRISIS = { morale: .20, cohesion: .25, stress: .85, fatigue: .85, commandTrust: .25, recoveryCapacity: .20 };

describe('исходное МПС', () => {
  it('преднастройки подготовки: «Высокое» — 85, «Кризисное» — 21, допущение сохранено', () => {
    expect(initialMoraleFromPsych(psych('f1', HIGH))).toEqual({ value: 85, assumptionId: 'mps-preset-x-f1' });
    expect(initialMoraleFromPsych(psych('f2', CRISIS)).value).toBe(21);
  });
  it('доклад не внесён, поле пусто или не того вида — неизвестно, не ноль', () => {
    expect(initialMoraleFromPsych(psych('f3', null)).value).toBeNull();
    expect(initialMoraleFromPsych(undefined).value).toBeNull();
    expect(initialMoraleFromPsych(0).value).toBeNull();
  });
  it('часть получает МПС подготовки, часть без силы подготовки — неизвестно; армия — сводка по численности', () => {
    const units = [
      testUnit({ id: 'army', sideId: 'red', echelon: 'ARMY', morale: null }),
      testUnit({ id: 'b1', sideId: 'red', parentId: 'army', morale: null }),
      testUnit({ id: 'b2', sideId: 'red', parentId: 'army', morale: null, personnel: { strength: 1000, authorized: 3000, killed: 0, wounded: 0 } }),
      testUnit({ id: 'b3', sideId: 'red', parentId: 'army', morale: null }),
    ];
    const state = seedOperationMorale(moraleOperation(units), [
      { id: 'b1', state: { moralePsych: psych('b1', HIGH) } }, { id: 'b2', state: { moralePsych: psych('b2', CRISIS) } },
    ]);
    expect(state.units.b1!.morale).toBe(85);
    expect(state.units.b3!.morale).toBeNull();
    expect(state.units.army!.morale).toBe(69);           // (85·3000 + 21·1000) / 4000
    expect(state.morale.tracks.b1).toMatchObject({ initial: 85, initialAssumptionId: 'mps-preset-x-b1', atCheckpoint: 85 });
    expect(state.morale.tracks.b3!.initial).toBeNull();
  });
});

describe('коэффициенты МПС', () => {
  it('нижние границы диапазонов совпадают со шкалой МПС × 100', () => {
    for (const range of MORALE_SCALE_V1.ranges) expect(COMMAND_MORALE.bands[range.id].min).toBe(range.minimum * 100);
  });
  it('каждая секция коэффициентов — строка norms.json с теми же числами', () => {
    const rows = (norms.modernEnvironment as Array<Record<string, unknown>>).filter(row => String(row.id).startsWith('kshvi-morale-'));
    expect(rows.map(row => row.id).sort()).toEqual(Object.keys(MORALE_NORM_ROWS).sort());
    for (const row of rows) {
      expect(row.kind).toBe('assumption');
      expect(String(row.title)).toContain('учебное допущение');
      expect(row.parameters).toEqual(COMMAND_MORALE[MORALE_NORM_ROWS[String(row.id)]!]);
    }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-morale-initial.test.ts`
Expected: FAIL — `initialMoraleFromPsych` не экспортирован.

- [ ] **Step 3: Implement `types.ts`, `coefficients.ts`, `initial-morale.ts`, поле `OperationState.morale`, член `'morale.changed'`, вызов `seedOperationMorale` в `createOperation`, строки norms.json, фикстуру.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-morale-initial.test.ts packages/kshvi/tests/morale.test.ts`
Expected: PASS. Существующие тесты операции (`npx vitest run packages/kshvi/tests/command-*.test.ts`) — PASS; если они сравнивают состояние целиком, ожидание дополняется полем `morale`.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/sim/data/rules/norms.json packages/kshvi/tests/helpers/command-morale-fixture.ts packages/kshvi/tests/command-morale-initial.test.ts
git commit -m "КШВИ: исходное МПС соединений и частей операции из подготовки, коэффициенты как учебные допущения"
```

---

### Task 2: Входы причин МПС из обстановки и журнала

**Files:**
- Create: `packages/kshvi/src/command/morale/morale-inputs.ts`
- Test: `packages/kshvi/tests/command-morale-inputs.test.ts`

**Interfaces:**
- Consumes: `OperationState`, `CommandUnit`, `LonLat`, `SkyState`, `OperationFact` (часть 02/05); `COMMAND_MORALE` (задача 1); `SkyDensity`, `MajorEventKind` (часть 01)
- Produces:
  - `function skyDensityAt(sky: SkyState, position: LonLat): SkyDensity | null` — через функцию части 05 (см. «Входы»); вне районов — `null`
  - `function isEncircled(state: OperationState, unit: CommandUnit): boolean` — по истине: единицы других сторон в радиусе `encirclement.radiusKm` занимают не меньше `minQuadrants` из четырёх секторов по азимуту (`[315°, 45°)` север, `[45°, 135°)` восток, `[135°, 225°)` юг, `[225°, 315°)` запад); расстояние — локальная равнопромежуточная проекция `distanceKm(a: LonLat, b: LonLat): number` в этом же файле
  - `type MoraleSignal = Readonly<{ kind: 'MAJOR_EVENT' | 'DECISION_FAILED' | 'SUCCESS' | 'ROTATION' | 'MEDEVAC'; ref: string; unitIds: readonly string[]; at: string; seq: number }>`
  - `function moraleSignals(state: OperationState, afterSeq: number): readonly MoraleSignal[]` — факты журнала с `seq > afterSeq`:
    - `event` с `payload.kind` из `MajorEventKind` → `MAJOR_EVENT`, `ref = payload.eventId ?? 'event:' + seq`, `unitIds = payload.affectedUnitIds ?? []`;
    - `decision.failed` с `payload.cause !== 'MORALE_REFUSAL'` → `DECISION_FAILED`, `ref = payload.decisionId`, `unitIds` из `state.decisions[decisionId].unitIds`;
    - `decision.executed` → `ROTATION`, если `actionTypeId` решения в `up.rotationActionTypeIds`; `MEDEVAC`, если в `up.medevacActionTypeIds`; иначе `SUCCESS`.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { isEncircled, moraleSignals } from '../src/command';
import { AT, moraleOperation, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';

const at = (lon: number, lat: number) => [lon, lat] as const;
const enemy = (id: string, lon: number, lat: number) => testUnit({ id, sideId: 'blue', position: at(lon, lat) });

describe('окружение', () => {
  it('противник в трёх секторах в радиусе 20 км — окружена', () => {
    const state = moraleOperation([testUnit({ id: 'b1', sideId: 'red' }), enemy('n', 30, 50.1), enemy('e', 30.15, 50), enemy('s', 30, 49.9)]);
    expect(isEncircled(state, state.units.b1!)).toBe(true);
  });
  it('два сектора — не окружена', () => {
    const state = moraleOperation([testUnit({ id: 'b1', sideId: 'red' }), enemy('n', 30, 50.1), enemy('e', 30.15, 50)]);
    expect(isEncircled(state, state.units.b1!)).toBe(false);
  });
  it('противник дальше 20 км не считается', () => {
    const state = moraleOperation([testUnit({ id: 'b1', sideId: 'red' }), enemy('n', 30, 50.3), enemy('e', 30.15, 50), enemy('s', 30, 49.9)]);
    expect(isEncircled(state, state.units.b1!)).toBe(false);
  });
});

it('сигналы журнала: катастрофа, срыв, успех, ротация; отказ по МПС не считается срывом', () => {
  const base = moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]);
  const state = withFacts({ ...base, decisions: {
    d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], actionTypeId: 'attack' }),
    d2: testDecision({ id: 'd2', sideId: 'red', unitIds: ['b1'], actionTypeId: 'rotate-for-recovery' }),
    d3: testDecision({ id: 'd3', sideId: 'red', unitIds: ['b1'] }),
  } }, [
    { at: AT, type: 'event', sideId: null, payload: { eventId: 'dam', kind: 'DAM_BREACH', affectedUnitIds: ['b1'] } },
    { at: AT, type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd1' } },
    { at: AT, type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd2' } },
    { at: AT, type: 'decision.failed', sideId: 'red', payload: { decisionId: 'd3', cause: 'MORALE_REFUSAL' } },
  ]);
  expect(moraleSignals(state, 0).map(signal => [signal.kind, signal.ref])).toEqual([
    ['MAJOR_EVENT', 'dam'], ['SUCCESS', 'd1'], ['ROTATION', 'd2'],
  ]);
});
```

Тест `skyDensityAt` — один случай «внутри района `SATURATED` → `'SATURATED'`, вне районов → `null`»; район строится так же, как в тестах неба части 05 (`rg -l "SATURATED" packages/kshvi/tests/command-*`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-morale-inputs.test.ts`
Expected: FAIL — `isEncircled is not a function`.

- [ ] **Step 3: Implement `morale-inputs.ts`** по Interfaces.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-morale-inputs.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/morale packages/kshvi/src/command/index.ts packages/kshvi/tests/command-morale-inputs.test.ts
git commit -m "КШВИ: входы МПС — окружение, небо, катастрофы и исход решений"
```

---

### Task 3: Система хода `morale`: причины падения и роста, журнал

**Files:**
- Create: `packages/kshvi/src/command/morale/morale-system.ts`
- Modify: `packages/kshvi/src/command/operation/` — `OPERATION_SYSTEMS`: вставить `MORALE_SYSTEM` сразу после `comms`
- Test: `packages/kshvi/tests/command-morale-system.test.ts`

**Interfaces:**
- Consumes: задачи 1–2; `OperationSystem`, `StepContext`, `advanceOperation`, `replayOperation` (часть 02)
- Produces:
  - `const MORALE_SYSTEM: OperationSystem` (`id: 'morale'`)
  - факт `morale.changed`: `sideId = unit.sideId`, `payload: { unitId: string; from: number; to: number; causes: readonly Readonly<{ cause: MoraleCauseId; delta: number; ref: string | null }>[] }`; сумма `delta` равна `to − from`

Шаг системы (`dt = ctx.dtMinutes`, `h = dt / 60`):
1. Нет `state.morale` (старое состояние) — завести `{ tracks: emptyMoraleTrack по всем единицам, lastSeenSeq: последний seq, checkpointIndex: clock.checkpointIndex, refusals: {} }`.
2. `signals = moraleSignals(state, lastSeenSeq)`; `lastSeenSeq` = последний `seq` журнала.
3. Для каждой листовой единицы (`isMoraleLeaf`): обновить счётчики трека всегда; `losses = killed + wounded`; в бою — `losses > lastLosses` (тогда `combatMinutes += dt`, `quietMinutes = 0`), иначе `quietMinutes += dt`, а при `quietMinutes ≥ restAfterHours·60` — `combatMinutes = 0`; рост `wounded` → `lastWoundedRiseAt = clock.now`. Если `unit.morale === null` — дальше не считать (вклады не копятся, факт не пишется).
4. Вклады шага (с `COMMAND_MORALE`): `LOSSES = −lossPointsPerPercent × 100 × (losses − lastLosses) / authorized`; `FATIGUE = −fatiguePointsPerHour × h`, если `combatMinutes > fatigueAfterHours·60`; `SKY = −sky…PointsPerHour × h` по `skyDensityAt` (`SATURATED`, `HIGH`); `COMMS = −comms…PointsPerHour × h` для `LOST`/`DEGRADED`; `ENCIRCLEMENT = −encirclementPointsPerHour × h`; сигналы с этой единицей, `ref` которых нет в `appliedRefs`: `MAJOR_EVENT −majorEventPoints`, `DECISION_FAILED −decisionFailedPoints`, `SUCCESS +successPoints`, `ROTATION +rotationPoints` (и `combatMinutes = 0`, `quietMinutes = restAfterHours·60`), `MEDEVAC +medevacPoints`, если `lastWoundedRiseAt` не старше `medevacTimelyHours`; `REST = +restPointsPerHour × h`, если `quietMinutes ≥ restAfterHours·60`, связь не `LOST`, не окружена, небо не `SATURATED` и значение ниже `restCeiling` (рост не выше `restCeiling`).
5. Сумма обрезается до `±maxChangePerStep`, затем значение — до `[0, 100]`; при обрезке все вклады шага умножаются на одну долю, чтобы их сумма равнялась фактическому изменению. Вклады прибавляются к `pending` и `sinceCheckpoint`.
6. Факт `morale.changed` пишется, если `Math.floor(новое) ≠ Math.floor(lastEmitted)` или в шаге был сигнал; `from = lastEmitted`, `causes` — из `pending` (`ref` — у сигнальных причин), затем `pending = {}`, `lastEmitted = новое`.
7. `aggregateParentMorale`. Если `clock.checkpointIndex ≠ morale.checkpointIndex` — у всех треков `atCheckpoint = unit.morale`, `sinceCheckpoint = {}`.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-morale-system.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { advanceOperation, replayOperation } from '../src/command';
import { AT, moraleOperation, runMoraleStep, testUnit, withFacts } from './helpers/command-morale-fixture';

const hours = (state, n: number) => { let s = state; const facts = []; for (let i = 0; i < n * 12; i += 1) { const r = runMoraleStep(s); s = r.state; facts.push(...r.facts); } return { state: s, facts }; };
const lose = (state, id: string, killed: number, wounded: number) => ({ ...state, units: { ...state.units, [id]: { ...state.units[id], personnel: { ...state.units[id].personnel, killed, wounded } } } });

describe('причины МПС', () => {
  it('потери 1 % численности за шаг — минус 1,5 и причина «Потери» в журнале', () => {
    const { state, facts } = runMoraleStep(lose(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]), 'b1', 20, 10));
    expect(state.units.b1!.morale).toBeCloseTo(68.5, 6);
    expect(facts).toEqual([expect.objectContaining({ type: 'morale.changed', sideId: 'red',
      payload: { unitId: 'b1', from: 70, to: 68.5, causes: [{ cause: 'LOSSES', delta: -1.5, ref: null }] } })]);
  });
  it('без связи час — минус 0,6; сумма вкладов в фактах и неотправленных равна изменению', () => {
    const { state, facts } = hours(moraleOperation([testUnit({ id: 'b1', sideId: 'red', comms: 'LOST' })]), 1);
    expect(state.units.b1!.morale).toBeCloseTo(69.4, 6);
    const emitted = facts.flatMap(fact => fact.payload.causes).reduce((sum, item) => sum + item.delta, 0);
    const pending = Object.values(state.morale.tracks.b1!.pending).reduce((sum, value) => sum + value, 0);
    expect(emitted + pending).toBeCloseTo(-0.6, 6);
    for (const fact of facts) expect(fact.payload.causes.reduce((s, c) => s + c.delta, 0)).toBeCloseTo(fact.payload.to - fact.payload.from, 6);
  });
  it('событие большого размера роняет на 10 один раз, даже если журнал пройден повторно', () => {
    const start = withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]),
      [{ at: AT, type: 'event', sideId: null, payload: { eventId: 'dam', kind: 'DAM_BREACH', affectedUnitIds: ['b1'] } }]);
    const once = runMoraleStep(start).state;
    expect(once.units.b1!.morale).toBe(60);
    const again = runMoraleStep({ ...once, morale: { ...once.morale, lastSeenSeq: 0 } }).state;
    expect(again.units.b1!.morale).toBe(60);
  });
  it('шаг ограничен 15 пунктами; вклады урезаны в одной доле', () => {
    const start = withFacts(lose(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]), 'b1', 60, 30),
      [{ at: AT, type: 'event', sideId: null, payload: { eventId: 'dam', kind: 'DAM_BREACH', affectedUnitIds: ['b1'] } }]);
    const { state, facts } = runMoraleStep(start);
    expect(state.units.b1!.morale).toBe(55);
    expect(facts[0]!.payload.causes.reduce((s, c) => s + c.delta, 0)).toBeCloseTo(-15, 6);
  });
  it('отдых после шести часов без боя — плюс 0,5 в час, не выше 75', () => {
    const base = moraleOperation([testUnit({ id: 'b1', sideId: 'red', morale: 50 }), testUnit({ id: 'b2', sideId: 'red', morale: 74.9 })]);
    const rested = { ...base, morale: { ...base.morale, tracks: Object.fromEntries(Object.entries(base.morale.tracks).map(([id, t]) => [id, { ...t, quietMinutes: 360 }])) } };
    const { state } = hours(rested, 1);
    expect(state.units.b1!.morale).toBeCloseTo(50.5, 6);
    expect(state.units.b2!.morale).toBe(75);
  });
});

describe('неизвестное МПС', () => {
  it('остаётся null сутки при потерях, обрыве связи и катастрофе; фактов нет', () => {
    let state = withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red', morale: null, comms: 'LOST' })]),
      [{ at: AT, type: 'event', sideId: null, payload: { eventId: 'dam', kind: 'DAM_BREACH', affectedUnitIds: ['b1'] } }]);
    const facts = [];
    for (let i = 0; i < 288; i += 1) {
      state = lose(state, 'b1', i * 3, i * 6);
      const step = runMoraleStep(state); state = step.state; facts.push(...step.facts);
      expect(state.units.b1!.morale).toBeNull();
    }
    expect(facts.filter(fact => fact.payload.unitId === 'b1')).toEqual([]);
    expect(state.morale.tracks.b1!.pending).toEqual({});
  });
});

describe('воспроизводимость и старые состояния', () => {
  it('повтор операции по журналу даёт то же МПС', () => {
    const initial = moraleOperation([testUnit({ id: 'b1', sideId: 'red', comms: 'LOST' })]);
    const final = advanceOperation(initial, '2030-01-01T12:00:00Z');
    expect(replayOperation(initial, final.journal).units.b1!.morale).toBe(final.units.b1!.morale);
    expect(replayOperation(initial, final.journal).morale).toEqual(final.morale);
  });
  it('состояние без книги МПС продолжает ход', () => {
    const { morale: _book, ...legacy } = moraleOperation([testUnit({ id: 'b1', sideId: 'red', comms: 'LOST' })]);
    const { state } = runMoraleStep(legacy as never, 60);
    expect(state.morale.tracks.b1).toMatchObject({ initial: 70 });
    expect(state.units.b1!.morale).toBeCloseTo(69.4, 6);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-morale-system.test.ts`
Expected: FAIL — системы `morale` нет в `OPERATION_SYSTEMS`.

- [ ] **Step 3: Implement `MORALE_SYSTEM` in `morale-system.ts`** по шагам выше; вставить в `OPERATION_SYSTEMS` после `comms`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-morale-system.test.ts packages/kshvi/tests/command-morale-initial.test.ts`
Expected: PASS; затем `npx vitest run packages/kshvi/tests/command-*.test.ts` — PASS (тест порядка систем части 02, если он перечисляет id, дополняется `morale` после `comms`).

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-morale-system.test.ts
git commit -m "КШВИ: МПС в ходе операции — причины падения и роста в журнале"
```

---

### Task 4: Влияние МПС на темп, исполнение и потери

**Files:**
- Create: `packages/kshvi/src/command/morale/effects.ts`
- Modify: система `movement` (часть 02) — скорость × `tempoFactor`
- Modify: система `combat` (часть 02) — свои потери единицы через `moraleAdjustedLosses`
- Modify: система `decision-execution` (часть 04) — задержка начала, урезание маршрута, запись `moraleApplied`
- Modify: `packages/kshvi/src/command/decisions/` (тип) — поле `AssembledDecision.moraleApplied?: DecisionMoraleEffect | null`
- Test: `packages/kshvi/tests/command-morale-effects.test.ts`

**Interfaces:**
- Consumes: `COMMAND_MORALE`, `MoraleBandId` (задача 1); `MORALE_SYSTEM` (задача 3)
- Produces:
  - `function moraleBand(value: number | null): MoraleBandId | null`
  - `type UnitMoraleEffect = Readonly<{ band: MoraleBandId | null; tempoFactor: number; delayMinutes: number; executionShare: number; lossesFactor: number }>`
  - `function unitMoraleEffect(unit: CommandUnit): UnitMoraleEffect` — `null` → `{ band: null, tempoFactor: 1, delayMinutes: 0, executionShare: 1, lossesFactor: 1 }`; иначе строка `COMMAND_MORALE.bands[band]`
  - `type DecisionMoraleEffect = Readonly<{ worstBand: MoraleBandId | null; tempoFactor: number; delayMinutes: number; executionShare: number; lossesFactor: number; refusalRiskUnitIds: readonly string[]; unknownUnitIds: readonly string[] }>`
  - `function decisionMoraleEffect(state: OperationState, decision: Pick<AssembledDecision, 'unitIds'>): DecisionMoraleEffect` — худшее по известным единицам решения (мин. темп и доля, макс. задержка и потери); неизвестные — в `unknownUnitIds`, на числа не влияют; `refusalRiskUnitIds` — известные с `morale < refusal.threshold`; без известных — нейтрально, `worstBand: null`
  - `function moraleAdjustedLosses(unit: CommandUnit, losses: number): number` — `Math.round(losses × lossesFactor)`
  - `function truncateRoute(route: readonly LonLat[], share: number): readonly LonLat[]` — маршрут до точки на доле `share` его длины

Подключение: `movement` — `speedKmh × unitMoraleEffect(unit).tempoFactor`. `combat` — потери, которые единица несёт, проходят через `moraleAdjustedLosses` до записи в `personnel`. `decision-execution` — переход `DELIVERED → EXECUTING` не раньше `at(decision.delivered) + effect.delayMinutes`; в момент перехода `moraleApplied = decisionMoraleEffect(...)`, маршрутам единиц при `geometry.kind === 'ROUTE'` — `truncateRoute(route, executionShare)`; факт `decision.executed` получает `payload.morale = decision.moraleApplied`.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { advanceOperation, decisionMoraleEffect, moraleBand, truncateRoute } from '../src/command';
import { AT, moraleOperation, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';

it('диапазоны по шкале МПС', () => {
  expect([75, 74.9, 45, 44.9, 20, 19.9, 0, null].map(moraleBand))
    .toEqual(['HIGH', 'STABLE', 'STABLE', 'LOW', 'LOW', 'CRITICAL', 'CRITICAL', null]);
});

it('влияние на решение — по худшему известному исполнителю; неизвестный назван отдельно', () => {
  const state = moraleOperation([
    testUnit({ id: 'a', sideId: 'red', morale: 85 }), testUnit({ id: 'b', sideId: 'red', morale: 30 }), testUnit({ id: 'c', sideId: 'red', morale: null }),
  ]);
  expect(decisionMoraleEffect(state, { unitIds: ['a', 'b', 'c'] })).toEqual({
    worstBand: 'LOW', tempoFactor: 0.7, delayMinutes: 90, executionShare: 0.6, lossesFactor: 1.3, refusalRiskUnitIds: [], unknownUnitIds: ['c'],
  });
});

it('маршрут урезается по доле длины', () => {
  const route = truncateRoute([[30, 50], [30, 50.1], [30, 50.2]], 0.6);
  expect(route.at(-1)![1]).toBeCloseTo(50.12, 4);
});

describe('план против факта из-за МПС', () => {
  const run = (morale: number) => {
    const unit = testUnit({ id: 'b1', sideId: 'red', morale, speedKmh: 10, route: [[30, 50], [30, 51]] });
    return advanceOperation(moraleOperation([unit]), '2030-01-01T08:00:00Z');
  };
  it('при равных прочих часть со сниженным МПС проходит 0,7 пути высокой', () => {
    const passed = (state) => state.units.b1!.position[1] - 50;
    expect(passed(run(30)) / passed(run(85))).toBeCloseTo(0.7, 1);
  });
  it('доведённое решение начинается позже на задержку МПС; влияние записано в решении и в факте исполнения', () => {
    const start = (morale: number) => withFacts({
      ...moraleOperation([testUnit({ id: 'b1', sideId: 'red', morale })]),
      decisions: { d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], status: 'DELIVERED', startAt: AT }) },
    }, [{ at: AT, type: 'decision.delivered', sideId: 'red', payload: { decisionId: 'd1' } }]);
    expect(advanceOperation(start(85), '2030-01-01T06:10:00Z').decisions.d1!.status).toBe('EXECUTING');
    const low = advanceOperation(start(30), '2030-01-01T07:25:00Z');
    expect(low.decisions.d1!.status).toBe('DELIVERED');
    const started = advanceOperation(low, '2030-01-01T07:35:00Z');
    expect(started.decisions.d1!.status).toBe('EXECUTING');
    expect(started.decisions.d1!.moraleApplied).toMatchObject({ worstBand: 'LOW', delayMinutes: 90, executionShare: 0.6, tempoFactor: 0.7 });
  });
});
```

Добавить тест потерь: две операции с одинаковым `seed` и соприкосновением части `b1` с противником, `b1.morale` 85 и 30; через два часа `killed + wounded` у сниженной больше, чем у высокой.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-morale-effects.test.ts`
Expected: FAIL — `moraleBand is not a function`.

- [ ] **Step 3: Implement `effects.ts` and wire `movement`, `combat`, `decision-execution`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-morale-effects.test.ts packages/kshvi/tests/command-morale-system.test.ts`
Expected: PASS; `npx vitest run packages/kshvi/tests/command-*.test.ts` — PASS (фикстуры частей 02 и 04 с `morale: null` не меняют поведения, потому что неизвестное нейтрально).

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-morale-effects.test.ts
git commit -m "КШВИ: МПС замедляет темп, задерживает и урезает исполнение, повышает потери"
```

---

### Task 5: Крайнее состояние — отказ от задачи

**Files:**
- Modify: `packages/kshvi/src/command/morale/morale-system.ts`
- Modify: тип решений части 04 — `AssembledDecision.failure?: DecisionFailure | null`
- Test: `packages/kshvi/tests/command-morale-refusal.test.ts`

**Interfaces:**
- Consumes: `MORALE_SYSTEM` (задача 3), `COMMAND_MORALE.refusal` (задача 1), `projectSide` (часть 02)
- Produces:
  - `type DecisionFailure = Readonly<{ code: 'MORALE_REFUSAL'; unitIds: readonly string[]; text: string }>` (другие части расширяют `code`)
  - `function moraleRefusalText(units: readonly CommandUnit[]): string` — `Отказ от выполнения задачи из-за МПС: «{name}» {round(morale)} %[, «…» … %] (порог 15 %)`

Правило в шаге системы (после пункта 5 задачи 3): `belowRefusalSince` ставится при `morale < threshold` и снимается при `morale ≥ threshold` или `null`. Единица отказывается, если `now − belowRefusalSince ≥ refusal.minMinutes`. Каждое решение в статусе `DELIVERED` или `EXECUTING`, среди `unitIds` которого есть отказавшиеся: `status: 'FAILED'`, `failure: { code: 'MORALE_REFUSAL', unitIds: отказавшиеся, text }`, `activeDecisionId = null` у отказавшихся, `refusals[sideId] += 1`, факт `decision.failed` с `payload: { decisionId, cause: 'MORALE_REFUSAL', unitIds, text }`. Такой факт не даёт причины `DECISION_FAILED` (задача 2).

- [ ] **Step 1: Write the failing tests**

```ts
import { expect, it } from 'vitest';
import { projectSide } from '../src/command';
import { AT, moraleOperation, runMoraleStep, testDecision, testUnit } from './helpers/command-morale-fixture';

const setup = (morale: number | null, belowSince: string | null) => {
  const base = moraleOperation([testUnit({ id: 'b1', sideId: 'red', name: '1-я бригада', morale, activeDecisionId: 'd1' }), testUnit({ id: 'x', sideId: 'blue' })]);
  return { ...base,
    decisions: { d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], status: 'EXECUTING' }) },
    morale: { ...base.morale, tracks: { ...base.morale.tracks, b1: { ...base.morale.tracks.b1!, belowRefusalSince: belowSince } } } };
};

it('ниже порога час — решение сорвано отказом, причина названа, факт в журнале, видно своей стороне', () => {
  const { state, facts } = runMoraleStep(setup(12, '2030-01-01T05:00:00Z'));
  const text = 'Отказ от выполнения задачи из-за МПС: «1-я бригада» 12 % (порог 15 %)';
  expect(state.decisions.d1).toMatchObject({ status: 'FAILED', failure: { code: 'MORALE_REFUSAL', unitIds: ['b1'], text } });
  expect(state.units.b1!.activeDecisionId).toBeNull();
  expect(state.morale.refusals.red).toBe(1);
  expect(facts).toContainEqual(expect.objectContaining({ type: 'decision.failed', sideId: 'red', payload: { decisionId: 'd1', cause: 'MORALE_REFUSAL', unitIds: ['b1'], text } }));
  expect(projectSide(state, 'red').decisions.find(item => item.id === 'd1')!.failure!.text).toBe(text);
  expect(projectSide(state, 'blue').decisions.some(item => item.id === 'd1')).toBe(false);
});
it('ниже порога меньше часа — ещё исполняет', () => {
  expect(runMoraleStep(setup(12, '2030-01-01T05:30:00Z')).state.decisions.d1!.status).toBe('EXECUTING');
});
it('неизвестное МПС отказа не даёт', () => {
  expect(runMoraleStep(setup(null, null)).state.decisions.d1!.status).toBe('EXECUTING');
});
it('отказ не роняет МПС как сорванная задача', () => {
  const first = runMoraleStep(setup(12, '2030-01-01T05:00:00Z')).state;
  expect(runMoraleStep(first).state.units.b1!.morale).toBe(first.units.b1!.morale);
});
```

`runMoraleStep` сдвигает `clock.now` с `AT` на 06:05 — поэтому `05:00` даёт 65 минут, `05:30` — 35.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-morale-refusal.test.ts`
Expected: FAIL — статус остаётся `EXECUTING`.

- [ ] **Step 3: Implement отказ в `morale-system.ts`, `DecisionFailure`, `moraleRefusalText`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-morale-refusal.test.ts packages/kshvi/tests/command-morale-system.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-morale-refusal.test.ts
git commit -m "КШВИ: отказ от задачи в крайнем МПС срывает решение с названной причиной"
```

---

### Task 6: МПС в прогнозе и исполнимости решения

**Files:**
- Create: `packages/kshvi/src/command/morale/forecast.ts`
- Modify: типы решений части 04 — `DecisionForecast.morale?: DecisionMoraleEffect | null`; член `'MORALE_REFUSAL'` в `FeasibilityIssue['code']`
- Modify: сборка прогноза и исполнимости в `applyDecisionCommand` для `assemble` (часть 04) — прогон через `applyMoraleToForecast` и добавление `moraleFeasibilityIssues`; проверка принятия не блокирует решение только из-за `MORALE_REFUSAL`
- Test: `packages/kshvi/tests/command-morale-forecast.test.ts`

**Interfaces:**
- Consumes: `decisionMoraleEffect`, `DecisionMoraleEffect` (задача 4); `applyDecisionCommand`, `DecisionForecast`, `FeasibilityIssue` (часть 04)
- Produces:
  - `function applyMoraleToForecast(forecast: DecisionForecast, effect: DecisionMoraleEffect): DecisionForecast` — `successProbability × executionShare` (при непустом `refusalRiskUnitIds` — `0`); `durationMinutes = round(delayMinutes + durationMinutes / tempoFactor)`; `lossesPersonnel = round(lossesPersonnel × lossesFactor)`; при риске отказа в `affectedIndicatorIds` добавляется `morale-refusals`; `morale: effect`
  - `function moraleFeasibilityIssues(state: OperationState, decision: Pick<AssembledDecision, 'unitIds'>): readonly FeasibilityIssue[]` — по каждой единице риска отказа: `{ code: 'MORALE_REFUSAL', text: '«{name}» откажется от задачи: МПС {round} % ниже порога 15 %' }`

`simulateAhead` (часть 03) получает влияние МПС сам, потому что прогоняет те же системы.

- [ ] **Step 1: Write the failing tests**

```ts
import { expect, it } from 'vitest';
import { applyDecisionCommand, applyMoraleToForecast, moraleFeasibilityIssues } from '../src/command';
import { moraleOperation, testUnit } from './helpers/command-morale-fixture';

const forecast = { successProbability: 0.8, lossesPersonnel: 100, resourceSpent: 0, durationMinutes: 120, affectedIndicatorIds: [], affectedSectionIds: [] };
const low = { worstBand: 'LOW', tempoFactor: 0.7, delayMinutes: 90, executionShare: 0.6, lossesFactor: 1.3, refusalRiskUnitIds: [], unknownUnitIds: [] } as const;

it('сниженное МПС снижает вероятность, растягивает срок, повышает потери', () => {
  expect(applyMoraleToForecast(forecast, low)).toEqual({ ...forecast, successProbability: 0.48, durationMinutes: 261, lossesPersonnel: 130, morale: low });
});
it('риск отказа: вероятность ноль, задет показатель отказов, исполнимость называет часть', () => {
  const risky = { ...low, worstBand: 'CRITICAL', refusalRiskUnitIds: ['b1'] } as const;
  expect(applyMoraleToForecast(forecast, risky)).toMatchObject({ successProbability: 0, affectedIndicatorIds: ['morale-refusals'] });
  const state = moraleOperation([testUnit({ id: 'b1', sideId: 'red', name: '1-я бригада', morale: 12 })]);
  expect(moraleFeasibilityIssues(state, { unitIds: ['b1'] }))
    .toEqual([{ code: 'MORALE_REFUSAL', text: '«1-я бригада» откажется от задачи: МПС 12 % ниже порога 15 %' }]);
});
it('неизвестное МПС прогноз не меняет, но называется', () => {
  const unknown = { worstBand: null, tempoFactor: 1, delayMinutes: 0, executionShare: 1, lossesFactor: 1, refusalRiskUnitIds: [], unknownUnitIds: ['b1'] } as const;
  expect(applyMoraleToForecast(forecast, unknown)).toEqual({ ...forecast, morale: unknown });
});
```

Интеграционный тест в том же файле: состояние с частью `b1` (`morale: 30`) и открытой секцией области `DIRECTIONS` (сборка — как в тестах конструктора части 04, `rg -l "type: 'assemble'" packages/kshvi/tests`); после `assemble` у решения `forecast.morale.worstBand === 'LOW'`; для `b1` с `morale: 12` в `feasibility` есть `MORALE_REFUSAL`, а `accept` командующим переводит решение в `ACCEPTED`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-morale-forecast.test.ts`
Expected: FAIL — `applyMoraleToForecast is not a function`.

- [ ] **Step 3: Implement `forecast.ts`; extend types; wire into the assemble path of part 04.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-morale-forecast.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-morale-forecast.test.ts
git commit -m "КШВИ: прогноз и исполнимость решения учитывают МПС исполнителей"
```

---

### Task 7: Сводка по направлениям и стороне, проекция, показатели

**Files:**
- Create: `packages/kshvi/src/command/morale/summary.ts`
- Create: `packages/kshvi/src/command/indicators/morale-indicators.ts`
- Modify: `packages/kshvi/src/command/indicators/` — `computeIndicators` добавляет `moraleIndicators(state, sideId)`
- Modify: `packages/kshvi/src/command/indicator-catalog.ts` — строки группы «Морально-психологическое состояние» (ниже), если строки с таким `id` ещё нет
- Modify: `packages/kshvi/src/command/operation/projection.ts` — поле `SideProjection.morale: SideMoraleView`
- Test: `packages/kshvi/tests/command-morale-summary.test.ts`

**Interfaces:**
- Consumes: `isMoraleLeaf`, `MORALE_CAUSE_LABELS`, `MORALE_BAND_LABELS` (задача 1); `moraleBand` (задача 4); `computeIndicators`, `IndicatorValue`, `projectSide`, `COMMAND_INDICATORS`
- Produces:
  - `type AggregateMorale = Readonly<{ value: number | null; knownShare: number | null; unknownUnitIds: readonly string[]; lowUnitCount: number; criticalUnitCount: number }>` — по листьям; `value` — среднее известных, взвешенное по `personnel.strength`, до 0,1, нет известных — `null`; `knownShare` — доля численности с известным МПС, при нулевой численности — `null`
  - `type MoraleSummary = Readonly<{ side: AggregateMorale; atCheckpoint: number | null; directions: Readonly<Record<string, AggregateMorale>> }>` — направления из `scenario.directions` стороны; `atCheckpoint` — та же сводка по `track.atCheckpoint`
  - `function moraleSummary(state: OperationState, sideId: string): MoraleSummary`
  - `type UnitMoraleView = Readonly<{ unitId: string; value: number | null; band: MoraleBandId | null; bandLabel: string | null; trend: number | null; causes: readonly Readonly<{ cause: MoraleCauseId; label: string; delta: number }>[]; refusing: boolean }>` — `causes` — до трёх из `sinceCheckpoint` по убыванию `|delta|`; `trend = value − atCheckpoint`, если оба известны
  - `type SideMoraleView = Readonly<{ summary: MoraleSummary; units: readonly UnitMoraleView[] }>`; `function projectSideMorale(state: OperationState, sideId: string): SideMoraleView` — только единицы стороны
  - `function moraleIndicators(state: OperationState, sideId: string): readonly IndicatorValue[]`

Показатели (группа «Морально-психологическое состояние»):

| id | Название | Единица | Значение |
|----|----------|---------|----------|
| `morale-side` | МПС группировки | % | `summary.side.value` |
| `morale-direction-min` | МПС худшего направления | % | минимум известных `directions[*].value`, нет — `null` |
| `morale-trend` | Изменение МПС с прошлой точки | п.п. | `side.value − atCheckpoint`, если оба известны, до 0,1 |
| `morale-low-units` | Соединения и части в сниженном и критическом МПС | ед. | `lowUnitCount + criticalUnitCount` |
| `morale-refusals` | Отказы от задач из-за МПС | ед. | `morale.refusals[sideId] ?? 0` |
| `morale-unknown-share` | Силы с неизвестным МПС | % | `100 × (1 − knownShare)` до 0,1; `knownShare === null` — `null` |

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { COMMAND_INDICATORS, computeIndicators, moraleSummary, projectSide } from '../src/command';
import { moraleOperation, testUnit } from './helpers/command-morale-fixture';

const s = (strength: number) => ({ strength, authorized: strength, killed: 0, wounded: 0 });
const state = () => moraleOperation([
  testUnit({ id: 'b1', sideId: 'red', directionId: 'dir-n', morale: 80, personnel: s(3000) }),
  testUnit({ id: 'b2', sideId: 'red', directionId: 'dir-n', morale: 40, personnel: s(1000) }),
  testUnit({ id: 'b3', sideId: 'red', directionId: 'dir-s', morale: null, personnel: s(2000) }),
  testUnit({ id: 'x1', sideId: 'blue', morale: 10 }),
]);
const value = (st, id: string) => computeIndicators(st, 'red').find(item => item.indicatorId === id)!;

describe('сводка МПС', () => {
  it('сторона и направления — по известному, взвешенно по численности; неизвестное направление — неизвестно', () => {
    const summary = moraleSummary(state(), 'red');
    expect(summary.side).toMatchObject({ value: 70, unknownUnitIds: ['b3'], lowUnitCount: 1, criticalUnitCount: 0 });
    expect(summary.side.knownShare).toBeCloseTo(4000 / 6000, 6);
    expect(summary.directions['dir-n']!.value).toBe(70);
    expect(summary.directions['dir-s']!.value).toBeNull();
  });
  it('показатели группы с единицами; неизвестное не стало нулём', () => {
    const st = state();
    expect(value(st, 'morale-side')).toMatchObject({ value: 70, unit: '%' });
    expect(value(st, 'morale-direction-min').value).toBe(70);
    expect(value(st, 'morale-unknown-share').value).toBe(33.3);
    expect(value(st, 'morale-low-units').value).toBe(1);
    expect(value(st, 'morale-refusals').value).toBe(0);
    expect(value(st, 'morale-trend').value).toBe(0);
  });
  it('все силы стороны с неизвестным МПС — показатели «неизвестно», доля неизвестного 100 %', () => {
    const st = moraleOperation([testUnit({ id: 'b1', sideId: 'red', morale: null })]);
    expect(['morale-side', 'morale-direction-min', 'morale-trend'].map(id => value(st, id).value)).toEqual([null, null, null]);
    expect(value(st, 'morale-unknown-share').value).toBe(100);
  });
  it('каталог: шесть показателей группы с единицами', () => {
    const group = COMMAND_INDICATORS.filter(item => item.group === 'Морально-психологическое состояние').map(item => [item.id, item.unit]);
    expect(group).toEqual(expect.arrayContaining([['morale-side', '%'], ['morale-direction-min', '%'], ['morale-trend', 'п.п.'],
      ['morale-low-units', 'ед.'], ['morale-refusals', 'ед.'], ['morale-unknown-share', '%']]));
  });
});

it('проекция стороны: только своё МПС, причины по-русски', () => {
  const red = projectSide(state(), 'red').morale;
  expect(red.units.map(unit => unit.unitId).sort()).toEqual(['b1', 'b2', 'b3']);
  expect(red.units.find(unit => unit.unitId === 'b2')).toMatchObject({ band: 'LOW', bandLabel: 'Сниженное' });
  expect(red.units.find(unit => unit.unitId === 'b3')).toMatchObject({ value: null, band: null, trend: null });
  expect(JSON.stringify(projectSide(state(), 'blue').morale)).not.toContain('"b1"');
});
```

Тип группы `CommandIndicatorGroup` части 01 держит строку группы; если в части 01 группа записана иначе, тест берёт её дословно из `indicator-catalog.ts`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-morale-summary.test.ts`
Expected: FAIL — `moraleSummary is not a function`.

- [ ] **Step 3: Implement `summary.ts`, `morale-indicators.ts`, catalog rows, `SideProjection.morale`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-morale-summary.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS; тест проекции части 02 «нет чужой истины» — PASS без правок.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-morale-summary.test.ts
git commit -m "КШВИ: сводка МПС по направлениям и стороне, показатели и проекция"
```

---

### Task 8: Описание системы, отчёт нормативов, выжимка модели, полная проверка

**Files:**
- Modify: `docs/system.md` — раздел о проведении КШВИ (найти `rg -n "Проведение" docs/system.md`; абзац после описания современной войны, добавленного частью 05) и абзац «МПС моделируется только для сценарных сил…» в разделе 2
- Modify: `docs/system.pdf`, `docs/system.docx`, `docs/norms-check.md`, `packages/knowledge/data/model-index.json`

Интерфейс этой частью не меняется (экраны показателей и карты — части 09 и 10), поэтому снимки не переснимаются.

- [ ] **Step 1: Update `docs/system.md`**

Абзац о МПС в проведении: ведётся по соединениям и частям, армии и корпуса — сводка подчинённых по численности; исходное — из МПС сил подготовки, преднастройки остаются учебными допущениями; неизвестное остаётся неизвестным и не считается нулём; причины падения (потери, непрерывный бой, давление неба, нарушение связи, окружение, события большого размера, сорванные задачи) и роста (успех, отдых, ротация, своевременная эвакуация раненых); четыре диапазона и их влияние на темп, задержку и долю исполнения, потери; отказ от задачи ниже 15 % дольше часа срывает решение с названной причиной; прогноз решения и исполнимость показывают влияние МПС; шесть показателей группы; каждая перемена записана в журнал с причинами для разбора; все коэффициенты — учебное допущение `MPS-COMMAND-V1`. В абзаце раздела 2 добавить, что то же МПС действует в проведении. Без дат.

- [ ] **Step 2: Отчёт нормативов и выжимка модели**

Run: `npm run sim:norms -- --doc docs/norms-check.md 2>&1 | tail -3 && npm run model:index 2>&1 | tail -3`
Expected: без ошибок; `git diff --stat` показывает `docs/norms-check.md` и `packages/knowledge/data/model-index.json` (если выжимка не изменилась — файл не меняется, это нормально).

- [ ] **Step 3: Собрать PDF и Word**

Run: `npm run docs:system 2>&1 | tail -3`
Expected: строки `PDF:` и `Word:` с путями `docs/system.pdf` и `docs/system.docx`.

- [ ] **Step 4: Полная проверка**

Run: `npm run typecheck 2>&1 | tail -3 && npm test 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: typecheck без ошибок; `Test Files` и `Tests` без `failed`.

- [ ] **Step 5: Commit**

```bash
git add docs/system.md docs/system.pdf docs/system.docx docs/norms-check.md packages/knowledge/data/model-index.json
git commit -m "КШВИ: описание МПС в проведении, отчёт нормативов и выжимка модели"
```
