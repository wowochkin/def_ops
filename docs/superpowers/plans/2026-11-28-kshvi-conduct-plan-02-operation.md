# Часть 02. Модель операции на сервере — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** по запечатанной редакции сценария сервер создаёт живое состояние операции (силы стратегического уровня, связь, осведомлённость сторон), ведёт его детерминированным шагом оперативного времени (движение, бой, подвоз, связь, разведка), хранит состояние и журнал фактов в PostgreSQL, воспроизводит операцию по журналу и отдаёт каждой стороне только её проекцию по HTTP и SSE.

**Architecture:** чистая модель без ввода-вывода в `packages/kshvi/src/command/operation/` (путь из общего плана; названия `operation-model/` и `operation-state.ts` из прозы описания части 02 в общем плане не используются): `createOperation` строит первый кадр из `PreparationDraft`, `advanceOperation` гонит упорядоченный список `OPERATION_SYSTEMS` с шагом 5 оперативных минут, все случайности идут через `createRng` и пишутся фактами `random`, `replayOperation` повторяет операцию по журналу и сверяет каждый факт. Сервис `services/kshvi/src/command/` хранит состояние (`command_operations`, `command_facts`), создаёт операцию при старте сеанса с `commandMode` и отдаёт `SideProjection` только участнику своей стороны.

**Tech Stack:** TypeScript, Vitest, PostgreSQL (миграция `012`), Node HTTP-сервис `services/kshvi` с `@def-ops/service-kit`.

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 5, 9, 13, 16, 18; этапы 1–2, 10в, 11–20 раздела 21).

**Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md` («Общие интерфейсы» — имена, пути и типы дословно; здесь только добавляются поля и функции).

## Входы от части 01 (считается смерженной)

`CommandScenario`, `CommandMode`, `COMMAND_MODE_LABELS`, `StaffAreaId`, `SkyDensity`, `COMMAND_INDICATORS`, `CommandIndicator`, `referenceCommandScenario`, `REFERENCE_MARKER_IDS` из `@def-ops/kshvi/command`; `assertCommandModeAllowed` в `services/kshvi/src/command/command-mode-gate.ts`; `COMMANDER_AUTHORITIES`, `STAFF_OFFICER_AUTHORITIES` в `services/kshvi/src/auth/command-roles.ts`; `ExerciseSession.commandMode`; миграция `011-command-sessions.sql` (id 11 в `KSHVI_EXERCISE_MIGRATIONS`).

Идентификаторы показателей `COMMAND_INDICATORS` часть 01 не зафиксировала; задача 11 сопоставляет их по смыслу и единице.

## Global Constraints

- Сервер — источник истины; клиент получает только `SideProjection`, сырое `OperationState` не уходит ни по одному маршруту (спецификация, раздел 16; общий план).
- Каждая сторона получает только свою проекцию; истина — только `projectTruth` для разбора и тестов (разделы 3.2, 13, 16).
- Ход воспроизводим: случайности записаны фактами `random`, повтор по журналу не создаёт новых случайностей и не вызывает языковую модель (разделы 16, 18).
- Каждое правило модели — учебное допущение с идентификатором `OP-COMMAND-V1` и строка в `packages/sim/data/rules/norms.json`; числа в коде и в строке сверяет тест (раздел 16, AGENTS.md).
- «Неизвестно» не заменяется нулём: `null` в запасах, МПС и показателях остаётся `null` и не превращается в 0 или «бесконечность» (разделы 2, 8.1, 11).
- Уровень модели — стратегический: армия, корпус, дивизия, бригада, полк — единицы; батальоны и ниже отдельными единицами не ведутся, их состояние входит в часть (раздел 5).
- Модуль `packages/kshvi/src/command/**` без `node:*`-импортов (редактор берёт из него типы и проекцию).
- Закрытый контур без внешней сети; агенты и модель не используют языковую модель (раздел 18).
- Язык сообщений, причин отказа и коммитов — русский.
- Проверки во время работы — `npx vitest run <файл>`; перед коммитом каждой задачи — `npm run typecheck 2>&1 | tail -3`; полный `npm test` — один раз в задаче 18 (AGENTS.md).

## Решения плана (учебное допущение `OP-COMMAND-V1`, если не сказано иное)

Источника у этих чисел нет; каждое — допущение, помеченное в коде и в `norms.json` (задача 17). Единый список коэффициентов — `OPERATION_COEFFICIENTS` (задача 2).

- **Шаг:** 5 оперативных минут; шаг укорачивается до `untilAt` и до `endAt`.
- **Движение:** `км за шаг = v_базовая(род) × k_уровень × k_местность × k_погода × k_состояние × часы` — та же форма, что `advanceMovement` в `packages/kshvi/src/simulation/movement.ts`; `k_состояние = 1` (место для МПС, часть 06). Топливо: `fuelKm` списывается 1:1 с пройденным путём; `null` — неизвестно, путь не ограничивает.
- **Бой:** доля потерь части за шаг `f = 0,002 × часы × clamp(Σ мощность противника в радиусе / своя мощность, 0,25…4) × (0,5 + бросок)`; потери личного состава делятся 25 % убитыми и 75 % ранеными, техника из исправной уходит в повреждённую и уничтоженную 2 : 1.
- **Подвоз:** склад (род `LOGISTICS`) пополняет части той же стороны в радиусе 80 км со связью не `LOST`: 20 км хода и 0,25 залпа в час на получателя, не выше ёмкости (= исходный запас).
- **Связь:** расстояние до старшего ≤ 60 км — `CONNECTED`, ≤ 120 км — `DEGRADED`, дальше — `LOST`; задержка доведения — сумма по цепочке старших 3 мин (`CONNECTED`) или 20 мин (`DEGRADED`), `LOST` в цепочке — не доводится.
- **Осведомлённость:** радиус обнаружения по роду (`GROUND` 10 км, `DRONES` 40 км, `AIR` 60 км …), вероятность за шаг `min(1, 2 × часы × k_видимость)`, в соприкосновении — обязательно; достоверность 0,9 вблизи и 0,5 на краю радиуса; ложное донесение с вероятностью 0,05 (отметка смещена на 15 км); не подтверждённая отметка теряет половину достоверности за 6 ч и исчезает ниже 0,1.
- **Первый кадр:** `ScenarioForce` уровней `ARMY`, `CORPS`, `DIVISION`, `BRIGADE`, `REGIMENT` (и `UNIT` как `REGIMENT`) — единицы; `BATTALION` — запись `battalions[]` старшей единицы; роты и ниже учтены в батальоне. Численность силы в подготовке — сумма с подчинёнными, поэтому `personnel.strength` и `authorized` единицы — остаток после вычета заявленной численности подчинённых единиц (сумма по единицам стороны равна численности группировки). Недостающие сведения (позиция, численность, неизвестная сторона, уровень или род) не домысливаются: `createOperation` отказывает русской причиной.
- **Журнал:** факт `tick` на каждый шаг (`payload: { tick, from, to, dtMinutes, weather }`), факт `random` на каждый вызов ГСЧ (`payload: { purpose, counter, value }`), факт `completed` (`payload: { reason: 'TIME_UP' }`).
- **Повтор:** `replayOperation` повторно выполняет шаги, берёт значения ГСЧ и погоду из записанных фактов и сверяет каждый вновь порождённый факт с записанным; команды между шагами (часть 04) повторяются зарегистрированными `FactApplier`.

## Review Focus

- Проекция стороны не содержит истины другой стороны: чужих единиц, `isFalse`, фактов `agent.intent`, замысла, событий большого размера, задач и плановых показателей противника — тесты в задачах 4 и 12, ответы HTTP и SSE — в задаче 16.
- `replayOperation(initial, journal)` равен живому состоянию, в том числе после JSON-обхода состояния и журнала; искажённый журнал отклоняется — тесты в задачах 5 и 13.
- Неизвестное остаётся неизвестным: `fuelKm`, `ammoSalvos` и `morale` равные `null` не становятся числами при ходе, показатели без данных — `null` — тесты в задачах 6, 8, 11.
- Силы без позиции, численности, известной стороны, уровня или рода не молчаливо отбрасываются и не ломают запуск: сеанс не создаётся, причина названа по-русски — тесты в задачах 3 и 15.
- Окончание операции: ход останавливается ровно на `endAt`, статус `COMPLETED`, повторный ход ничего не меняет; шаг короче 5 минут записан в журнал — тест в задаче 5.
- Длинный бой не портит числа: за трое суток нет `NaN`, потери не отрицательны, `strength + killed + wounded = authorized`, журнал ограничен по размеру — тест в задаче 13.
- Повторный старт операции для того же сеанса не создаёт вторую операцию; устаревшая запись состояния отклоняется — тесты в задачах 14 и 15.

---

## Структура файлов

`packages/kshvi/src/command/operation/` (все — новые): `types.ts` (типы общего плана и добавленные), `rng.ts`, `geo.ts`, `coefficients.ts`, `first-frame.ts` (силы подготовки → единицы), `hidden.ts` (разделение скрытого, начальные сведения), `create.ts`, `advance.ts` (`advanceOperation`, `replayOperation`), `systems/{clock,movement,combat,supply,comms,knowledge}.ts`, `systems/index.ts` (`OPERATION_SYSTEMS`), `projection.ts`, `index.ts`.
`packages/kshvi/src/command/indicators/` — `base-indicators.ts`, `compute.ts`, `index.ts`.
`packages/kshvi/src/command/decisions/types.ts` — типы решений дословно из общего плана (нужны `OperationState`; ACTION_TYPES и команды добавляет часть 04, не переименовывая).
`services/kshvi/src/command/` — `operation-store.ts`, `operation-weather.ts`, `command-session-service.ts`, `command-routes.ts`; миграция `services/kshvi/src/store/migrations/012-command-operations.sql`.
Тесты — `packages/kshvi/tests/command-*.test.ts`, `services/kshvi/tests/command-*.test.ts`, помощники `packages/kshvi/tests/helpers/command-operation-fixture.ts`.

---

### Task 1: Типы операции и детерминированный ГСЧ

**Files:**
- Create: `packages/kshvi/src/command/operation/types.ts`
- Create: `packages/kshvi/src/command/decisions/types.ts`
- Create: `packages/kshvi/src/command/operation/rng.ts`
- Create: `packages/kshvi/src/command/operation/index.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт `./operation`, `./decisions/types`)
- Test: `packages/kshvi/tests/command-operation-rng.test.ts`

**Interfaces:**
- Consumes: `CommandScenario`, `CommandMode`, `StaffAreaId`, `SkyDensity` (часть 01).
- Produces:
  - `types.ts` — `Echelon`, `LonLat`, `CommsState`, `CommandUnit`, `Contact`, `Report`, `OperationFact`, `OperationClock`, `OperationState` — дословно из общего плана. Типы `TerrainOverlay`, `SkyState`, `OperationEvent` объявлены минимальными: `TerrainOverlay = Readonly<{ zones: readonly TerrainZone[] }>`, `TerrainZone = Readonly<{ id: string; polygon: readonly LonLat[]; speedFactor: number; impassable?: boolean }>`, `SkyState = Readonly<{ areas: readonly SkyArea[] }>`, `SkyArea = Readonly<{ id: string; sideId: string | null; polygon: readonly LonLat[]; density: SkyDensity }>`, `OperationEvent = Readonly<{ id: string; kind: string; at: string; sideIds: readonly string[]; payload: Readonly<Record<string, unknown>> }>`.
  - Добавленные поля `OperationState`: `weather: OperationWeather | null`; `environment: Readonly<{ snapshotId: string | null; center: LonLat }>`; `supplyCaps: Readonly<Record<string, Readonly<{ fuelKm: number | null; ammoSalvos: number | null }>>>`; `commsJam: Readonly<Record<string, CommsState>>` (часть 05 пишет, система связи читает).
  - `OperationWeather = Readonly<{ at: string; temperatureC: number | null; windMps: number | null; precipitationMmH: number | null; visibilityKm: number | null; soilMoisture: number | null }>`.
  - `StepContext` — как в общем плане плюс `weather: OperationWeather | null`; `OperationSystem`, `Rng`, `WeatherSampler = (at: string) => OperationWeather | null`, `FactApplier = (state: OperationState, fact: OperationFact) => OperationState`.
  - `decisions/types.ts` — `DecisionGeometry`, `DecisionForecast`, `FeasibilityIssue`, `EscalationReason`, `AssembledDecision`, `DecisionSection`, `AreaBounds` дословно.
  - `rng.ts`: `createRng(seed: string, counter: number, onDraw?: (draw: Readonly<{ purpose: string; counter: number; value: number }>) => void): Rng`; `replayRng(seed: string, counter: number, draws: readonly Readonly<{ purpose: string; counter: number; value: number }>[]): Rng`.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-operation-rng.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { createRng, replayRng } from '../src/command';

describe('ГСЧ операции', () => {
  it('те же seed, счётчик и назначение дают то же число', () => {
    expect(createRng('seed', 0).next('x')).toBe(createRng('seed', 0).next('x'));
  });
  it('значения в [0, 1), счётчик растёт на каждый вызов', () => {
    const rng = createRng('s', 5);
    for (let i = 0; i < 200; i += 1) { const v = rng.next('p'); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
    expect(rng.state()).toEqual({ seed: 's', counter: 205 });
  });
  it('возобновление со счётчиком продолжает последовательность', () => {
    const full = createRng('s', 0);
    const [, , third] = [full.next('p'), full.next('p'), full.next('p')];
    expect(createRng('s', 2).next('p')).toBe(third);
  });
  it('разные назначения и seed дают разные числа', () => {
    expect(createRng('s', 0).next('a')).not.toBe(createRng('s', 0).next('b'));
    expect(createRng('s1', 0).next('a')).not.toBe(createRng('s2', 0).next('a'));
  });
  it('onDraw получает назначение, номер и значение', () => {
    const seen: unknown[] = [];
    const value = createRng('s', 7, draw => seen.push(draw)).next('combat:a');
    expect(seen).toEqual([{ purpose: 'combat:a', counter: 7, value }]);
  });
  it('replayRng отдаёт записанное, проверяет назначение и исчерпание', () => {
    const rng = replayRng('s', 3, [{ purpose: 'a', counter: 3, value: 0.25 }, { purpose: 'b', counter: 4, value: 0.75 }]);
    expect(rng.next('a')).toBe(0.25);
    expect(() => rng.next('другое')).toThrow('Журнал расходится с расчётом');
    expect(rng.state()).toEqual({ seed: 's', counter: 5 });
    expect(() => rng.next('c')).toThrow('Журнал расходится с расчётом');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-operation-rng.test.ts`
Expected: FAIL — `createRng is not a function`.

- [ ] **Step 3: Implement `types.ts` и `decisions/types.ts`** — типы дословно из общего плана; в `OperationState` добавить четыре поля выше; в `StepContext` — `weather`. Реэкспорт из `operation/index.ts` и `command/index.ts`.

- [ ] **Step 4: Implement `createRng` и `replayRng` в `rng.ts`**

Без `node:crypto` (модуль идёт в браузерную сборку). Значение: FNV-1a 64 бит по строке `${seed}|${counter}|${purpose}` (BigInt), затем финализатор splitmix64; `value = Number(x >> 11n) / 2 ** 53`. `next` увеличивает `counter` и зовёт `onDraw` ровно один раз. `replayRng.next` бросает `Error('Журнал расходится с расчётом: ожидался вызов «…»')`, если назначение не совпало или записанные значения кончились; его `state()` считает счётчик так же, как живой.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-operation-rng.test.ts && npm run typecheck 2>&1 | tail -3`
Expected: PASS; typecheck без ошибок.

- [ ] **Step 6: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-operation-rng.test.ts
git commit -m "КШВИ: типы операции проведения и детерминированный ГСЧ"
```

---

### Task 2: География и коэффициенты модели

**Files:**
- Create: `packages/kshvi/src/command/operation/geo.ts`
- Create: `packages/kshvi/src/command/operation/coefficients.ts`
- Modify: `packages/kshvi/src/command/operation/index.ts`
- Test: `packages/kshvi/tests/command-operation-geo.test.ts`

**Interfaces:**
- Produces:
  - `distanceKm(a: LonLat, b: LonLat): number` — гаверсинус, радиус Земли 6371 км.
  - `advanceAlongRoute(position: LonLat, route: readonly LonLat[], km: number): Readonly<{ position: LonLat; route: readonly LonLat[] | null; movedKm: number }>` — идёт по узлам, пройденные узлы отбрасывает; конец маршрута — `route: null`; пустой маршрут или `km <= 0` — без движения.
  - `pointInPolygon(point: LonLat, polygon: readonly LonLat[]): boolean`; `offsetKm(point: LonLat, bearingRad: number, km: number): LonLat`.
  - `OPERATION_COEFFICIENTS` — ниже, `as const`, без `Infinity` (значение попадает в JSON строки норматива).

```ts
export const OPERATION_COEFFICIENTS = {
  assumptionId: 'OP-COMMAND-V1',
  step: { stepMinutes: 5 },
  firstFrame: {
    levelAliases: { ARMY: 'ARMY', CORPS: 'CORPS', DIVISION: 'DIVISION', BRIGADE: 'BRIGADE', REGIMENT: 'REGIMENT', UNIT: 'REGIMENT' },
    foldedLevels: ['BATTALION', 'COMPANY', 'PLATOON', 'SQUAD'],
    serviceAliases: { COMBINED_ARMS: 'GROUND', ARMOR: 'GROUND', RECONNAISSANCE: 'GROUND', ARTILLERY: 'ARTILLERY', AIR_DEFENSE: 'AIR_DEFENSE',
      ENGINEERS: 'ENGINEERS', SIGNAL: 'SIGNALS', LOGISTICS: 'LOGISTICS', MEDICAL: 'LOGISTICS',
      GROUND: 'GROUND', AIR: 'AIR', MISSILE: 'MISSILE', DRONES: 'DRONES', EW: 'EW', SPECIAL: 'SPECIAL', NAVY: 'NAVY', SIGNALS: 'SIGNALS', PROTECTION: 'PROTECTION' },
    equipmentDamagedStates: ['DEGRADED', 'UNDER_REPAIR', 'DAMAGED'],
    stockResourceIds: { fuel: 'fuel', ammo: 'ammo' },
  },
  movement: {
    baseSpeedKmh: { GROUND: 20, ARTILLERY: 18, AIR_DEFENSE: 20, MISSILE: 15, DRONES: 20, EW: 20, SPECIAL: 10, AIR: 400, NAVY: 30, LOGISTICS: 22, ENGINEERS: 15, SIGNALS: 20, PROTECTION: 18 },
    echelonFactor: { ARMY: 0.6, CORPS: 0.7, DIVISION: 0.85, BRIGADE: 1, REGIMENT: 1 },
    precipitation: { moderateMmH: 0.5, moderateFactor: 0.85, heavyMmH: 4, heavyFactor: 0.65 },
    visibility: { lowKm: 1, lowFactor: 0.8, veryLowKm: 0.2, veryLowFactor: 0.6 },
    fuelKmPerKm: 1,
  },
  combat: {
    engagementRangeKm: { GROUND: 5, ARTILLERY: 25, AIR_DEFENSE: 10, SPECIAL: 5, DRONES: 10, ENGINEERS: 3, LOGISTICS: 3, SIGNALS: 3, EW: 3, PROTECTION: 3, MISSILE: 0, AIR: 0, NAVY: 0 },
    serviceWeight: { GROUND: 1, ARTILLERY: 1.5, AIR_DEFENSE: 0.6, SPECIAL: 1.2, DRONES: 0.5, ENGINEERS: 0.3, LOGISTICS: 0.1, SIGNALS: 0.1, EW: 0.2, PROTECTION: 0.1, MISSILE: 0, AIR: 0, NAVY: 0 },
    lossPerHourAtParity: 0.002, ratioMin: 0.25, ratioMax: 4, luckMin: 0.5, luckSpan: 1,
    killedShare: 0.25, equipmentDamagedShare: 0.6667, readinessFloor: 0.5, noAmmoPowerFactor: 0.3, ammoSalvosPerHourInContact: 0.5,
  },
  supply: { radiusKm: 80, fuelKmPerHour: 20, ammoSalvosPerHour: 0.25 },
  comms: { rangeKm: 60, lostRangeKm: 120, hopDelayMinutes: { CONNECTED: 3, DEGRADED: 20 } },
  knowledge: {
    detectRangeKm: { GROUND: 10, ARTILLERY: 6, AIR_DEFENSE: 15, SPECIAL: 25, DRONES: 40, AIR: 60, EW: 30, ENGINEERS: 4, LOGISTICS: 2, SIGNALS: 3, MISSILE: 3, NAVY: 20, PROTECTION: 2 },
    detectRatePerHour: 2, visibilityLowKm: 1, visibilityLowFactor: 0.5,
    confidenceClose: 0.9, confidenceEdge: 0.5, positionErrorCloseKm: 0.3, positionErrorEdgeKm: 3,
    falseReportProbability: 0.05, falseOffsetKm: 15, confidenceHalfLifeHours: 6, dropBelow: 0.1,
  },
} as const;
```

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-operation-geo.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { OPERATION_COEFFICIENTS, advanceAlongRoute, distanceKm, offsetKm, pointInPolygon } from '../src/command';

describe('география операции', () => {
  it('градус широты — около 111,19 км', () => { expect(distanceKm([30, 50], [30, 51])).toBeCloseTo(111.19, 1); });
  it('идёт по маршруту и отбрасывает пройденные узлы', () => {
    const r = advanceAlongRoute([30, 50], [[30, 50.1], [30.1, 50.1]], 5);
    expect(r.movedKm).toBeCloseTo(5, 6);
    expect(distanceKm([30, 50], r.position)).toBeCloseTo(5, 3);
    expect(r.route).toHaveLength(2);
    const past = advanceAlongRoute([30, 50], [[30, 50.1], [30.1, 50.1]], 13);
    expect(past.route).toEqual([[30.1, 50.1]]);
  });
  it('дошёл до конца: позиция последняя, маршрут null, путь равен длине маршрута', () => {
    const r = advanceAlongRoute([30, 50], [[30, 50.1]], 500);
    expect(r.position).toEqual([30, 50.1]);
    expect(r.route).toBeNull();
    expect(r.movedKm).toBeCloseTo(distanceKm([30, 50], [30, 50.1]), 6);
  });
  it('пустой маршрут, нулевой путь и маршрут в ту же точку не дают NaN', () => {
    expect(advanceAlongRoute([30, 50], [], 5)).toEqual({ position: [30, 50], route: null, movedKm: 0 });
    expect(advanceAlongRoute([30, 50], [[30, 51]], 0).movedKm).toBe(0);
    const same = advanceAlongRoute([30, 50], [[30, 50]], 5);
    expect(same.route).toBeNull();
    expect(Number.isFinite(same.position[0])).toBe(true);
  });
  it('точка в многоугольнике и смещение на заданное расстояние', () => {
    const square: [number, number][] = [[0, 0], [0, 1], [1, 1], [1, 0]];
    expect(pointInPolygon([0.5, 0.5], square)).toBe(true);
    expect(pointInPolygon([1.5, 0.5], square)).toBe(false);
    expect(distanceKm([30, 50], offsetKm([30, 50], 1, 15))).toBeCloseTo(15, 1);
  });
  it('коэффициенты сериализуются в JSON без потерь', () => {
    expect(JSON.parse(JSON.stringify(OPERATION_COEFFICIENTS))).toEqual(OPERATION_COEFFICIENTS);
    expect(OPERATION_COEFFICIENTS.assumptionId).toBe('OP-COMMAND-V1');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-operation-geo.test.ts`
Expected: FAIL — `distanceKm is not a function`.

- [ ] **Step 3: Implement `geo.ts` and `coefficients.ts`** по сигнатурам и таблице выше. `advanceAlongRoute`: узел, совпавший с позицией, пропускается без деления на ноль; промежуточная точка — линейная интерполяция по долготе и широте.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-operation-geo.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/operation packages/kshvi/tests/command-operation-geo.test.ts
git commit -m "КШВИ: география операции и коэффициенты модели OP-COMMAND-V1"
```

---

### Task 3: Первый кадр: силы подготовки становятся единицами

**Files:**
- Create: `packages/kshvi/src/command/operation/first-frame.ts`
- Create: `packages/kshvi/tests/helpers/command-operation-fixture.ts`
- Modify: `packages/kshvi/src/command/operation/index.ts`
- Test: `packages/kshvi/tests/command-first-frame.test.ts`

**Interfaces:**
- Consumes: `PreparationDraft`, `ScenarioForce` (`@def-ops/kshvi/preparation-draft`), `OPERATION_COEFFICIENTS.firstFrame`, `CommandUnit`.
- Produces:
  - `buildFirstFrame(draft: PreparationDraft): Readonly<{ units: Readonly<Record<string, CommandUnit>>; supplyCaps: OperationState['supplyCaps']; issues: readonly string[] }>`
  - `firstFrameIssues(draft: Pick<PreparationDraft, 'forces' | 'equipment' | 'command' | 'sides'>): readonly string[]` — только причины, без построения.
  - `subtreeStrength(units: Readonly<Record<string, CommandUnit>>, unitId: string): number` — собственный состав единицы плюс всех подчинённых.

Правила построения (решения плана):
1. Уровень по `levelAliases`; из `foldedLevels` — свёрнутые; иной — причина. Единица-родитель — ближайшая старшая сила уровня единицы по цепочке `identity.parentId`; батальон и ниже сворачиваются в ближайшую старшую единицу.
2. `id = force.id`, `name = identity.type`, `service` по `serviceAliases` (иной — причина), `sideId` — только из `command.sides` (иной — причина).
3. Позиция: `position.geometry` в состоянии `KNOWN` — `Point` как есть, `LineString` — первая точка, `Polygon` — среднее внешнего кольца; иначе причина. Маршрут: `position.route` `KNOWN` и `LineString` из ≥ 2 точек — остаток после текущей позиции; скорость — `position.movement.value.speedKmh`, если число, иначе `null`.
4. Численность силы — `composition.personnel[0].quantity` (число; иначе причина «не задана численность»). Единица: `strength = authorized = заявленная − Σ заявленных подчинённых единиц`; отрицательный остаток — причина «Численность подчинённых сил превышает численность силы «…»» (остаток 0). `killed = wounded = 0`. Батальоны: `strengthShare = заявленная численность батальона / strength` в пределах 0…1 (0, если `strength = 0`).
5. Техника — владения `equipment[].forceId === единица` (и свёрнутые сюда): `ready = SERVICEABLE`, `damaged = Σ equipmentDamagedStates`, `destroyed = DESTROYED`, `UNKNOWN` не считается; ключ — `equipmentType.id`; одинаковые типы суммируются.
6. Запасы: записи `supply.stocks` вида `{ resourceId: 'fuel', quantity, unit: 'km' }` и `{ resourceId: 'ammo', quantity, unit: 'salvo' }`; нет записи — `null`. `supplyCaps` = исходные запасы. Ни один редактор подготовки пока не пишет такие записи — их задают эталон части 13 и тесты.
7. Направление: `position.task.value.markerId` совпал с `objectives[].lineMarkerId` своей стороны — `directionId` задачи; иначе направление старшей единицы; иначе `null`. `morale = null`, `comms = 'CONNECTED'`, `activeDecisionId = null`.
8. Причины — русские точные: `У силы «{type}» нет известной позиции на исходной карте`; `У силы «{type}» не задана численность`; `Сила «{type}» принадлежит стороне «{sideId}», которой нет в сценарии проведения`; `У силы «{type}» неизвестный уровень «{level}»`; `У силы «{type}» неизвестный род войск «{service}»`; `Численность подчинённых сил превышает численность силы «{type}»`.

Раскладка помощника `command-operation-fixture.ts` (общая для задач 3–13):

| id | сторона | уровень | род | старший | заявлено | [lon, lat] | примечание |
|---|---|---|---|---|---|---|---|
| `r-army` | red | ARMY | COMBINED_ARMS | — | 60000 | [29.70, 50.00] | запасов нет |
| `r-div-1` | red | DIVISION | COMBINED_ARMS | `r-army` | 12000 | [30.00, 50.00] | задача — маркер `m-line-red`; топливо 300 км, боезапас 10 |
| `r-brig-1` | red | BRIGADE | COMBINED_ARMS | `r-div-1` | 4000 | [30.02, 50.00] | топливо 300, боезапас 10; `tank`: SERVICEABLE 40, DAMAGED 4 |
| `r-bat-1`, `r-bat-2` | red | BATTALION | COMBINED_ARMS | `r-brig-1` | 1500 | как у бригады | у `r-bat-1` `tank` SERVICEABLE 10 |
| `r-log` | red | BRIGADE | LOGISTICS | `r-army` | 2000 | [29.90, 50.00] | топливо 500, боезапас 20 |

Синие — зеркально: `b-army` [30.60, 50.00], `b-div-1` [30.30, 50.00] (маркер `m-line-blue`), `b-brig-1` [30.28, 50.00], `b-bat-1`, `b-bat-2`, `b-log` [30.40, 50.00]. Командный раздел — `referenceCommandScenario(AT)` с подменой: `directions = [{ id: 'dir-n', name: 'Северное', sideId: 'red' }, { id: 'dir-s', name: 'Южное', sideId: 'blue' }]`, `objectives` — по одной задаче на сторону (`lineMarkerId` `m-line-red` / `m-line-blue`, названия `Рубеж красных` и `СЕКРЕТ-СИНИХ: рубеж`), у первого события большого размера `title = 'СЕКРЕТ: плотина'`, у `b-brig-1` `identity.type = 'СЕКРЕТ-СИНИХ-БРИГАДА'`. Расстояния по умолчанию: `r-brig-1`–`b-brig-1` ≈ 18,6 км, `r-div-1`–`b-div-1` ≈ 21,4 км, `r-log`–`r-brig-1` ≈ 8,6 км — вне боя и обнаружения; тесты сближают части через `withUnit`.

Экспорт помощника: `AT = '2030-01-01T06:00:00Z'`; `fixtureForce(input)`, `fixtureHolding(forceId, typeId, counts)` (приводится `as unknown as EquipmentHolding`, читаются только `forceId`, `equipmentType.id`, `stateCounts`), `fixtureMarker(input)` (`{ id; forceId; sideId; position; visibleTo?: readonly string[]; state?; confidence? }` → `MapMarker`-подобный литерал с `links.forceId`, `visibility.sideIds`), `fixtureDraft(options?: { forces?; markers?; mutate?(draft): PreparationDraft })`, `fixtureOperation(options?)` (появляется в задаче 4), `withUnit(state, id, patch)`, `runSystem(state, systemId, dtMinutes = 60, rng?)` и `stubRng(values?, fallback = 0.5)` (появляются в задаче 6).

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-first-frame.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { buildFirstFrame, firstFrameIssues, subtreeStrength } from '../src/command';
import { fixtureDraft, fixtureForce } from './helpers/command-operation-fixture';

describe('первый кадр из подготовки', () => {
  it('силы ARMY..REGIMENT становятся единицами, батальоны уходят в battalions', () => {
    const { units, issues } = buildFirstFrame(fixtureDraft());
    expect(issues).toEqual([]);
    expect(Object.keys(units).sort()).toEqual(['b-army', 'b-brig-1', 'b-div-1', 'b-log', 'r-army', 'r-brig-1', 'r-div-1', 'r-log']);
    expect(units['r-brig-1']).toMatchObject({ echelon: 'BRIGADE', parentId: 'r-div-1', service: 'GROUND', sideId: 'red', morale: null, comms: 'CONNECTED' });
    expect(units['r-brig-1']!.battalions).toEqual([{ id: 'r-bat-1', strengthShare: 0.375 }, { id: 'r-bat-2', strengthShare: 0.375 }]);
    expect(units['r-log']!.service).toBe('LOGISTICS');
  });
  it('численность единицы — остаток после подчинённых; сумма равна численности группировки', () => {
    const { units } = buildFirstFrame(fixtureDraft());
    expect(units['r-army']!.personnel).toMatchObject({ strength: 46000, authorized: 46000, killed: 0, wounded: 0 });
    expect(units['r-div-1']!.personnel.strength).toBe(8000);
    expect(units['r-brig-1']!.personnel.strength).toBe(4000);
    const red = Object.values(units).filter(unit => unit.sideId === 'red');
    expect(red.reduce((sum, unit) => sum + unit.personnel.strength, 0)).toBe(60000);
    expect(subtreeStrength(units, 'r-army')).toBe(60000);
  });
  it('техника свёрнутых батальонов складывается в единицу, неизвестное не считается', () => {
    const { units } = buildFirstFrame(fixtureDraft());
    expect(units['r-brig-1']!.equipment.tank).toEqual({ ready: 50, damaged: 4, destroyed: 0 });
  });
  it('запасы читаются из записей, отсутствие записи — null, ёмкость равна исходному запасу', () => {
    const { units, supplyCaps } = buildFirstFrame(fixtureDraft());
    expect(units['r-brig-1']!.stocks).toEqual({ fuelKm: 300, ammoSalvos: 10 });
    expect(units['r-army']!.stocks).toEqual({ fuelKm: null, ammoSalvos: null });
    expect(supplyCaps['r-log']).toEqual({ fuelKm: 500, ammoSalvos: 20 });
    expect(supplyCaps['r-army']).toEqual({ fuelKm: null, ammoSalvos: null });
  });
  it('направление берётся по рубежу задачи и наследуется подчинёнными', () => {
    const { units } = buildFirstFrame(fixtureDraft());
    expect(units['r-div-1']!.directionId).toBe('dir-n');
    expect(units['r-brig-1']!.directionId).toBe('dir-n');
    expect(units['r-army']!.directionId).toBeNull();
    expect(units['b-brig-1']!.directionId).toBe('dir-s');
  });
  it('маршрут и скорость читаются из позиции силы', () => {
    const draft = fixtureDraft({ forces: [fixtureForce({ id: 'r-1', sideId: 'red', level: 'BRIGADE', quantity: 1000, position: [30, 50], route: [[30, 50], [30, 50.5]], speedKmh: 12 })] });
    expect(buildFirstFrame(draft).units['r-1']).toMatchObject({ route: [[30, 50.5]], speedKmh: 12 });
  });
  it.each([
    ['нет позиции', { position: null }, 'У силы «Сила» нет известной позиции на исходной карте'],
    ['нет численности', { quantity: null }, 'У силы «Сила» не задана численность'],
    ['чужая сторона', { sideId: 'green' }, 'Сила «Сила» принадлежит стороне «green», которой нет в сценарии проведения'],
    ['неизвестный уровень', { level: 'FORMATION' }, 'У силы «Сила» неизвестный уровень «FORMATION»'],
    ['неизвестный род', { service: 'ТАНК' }, 'У силы «Сила» неизвестный род войск «ТАНК»'],
  ])('%s — причина названа, построение не падает', (_name, patch, text) => {
    const force = fixtureForce({ id: 'f', sideId: 'red', level: 'BRIGADE', quantity: 1000, position: [30, 50], name: 'Сила', ...patch } as never);
    expect(firstFrameIssues(fixtureDraft({ forces: [force] }))).toEqual([text]);
  });
  it('подчинённые крупнее старшей силы — причина, остаток 0', () => {
    const forces = [
      fixtureForce({ id: 'p', sideId: 'red', level: 'DIVISION', quantity: 1000, position: [30, 50], name: 'Дивизия' }),
      fixtureForce({ id: 'c', sideId: 'red', level: 'BRIGADE', parentId: 'p', quantity: 3000, position: [30, 50] }),
    ];
    const frame = buildFirstFrame(fixtureDraft({ forces }));
    expect(frame.issues).toEqual(['Численность подчинённых сил превышает численность силы «Дивизия»']);
    expect(frame.units.p!.personnel.strength).toBe(0);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-first-frame.test.ts`
Expected: FAIL — `buildFirstFrame is not a function`.

- [ ] **Step 3: Implement `buildFirstFrame`, `firstFrameIssues`, `subtreeStrength` в `first-frame.ts` и помощник `command-operation-fixture.ts`** по правилам и раскладке выше. Имя силы по умолчанию в `fixtureForce` — `name ?? id`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-first-frame.test.ts && npm run typecheck 2>&1 | tail -3`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/operation packages/kshvi/tests/command-first-frame.test.ts packages/kshvi/tests/helpers/command-operation-fixture.ts
git commit -m "КШВИ: первый кадр операции — силы подготовки становятся единицами группировки"
```

---

### Task 4: Создание операции, начальные сведения, разделение скрытого

**Files:**
- Create: `packages/kshvi/src/command/operation/hidden.ts`
- Create: `packages/kshvi/src/command/operation/create.ts`
- Modify: `packages/kshvi/src/command/operation/index.ts`, `packages/kshvi/tests/helpers/command-operation-fixture.ts` (`fixtureOperation`)
- Test: `packages/kshvi/tests/command-operation-create.test.ts`

**Interfaces:**
- Consumes: `buildFirstFrame` (задача 3), `OPERATION_COEFFICIENTS`.
- Produces:
  - `class FirstFrameError extends Error { readonly issues: readonly string[] }` — сообщение — первая причина.
  - `createOperation(input: Readonly<{ sessionId: string; mode: CommandMode; draft: PreparationDraft; seed: string; environment?: Readonly<{ weather?: OperationWeather | null; terrainZones?: readonly TerrainZone[] }> }>): OperationState`.
  - `initialContacts(draft: PreparationDraft, units: Readonly<Record<string, CommandUnit>>, observerSideId: string): readonly Contact[]`.
  - `ownScenarioView(scenario: CommandScenario, sideId: string): Readonly<{ directions: CommandScenario['directions']; objectives: CommandScenario['objectives']; plannedIndicators: CommandScenario['plannedIndicators'] }>` — единственное, что сторона видит из сценария.
  - `HIDDEN_FROM_OTHER_SIDE: readonly string[]` — перечень скрытого (документ и тест): `units`, `scenario.majorEvents`, `scenario.sides.agentBoldness`, `scenario.skyAreas`, `scenario.modernAssets`, `scenario.objectives`, `scenario.plannedIndicators`, `contacts.isFalse`, `reports.isFalse`, `journal.agent.intent`.

Правила: нет `draft.command` — `FirstFrameError` `В подготовке нет раздела «Проведение»`; режим не в `command.modes` — `Сценарий не поддерживает режим «{COMMAND_MODE_LABELS[mode]}»`; причины первого кадра — все в `issues`. Часы: `startAt/endAt` из `command.time` в ISO (`new Date(x).toISOString()`), `tempo` из сценария, `tick: 0`, `nextCheckpointAt = startAt + checkpointEveryOperationalMinutes`, `checkpointIndex: 0`. `status: 'RUNNING'`, `rng: { seed, counter: 0 }`, `journal: []`, `events: []`, `decisions: {}`; `knowledge`, `reports`, `sections`, `areaBounds` — по ключу на каждую сторону сценария; `terrain = { zones: environment.terrainZones ?? [] }`, `sky = { areas: [] }`, `weather = environment.weather ?? null`, `commsJam = {}`, `environment = { snapshotId: draft.environmentSnapshotId, center }` (центр — середина `draft.initialMap.bounds`, иначе среднее позиций единиц).

Начальные сведения стороны: маркер `kind === 'FORCE'` чужой стороны, с `links.forceId` (единица или свёрнутая сила → её единица-владелец), `geometry` — `Point`, `state` `OBSERVED` или `ASSUMED`, и `visibility.sideIds` содержит наблюдателя. Контакт: `id = '{observer}:{unitId}'`, `position` — по маркеру (наблюдаемая, не истинная), `observedAt = marker.validFrom`, `confidence = marker.confidence ?? (OBSERVED ? 0.8 : 0.4)`, `source: 'RECON'`, `isFalse: false`.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-operation-create.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { FirstFrameError, HIDDEN_FROM_OTHER_SIDE, createOperation, initialContacts, ownScenarioView, buildFirstFrame } from '../src/command';
import { AT, fixtureDraft, fixtureForce, fixtureMarker } from './helpers/command-operation-fixture';

const input = (draft = fixtureDraft()) => ({ sessionId: 's1', mode: 'TEAM_VS_COMPUTER' as const, draft, seed: 'seed-1' });

describe('создание операции', () => {
  it('часы, ГСЧ, пустой журнал и ключи сторон', () => {
    const state = createOperation(input());
    expect(state).toMatchObject({ schemaVersion: 1, sessionId: 's1', mode: 'TEAM_VS_COMPUTER', status: 'RUNNING', journal: [], events: [], decisions: {}, rng: { seed: 'seed-1', counter: 0 } });
    expect(state.clock).toMatchObject({ startAt: new Date(AT).toISOString(), now: new Date(AT).toISOString(), tick: 0, checkpointIndex: 0, tempo: 24 });
    expect(state.clock.nextCheckpointAt).toBe(new Date(Date.parse(AT) + 300 * 60_000).toISOString());
    expect(Object.keys(state.knowledge).sort()).toEqual(['blue', 'red']);
    expect(state.weather).toBeNull();
  });
  it('без раздела «Проведение» и с режимом вне сценария — русские причины', () => {
    const draft = fixtureDraft({ mutate: d => ({ ...d, command: null }) });
    expect(() => createOperation(input(draft))).toThrow('В подготовке нет раздела «Проведение»');
    const only = fixtureDraft({ mutate: d => ({ ...d, command: { ...d.command!, modes: ['TEAM_VS_COMPUTER'] } }) });
    expect(() => createOperation({ ...input(only), mode: 'TEAM_VS_TEAM' })).toThrow('Сценарий не поддерживает режим «Команда против команды»');
  });
  it('силы без позиции дают FirstFrameError со всеми причинами', () => {
    const draft = fixtureDraft({ forces: [fixtureForce({ id: 'f', sideId: 'red', level: 'BRIGADE', quantity: null, position: null, name: 'Сила' })] });
    try { createOperation(input(draft)); expect.unreachable(); }
    catch (error) {
      expect(error).toBeInstanceOf(FirstFrameError);
      expect((error as FirstFrameError).issues).toEqual(['У силы «Сила» нет известной позиции на исходной карте', 'У силы «Сила» не задана численность']);
    }
  });
  it('начальные сведения — только отметки, открытые стороне, по наблюдаемой позиции', () => {
    const markers = [
      fixtureMarker({ id: 'm1', forceId: 'b-div-1', sideId: 'blue', position: [30.31, 50.01], visibleTo: ['red'], state: 'OBSERVED', confidence: 0.7 }),
      fixtureMarker({ id: 'm2', forceId: 'b-brig-1', sideId: 'blue', position: [30.28, 50] }),
      fixtureMarker({ id: 'm3', forceId: 'b-bat-1', sideId: 'blue', position: [30.29, 50], visibleTo: ['red'], state: 'ASSUMED', confidence: null }),
      fixtureMarker({ id: 'm4', forceId: 'r-div-1', sideId: 'red', position: [30, 50], visibleTo: ['red'] }),
    ];
    const draft = fixtureDraft({ markers });
    const { units } = buildFirstFrame(draft);
    const contacts = initialContacts(draft, units, 'red');
    expect(contacts.map(c => c.id).sort()).toEqual(['red:b-brig-1', 'red:b-div-1']);
    expect(contacts.find(c => c.unitId === 'b-div-1')).toEqual({ id: 'red:b-div-1', observerSideId: 'red', unitId: 'b-div-1', position: [30.31, 50.01], observedAt: draft.initialMap!.markers[0]!.validFrom, confidence: 0.7, source: 'RECON', isFalse: false });
    expect(contacts.find(c => c.unitId === 'b-brig-1')!.confidence).toBe(0.4);
    expect(initialContacts(draft, units, 'blue')).toEqual([]);
    expect(createOperation(input(draft)).knowledge.red).toHaveLength(2);
  });
  it('сторона видит из сценария только своё; перечень скрытого задан', () => {
    const { scenario } = createOperation(input());
    const view = ownScenarioView(scenario, 'red');
    expect(view.directions.every(d => d.sideId === 'red')).toBe(true);
    expect(view.objectives.map(o => o.sideId)).toEqual(['red']);
    expect(view.plannedIndicators.every(p => p.sideId === 'red')).toBe(true);
    expect(JSON.stringify(view)).not.toContain('СЕКРЕТ');
    expect(HIDDEN_FROM_OTHER_SIDE).toEqual(expect.arrayContaining(['units', 'scenario.majorEvents', 'journal.agent.intent', 'contacts.isFalse']));
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-operation-create.test.ts`
Expected: FAIL — `createOperation is not a function`.

- [ ] **Step 3: Implement `hidden.ts` и `create.ts`; add `fixtureOperation(options?)` = `createOperation({ sessionId: 's1', mode: 'TEAM_VS_COMPUTER', draft: fixtureDraft(options), seed: options?.seed ?? 'seed-1' })`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-operation-create.test.ts packages/kshvi/tests/command-first-frame.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/operation packages/kshvi/tests
git commit -m "КШВИ: создание операции из подготовки, начальные сведения и отделение скрытого"
```

---

### Task 5: Конвейер систем, ход времени и повтор по журналу

**Files:**
- Create: `packages/kshvi/src/command/operation/systems/clock.ts`
- Create: `packages/kshvi/src/command/operation/systems/index.ts`
- Create: `packages/kshvi/src/command/operation/advance.ts`
- Modify: `packages/kshvi/src/command/operation/index.ts`
- Test: `packages/kshvi/tests/command-operation-advance.test.ts`

**Interfaces:**
- Consumes: `createRng`, `replayRng` (задача 1), `OperationSystem`, `StepContext`, `FactApplier`.
- Produces:
  - `OPERATION_SYSTEMS: readonly OperationSystem[]` — в этой задаче `[clockSystem]`; задачи 6–10 добавляют системы в порядке `clock, movement, combat, supply, comms, knowledge` (общий план вставляет остальные части на их места).
  - `advanceOperation(state: OperationState, untilAt: string, stepMinutes = 5, weather?: WeatherSampler): OperationState`.
  - `replayOperation(initial: OperationState, facts: readonly OperationFact[], appliers: Readonly<Record<string, FactApplier>> = OPERATION_FACT_APPLIERS): OperationState`.
  - `OPERATION_FACT_APPLIERS: Record<string, FactApplier>` — пустой реестр; часть 04 регистрирует `decision.*`, `area.bounds`.

Устройство шага (решение плана): `advanceOperation` пока `status = RUNNING` и `now < min(untilAt, endAt)` берёт `dt = min(stepMinutes, остаток до min(untilAt, endAt))`, создаёт `rng = createRng(state.rng.seed, state.rng.counter, draw => emit(random))`, прогоняет `OPERATION_SYSTEMS` по порядку, выставляет `rng = rng.state()` и дописывает факты в `journal` с `seq = journal.length + 1`. Система `clock`: `now += dt`, `tick += 1`, `weather = ctx.weather ?? state.weather`; факт `tick` (`sideId: null`, `payload: { tick, from, to, dtMinutes, weather }`); при `now >= endAt` — `status: 'COMPLETED'` и факт `completed` (`payload: { reason: 'TIME_UP' }`). Повтор: журнал режется на группы, каждая начинается с факта `tick` (или с факта, для типа которого зарегистрирован `FactApplier`); группа шага исполняется тем же кодом с `replayRng` (значения — из фактов `random` группы) и погодой из `payload.weather`; порождённые факты сравниваются с записанными по `JSON.stringify({ at, type, sideId, payload })`, расхождение — `Error('Журнал расходится с расчётом: факт {seq}')`; факт с `FactApplier` — применяется, и последний факт журнала результата обязан совпасть с ним.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-operation-advance.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { OPERATION_SYSTEMS, advanceOperation, replayOperation } from '../src/command';
import type { OperationFact, OperationWeather } from '../src/command';
import { AT, fixtureOperation } from './helpers/command-operation-fixture';

const minutes = (m: number) => new Date(Date.parse(AT) + m * 60_000).toISOString();
const ticks = (facts: readonly OperationFact[]) => facts.filter(fact => fact.type === 'tick');
const rain: OperationWeather = { at: AT, temperatureC: 5, windMps: 3, precipitationMmH: 5, visibilityKm: 3, soilMoisture: 0.8 };

describe('ход операции', () => {
  it('первая система — часы; час хода — 12 шагов по 5 минут', () => {
    expect(OPERATION_SYSTEMS[0]!.id).toBe('clock');
    const state = advanceOperation(fixtureOperation(), minutes(60));
    expect(state.clock.now).toBe(minutes(60));
    expect(state.clock.tick).toBe(12);
    expect(ticks(state.journal).map(f => f.seq).slice(0, 2)).toEqual([1, 2]);
    expect(state.journal.every((f, i) => f.seq === i + 1)).toBe(true);
  });
  it('шаг короче 5 минут у границы записан в журнал', () => {
    const state = advanceOperation(fixtureOperation(), minutes(7));
    expect(ticks(state.journal).map(f => f.payload.dtMinutes)).toEqual([5, 2]);
  });
  it('untilAt в прошлом и неположительный шаг', () => {
    const initial = fixtureOperation();
    expect(advanceOperation(initial, minutes(0))).toBe(initial);
    expect(() => advanceOperation(initial, minutes(10), 0)).toThrow('Шаг должен быть положительным');
  });
  it('ход останавливается ровно на endAt; повторный ход ничего не меняет', () => {
    const initial = fixtureOperation();
    const done = advanceOperation(initial, new Date(Date.parse(initial.clock.endAt) + 3_600_000).toISOString(), 60 * 24);
    expect(done.status).toBe('COMPLETED');
    expect(done.clock.now).toBe(initial.clock.endAt);
    expect(done.journal.at(-1)).toMatchObject({ type: 'completed', payload: { reason: 'TIME_UP' } });
    expect(advanceOperation(done, new Date(Date.parse(done.clock.endAt) + 1000).toISOString())).toBe(done);
  });
  it('погода из сэмплера попадает в состояние и в факт tick', () => {
    const state = advanceOperation(fixtureOperation(), minutes(10), 5, () => rain);
    expect(state.weather).toEqual(rain);
    expect(ticks(state.journal)[0]!.payload.weather).toEqual(rain);
  });
  it('повтор по журналу равен живому состоянию, в том числе после JSON-обхода', () => {
    const initial = fixtureOperation();
    const live = advanceOperation(initial, minutes(180), 5, () => rain);
    expect(replayOperation(initial, live.journal)).toEqual(live);
    const stored = JSON.parse(JSON.stringify({ initial, journal: live.journal }));
    expect(replayOperation(stored.initial, stored.journal)).toEqual(live);
  });
  it('искажённый журнал отклоняется', () => {
    const initial = fixtureOperation();
    const live = advanceOperation(initial, minutes(30));
    const broken = live.journal.map(f => f.seq === 2 ? { ...f, payload: { ...f.payload, dtMinutes: 4 } } : f);
    expect(() => replayOperation(initial, broken)).toThrow('Журнал расходится с расчётом');
  });
  it('команды между шагами повторяются зарегистрированным FactApplier', () => {
    const initial = fixtureOperation();
    const first = advanceOperation(initial, minutes(10));
    const fact: OperationFact = { seq: first.journal.length + 1, at: first.clock.now, type: 'area.bounds', sideId: 'red', payload: { maxUnitShare: 0.5 } };
    const applier = (state: typeof first, f: OperationFact) => ({ ...state, journal: [...state.journal, f] });
    const live = advanceOperation(applier(first, fact), minutes(20));
    expect(replayOperation(initial, live.journal, { 'area.bounds': applier })).toEqual(live);
    expect(() => replayOperation(initial, live.journal, {})).toThrow('Журнал расходится с расчётом');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-operation-advance.test.ts`
Expected: FAIL — `advanceOperation is not a function`.

- [ ] **Step 3: Implement `clock.ts`, `systems/index.ts`, `advance.ts`** по устройству шага выше; общий исполнитель шага (`runOperationStep(state, dtMinutes, weather, rng, sink)`) используют и `advanceOperation`, и `replayOperation`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-operation-advance.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/operation packages/kshvi/tests/command-operation-advance.test.ts
git commit -m "КШВИ: ход оперативного времени, журнал фактов и повтор операции по журналу"
```

---

### Task 6: Движение по маршрутам с учётом местности и погоды

**Files:**
- Create: `packages/kshvi/src/command/operation/systems/movement.ts`
- Modify: `packages/kshvi/src/command/operation/systems/index.ts` (после `clock`), `packages/kshvi/tests/helpers/command-operation-fixture.ts` (`withUnit`, `runSystem`, `stubRng`)
- Test: `packages/kshvi/tests/command-movement.test.ts`

**Interfaces:**
- Consumes: `advanceAlongRoute`, `pointInPolygon`, `OPERATION_COEFFICIENTS.movement`, `CommandUnit.route/speedKmh`, `OperationState.terrain/weather`.
- Produces: `movementSystem: OperationSystem` (`id: 'movement'`); `movementSpeedKmh(state: OperationState, unit: CommandUnit): number` — эффективная скорость без топлива (для части 04 — прогноз времени).

Формула: `v = (unit.speedKmh ?? baseSpeedKmh[service]) × (speedKmh задан ? 1 : echelonFactor[echelon]) × k_местность × k_погода`; `k_местность` — минимум `speedFactor` по зонам, содержащим позицию, `impassable` — 0; `k_погода = k_осадки × k_видимость` (осадки ≥ `heavyMmH` — `heavyFactor`, ≥ `moderateMmH` — `moderateFactor`; видимость < `veryLowKm` — `veryLowFactor`, < `lowKm` — `lowFactor`; `null` в погоде даёт множитель 1). Скорость, заданная маршрутом (`speedKmh`), — плановая скорость марша: уровень не применяется, местность и погода применяются. Путь за шаг = `v × k_состояние(=1) × dt/60`; ограничен топливом (`fuelKm !== null`: `min(путь, fuelKm / fuelKmPerKm)`), топливо списывается на фактический путь; `fuelKm = null` не ограничивает и остаётся `null`. Дошёл до конца — `route = null`, `speedKmh = null`. Единица без маршрута или с `strength = 0` не двигается. ГСЧ не использует.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-movement.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { distanceKm } from '../src/command';
import type { OperationWeather } from '../src/command';
import { AT, fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';

const north = (km: number) => [[30.02, 50 + km / 111.19]] as const;
const base = (patch: object = {}) => withUnit(fixtureOperation(), 'r-brig-1', { route: north(60), ...patch });
const moved = (state: ReturnType<typeof base>, id = 'r-brig-1') => distanceKm([30.02, 50], runSystem(state, 'movement').state.units[id]!.position);
const weather = (patch: Partial<OperationWeather>): OperationWeather => ({ at: AT, temperatureC: null, windMps: null, precipitationMmH: null, visibilityKm: null, soilMoisture: null, ...patch });

describe('система движения', () => {
  it('бригада идёт со скоростью рода 20 км/ч, топливо списывается 1:1', () => {
    const result = runSystem(base(), 'movement').state.units['r-brig-1']!;
    expect(distanceKm([30.02, 50], result.position)).toBeCloseTo(20, 1);
    expect(result.stocks.fuelKm).toBeCloseTo(280, 1);
  });
  it('уровень замедляет колонну: дивизия 17 км/ч', () => {
    const state = withUnit(fixtureOperation(), 'r-div-1', { route: [[30, 50.6]] });
    expect(distanceKm([30, 50], runSystem(state, 'movement').state.units['r-div-1']!.position)).toBeCloseTo(17, 1);
  });
  it('скорость маршрута 10 км/ч заменяет базовую и уровень', () => {
    expect(moved(base({ speedKmh: 10 }))).toBeCloseTo(10, 1);
  });
  it('дождь 5 мм/ч и видимость 0,5 км: множитель 0,65 × 0,8', () => {
    const state = { ...base(), weather: weather({ precipitationMmH: 5, visibilityKm: 0.5 }) };
    expect(moved(state)).toBeCloseTo(20 * 0.65 * 0.8, 1);
  });
  it('неизвестная погода не замедляет', () => {
    expect(moved({ ...base(), weather: weather({}) })).toBeCloseTo(20, 1);
  });
  it('зона местности замедляет, непроходимая зона останавливает', () => {
    const zone = { id: 'z', polygon: [[29.9, 49.9], [29.9, 50.2], [30.2, 50.2], [30.2, 49.9]] as const, speedFactor: 0.5 };
    expect(moved({ ...base(), terrain: { zones: [zone] } })).toBeCloseTo(10, 1);
    const blocked = runSystem({ ...base(), terrain: { zones: [{ ...zone, impassable: true }] } }, 'movement').state.units['r-brig-1']!;
    expect(blocked.position).toEqual([30.02, 50]);
    expect(blocked.route).not.toBeNull();
  });
  it('топливо ограничивает путь; неизвестный запас не ограничивает и не становится числом', () => {
    const low = runSystem(base({ stocks: { fuelKm: 5, ammoSalvos: 10 } }), 'movement').state.units['r-brig-1']!;
    expect(distanceKm([30.02, 50], low.position)).toBeCloseTo(5, 1);
    expect(low.stocks.fuelKm).toBe(0);
    expect(moved(base({ stocks: { fuelKm: null, ammoSalvos: null } }))).toBeCloseTo(20, 1);
    expect(runSystem(base({ stocks: { fuelKm: null, ammoSalvos: null } }), 'movement').state.units['r-brig-1']!.stocks.fuelKm).toBeNull();
  });
  it('дошла до конца: маршрут и скорость null, топливо за фактический путь', () => {
    const unit = runSystem(base({ route: north(5), speedKmh: 12 }), 'movement').state.units['r-brig-1']!;
    expect(unit).toMatchObject({ route: null, speedKmh: null });
    expect(unit.stocks.fuelKm).toBeCloseTo(295, 1);
  });
  it('стоящая единица и единица без личного состава не двигаются', () => {
    expect(runSystem(fixtureOperation(), 'movement').state.units).toEqual(fixtureOperation().units);
    const dead = withUnit(base(), 'r-brig-1', { personnel: { strength: 0, authorized: 4000, killed: 3000, wounded: 1000 } });
    expect(runSystem(dead, 'movement').state.units['r-brig-1']!.position).toEqual([30.02, 50]);
  });
  it('12 шагов по 5 минут проходят столько же, сколько один шаг в час', () => {
    let state = base();
    for (let i = 0; i < 12; i += 1) state = runSystem(state, 'movement', 5).state;
    expect(distanceKm([30.02, 50], state.units['r-brig-1']!.position)).toBeCloseTo(20, 1);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-movement.test.ts`
Expected: FAIL — `runSystem is not a function` / нет системы `movement`.

- [ ] **Step 3: Implement `movementSystem`, `movementSpeedKmh` и помощники фикстуры** (`withUnit` — иммутабельная замена единицы; `runSystem` — находит систему по `id`, собирает факты через `emit`, `rng` по умолчанию `createRng('t', 0)`; `stubRng` — `Rng`, у которого `next(purpose)` возвращает `values[purpose] ?? fallback` и пишет назначение в `calls`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-movement.test.ts packages/kshvi/tests/command-operation-advance.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/operation packages/kshvi/tests
git commit -m "КШВИ: движение сил по маршрутам с учётом местности, погоды и топлива"
```

---

### Task 7: Бой в соприкосновении и потери

**Files:**
- Create: `packages/kshvi/src/command/operation/systems/combat.ts`
- Modify: `packages/kshvi/src/command/operation/systems/index.ts` (после `movement`)
- Test: `packages/kshvi/tests/command-combat.test.ts`

**Interfaces:**
- Consumes: `distanceKm`, `OPERATION_COEFFICIENTS.combat`, `StepContext.rng`.
- Produces: `combatSystem: OperationSystem` (`id: 'combat'`); `combatPower(unit: CommandUnit): number`.

Алгоритм (все расчёты — по состоянию на начало шага, единицы по возрастанию `id`): мощность `power = strength × serviceWeight[service] × (readinessFloor + (1 − readinessFloor) × readyShare) × (ammoSalvos === 0 ? noAmmoPowerFactor : 1)`, `readyShare = Σ ready / Σ (ready + damaged + destroyed)` по известной технике (1, если техники нет); `ammoSalvos = null` не меняет мощность. Противник единицы U — единицы другой стороны со `strength > 0` и `distanceKm ≤ engagementRangeKm[их род]`. Если противник есть: бросок `rng.next('combat:{U.id}')`, `ratio = clamp(Σ power противника / max(power(U), ε), ratioMin, ratioMax)`, `f = min(1, lossPerHourAtParity × часы × ratio × (luckMin + luckSpan × бросок))`. Потери: `lost = strength × f`, `strength −= lost`, `killed += lost × killedShare`, `wounded += lost × (1 − killedShare)`; техника каждого типа: `d = ready × f`, `ready −= d`, `damaged += d × equipmentDamagedShare`, `destroyed += d × (1 − equipmentDamagedShare)`. Боезапас: единица, участвующая в бою (у неё есть противник или она может поразить чужую единицу), тратит `ammoSalvosPerHourInContact × часы` (не ниже 0); `null` остаётся `null`. Единицы с `strength = 0` не воюют и не теряют. Броски делаются только для единиц с противником.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-combat.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { AT, fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';

const contact = (patch: Record<string, object> = {}) => {
  let state = fixtureOperation();
  state = withUnit(state, 'r-brig-1', { position: [30.1, 50], ...(patch['r-brig-1'] ?? {}) });
  state = withUnit(state, 'b-brig-1', { position: [30.14, 50], ...(patch['b-brig-1'] ?? {}) });
  return state;
};
const lostShare = (before: number, after: number) => (before - after) / before;

describe('система боя', () => {
  it('вне радиуса поражения нет потерь и бросков', () => {
    const { state, facts } = runSystem(fixtureOperation(), 'combat');
    expect(state.units).toEqual(fixtureOperation().units);
    expect(facts.filter(f => f.type === 'random')).toEqual([]);
  });
  it('в соприкосновении обе стороны несут потери; убитые и раненые 1 : 3; сумма сходится', () => {
    const { state, facts } = runSystem(contact(), 'combat');
    for (const id of ['r-brig-1', 'b-brig-1']) {
      const p = state.units[id]!.personnel;
      expect(p.strength).toBeLessThan(4000);
      expect(p.strength + p.killed + p.wounded).toBeCloseTo(4000, 6);
      expect(p.killed / (p.killed + p.wounded)).toBeCloseTo(0.25, 6);
    }
    expect(facts.filter(f => f.type === 'random').map(f => f.payload.purpose)).toEqual(['combat:b-brig-1', 'combat:r-brig-1']);
  });
  it('слабая часть теряет долю больше сильной', () => {
    const weak = { personnel: { strength: 400, authorized: 400, killed: 0, wounded: 0 } };
    const { state } = runSystem(contact({ 'r-brig-1': weak }), 'combat');
    expect(lostShare(400, state.units['r-brig-1']!.personnel.strength)).toBeGreaterThan(lostShare(4000, state.units['b-brig-1']!.personnel.strength));
  });
  it('артиллерия бьёт дальше стрелков и не получает ответа', () => {
    let state = withUnit(fixtureOperation(), 'r-brig-1', { service: 'ARTILLERY', position: [30.1, 50] });
    state = withUnit(state, 'b-brig-1', { position: [30.1, 50 + 20 / 111.19] });
    const after = runSystem(state, 'combat').state.units;
    expect(after['b-brig-1']!.personnel.strength).toBeLessThan(4000);
    expect(after['r-brig-1']!.personnel.strength).toBe(4000);
  });
  it('без боезапаса мощность падает; расход боезапаса идёт только в бою; null не меняется', () => {
    const dry = runSystem(contact({ 'r-brig-1': { stocks: { fuelKm: 300, ammoSalvos: 0 } } }), 'combat').state.units;
    const fed = runSystem(contact(), 'combat').state.units;
    expect(dry['b-brig-1']!.personnel.strength).toBeGreaterThan(fed['b-brig-1']!.personnel.strength);
    expect(fed['r-brig-1']!.stocks.ammoSalvos).toBeCloseTo(9.5, 6);
    expect(runSystem(fixtureOperation(), 'combat').state.units['r-brig-1']!.stocks.ammoSalvos).toBe(10);
    expect(runSystem(contact({ 'r-brig-1': { stocks: { fuelKm: null, ammoSalvos: null } } }), 'combat').state.units['r-brig-1']!.stocks.ammoSalvos).toBeNull();
  });
  it('техника: исправная уходит в повреждённую и уничтоженную 2 : 1', () => {
    const tank = runSystem(contact(), 'combat').state.units['r-brig-1']!.equipment.tank!;
    expect(tank.ready).toBeLessThan(50);
    expect(tank.damaged - 4).toBeCloseTo((50 - tank.ready) * 0.6667, 4);
    expect(tank.destroyed).toBeCloseTo((50 - tank.ready) * 0.3333, 4);
  });
  it('уничтоженная часть не воюет; расчёт повторяем', () => {
    const dead = { personnel: { strength: 0, authorized: 4000, killed: 3000, wounded: 1000 } };
    const { state } = runSystem(contact({ 'r-brig-1': dead }), 'combat');
    expect(state.units['r-brig-1']!.personnel).toEqual(dead.personnel);
    expect(runSystem(contact(), 'combat').state).toEqual(runSystem(contact(), 'combat').state);
    expect(AT).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-combat.test.ts`
Expected: FAIL — нет системы `combat`.

- [ ] **Step 3: Implement `combatSystem` и `combatPower`** по алгоритму выше.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-combat.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/operation packages/kshvi/tests/command-combat.test.ts
git commit -m "КШВИ: бой в соприкосновении, потери личного состава и техники, расход боезапаса"
```

---

### Task 8: Подвоз топлива и боеприпасов

**Files:**
- Create: `packages/kshvi/src/command/operation/systems/supply.ts`
- Modify: `packages/kshvi/src/command/operation/systems/index.ts` (после `combat`)
- Test: `packages/kshvi/tests/command-supply.test.ts`

**Interfaces:**
- Consumes: `OperationState.supplyCaps`, `OPERATION_COEFFICIENTS.supply`, `distanceKm`.
- Produces: `supplySystem: OperationSystem` (`id: 'supply'`). Расход считают движение (топливо) и бой (боезапас), эта система только подвозит.

Алгоритм: получатели — единицы той же стороны не рода `LOGISTICS`, `strength > 0`, `comms !== 'LOST'`, с известным запасом и известной ёмкостью; источники — единицы рода `LOGISTICS` той же стороны, `strength > 0`, `comms !== 'LOST'`, в радиусе `radiusKm`, с известным (не `null`) остатком ресурса. Получатели — по возрастанию `id`; источник — ближайший с остатком. Передача за шаг `min(fuelKmPerHour × часы, ёмкость − запас, остаток склада)` для топлива и `ammoSalvosPerHour` — для боезапаса. Неизвестный остаток склада не заменяется «бесконечностью»: такой склад не снабжает.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-supply.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';

const low = (patch: object = {}) => withUnit(fixtureOperation(), 'r-brig-1', { stocks: { fuelKm: 100, ammoSalvos: 2 }, ...patch });

describe('система подвоза', () => {
  it.each([
    ['топливо', (u: any) => u.stocks.fuelKm, 120, 480, (u: any) => u.stocks.fuelKm],
    ['боезапас', (u: any) => u.stocks.ammoSalvos, 2.25, 19.75, (u: any) => u.stocks.ammoSalvos],
  ])('%s: не быстрее нормы в час', (_name, read, expected, depot) => {
    const after = runSystem(low(), 'supply').state.units;
    expect(read(after['r-brig-1'])).toBeCloseTo(expected as number, 6);
    expect(read(after['r-log'])).toBeCloseTo(depot as number, 6);
  });
  it('не выше ёмкости', () => {
    const state = low({ stocks: { fuelKm: 295, ammoSalvos: 10 } });
    expect(runSystem(state, 'supply').state.units['r-brig-1']!.stocks.fuelKm).toBe(300);
  });
  it('нет связи, далеко, чужой склад — нет подвоза', () => {
    expect(runSystem(low({ comms: 'LOST' }), 'supply').state.units['r-brig-1']!.stocks).toEqual({ fuelKm: 100, ammoSalvos: 2 });
    const far = withUnit(low(), 'r-log', { position: [31.5, 50] });
    expect(runSystem(far, 'supply').state.units['r-brig-1']!.stocks.fuelKm).toBe(100);
    const foreign = withUnit(low(), 'r-log', { sideId: 'blue' });
    expect(runSystem(foreign, 'supply').state.units['r-brig-1']!.stocks.fuelKm).toBe(100);
  });
  it('неизвестный остаток склада и неизвестный запас получателя остаются неизвестными', () => {
    const blind = withUnit(low(), 'r-log', { stocks: { fuelKm: null, ammoSalvos: null } });
    expect(runSystem(blind, 'supply').state.units['r-brig-1']!.stocks).toEqual({ fuelKm: 100, ammoSalvos: 2 });
    const unknown = low({ stocks: { fuelKm: null, ammoSalvos: null } });
    const after = runSystem(unknown, 'supply').state.units;
    expect(after['r-brig-1']!.stocks).toEqual({ fuelKm: null, ammoSalvos: null });
    expect(after['r-log']!.stocks).toEqual({ fuelKm: 500, ammoSalvos: 20 });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-supply.test.ts`
Expected: FAIL — нет системы `supply`.

- [ ] **Step 3: Implement `supplySystem`** по алгоритму выше.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-supply.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/operation packages/kshvi/tests/command-supply.test.ts
git commit -m "КШВИ: подвоз топлива и боеприпасов складами тыла"
```

---

### Task 9: Связь как состояние и задержка доведения

**Files:**
- Create: `packages/kshvi/src/command/operation/systems/comms.ts`
- Modify: `packages/kshvi/src/command/operation/systems/index.ts` (после `supply`)
- Test: `packages/kshvi/tests/command-comms.test.ts`

**Interfaces:**
- Consumes: `OPERATION_COEFFICIENTS.comms`, `OperationState.commsJam`.
- Produces: `commsSystem: OperationSystem` (`id: 'comms'`); `commsDeliveryDelayMinutes(state: OperationState, unitId: string): number | null` — для части 04 (доведение решения).

Правило: единица без старшего — `CONNECTED`; иначе по расстоянию до старшего: ≤ `rangeKm` — `CONNECTED`, ≤ `lostRangeKm` — `DEGRADED`, дальше — `LOST`; итог — худшее из этого и `commsJam[unit.id]` (порядок `CONNECTED < DEGRADED < LOST`). Состояние пересчитывается каждый шаг заново. Задержка доведения до единицы — сумма `hopDelayMinutes[comms]` по самой единице и всем её старшим, включая верхнюю; `LOST` на любом звене — `null`.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-comms.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { commsDeliveryDelayMinutes } from '../src/command';
import { fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';

const at = (km: number) => [30, 50 + km / 111.19] as const;
const comms = (state: ReturnType<typeof fixtureOperation>, id: string) => runSystem(state, 'comms').state.units[id]!.comms;

describe('система связи', () => {
  it('до 60 км — CONNECTED, до 120 — DEGRADED, дальше — LOST; верхняя единица на связи', () => {
    const near = withUnit(fixtureOperation(), 'r-brig-1', { position: at(0) });
    const div = (km: number) => withUnit(near, 'r-div-1', { position: at(km) });
    const place = (km: number) => withUnit(withUnit(fixtureOperation(), 'r-div-1', { position: [30, 50] }), 'r-brig-1', { position: at(km) });
    expect(comms(place(50), 'r-brig-1')).toBe('CONNECTED');
    expect(comms(place(70), 'r-brig-1')).toBe('DEGRADED');
    expect(comms(place(133), 'r-brig-1')).toBe('LOST');
    expect(comms(div(0), 'r-army')).toBe('CONNECTED');
  });
  it('связь восстанавливается при сближении (состояние пересчитывается заново)', () => {
    const far = withUnit(fixtureOperation(), 'r-brig-1', { comms: 'LOST' });
    expect(comms(far, 'r-brig-1')).toBe('CONNECTED');
  });
  it('подавление из commsJam ухудшает связь, но не улучшает', () => {
    const jammed = { ...fixtureOperation(), commsJam: { 'r-brig-1': 'LOST' as const, 'r-div-1': 'CONNECTED' as const } };
    expect(comms(jammed, 'r-brig-1')).toBe('LOST');
    expect(comms(jammed, 'r-div-1')).toBe('CONNECTED');
  });
  it('задержка доведения — сумма по цепочке; LOST в цепочке — не доводится', () => {
    const state = fixtureOperation();
    expect(commsDeliveryDelayMinutes(state, 'r-brig-1')).toBe(9);
    expect(commsDeliveryDelayMinutes(withUnit(state, 'r-div-1', { comms: 'DEGRADED' }), 'r-brig-1')).toBe(26);
    expect(commsDeliveryDelayMinutes(withUnit(state, 'r-div-1', { comms: 'LOST' }), 'r-brig-1')).toBeNull();
    expect(commsDeliveryDelayMinutes(state, 'нет-такой')).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-comms.test.ts`
Expected: FAIL — `commsDeliveryDelayMinutes is not a function`.

- [ ] **Step 3: Implement `commsSystem` и `commsDeliveryDelayMinutes`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-comms.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/operation packages/kshvi/tests/command-comms.test.ts
git commit -m "КШВИ: связь как состояние единиц и задержка доведения приказов"
```

---

### Task 10: Разведка и осведомлённость

**Files:**
- Create: `packages/kshvi/src/command/operation/systems/knowledge.ts`
- Modify: `packages/kshvi/src/command/operation/systems/index.ts` (после `comms`)
- Test: `packages/kshvi/tests/command-knowledge.test.ts`

**Interfaces:**
- Consumes: `OPERATION_COEFFICIENTS.knowledge`, `distanceKm`, `offsetKm`, `OperationState.weather`.
- Produces: `knowledgeSystem: OperationSystem` (`id: 'knowledge'`); `upsertContact(state: OperationState, contact: Contact): OperationState` — заменяет сведение по `id` (для частей 05 и 07: спутник, радио, обман).

Алгоритм для каждой стороны S и каждой чужой единицы T со `strength > 0` (по возрастанию `id`): наблюдатель — единица S со `strength > 0` с наименьшим `d / радиус`, у которой `d ≤ detectRangeKm[род]`. Нет наблюдателя — сведение стареет. Обнаружение обязательно, если T и наблюдатель в соприкосновении (`d ≤ engagementRangeKm` любого из них, при радиусе > 0); иначе бросок `rng.next('detect:{S}:{T.id}')` против `p = min(1, detectRatePerHour × часы × k_видимость)`, `k_видимость = visibilityLowFactor` при `weather.visibilityKm < visibilityLowKm`, иначе 1. Обнаружено — бросок `u = rng.next('contact:{S}:{T.id}')`: `u < falseReportProbability` — ложное сведение (`isFalse: true`, `source: 'REPORT'`, позиция смещена на `falseOffsetKm` по азимуту `2π × u / falseReportProbability`), иначе верное: `source` `DRONE` для рода `DRONES`, иначе `RECON`; позиция смещена на `err` по азимуту `2π × (u − p_лож) / (1 − p_лож)`, `err = positionErrorCloseKm + (positionErrorEdgeKm − positionErrorCloseKm) × d / радиус`; `confidence = confidenceClose + (confidenceEdge − confidenceClose) × d / радиус`; `observedAt = now`; `id = '{S}:{T.id}'`. Необновлённые сведения: `confidence × 0.5 ^ (часы / confidenceHalfLifeHours)`, меньше `dropBelow` — удаляются. Ложное сведение заменяется при следующем верном обнаружении той же единицы.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-knowledge.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { distanceKm, upsertContact } from '../src/command';
import type { Contact } from '../src/command';
import { AT, fixtureOperation, runSystem, stubRng, withUnit } from './helpers/command-operation-fixture';

const near = (km: number) => withUnit(fixtureOperation(), 'b-brig-1', { position: [30.02 + km / 71.45, 50] });
const seen = (state: ReturnType<typeof fixtureOperation>, rng = stubRng()) => runSystem(state, 'knowledge', 60, rng).state.knowledge.red!.find(c => c.unitId === 'b-brig-1');
const old = (patch: Partial<Contact> = {}): Contact => ({ id: 'red:b-brig-1', observerSideId: 'red', unitId: 'b-brig-1', position: [30.28, 50], observedAt: AT, confidence: 0.8, source: 'RECON', isFalse: false, ...patch });

describe('система осведомлённости', () => {
  it('в радиусе — верное сведение рядом с истиной с достоверностью между краем и близью', () => {
    const contact = seen(near(8))!;
    expect(contact).toMatchObject({ id: 'red:b-brig-1', observerSideId: 'red', source: 'RECON', isFalse: false });
    expect(contact.observedAt).toBe(fixtureOperation().clock.now);
    expect(distanceKm(contact.position, [30.02 + 8 / 71.45, 50])).toBeLessThan(3);
    expect(contact.confidence).toBeGreaterThan(0.5);
    expect(contact.confidence).toBeLessThan(0.9);
  });
  it('вне радиуса сведений нет', () => { expect(seen(near(12))).toBeUndefined(); });
  it('ложное донесение: смещено на 15 км, источник REPORT; верное обнаружение его заменяет', () => {
    const state = runSystem(near(8), 'knowledge', 60, stubRng({ 'contact:red:b-brig-1': 0.01 })).state;
    const fake = state.knowledge.red!.find(c => c.unitId === 'b-brig-1')!;
    expect(fake).toMatchObject({ isFalse: true, source: 'REPORT' });
    expect(distanceKm(fake.position, [30.02 + 8 / 71.45, 50])).toBeCloseTo(15, 0);
    const fixed = runSystem(state, 'knowledge', 60, stubRng()).state.knowledge.red!.filter(c => c.unitId === 'b-brig-1');
    expect(fixed).toHaveLength(1);
    expect(fixed[0]!.isFalse).toBe(false);
  });
  it('беспилотник даёт источник DRONE и видит дальше', () => {
    const state = withUnit(near(30), 'r-brig-1', { service: 'DRONES' });
    expect(seen(state)).toMatchObject({ source: 'DRONE' });
  });
  it('туман снижает вероятность: при dt = 30 мин вероятность 0,5, бросок 0,6 не обнаруживает', () => {
    const fog = { ...near(8), weather: { at: AT, temperatureC: null, windMps: null, precipitationMmH: null, visibilityKm: 0.5, soilMoisture: null } };
    expect(runSystem(fog, 'knowledge', 30, stubRng({ 'detect:red:b-brig-1': 0.6 })).state.knowledge.red).toEqual([]);
    expect(runSystem(near(8), 'knowledge', 30, stubRng({ 'detect:red:b-brig-1': 0.6 })).state.knowledge.red).toHaveLength(1);
  });
  it('в соприкосновении обнаружение обязательно и без броска', () => {
    const rng = stubRng({ 'detect:red:b-brig-1': 0.999 });
    const state = withUnit(fixtureOperation(), 'b-brig-1', { position: [30.05, 50] });
    expect(runSystem(state, 'knowledge', 5, rng).state.knowledge.red).toHaveLength(1);
    expect(rng.calls.filter(call => call.startsWith('detect:'))).toEqual([]);
  });
  it('необновлённое сведение вдвое теряет достоверность за 6 часов и исчезает ниже 0,1', () => {
    const state = upsertContact(fixtureOperation(), old());
    const half = runSystem(state, 'knowledge', 360).state.knowledge.red![0]!;
    expect(half.confidence).toBeCloseTo(0.4, 6);
    expect(half.observedAt).toBe(AT);
    expect(runSystem(upsertContact(fixtureOperation(), old({ confidence: 0.15 })), 'knowledge', 360).state.knowledge.red).toEqual([]);
  });
  it('уничтоженная единица не наблюдается, upsertContact заменяет по id', () => {
    const dead = withUnit(near(8), 'b-brig-1', { personnel: { strength: 0, authorized: 4000, killed: 3000, wounded: 1000 } });
    expect(seen(dead)).toBeUndefined();
    expect(upsertContact(upsertContact(fixtureOperation(), old()), old({ confidence: 0.3 })).knowledge.red).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-knowledge.test.ts`
Expected: FAIL — нет системы `knowledge`, нет `upsertContact`.

- [ ] **Step 3: Implement `knowledgeSystem` и `upsertContact`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-knowledge.test.ts`
Expected: PASS.

- [ ] **Step 5: Зафиксировать порядок систем.** В `command-operation-advance.test.ts` добавить тест и прогнать все тесты хода.

```ts
it('порядок систем части 02', () => {
  expect(OPERATION_SYSTEMS.map(system => system.id)).toEqual(['clock', 'movement', 'combat', 'supply', 'comms', 'knowledge']);
});
```

Run: `npx vitest run packages/kshvi/tests/command-operation-advance.test.ts packages/kshvi/tests/command-knowledge.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/kshvi/src/command/operation packages/kshvi/tests
git commit -m "КШВИ: разведка и осведомлённость сторон — сведения с возрастом, достоверностью и ложью"
```

---

### Task 11: Базовые показатели

**Files:**
- Create: `packages/kshvi/src/command/indicators/base-indicators.ts`
- Create: `packages/kshvi/src/command/indicators/compute.ts`
- Create: `packages/kshvi/src/command/indicators/index.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт `./indicators`), `packages/kshvi/src/command/indicator-catalog.ts` (только если нужных строк нет — см. шаг 1)
- Test: `packages/kshvi/tests/command-indicators.test.ts`

**Interfaces:**
- Consumes: `COMMAND_INDICATORS`, `OperationState`.
- Produces:
  - `IndicatorValue = Readonly<{ indicatorId: string; value: number | null; unit: string; at: string }>` (дословно из общего плана).
  - `computeIndicators(state: OperationState, sideId: string): readonly IndicatorValue[]` — по строке на каждый показатель `COMMAND_INDICATORS` в порядке каталога; вычислителя нет — `value: null`; единица — из каталога; `at = state.clock.now`.
  - `BASE_INDICATOR_COMPUTERS: Readonly<Record<string, Readonly<{ unit: string; compute(input: Readonly<{ state: OperationState; sideId: string; own: readonly CommandUnit[]; contacts: readonly Contact[] }>): number | null }>>>` — ключ — идентификатор показателя каталога.

Вычислители (предложенные идентификаторы; проекция стороны считает только по своим единицам и своим сведениям, не по истине противника):

| id | единица | формула |
|---|---|---|
| `personnel.strength` | чел. | Σ `personnel.strength` своих единиц |
| `personnel.killed` | чел. | Σ `killed` |
| `personnel.wounded` | чел. | Σ `wounded` |
| `equipment.ready` | ед. | Σ `ready` по всей технике |
| `equipment.destroyed` | ед. | Σ `destroyed` |
| `supply.fuelMinKm` | км | минимум известного `fuelKm` у единиц не рода `LOGISTICS`; нет известных — `null` |
| `fire.ammoSalvos` | залп | Σ известного `ammoSalvos`; нет известных — `null` |
| `comms.connectedShare` | % | `100 × число CONNECTED / число своих единиц` |
| `comms.lostUnits` | ед. | число единиц с `LOST` |
| `intel.contactCount` | ед. | число сведений стороны |
| `intel.contactAgeMin` | мин | средний `now − observedAt` в минутах; нет сведений — `null` |
| `intel.contactConfidence` | % | `100 ×` средняя достоверность; нет сведений — `null` |

- [ ] **Step 1: Сопоставить идентификаторы с каталогом части 01.**

Run: `rg -n "id: '" packages/kshvi/src/command/indicator-catalog.ts`
Для каждой строки таблицы найти показатель каталога того же смысла и той же единицы: нашёлся — взять его идентификатор ключом в `BASE_INDICATOR_COMPUTERS` вместо предложенного (тесты ниже ссылаются на ключи `BASE_INDICATOR_COMPUTERS`, а не на литералы); не нашёлся — добавить строку в каталог с предложенным идентификатором в подходящей группе раздела 8.1 (минимум 40 показателей и 15 групп сохраняется).

- [ ] **Step 2: Write the failing tests** в `packages/kshvi/tests/command-indicators.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { BASE_INDICATOR_COMPUTERS, COMMAND_INDICATORS, computeIndicators, upsertContact } from '../src/command';
import { AT, fixtureOperation, withUnit } from './helpers/command-operation-fixture';

const ids = Object.keys(BASE_INDICATOR_COMPUTERS);
const value = (state: ReturnType<typeof fixtureOperation>, side: string, key: string) => computeIndicators(state, side).find(i => i.indicatorId === key)!.value;

describe('базовые показатели', () => {
  it('каждый вычислитель сопоставлен показателю каталога с той же единицей', () => {
    for (const id of ids) expect(COMMAND_INDICATORS.find(i => i.id === id)?.unit, id).toBe(BASE_INDICATOR_COMPUTERS[id]!.unit);
    expect(ids.length).toBe(12);
  });
  it('строка на каждый показатель каталога в его порядке; без вычислителя — null, с единицей', () => {
    const values = computeIndicators(fixtureOperation(), 'red');
    expect(values.map(v => v.indicatorId)).toEqual(COMMAND_INDICATORS.map(i => i.id));
    const unbound = values.filter(v => !ids.includes(v.indicatorId));
    expect(unbound.length).toBeGreaterThan(20);
    expect(unbound.every(v => v.value === null && v.unit.length > 0 && v.at === new Date(AT).toISOString())).toBe(true);
  });
  it('численность, техника, связь считаются по своим единицам', () => {
    const state = fixtureOperation();
    const total = (key: string) => value(state, 'red', key);
    expect(total(ids.find(id => id.endsWith('strength'))!)).toBe(60000);
    expect(total(ids.find(id => id.endsWith('ready'))!)).toBe(50);
    expect(total(ids.find(id => id.endsWith('connectedShare'))!)).toBe(100);
  });
  it('запасы: минимум и сумма по известным; нет известных — null, не 0', () => {
    const state = fixtureOperation();
    const fuel = ids.find(id => id.includes('fuelMin'))!;
    const ammo = ids.find(id => id.includes('ammoSalvos'))!;
    expect(value(state, 'red', fuel)).toBe(300);
    expect(value(state, 'red', ammo)).toBe(40);
    let blind = state;
    for (const id of ['r-div-1', 'r-brig-1']) blind = withUnit(blind, id, { stocks: { fuelKm: null, ammoSalvos: null } });
    expect(value(blind, 'red', fuel)).toBeNull();
    expect(value({ ...blind, units: Object.fromEntries(Object.entries(blind.units).map(([k, u]) => [k, { ...u, stocks: { fuelKm: null, ammoSalvos: null } }])) }, 'red', ammo)).toBeNull();
  });
  it('сведения о противнике — только по сведениям стороны, не по истине', () => {
    const count = ids.find(id => id.endsWith('contactCount'))!;
    const age = ids.find(id => id.endsWith('contactAgeMin'))!;
    const state = fixtureOperation();
    expect(value(state, 'red', count)).toBe(0);
    expect(value(state, 'red', age)).toBeNull();
    const known = upsertContact(state, { id: 'red:b-div-1', observerSideId: 'red', unitId: 'b-div-1', position: [30.3, 50], observedAt: new Date(Date.parse(AT) - 30 * 60_000).toISOString(), confidence: 0.6, source: 'RECON', isFalse: false });
    expect(value(known, 'red', count)).toBe(1);
    expect(value(known, 'red', age)).toBe(30);
    expect(value(known, 'blue', count)).toBe(0);
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-indicators.test.ts`
Expected: FAIL — `computeIndicators is not a function`.

- [ ] **Step 4: Implement `BASE_INDICATOR_COMPUTERS` и `computeIndicators`.**

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-indicators.test.ts packages/kshvi/tests/command-scenario.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-indicators.test.ts
git commit -m "КШВИ: базовые показатели операции, неизвестное остаётся пустым"
```

---

### Task 12: Проекция стороны и проекция истины

**Files:**
- Create: `packages/kshvi/src/command/operation/projection.ts`
- Modify: `packages/kshvi/src/command/operation/index.ts`
- Test: `packages/kshvi/tests/command-projection.test.ts`

**Interfaces:**
- Consumes: `ownScenarioView` (задача 4), `computeIndicators` (задача 11).
- Produces: `SideProjection`, `projectSide(state: OperationState, sideId: string): SideProjection`, `projectTruth(state: OperationState): OperationState` — дословно из общего плана. Сторона вне `scenario.sides` — `Error('Сторона «{sideId}» не участвует в операции')`.

Состав `SideProjection`: `sessionId, sideId, mode, status, clock` как есть; `ownUnits` — единицы стороны; `contacts` — `knowledge[sideId]` без `isFalse`; `reports` — `reports[sideId]` без `isFalse`; `events` — события, у которых `sideIds` содержит сторону; `sections` — `sections[sideId]`; `decisions` — решения со `sideId` стороны; `areaBounds` — `areaBounds[sideId]`; `terrain`, `sky` — как есть (часть 05 сужает через функции видимости, которые она добавляет в этот файл); `indicators` — `computeIndicators(state, sideId)`; `plan`, `objectives`, `directions` — `ownScenarioView`. В проекции нет `scenario`, `rng`, `journal`, `knowledge` других сторон. Проекция — глубокая копия: изменение результата не меняет состояние.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-projection.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { advanceOperation, projectSide, projectTruth, upsertContact } from '../src/command';
import type { OperationState } from '../src/command';
import { AT, fixtureMarker, fixtureOperation } from './helpers/command-operation-fixture';

function secretState(): OperationState {
  let state = fixtureOperation({ markers: [fixtureMarker({ id: 'm1', forceId: 'b-div-1', sideId: 'blue', position: [30.3, 50], visibleTo: ['red'] })] });
  state = upsertContact(state, { id: 'red:b-brig-1', observerSideId: 'red', unitId: 'b-brig-1', position: [31, 50], observedAt: AT, confidence: 0.5, source: 'REPORT', isFalse: true });
  state = { ...state,
    reports: { ...state.reports, red: [{ id: 'rp1', sideId: 'red', area: 'INTELLIGENCE', at: AT, receivedAt: AT, severity: 'ROUTINE', kind: 'x', facts: [], unitIds: [], contradictsReportId: null, isFalse: true }] },
    events: [{ id: 'e-blue', kind: 'SABOTAGE', at: AT, sideIds: ['blue'], payload: { text: 'СЕКРЕТ-СИНИХ: событие' } }, { id: 'e-red', kind: 'SABOTAGE', at: AT, sideIds: ['red'], payload: {} }],
    journal: [{ seq: 1, at: AT, type: 'agent.intent', sideId: 'blue', payload: { intent: 'СЕКРЕТ-СИНИХ: замысел' } }],
  };
  return state;
}

describe('проекция стороны', () => {
  it('красная проекция не содержит истины синих', () => {
    const text = JSON.stringify(projectSide(secretState(), 'red'));
    for (const forbidden of ['СЕКРЕТ', '"id":"b-brig-1"', 'b-log', 'b-army', '"isFalse"', 'agent.intent', 'agentBoldness', '"rng"', '"journal"', '"scenario"']) expect(text, forbidden).not.toContain(forbidden);
  });
  it('синяя проекция не содержит истины красных', () => {
    const text = JSON.stringify(projectSide(secretState(), 'blue'));
    for (const forbidden of ['r-brig-1', 'r-log', 'Рубеж красных', '"isFalse"', 'red:b-brig-1']) expect(text, forbidden).not.toContain(forbidden);
    expect(projectSide(secretState(), 'blue').events.map(e => e.id)).toEqual(['e-blue']);
  });
  it('состав: свои единицы, сведения без isFalse, события и план стороны', () => {
    const p = projectSide(secretState(), 'red');
    expect(p.ownUnits.map(u => u.id).sort()).toEqual(['r-army', 'r-brig-1', 'r-div-1', 'r-log']);
    expect(p.contacts.map(c => c.id).sort()).toEqual(['red:b-brig-1', 'red:b-div-1']);
    expect(p.contacts.every(c => !('isFalse' in c))).toBe(true);
    expect(p.reports.every(r => !('isFalse' in r))).toBe(true);
    expect(p.events.map(e => e.id)).toEqual(['e-red']);
    expect(p).toMatchObject({ sessionId: 's1', sideId: 'red', mode: 'TEAM_VS_COMPUTER', status: 'RUNNING' });
    expect(p.objectives.map(o => o.sideId)).toEqual(['red']);
    expect(p.indicators.length).toBeGreaterThanOrEqual(40);
  });
  it('первая секунда: проекция до единого шага открыта на своей стороне', () => {
    const p = projectSide(fixtureOperation(), 'red');
    expect(p.clock.tick).toBe(0);
    expect(p.ownUnits).toHaveLength(4);
    expect(p.contacts).toEqual([]);
  });
  it('неизвестная сторона отклоняется; проекция не меняет состояние и не делит ссылки', () => {
    const state = secretState();
    expect(() => projectSide(state, 'green')).toThrow('Сторона «green» не участвует в операции');
    const before = JSON.stringify(state);
    projectSide(state, 'red').ownUnits[0]!.personnel = { ...state.units['r-army']!.personnel, strength: 1 } as never;
    expect(JSON.stringify(state)).toBe(before);
  });
  it('проекция живой операции после хода тоже не содержит чужой истины', () => {
    const moving = advanceOperation(secretState(), new Date(Date.parse(AT) + 3_600_000).toISOString());
    expect(JSON.stringify(projectSide(moving, 'red'))).not.toContain('СЕКРЕТ');
  });
  it('projectTruth — полная копия состояния', () => {
    const state = secretState();
    const truth = projectTruth(state);
    expect(truth).toEqual(state);
    expect(truth).not.toBe(state);
    expect(truth.units['b-brig-1']).not.toBe(state.units['b-brig-1']);
  });
});
```

В красной проекции `b-brig-1` допустим только как `unitId` собственного сведения стороны; единицы противника (`"id":"b-brig-1"`) там быть не должно.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-projection.test.ts`
Expected: FAIL — `projectSide is not a function`.

- [ ] **Step 3: Implement `projectSide` и `projectTruth`** (`structuredClone` результата; удаление `isFalse` — построением нового объекта, а не `delete` по исходному).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-projection.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/operation packages/kshvi/tests/command-projection.test.ts
git commit -m "КШВИ: проекция стороны без чужой истины и проекция истины для разбора"
```

---

### Task 13: Сквозной прогон операции: повтор, детерминизм, инварианты

**Files:**
- Create: `packages/kshvi/tests/command-operation-run.test.ts`
- Modify: `packages/kshvi/src/command/operation/**` — только правки по найденным дефектам.

**Interfaces:** Consumes: всё из задач 1–12. Produces: ничего нового (проверка и исправления).

- [ ] **Step 1: Write the failing/guard test** в `packages/kshvi/tests/command-operation-run.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { advanceOperation, projectSide, replayOperation } from '../src/command';
import type { OperationState, OperationWeather } from '../src/command';
import { AT, fixtureMarker, fixtureOperation, withUnit } from './helpers/command-operation-fixture';

const rain = (at: string): OperationWeather | null => {
  const hour = Math.floor((Date.parse(at) - Date.parse(AT)) / 3_600_000);
  return { at, temperatureC: 4, windMps: 5, precipitationMmH: hour % 24 < 12 ? 6 : 0, visibilityKm: hour % 24 < 12 ? 0.8 : 12, soilMoisture: 0.7 };
};
function scene(): OperationState {
  let state = fixtureOperation({ markers: [fixtureMarker({ id: 'm1', forceId: 'b-div-1', sideId: 'blue', position: [30.3, 50], visibleTo: ['red'] })] });
  state = withUnit(state, 'r-brig-1', { route: [[30.2, 50], [30.25, 50.02]], speedKmh: 15 });
  state = withUnit(state, 'b-brig-1', { route: [[30.1, 50.01]], speedKmh: 12 });
  return state;
}
const finite = (value: unknown): boolean => typeof value === 'number' ? Number.isFinite(value) : Array.isArray(value) ? value.every(finite) : value && typeof value === 'object' ? Object.values(value).every(finite) : true;

describe('сквозной прогон операции на трое суток', () => {
  const initial = scene();
  const end = initial.clock.endAt;
  const live = advanceOperation(initial, end, 5, rain);

  it('доходит до endAt и завершается', () => {
    expect(live.status).toBe('COMPLETED');
    expect(live.clock.now).toBe(end);
    expect(live.clock.tick).toBe(864);
  }, 30_000);
  it('нет NaN; потери не отрицательны; личный состав сходится; запасы неотрицательны', () => {
    expect(finite(live)).toBe(true);
    for (const unit of Object.values(live.units)) {
      const p = unit.personnel;
      expect(p.strength).toBeGreaterThanOrEqual(0);
      expect(p.killed).toBeGreaterThanOrEqual(0);
      expect(p.strength + p.killed + p.wounded).toBeCloseTo(p.authorized, 4);
      for (const stock of [unit.stocks.fuelKm, unit.stocks.ammoSalvos]) if (stock !== null) expect(stock).toBeGreaterThanOrEqual(0);
    }
    const lost = Object.values(live.units).filter(u => u.sideId === 'red').reduce((sum, u) => sum + u.personnel.killed + u.personnel.wounded, 0);
    expect(lost).toBeGreaterThan(0);
  });
  it('достоверность сведений в [0,1], неизвестное остаётся null', () => {
    for (const contacts of Object.values(live.knowledge)) for (const c of contacts) { expect(c.confidence).toBeGreaterThan(0); expect(c.confidence).toBeLessThanOrEqual(1); }
    expect(live.units['r-army']!.stocks).toEqual({ fuelKm: null, ammoSalvos: null });
    expect(live.units['r-army']!.morale).toBeNull();
  });
  it('повтор по журналу равен живому состоянию, в том числе после JSON-обхода', () => {
    expect(replayOperation(initial, live.journal)).toEqual(live);
    const stored = JSON.parse(JSON.stringify({ initial, journal: live.journal }));
    expect(replayOperation(stored.initial, stored.journal)).toEqual(live);
  }, 60_000);
  it('тот же seed — то же состояние; другой seed — другой журнал случайностей', () => {
    expect(advanceOperation(initial, end, 5, rain)).toEqual(live);
    const other = advanceOperation({ ...initial, rng: { seed: 'другой', counter: 0 } }, end, 5, rain);
    const draws = (s: OperationState) => s.journal.filter(f => f.type === 'random').map(f => f.payload.value);
    expect(draws(other)).not.toEqual(draws(live));
  }, 60_000);
  it('журнал ограничен по размеру; каждая случайность записана', () => {
    expect(live.journal.length).toBeLessThan(40_000);
    expect(live.journal.filter(f => f.type === 'random')).toHaveLength(live.rng.counter);
  });
  it('проекция красных после боя не содержит истины синих', () => {
    const text = JSON.stringify(projectSide(live, 'red'));
    expect(text).not.toContain('СЕКРЕТ');
    expect(text).not.toContain('"isFalse"');
  });
});
```

- [ ] **Step 2: Run the test**

Run: `npx vitest run packages/kshvi/tests/command-operation-run.test.ts`
Expected: PASS. Если FAIL — найти и исправить дефект в соответствующей системе по названию упавшей проверки; если «шагов 864» не сходится из-за границы `endAt`, поправить границу шага в `advanceOperation`, а не тест (трое суток по 5 минут — 864).

- [ ] **Step 3: Run the whole operation suite**

Run: `npx vitest run packages/kshvi/tests/command-*.test.ts 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: все `command-*` проходят.

- [ ] **Step 4: Commit**

```bash
git add packages/kshvi/tests/command-operation-run.test.ts packages/kshvi/src/command
git commit -m "КШВИ: сквозной прогон операции — повтор по журналу, детерминизм и инварианты"
```

---

### Task 14: Хранение операции: миграция 012 и хранилища

**Files:**
- Create: `services/kshvi/src/store/migrations/012-command-operations.sql`
- Create: `services/kshvi/src/command/operation-store.ts`
- Modify: `services/kshvi/src/store/exercise-store.ts` (`KSHVI_EXERCISE_MIGRATIONS`: запись `{ id: 12, name: 'command-operations', sql: … }` после записи `id: 11`)
- Test: `services/kshvi/tests/command-operation-store.test.ts`

**Interfaces:**
- Consumes: `OperationState`, `OperationFact`, `Pool`/`tx` из `@def-ops/db`.
- Produces:

```ts
export interface CommandOperationStore {
  create(organizationId: string, sessionId: string, state: OperationState): Promise<void>;                 // повторное создание — ошибка
  load(organizationId: string, sessionId: string): Promise<OperationState | null>;                         // с журналом из command_facts
  save(organizationId: string, sessionId: string, state: OperationState, expectedSeq: number): Promise<void>;   // expectedSeq — последний сохранённый seq
}
export class InMemoryCommandOperationStore implements CommandOperationStore {}
export class PgCommandOperationStore implements CommandOperationStore { constructor(options: { pool: Pool; schema?: string }) }
```

Миграция (имена таблиц из общего плана; внешнего ключа на `exercise_sessions` нет — таблицы не зависят от порядка очистки сеансов):

```sql
create table command_operations (
  organization_id text not null,
  session_id uuid not null,
  state jsonb not null,
  updated_at timestamptz not null,
  primary key (organization_id, session_id)
);
create table command_facts (
  organization_id text not null,
  session_id uuid not null,
  seq integer not null check (seq > 0),
  fact jsonb not null,
  primary key (organization_id, session_id, seq),
  foreign key (organization_id, session_id) references command_operations(organization_id, session_id) on delete cascade
);
```

Правила: `state` хранится с `journal: []`, факты — построчно в `command_facts`; `load` возвращает состояние с журналом по возрастанию `seq`. `save` под блокировкой строки сверяет `max(seq)` с `expectedSeq` (иначе `Error('Операция изменена другим процессом')`), пишет факты с `seq > expectedSeq` (должны идти подряд, иначе ошибка) и заменяет `state`. Одно обращение `insert … select … from jsonb_array_elements($3::jsonb)` на пачку фактов. `create` повторно — `Error('Операция сеанса уже создана')`.

- [ ] **Step 1: Write the failing tests** в `services/kshvi/tests/command-operation-store.test.ts`

```ts
import { createPool, dropSchema } from '@def-ops/db';
import { advanceOperation } from '@def-ops/kshvi/command';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { InMemoryCommandOperationStore, PgCommandOperationStore, type CommandOperationStore } from '../src/command/operation-store';
import { KSHVI_EXERCISE_MIGRATIONS, PgExerciseStore } from '../src/store/exercise-store';
import { AT, fixtureOperation } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';

const ORG = 'org1';
const SESSION = randomUUID();
const at = (m: number) => new Date(Date.parse(AT) + m * 60_000).toISOString();

function contract(name: string, open: () => Promise<{ store: CommandOperationStore; close(): Promise<void> }>, run: typeof it) {
  describe(`хранилище операции: ${name}`, () => {
    run('create и load возвращают то же состояние с журналом', async () => {
      const { store, close } = await open();
      try {
        const initial = fixtureOperation();
        await store.create(ORG, SESSION, initial);
        expect(await store.load(ORG, SESSION)).toEqual(initial);
        const live = advanceOperation(initial, at(30));
        await store.save(ORG, SESSION, live, 0);
        expect(await store.load(ORG, SESSION)).toEqual(live);
      } finally { await close(); }
    });
    run('save дописывает только новые факты и безопасен при повторе', async () => {
      const { store, close } = await open();
      try {
        const initial = fixtureOperation();
        await store.create(ORG, SESSION, initial);
        const first = advanceOperation(initial, at(10));
        await store.save(ORG, SESSION, first, 0);
        const second = advanceOperation(first, at(20));
        await store.save(ORG, SESSION, second, first.journal.length);
        await store.save(ORG, SESSION, second, second.journal.length);
        expect((await store.load(ORG, SESSION))!.journal).toEqual(second.journal);
      } finally { await close(); }
    });
    run('устаревший expectedSeq, повторный create и чужая организация', async () => {
      const { store, close } = await open();
      try {
        const initial = fixtureOperation();
        await store.create(ORG, SESSION, initial);
        const live = advanceOperation(initial, at(10));
        await store.save(ORG, SESSION, live, 0);
        await expect(store.save(ORG, SESSION, advanceOperation(initial, at(15)), 0)).rejects.toThrow('Операция изменена другим процессом');
        await expect(store.create(ORG, SESSION, initial)).rejects.toThrow('Операция сеанса уже создана');
        expect(await store.load('org2', SESSION)).toBeNull();
      } finally { await close(); }
    });
  });
}

contract('в памяти', async () => ({ store: new InMemoryCommandOperationStore(), close: async () => undefined }), it);

const integration = process.env.TEST_DATABASE_URL ? it : it.skip;
contract('PostgreSQL', async () => {
  const pool = createPool(process.env.TEST_DATABASE_URL!, 2);
  const schema = `kshvi_test_${randomUUID().replaceAll('-', '')}`;
  await new PgExerciseStore({ pool, schema }).init();
  return { store: new PgCommandOperationStore({ pool, schema }), close: async () => { await dropSchema(pool, schema); await pool.end(); } };
}, integration);

describe('миграция 012', () => {
  it('зарегистрирована и создаёт обе таблицы', () => {
    const migration = KSHVI_EXERCISE_MIGRATIONS.find(item => item.id === 12)!;
    expect(migration.name).toBe('command-operations');
    expect(migration.sql).toMatch(/create table command_operations/);
    expect(migration.sql).toMatch(/create table command_facts/);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-operation-store.test.ts`
Expected: FAIL — нет модуля `operation-store`.

- [ ] **Step 3: Implement migration, `InMemoryCommandOperationStore` (глубокие копии на входе и выходе), `PgCommandOperationStore`, регистрация миграции `id: 12`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-operation-store.test.ts services/kshvi/tests/exercise-store.test.ts`
Expected: PASS (тесты PostgreSQL пропущены без `TEST_DATABASE_URL`). Если есть `TEST_DATABASE_URL` — запустить с ним: PostgreSQL-тесты должны пройти.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src/store services/kshvi/src/command/operation-store.ts services/kshvi/tests/command-operation-store.test.ts
git commit -m "КШВИ: хранение операции проведения — миграция 012 и хранилища состояния и журнала"
```

---

### Task 15: Сервис сеанса проведения и допуск по первому кадру

**Files:**
- Create: `services/kshvi/src/command/command-session-service.ts`
- Create: `services/kshvi/src/command/operation-weather.ts`
- Modify: `services/kshvi/src/command/command-mode-gate.ts` (допуск по первому кадру), `services/kshvi/src/http/exercise-routes.ts` (`registerExerciseRoutes(router, { …, onSessionCreated? })`, вызов после `createSession`)
- Test: `services/kshvi/tests/command-session-service.test.ts`, `services/kshvi/tests/command-first-frame-gate.test.ts`, `services/kshvi/tests/command-operation-weather.test.ts`

**Interfaces:**
- Consumes: `CommandOperationStore` (задача 14), `createOperation`, `advanceOperation`, `projectSide`, `projectTruth`, `firstFrameIssues`, `SessionActor`-подобный `CommandActor`.
- Produces:

```ts
export type CommandActor = Readonly<{ userId: string; organizationId: string; activeRole: string | null; sideId: string | null; authorities: readonly string[] }>;
export type CommandDraftSource = Readonly<{
  load(organizationId: string, exerciseId: string, sessionId: string): Promise<Readonly<{ commandMode: CommandMode | null; draft: PreparationDraft }> | null>;
}>;
export function exerciseDraftSource(store: Pick<ExerciseStore, 'get' | 'getSession'>): CommandDraftSource;
export type CommandWeatherSource = (snapshotId: string, at: string, center: LonLat) => Promise<OperationWeather | null>;
export class CommandSessionService {
  constructor(options: { source: CommandDraftSource; operations: CommandOperationStore; weather?: CommandWeatherSource; seed?: (sessionId: string) => string });
  ensureOperation(organizationId: string, exerciseId: string, sessionId: string): Promise<OperationState>;
  advance(organizationId: string, exerciseId: string, sessionId: string, untilAt: string): Promise<OperationState>;
  projection(actor: CommandActor, exerciseId: string, sessionId: string, requestedSide: string | null): Promise<SideProjection>;
  truth(actor: CommandActor, exerciseId: string, sessionId: string): Promise<OperationState>;      // нужен TRUTH_READ
  subscribe(organizationId: string, sessionId: string, listener: (state: OperationState) => void): () => void;
}
export function toOperationWeather(state: Readonly<Record<string, number | null | undefined>>, at: string): OperationWeather;
export function afterSessionCreated(service: Pick<CommandSessionService, 'ensureOperation'>, organizationId: string, exerciseId: string, session: Readonly<{ id: string; commandMode: CommandMode | null }>): Promise<void>;
```

Правила:
- `exerciseDraftSource.load`: карточка и сеанс из `store`; редакция — по `session.scenarioRevisionId`; черновик — `validatePreparationDraft(payload.preparation)` с исходной картой из `revision.sealedArtifact.initialMap` вместо картографического поля черновика (запечатанная карта утверждена; незапечатанная редакция — `HttpError(409, 'revision_not_sealed', 'Редакция сценария не запечатана')`); `commandMode` — из сеанса; нет сеанса — `null`.
- `ensureOperation`: `commandMode == null` — `HttpError(409, 'not_command_session', 'Сеанс не запущен в режиме проведения')`; операция уже в хранилище — вернуть её; иначе `createOperation({ sessionId, mode, draft, seed: seed(sessionId) })` (seed по умолчанию — `sessionId`) и `operations.create`. Вызовы одной операции выполняются по очереди (цепочка промисов по ключу `organizationId/sessionId`); состояние держится в памяти и в хранилище, источник — хранилище. Ошибка `FirstFrameError` — `HttpError(422, 'first_frame_invalid', первая причина)`.
- `advance`: `ensureOperation`, затем предзагрузка погоды по часам в `(now, untilAt]` через `weather(snapshotId, hourStart, center)` (кэш по часу; `null` — сэмплер возвращает `null`), `advanceOperation(state, untilAt, 5, sampler)`, `operations.save(…, state.journal.length до хода)`, уведомление подписчиков.
- `projection`: сторона по правилам — `requestedSide` не из `scenario.sides` — `HttpError(422, 'invalid_side', 'Укажите сторону операции')`; участник со стороной (`actor.sideId !== null`) читает только её (чужая — `HttpError(403, 'forbidden', '403: Действие недоступно')`); участник без стороны — только с `TRUTH_READ` и обязан указать сторону. Ответ — `projectSide`.
- `truth`: нужен `TRUTH_READ`, иначе 403.
- `toOperationWeather`: `precipitation` → `precipitationMmH`, `visibility` (м) → `visibilityKm` (÷ 1000), `temperature` → `temperatureC`, `windSpeed` → `windMps`, `soilMoisture` → `soilMoisture`; `null`/`undefined` → `null`. Единицу осадков исполнитель сверяет по `WEATHER_FIELDS` в `packages/core/src/weather.ts` и разделу «Карта и погода» `docs/system.md`; при другой единице — перевод в мм/ч в этой функции.
- Допуск (`assertCommandModeAllowed`): после проверок части 01 — `firstFrameIssues(preparation как PreparationDraft)`; первая причина — `ExerciseStoreError('VALIDATION', 'Сценарий не готов к проведению: {причина}')`.
- Маршрут `POST …/sessions`: после `store.createSession` при `session.commandMode !== null` вызывается `onSessionCreated(actor, session)`; опция необязательна.

- [ ] **Step 1: Write the failing tests**

`services/kshvi/tests/command-session-service.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { CommandSessionService, type CommandActor, type CommandDraftSource } from '../src/command/command-session-service';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';
import { AT, fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';

const SESSION = '0f7a6c1e-3f0a-4a53-9d3c-0d3d9f6d6a01';
const source = (commandMode: 'TEAM_VS_COMPUTER' | null = 'TEAM_VS_COMPUTER'): CommandDraftSource => ({ load: async () => ({ commandMode, draft: fixtureDraft() }) });
const actor = (patch: Partial<CommandActor> = {}): CommandActor => ({ userId: 'u', organizationId: 'org', activeRole: 'COMMANDER', sideId: 'red', authorities: ['projection:read'], ...patch });
const make = (options: { commandMode?: 'TEAM_VS_COMPUTER' | null; operations?: InMemoryCommandOperationStore; weather?: any } = {}) =>
  new CommandSessionService({ source: source(options.commandMode === undefined ? 'TEAM_VS_COMPUTER' : options.commandMode), operations: options.operations ?? new InMemoryCommandOperationStore(), weather: options.weather });
const at = (m: number) => new Date(Date.parse(AT) + m * 60_000).toISOString();

describe('сервис сеанса проведения', () => {
  it('создаёт операцию один раз и возвращает её же при повторе', async () => {
    const operations = new InMemoryCommandOperationStore();
    const service = make({ operations });
    const first = await service.ensureOperation('org', 'ex', SESSION);
    expect(await service.ensureOperation('org', 'ex', SESSION)).toEqual(first);
    expect(await operations.load('org', SESSION)).toEqual(first);
  });
  it('сеанс без режима проведения и неготовый первый кадр отклоняются русской причиной', async () => {
    await expect(make({ commandMode: null }).ensureOperation('org', 'ex', SESSION)).rejects.toMatchObject({ status: 409, code: 'not_command_session' });
    const draft = fixtureDraft();
    const bad = { ...draft, forces: draft.forces.map(f => f.id === 'r-div-1' ? { ...f, position: { ...f.position, geometry: { status: 'UNKNOWN' as const, reason: 'нет' } } } : f) };
    const service = new CommandSessionService({ source: { load: async () => ({ commandMode: 'TEAM_VS_COMPUTER' as const, draft: bad }) }, operations: new InMemoryCommandOperationStore() });
    await expect(service.ensureOperation('org', 'ex', SESSION)).rejects.toMatchObject({ status: 422, code: 'first_frame_invalid' });
  });
  it('advance сохраняет ход, новый экземпляр сервиса продолжает с места остановки', async () => {
    const operations = new InMemoryCommandOperationStore();
    const first = await make({ operations }).advance('org', 'ex', SESSION, at(30));
    expect(first.clock.now).toBe(at(30));
    const second = await make({ operations }).advance('org', 'ex', SESSION, at(60));
    expect(second.clock.tick).toBe(12);
    expect(second.journal.slice(0, first.journal.length)).toEqual(first.journal);
  });
  it('погода берётся из источника по часам и попадает в состояние', async () => {
    const weather = async (_snapshot: string, hour: string) => ({ at: hour, temperatureC: 1, windMps: 2, precipitationMmH: 7, visibilityKm: 2, soilMoisture: 0.5 });
    const state = await make({ weather }).advance('org', 'ex', SESSION, at(10));
    expect(state.weather?.precipitationMmH).toBe(7);
  });
  it('проекция: своя сторона; чужая — 403; без стороны — только с TRUTH_READ; неизвестная сторона — 422', async () => {
    const service = make();
    expect((await service.projection(actor(), 'ex', SESSION, null)).sideId).toBe('red');
    expect((await service.projection(actor(), 'ex', SESSION, 'red')).sideId).toBe('red');
    await expect(service.projection(actor(), 'ex', SESSION, 'blue')).rejects.toMatchObject({ status: 403 });
    await expect(service.projection(actor({ sideId: null }), 'ex', SESSION, 'blue')).rejects.toMatchObject({ status: 403 });
    expect((await service.projection(actor({ sideId: null, authorities: ['projection:read', 'TRUTH_READ'] }), 'ex', SESSION, 'blue')).sideId).toBe('blue');
    await expect(service.projection(actor(), 'ex', SESSION, 'green')).rejects.toMatchObject({ status: 422, code: 'invalid_side' });
  });
  it('истина — только с TRUTH_READ', async () => {
    const service = make();
    await expect(service.truth(actor(), 'ex', SESSION)).rejects.toMatchObject({ status: 403 });
    expect((await service.truth(actor({ authorities: ['TRUTH_READ'] }), 'ex', SESSION)).sessionId).toBe(SESSION);
  });
  it('подписчик получает состояние после хода; отписка работает', async () => {
    const service = make();
    const ticks: number[] = [];
    const off = service.subscribe('org', SESSION, state => ticks.push(state.clock.tick));
    await service.advance('org', 'ex', SESSION, at(10));
    off();
    await service.advance('org', 'ex', SESSION, at(20));
    expect(ticks).toEqual([2]);
  });
});
```

`services/kshvi/tests/command-first-frame-gate.test.ts`:

```ts
import { referenceCommandScenario, REFERENCE_MARKER_IDS } from '@def-ops/kshvi/command';
import { expect, it } from 'vitest';
import { assertCommandModeAllowed } from '../src/command/command-mode-gate';
import { AT, fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';

const preparation = (mutate = (forces: any[]) => forces) => {
  const draft = fixtureDraft();
  return { ...draft, forces: mutate(draft.forces as any[]), initialMap: { ...draft.initialMap, markers: Object.values(REFERENCE_MARKER_IDS).map(id => ({ id })) }, command: { ...referenceCommandScenario(AT), directions: draft.command!.directions, objectives: draft.command!.objectives } } as never;
};

it('сценарий с силой без позиции не готов — причина первого кадра названа', () => {
  const broken = preparation(forces => forces.map(f => f.id === 'r-div-1' ? { ...f, identity: { ...f.identity, type: 'Дивизия-1' }, position: { ...f.position, geometry: { status: 'UNKNOWN', reason: 'нет' } } } : f));
  expect(() => assertCommandModeAllowed(broken, 'TEAM_VS_COMPUTER')).toThrow('Сценарий не готов к проведению: У силы «Дивизия-1» нет известной позиции на исходной карте');
});
it('полный первый кадр допускается', () => {
  expect(() => assertCommandModeAllowed(preparation(), 'TEAM_VS_COMPUTER')).not.toThrow();
});
```

`services/kshvi/tests/command-operation-weather.test.ts`:

```ts
import { expect, it } from 'vitest';
import { toOperationWeather } from '../src/command/operation-weather';

it('погода ядра переводится в единицы модели; неизвестное остаётся null', () => {
  expect(toOperationWeather({ visibility: 15000, precipitation: 2, temperature: 10, windSpeed: 3, soilMoisture: 0.25 }, '2030-01-01T06:00:00Z'))
    .toEqual({ at: '2030-01-01T06:00:00Z', visibilityKm: 15, precipitationMmH: 2, temperatureC: 10, windMps: 3, soilMoisture: 0.25 });
  expect(toOperationWeather({ visibility: null }, 'x')).toMatchObject({ visibilityKm: null, precipitationMmH: null });
});
```

Тест допуска полагается на то, что `preparation` в `assertCommandModeAllowed` проходит проверки части 01 (`commandScenarioReadiness`); если в эталоне части 01 готовность требует иных знаков или направлений, исполнитель подгоняет `preparation(...)` под её фактические требования, не меняя проверяемую причину.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-session-service.test.ts services/kshvi/tests/command-first-frame-gate.test.ts services/kshvi/tests/command-operation-weather.test.ts`
Expected: FAIL — нет модулей сервиса.

- [ ] **Step 3: Implement `CommandSessionService`, `exerciseDraftSource`, `toOperationWeather`, допуск по первому кадру, хук `onSessionCreated`.**

- [ ] **Step 4: Add the hook test** в `services/kshvi/tests/command-session-service.test.ts`. Хук — отдельная функция, чтобы проверять её без HTTP:

```ts
import { afterSessionCreated } from '../src/command/command-session-service';

it('после создания сеанса операция строится только при режиме проведения', async () => {
  const operations = new InMemoryCommandOperationStore();
  const service = make({ operations });
  await afterSessionCreated(service, 'org', 'ex', { id: SESSION, commandMode: null });
  expect(await operations.load('org', SESSION)).toBeNull();
  await afterSessionCreated(service, 'org', 'ex', { id: SESSION, commandMode: 'TEAM_VS_COMPUTER' });
  expect((await operations.load('org', SESSION))?.sessionId).toBe(SESSION);
});
```

`afterSessionCreated(service: Pick<CommandSessionService, 'ensureOperation'>, organizationId: string, exerciseId: string, session: Readonly<{ id: string; commandMode: CommandMode | null }>): Promise<void>` — зовёт `ensureOperation`, только если `commandMode !== null`. Маршрут `POST …/sessions` вызывает `onSessionCreated(actor, session)`, а `app.ts` подключает его как `(actor, session) => afterSessionCreated(command, actor.organizationId, exerciseId, session)`; существующие тесты `exercises.test.ts` обязаны остаться зелёными (параметр необязательный).

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-session-service.test.ts services/kshvi/tests/command-first-frame-gate.test.ts services/kshvi/tests/command-operation-weather.test.ts services/kshvi/tests/command-mode-gate.test.ts services/kshvi/tests/command-session-start.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add services/kshvi/src/command services/kshvi/src/http/exercise-routes.ts services/kshvi/tests
git commit -m "КШВИ: сервис сеанса проведения — создание операции, ход, проекции и допуск по первому кадру"
```

---

### Task 16: HTTP-проекция, поток SSE и подключение в приложение

**Files:**
- Create: `services/kshvi/src/command/command-routes.ts`
- Modify: `services/kshvi/src/app.ts` (`BuildRouterOptions.command?: CommandSessionService`, `registerCommandRoutes`, `onSessionCreated` для `registerExerciseRoutes`), `services/kshvi/src/main.ts`, `services/kshvi/src/persistence.ts` (`commandOperations`), `services/kshvi/src/auth/development-account.ts` (роли командующих сторон)
- Test: `services/kshvi/tests/command-routes.test.ts`, дополнение `services/kshvi/tests/command-roles.test.ts`

**Interfaces:**
- Consumes: `CommandSessionService` (задача 15), `routeParticipant`, `routeHandler`, `KSHVI_ROUTE_PREFIX`.
- Produces:
  - `registerCommandRoutes(router: Router, options: { sessions: SessionManager; command: CommandSessionService }): void`;
  - `GET /kshvi/exercises/:id/sessions/:sessionId/command/projection?side=` — `SideProjection`;
  - `GET /kshvi/exercises/:id/sessions/:sessionId/command/stream?side=` — SSE, событие `projection` (`id: {clock.tick}`, данные — полная `SideProjection`): сразу после подключения и после каждого хода (`CommandSessionService.subscribe`).
  - `createKshviPersistence` возвращает дополнительно `commandOperations: CommandOperationStore` (`PgCommandOperationStore` при `DATABASE_URL`, иначе `InMemoryCommandOperationStore`).
  - Учётная запись разработки получает роли `{ id: 'local-commander-red-role', role: 'COMMANDER', sideId: 'red', authorities: COMMANDER_AUTHORITIES }` и `{ id: 'local-commander-blue-role', role: 'COMMANDER', sideId: 'blue', authorities: COMMANDER_AUTHORITIES }`: без назначенной стороны (`local-commander-role` части 01) роль не читает проекцию. Уже созданная локальная учётная запись новых ролей не получает (`ensureDevelopmentAccount` не трогает существующую) — на стенде её пересоздают.

Правила: полномочие маршрутов — `projection:read` (`routeParticipant(ctx, sessions, 'projection:read')`); сторона — `ctx.query.get('side')`, остальная проверка стороны — в `CommandSessionService.projection`; в потоке при каждой отправке участник проходит проверку заново, при потере прав — событие `revoked` и закрытие потока. Сырое `OperationState` ни один маршрут не возвращает. В `main.ts`: `new CommandSessionService({ source: exerciseDraftSource(persistence.exerciseStore), operations: persistence.commandOperations, weather })`, где `weather` — `environmentStore.load(snapshotId)` → `environmentProvider.weatherAtOperational(snapshot, { lon, lat, operationalAt })` → `toOperationWeather(state, at)` (`null` при `state === null`); `onSessionCreated` вызывает `command.ensureOperation`.

- [ ] **Step 1: Write the failing tests** в `services/kshvi/tests/command-routes.test.ts` (вход — по образцу `official-command-sse.test.ts`: `SessionManager` + `createAccount` с ролями + `login` + `selectRole`; сервис — `createService({ router })`)

```ts
import { createService, Router } from '@def-ops/service-kit';
import { afterEach, describe, expect, it } from 'vitest';
import { InMemorySessionStore, SessionManager } from '../src/auth/sessions';
import { COMMANDER_AUTHORITIES, STAFF_OFFICER_AUTHORITIES } from '../src/auth/command-roles';
import { CommandSessionService } from '../src/command/command-session-service';
import { registerCommandRoutes } from '../src/command/command-routes';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';
import { AT, fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';

const SESSION = '0f7a6c1e-3f0a-4a53-9d3c-0d3d9f6d6a01';
const base = `/kshvi/exercises/ex-1/sessions/${SESSION}/command`;
const services: Array<ReturnType<typeof createService>> = [];
const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
afterEach(async () => { for (const r of readers) await r.cancel().catch(() => undefined); readers.length = 0; while (services.length) await services.pop()?.close(); });

async function setup(commandMode: 'TEAM_VS_COMPUTER' | null = 'TEAM_VS_COMPUTER') {
  const sessions = new SessionManager({ store: new InMemorySessionStore() });
  const roles: Array<[string, string | null, readonly string[]]> = [['red', 'red', COMMANDER_AUTHORITIES], ['blue', 'blue', COMMANDER_AUTHORITIES], ['staff', 'red', STAFF_OFFICER_AUTHORITIES], ['free', null, COMMANDER_AUTHORITIES], ['none', 'red', ['exercise:read']]];
  const tokens: Record<string, string> = {};
  for (const [user, sideId, authorities] of roles) {
    await sessions.createAccount({ userId: user, username: user, password: 'secret123', organizationId: 'org', roles: [{ id: `role-${user}`, role: 'COMMANDER', sideId, authorities: [...authorities] }] });
    const login = await sessions.login(user, 'secret123');
    await sessions.selectRole(login.token, `role-${user}`);
    tokens[user] = login.token;
  }
  const command = new CommandSessionService({ source: { load: async () => ({ commandMode, draft: fixtureDraft() }) }, operations: new InMemoryCommandOperationStore() });
  const router = new Router();
  registerCommandRoutes(router, { sessions, command });
  const service = createService({ name: 'kshvi-command-test', version: '0', port: 0, router });
  services.push(service);
  const port = await service.listen();
  const get = (path: string, user?: string) => fetch(`http://127.0.0.1:${port}${base}${path}`, { headers: user ? { Authorization: `Bearer ${tokens[user]}` } : {} });
  return { command, get };
}
async function frames(reader: ReadableStreamDefaultReader<Uint8Array>, count: number): Promise<string[]> {
  const decoder = new TextDecoder(); let buffer = ''; const out: string[] = [];
  while (out.length < count) {
    const cut = buffer.indexOf('\n\n');
    if (cut >= 0) { const frame = buffer.slice(0, cut); buffer = buffer.slice(cut + 2); if (frame.includes('event: projection')) out.push(frame); continue; }
    const { done, value } = await reader.read();
    if (done) throw new Error('SSE закрылся');
    buffer += decoder.decode(value, { stream: true });
  }
  return out;
}

describe('проекция по HTTP', () => {
  it('своя сторона читается; ответ без чужой истины', async () => {
    const { get } = await setup();
    const response = await get('/projection?side=red', 'red');
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ sideId: 'red', sessionId: SESSION, status: 'RUNNING' });
    for (const forbidden of ['СЕКРЕТ', 'b-brig-1', '"isFalse"', '"journal"', '"scenario"']) expect(text).not.toContain(forbidden);
    expect((await get('/projection', 'staff')).status).toBe(200);
  });
  it('чужая сторона, роль без стороны, без права и без входа отклоняются', async () => {
    const { get } = await setup();
    expect((await get('/projection?side=blue', 'red')).status).toBe(403);
    expect((await get('/projection?side=red', 'free')).status).toBe(403);
    expect((await get('/projection?side=red', 'none')).status).toBe(403);
    expect((await get('/projection?side=red')).status).toBe(401);
  });
  it('неизвестная сторона — 422, сеанс без режима проведения — 409', async () => {
    expect((await (await setup()).get('/projection?side=green', 'red')).status).toBe(422);
    expect((await (await setup(null)).get('/projection?side=red', 'red')).status).toBe(409);
  });
});

describe('поток SSE', () => {
  it('сразу отдаёт проекцию, после хода — новую; поток красных не содержит истины синих', async () => {
    const { get, command } = await setup();
    const response = await get('/stream?side=red', 'red');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const reader = response.body!.getReader(); readers.push(reader);
    const [first] = await frames(reader, 1);
    expect(first).toContain('id: 0');
    await command.advance('org', 'ex-1', SESSION, new Date(Date.parse(AT) + 10 * 60_000).toISOString());
    const [second] = await frames(reader, 1);
    expect(second).toContain('id: 2');
    for (const frame of [first!, second!]) for (const forbidden of ['СЕКРЕТ', 'b-brig-1', '"isFalse"', 'agent.intent']) expect(frame).not.toContain(forbidden);
  });
  it('чужую сторону поток не открывает', async () => {
    const { get } = await setup();
    expect((await get('/stream?side=blue', 'red')).status).toBe(403);
  });
});
```

Дополнение `services/kshvi/tests/command-roles.test.ts`:

```ts
it('учётная запись разработки получает роли командующих красных и синих', async () => {
  const sessions = new SessionManager({ store: new InMemorySessionStore() });
  await ensureDevelopmentAccount(sessions, { KSHVI_DEVELOPMENT_AUTH: '1' });
  const [account] = await sessions.listAccounts('default');
  const sides = account!.roles.filter(role => role.role === 'COMMANDER').map(role => String(role.sideId)).sort();
  expect(sides).toEqual(['blue', 'null', 'red']);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-routes.test.ts services/kshvi/tests/command-roles.test.ts`
Expected: FAIL — нет модуля `command-routes`; нет ролей сторон.

- [ ] **Step 3: Implement `registerCommandRoutes`, роли разработки, подключение в `app.ts`, `persistence.ts`, `main.ts`.**

SSE: заголовки как в `services/kshvi/src/http/sse.ts` (`text/event-stream; charset=utf-8`, `cache-control: no-cache, no-transform`, `x-accel-buffering: no`, `retry: 1000`); отправка после `subscribe`-уведомления сериализуется очередью, чтобы кадры не перемешивались; при закрытии соединения — отписка.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-routes.test.ts services/kshvi/tests/command-roles.test.ts services/kshvi/tests/official-command-sse.test.ts services/kshvi/tests/exercises.test.ts && npm run typecheck 2>&1 | tail -3`
Expected: PASS; typecheck без ошибок.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src services/kshvi/tests/command-routes.test.ts services/kshvi/tests/command-roles.test.ts
git commit -m "КШВИ: HTTP-проекция и SSE-поток операции для участника своей стороны"
```

---

### Task 17: Нормативы и допущения новых правил модели

**Files:**
- Modify: `packages/sim/data/rules/norms.json` — семь строк `kshvi-operation-*` в массиве `modernEnvironment`
- Test: `packages/kshvi/tests/command-operation-norms.test.ts`

**Interfaces:**
- Consumes: `OPERATION_COEFFICIENTS` (задача 2).
- Produces: строки `kshvi-operation-step`, `-first-frame`, `-movement`, `-combat`, `-supply`, `-comms`, `-knowledge` — по одной на секцию `OPERATION_COEFFICIENTS` (кроме `assumptionId`).

Почему `modernEnvironment`, а не `norms`: строки массива `norms` измеряются в прогонах переигровки через `measureParam` в `packages/sim/src/norms.ts`, выражение `measure.expr` обязано читаться этой функцией, а `packages/sim/tests/norms.test.ts` сверяет `norms` с сидом базы знаний; правила модели проведения лежат в другом пакете и этой проверки не проходят. `modernEnvironment` — место правил современной среды (как строки `modern-weather-*`): их не читают `sim:norms`, `kb:seed` и `model:index`, значения сверяет тест этой задачи. Формат строки — как у существующих `modern-*`: `id`, `kind: "assumption"`, `module`, `title`, `source`, `description`, `limitations` плюс `parameters`.

Шаблон строки (значения `parameters` — точные копии секций `OPERATION_COEFFICIENTS` через JSON):

```json
{
  "id": "kshvi-operation-movement",
  "kind": "assumption",
  "module": "packages/kshvi/src/command/operation/systems/movement.ts",
  "title": "Скорость марша частей в операции проведения (учебное допущение)",
  "source": "Учебное допущение OP-COMMAND-V1",
  "parameters": { "...": "секция movement из OPERATION_COEFFICIENTS" },
  "description": "Км за шаг = v_базовая(род) × k_уровень × k_местность × k_погода × k_состояние × часы; форма как у advanceMovement; топливо списывается 1:1 с путём.",
  "limitations": "Только моделируемые силы проведения КШВИ; эмпирическая калибровка не выполнена"
}
```

Для остальных строк `module` и `description`: `step` → `operation/advance.ts` (шаг 5 мин, журнал и повтор); `first-frame` → `operation/first-frame.ts` (уровни, остаток численности, сворачивание батальонов, соответствие родов, состояния техники, запасы); `combat` → `systems/combat.ts` (формула доли потерь, мощность, соотношение 1 : 3 убитых и раненых, 2 : 1 техники, радиусы); `supply` → `systems/supply.ts` (радиус 80 км, скорости подвоза); `comms` → `systems/comms.ts` (дальности связи, задержки звеньев); `knowledge` → `systems/knowledge.ts` (радиусы обнаружения, вероятность, ложные донесения, старение).

- [ ] **Step 1: Write the failing test** в `packages/kshvi/tests/command-operation-norms.test.ts`

```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OPERATION_COEFFICIENTS } from '../src/command';

const norms = JSON.parse(readFileSync(new URL('../../sim/data/rules/norms.json', import.meta.url), 'utf8')) as { modernEnvironment: Array<Record<string, unknown>> };
const rows = norms.modernEnvironment.filter(row => String(row.id).startsWith('kshvi-operation-'));
const { assumptionId, ...sections } = OPERATION_COEFFICIENTS;

describe('нормативы и допущения модели операции', () => {
  it('на каждую секцию коэффициентов — ровно одна строка-допущение', () => {
    const wanted = Object.keys(sections).map(key => `kshvi-operation-${key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`).sort();
    expect(rows.map(row => row.id).sort()).toEqual(wanted);
    expect(rows).toHaveLength(7);
  });
  it('числа строки равны числам кода; источник — допущение OP-COMMAND-V1; пределы применимости названы', () => {
    for (const [key, section] of Object.entries(sections)) {
      const row = rows.find(item => item.id === `kshvi-operation-${key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`)!;
      expect(row.kind, String(row.id)).toBe('assumption');
      expect(row.source, String(row.id)).toContain(assumptionId);
      expect(row.parameters, String(row.id)).toEqual(JSON.parse(JSON.stringify(section)));
      expect(String(row.limitations)).toContain('калибровка не выполнена');
      expect(String(row.module)).toMatch(/^packages\/kshvi\/src\/command\/operation\//);
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/kshvi/tests/command-operation-norms.test.ts`
Expected: FAIL — строк `kshvi-operation-*` нет.

- [ ] **Step 3: Добавить семь строк в `modernEnvironment`** (после последней строки `modern-weather-*`); `parameters` вставить копией JSON секции.

- [ ] **Step 4: Проверить, что остальные проверки норм не затронуты**

Run: `npx vitest run packages/kshvi/tests/command-operation-norms.test.ts packages/sim/tests/norms.test.ts && npm run sim:norms 2>&1 | tail -3`
Expected: тесты PASS; `sim:norms` завершается без ошибок и печатает итог нормативов.

Run: `npm run model:index 2>&1 | tail -2 && npm run kb:seed 2>&1 | tail -2 && git status --short packages/knowledge/data`
Expected: `packages/knowledge/data/model-index.json` и `seed.json` не изменились (пустой вывод `git status`). Если изменились — закоммитить вместе с этой задачей и прогнать `npx vitest run packages/knowledge`.

- [ ] **Step 5: Commit**

```bash
git add packages/sim/data/rules/norms.json packages/kshvi/tests/command-operation-norms.test.ts
git commit -m "КШВИ: допущения OP-COMMAND-V1 для правил модели операции в norms.json"
```

---

### Task 18: Описание системы и полная проверка

**Files:**
- Modify: `docs/system.md` — новый подраздел о модели операции проведения рядом с описанием вкладки «Проведение» (найти: `rg -n "Вкладка «Проведение»" docs/system.md`); номера разделов и ссылки на них проверить после вставки
- Modify: `docs/system.pdf`, `docs/system.docx`

Снимки экрана не переснимаются: интерфейс в этой части не менялся.

- [ ] **Step 1: Update `docs/system.md`**

Подраздел «Модель операции проведения» (без дат, без упоминаний ассистента и служебных названий веток): что строит сервер при старте сеанса с режимом проведения (единицы стратегического уровня из подготовки, батальоны внутри частей, правила численности, причины отказа по-русски); ход времени шагом 5 оперативных минут и состав систем (часы, движение, бой, подвоз, связь, осведомлённость) с формулами и коэффициентами из `OPERATION_COEFFICIENTS` (как учебные допущения `OP-COMMAND-V1`); журнал фактов и повтор по нему; проекция стороны и что в неё не попадает; базовые показатели и почему остальные «неизвестно»; хранение (`command_operations`, `command_facts`, миграция 012); маршруты `GET …/command/projection` и `…/command/stream` с правилами доступа по стороне. Числа коэффициентов брать из `packages/kshvi/src/command/operation/coefficients.ts`, не по памяти.

- [ ] **Step 2: Собрать PDF и Word**

Run: `npm run docs:system 2>&1 | tail -3`
Expected: строки `PDF:` и `Word:` с путями `docs/system.pdf` и `docs/system.docx` (при необходимости задать `CHROMIUM_PATH`).

- [ ] **Step 3: Полная проверка**

Run: `npm run typecheck 2>&1 | tail -3 && npm test 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: typecheck без ошибок; `Test Files` и `Tests` без `failed`. Упали тесты — смотреть только упавшие.

- [ ] **Step 4: Commit**

```bash
git add docs/system.md docs/system.pdf docs/system.docx
git commit -m "КШВИ: описание модели операции проведения, хода, журнала и проекций стороны"
```

---

## Покрытие спецификации

| Этап спецификации | Задача |
|---|---|
| 1. Состав первого кадра стороны | 3, 4, 12 |
| 2. Отделение скрытого | 4 (`ownScenarioView`, `HIDDEN_FROM_OTHER_SIDE`), 12 |
| 10в. Структура группировки, батальоны внутри частей | 3 |
| 11. Единое состояние мира, проекции | 1, 4, 12 |
| 12. Оперативное время | 5 |
| 13. Движение с местностью и погодой | 6 |
| 14. Бой и потери | 7 |
| 15. Расход и подвоз | 6 (топливо), 7 (боезапас), 8 |
| 16. Связь, задержка доведения | 9 |
| 17. Разведка и осведомлённость | 10 |
| 18. Проекция стороны | 12, 15, 16 |
| 19. Журнал фактов, воспроизводимость | 1, 5, 13, 14 |
| 20. Нормативы и допущения | 2, 17, 18 |
| Хранение, сервис, HTTP, SSE | 14, 15, 16 |

## Договор для следующих частей

- Часть 03 вставляет `scheduler`, `reports`, `checkpoints`, `completion` в `OPERATION_SYSTEMS` на места из общего плана; факт `completed` с `reason: 'TIME_UP'` пишет система `clock` этой части, остальные условия окончания — часть 03.
- Часть 04 регистрирует `FactApplier` для фактов `decision.*` и `area.bounds` в `OPERATION_FACT_APPLIERS`, дополняет `decisions/types.ts`, использует `commsDeliveryDelayMinutes` и `movementSpeedKmh`, ставит `CommandUnit.route` и `speedKmh`; устанавливает ключ `activeDecisionId`.
- Часть 05 пишет в `terrain.zones`, `sky.areas`, `commsJam`, `weather`, вызывает `upsertContact` для спутника, радио и обмана и сужает видимость `terrain`/`sky` в `projectSide`.
- Часть 06 вставляет систему `morale` после `comms`, подключает `k_состояние` в `movementSpeedKmh` и множитель потерь в `combatSystem`.
- Часть 07 использует `projectSide` для картины агента, пишет `agent.intent` в журнал (в проекцию стороны не попадает).
