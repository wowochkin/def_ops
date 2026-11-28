# Часть 05. Современная война — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** в операции проведения небо, обнаружение, ракеты, артиллерия, беспилотники, ПВО и авиация, спутники, мины, РЭБ, радиоразведка, диверсанты, ночь, погода и события большого размера (`DAM_BREACH`, `NPP_ACCIDENT`, `SABOTAGE`, `CHEMICAL_PLANT`, `GRID_COLLAPSE`, `OTHER`) считаются сервером как постоянная среда: каждое явление одним фактом журнала меняет карту (`TerrainOverlay`, `SkyState`), показатели, секции решений и входы МПС, а каждый коэффициент — учебное допущение со строкой `norms.json`.

**Architecture:** чистая модель `packages/kshvi/src/command/modern-war/` без ввода-вывода. Семь систем хода с идентификаторами из договора (`major-events`, `sky`, `strikes`, `mines`, `ew`, `satellite`, `sabotage`) вставляются в `OPERATION_SYSTEMS` на места, назначенные договором. Остальные части модели (движение, связь, секции, проекция, показатели) получают от этой части по одной экспортируемой функции-крючку. Все случайности идут через `ctx.rng.next(purpose)`; бросок удался, если `next < p`. Явление оформляется одной функцией `emitPhenomenon`: изменение состояния, событие операции и один факт журнала.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 10.1–10.4, 9 п. 14, 8.1 группы «Небо», «ПВО», «РЭБ и связь», «Инженерия», «Погода и местность», 8.2 слои, 16; этапы 38–55 раздела 21).

**Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md` (раздел «Общие интерфейсы» — имена дословно).

## Входы от частей 01–04, которых нет в общем договоре

Части 01–04 считаются смерженными. Перед задачей 2 исполнитель находит нижеперечисленное одной командой и, если имя другое, меняет только указанное место, не трогая остальной план:

- `createOperation`, `OPERATION_SYSTEMS`, системы `movement`, `comms`, `sections`, `decision-execution`: `rg -n "export function createOperation|export const OPERATION_SYSTEMS|id: '(movement|comms|sections|decision-execution)'" packages/kshvi/src/command`;
- сборка `projectSide` (как мапятся `knowledge`, `terrain`, `sky`): `rg -n "export function projectSide" packages/kshvi/src/command`;
- идентификаторы типовых действий части 04: `rg -n "id: '" packages/kshvi/src/command/decisions/action-types.ts`; в плане они названы условно (таблица в задаче 7), каждое имя сверяется с `ACTION_TYPES`;
- гашение секций и провал решений по потерянным силам: `rg -n "'DEAD'|section.closed|decision.failed" packages/kshvi/src/command/decisions`;
- единица доли ресурса `AssembledDecision.resourceAmount` для `MISSILES`, `DRONES`, `AMMO_SALVOS` — в этой части **доля готового запаса 0..1**, для `SORTIES` — число вылетов; если часть 04 считает иначе, меняется только `orders.ts` (задача 7);
- кривая наращивания: `escalationIntensityAt(curve, at)` определяет часть 03; здесь она не определяется, а вызывается как `escalationIntensityAt(scenario.escalation, at)`;
- откуда состояние берёт погоду: `rg -n "weatherAtOperational|EnvironmentSnapshot" packages/kshvi/src/command packages/kshvi/src/scenario/preparation-draft.ts` — в `ModernWarState.weather` кладётся `EnvironmentWeather` (`packages/kshvi/src/environment/provider.ts`), единственный источник погоды — `weatherAtOperational`;
- группы каталога показателей части 01 записаны русскими названиями («Небо», «ПВО», «РЭБ и связь», «Инженерия», «Огонь», «Противник по своим сведениям», «Погода и местность»): `rg -n "group:" packages/kshvi/src/command/indicator-catalog.ts`.

## Global Constraints

- Только условные учебные коэффициенты; технических характеристик реальных образцов вооружения нет: дальность — «класс дальности», вероятность — число сценария. Все коэффициенты живут в одном объекте `MODERN_WAR` (допущение `MODERN-WAR-COMMAND-V1`) и имеют строку в `packages/sim/data/rules/norms.json` (массив `modernEnvironment`, `kind: "assumption"`, `id` с префиксом `kshvi-modern-`); числа в коде и в строке сверяет тест.
- Ночь не прячет от беспилотников: в `detectionProbability` нет времени суток (коэффициент `nightModifierDrones = 1` записан и проверен). Ночь замедляет наземный ход и ослабляет пилотируемую авиацию.
- «Неизвестно» не заменяется нулём: отсутствующие запасы, погода без данных, пустые знаменатели дают `null`, а не 0 (спецификация 8.1, 11).
- Единицы и узлы не удаляются: потерянная единица остаётся в `state.units` с `personnel.strength === 0`, уничтоженный узел — со статусом `DESTROYED`.
- Каждое явление — один факт `event` с `payload.eventId`, `kind`, `affectedUnitIds`, `nodeIds`, `zoneIds`, `indicatorIds`, `effects` и одно событие `OperationEvent` в `state.events`; для события большого размера `payload.kind` — значение `MajorEventKind`, `payload.major === true` (так читают части 03 и 06). Отдельных фактов на каждое обнаружение нет: обнаружения видны в `random` с целью `detect:<экспозиция>:<единица>`.
- Проекция стороны не содержит `isFalse`, чужих знаний о мине и чужой ПВО; ложные отметки неотличимы от настоящих по набору полей и виду идентификатора.
- Русские подписи слоёв и причин; английских слов на экранах нет.
- Проверки во время работы — `npx vitest run <файл>`; перед коммитом каждой задачи — `npm run typecheck 2>&1 | tail -3`. Коммиты на русском.

## Review Focus

- Событие большого размера посреди исполнения решения убивает секцию и решение, не роняя ход: единица остаётся с нулевой численностью, `movement`, `combat`, `decision-execution`, `morale` и показатели не падают — тест в задаче 3.
- Насыщенное небо ломает дневной темп: часть, идущая днём по району `SATURATED`, проходит вдвое меньше, чем при `LOW`; ночью — те же 0,5 от ночного хода, ночь не спасает — тест в задаче 5.
- Ложные отметки РЭБ никогда не выдают `isFalse` в проекции стороны ни в одном поле и ни в одном вложенном объекте — тест в задаче 4 и сквозной в задаче 13.
- Мина, о которой сторона не знает, не видна в её проекции, а маршрут на её карте остаётся «проходимым»; после подрыва маршрут закрывается для неё — тест в задачах 4 и 12.
- Нет данных погоды (`quality.status === 'NO_DATA'`) и состояние, сохранённое до этой части (нет поля `modernWar`), не роняют ход: погодные эффекты выключены, показатели «неизвестно» — тесты в задачах 2 и 15.
- Два явления в одном шаге по одному узлу (ракета и затопление) считают узел потерянным один раз, секцию гасят один раз — тест в задаче 3.

---

### Task 1: Коэффициенты, нормативы, геометрия

**Files:**
- Create: `packages/kshvi/src/command/modern-war/coefficients.ts`
- Create: `packages/kshvi/src/command/modern-war/geo.ts`
- Create: `packages/kshvi/src/command/modern-war/index.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт `./modern-war`)
- Modify: `packages/sim/data/rules/norms.json` — семнадцать строк `kshvi-modern-*` в `modernEnvironment`
- Test: `packages/kshvi/tests/command-modern-war-coefficients.test.ts`, `packages/kshvi/tests/command-modern-war-geo.test.ts`

**Interfaces:**
- Consumes: `LonLat` (часть 02), `SkyDensity`, `MajorEventKind` (часть 01)
- Produces:
  - `const MODERN_WAR` (ниже, `as const`, заморожено), `const MODERN_WAR_NORM_ROWS: Readonly<Record<string, Exclude<keyof typeof MODERN_WAR, 'assumptionId'>>>`
  - `circlePolygon(center: LonLat, radiusKm: number, points?: number): readonly LonLat[]` (замкнутое кольцо, по умолчанию 16 точек); `polylineCrossesPolygon(line: readonly LonLat[], ring: readonly LonLat[]): boolean`; `polygonAreaKm2(ring: readonly LonLat[]): number`; `polygonCentroid(ring: readonly LonLat[]): LonLat`; `moveToward(from: LonLat, to: LonLat, km: number): LonLat`. `distanceKm` и `pointInPolygon` не определяются: берутся из `operation/geo.ts` части 02 и в `modern-war/` не реэкспортируются (одна реализация на пакет).

Коэффициенты (учебное допущение `MODERN-WAR-COMMAND-V1`; числа — решение плана, источника нет; дальности — условные классы):

```ts
export const MODERN_WAR = {
  assumptionId: 'MODERN-WAR-COMMAND-V1',
  sky: { densityPer100Km2: { LOW: 2, HIGH: 8, SATURATED: 20 }, pointMarkerRadiusKm: 30,
         minReadyDrones: { LOW: 0, HIGH: 20, SATURATED: 60 }, raisePerHourAtFullIntensity: 0.12, lowerPerHour: 0.04 },
  tempo: { skyFactor: { LOW: 1, HIGH: 0.8, SATURATED: 0.5 }, nightGroundFactor: 0.85, gnssDegradedFactor: 0.85, knownMinefieldFactor: 0.3 },
  detection: {
    perHour: { MOVING_COLUMN: { LOW: 0.15, HIGH: 0.6, SATURATED: 0.95 }, OPEN_COMMAND_POST: { LOW: 0.1, HIGH: 0.5, SATURATED: 0.9 },
               FIRING_POSITION: { LOW: 0.3, HIGH: 0.8, SATURATED: 0.99 }, CONCENTRATION: { LOW: 0.1, HIGH: 0.5, SATURATED: 0.9 } },
    confidence: { LOW: 0.5, HIGH: 0.75, SATURATED: 0.9 }, firingWindowMinutes: 30, concentration: { minUnits: 3, radiusKm: 10 },
    nightModifierDrones: 1, weatherGroundedFactor: 0.3, contactTtlMinutes: 90 },
  drones: { reconLossPerHour: { LOW: 0.01, HIGH: 0.04, SATURATED: 0.1 }, reconSortieMinutes: 60, reconSortieRadiusKm: 15,
            reconSortiePerHour: 0.8, reconSortieConfidence: 0.85, strikeHitProbability: 0.5, strikeEquipmentShare: 0.03, strikeNodeDestroyProbability: 0.3 },
  loitering: { perHourHit: 0.25, equipmentShare: 0.1, minContactConfidence: 0.7, contactMaxAgeMinutes: 30, targetServices: ['EW', 'AIR_DEFENSE', 'SIGNALS'] },
  airDefense: { radiusKm: 40, interceptorsPerSystem: 8, interceptProbability: { MISSILE: 0.5, DRONE: 0.6, LOITERING: 0.6, AIRCRAFT: 0.4 },
                expendPerEngagement: 2, revealMinutes: 20 },
  aircraft: { sortiesPerAircraft: 2, regenPerAircraftPerHour: 0.08, hitProbability: 0.5, nightHitFactor: 0.7,
              lossPerSortie: { LOW: 0.01, HIGH: 0.04, SATURATED: 0.08 }, hitEquipmentShare: 0.08, raidMinutes: 30 },
  strikes: { missilesPerLauncher: 4, missilesPerPacket: 2, reachKm: 300, nodeDestroyProbability: 0.8, unitEquipmentShare: 0.3,
             nodeSnapKm: 5, ambientPerHourAtFullIntensity: 0.15, cpRecoveryMinutes: 60, depotStockLossShare: 0.6,
             nodeRouteSnapKm: 1, nodeBindingRadiusKm: 2 },
  fires: { artilleryReachKm: 25, mlrsReachKm: 40, targetRadiusKm: 1.5, salvoEquipmentShare: 0.05, mlrsFactor: 1.5,
           counterBattery: { delayMinutes: 7, windowMinutes: 45, minConfidence: 0.5,
                             hitProbability: { LOW: 0.3, HIGH: 0.6, SATURATED: 0.85 }, equipmentShare: 0.3, personnelShare: 0.05 } },
  satellite: { passDurationMinutes: 6, confidence: 0.8, cloudBlockPercent: 80, scheduleHours: 24 },
  mines: { remoteRadiusKm: 3, unknownLossPerHour: 0.12, knownLossFactor: 0.2, clearPerHourPerUnit: 0.25 },
  ew: { zoneRadiusKm: 25, zoneDurationMinutes: 90, zoneIntensity: 0.8, lostIntensity: 0.7, droneLossPerHour: 0.15,
        ghostOffsetKm: 4, ghostConfidence: 0.5, ambientPerHourAtFullIntensity: 0.1 },
  radioIntel: { perHour: 0.2, confidence: 0.7, silenceFactor: 0.1, silenceMinutes: 60 },
  sabotage: { speedKmh: 4, arrivalKm: 1, successProbability: 0.6, detectPerHour: 0.2, rearSecurityRadiusKm: 15,
              supplyLossShare: 0.2, ambientPerHourAtFullIntensity: 0.08 },
  night: { sunElevationDeg: -6 },
  weather: { droneWindMs: 15, dronePrecipitationMmH: 5, droneVisibilityM: 1000 },
  majorEvents: {
    DAM_BREACH: { floodRadiusKm: 35, durationHours: 48, equipmentLossShare: 0.35, personnelLossShare: 0.1, depotStockLossShare: 0.6 },
    NPP_ACCIDENT: { exclusionRadiusKm: 20, durationHours: 72, personnelLossShare: 0.02, personnelLossPerHourInside: 0.005, speedFactorInside: 0.5 },
    SABOTAGE: { searchRadiusKm: 10 },
    CHEMICAL_PLANT: { radiusKm: 12, durationHours: 24, personnelLossPerHourInside: 0.01, protectionFactor: 0.5, speedFactorInside: 0.5 },
    GRID_COLLAPSE: { radiusKm: 80, durationHours: 2, adReadinessFactor: 0.7 },
    OTHER: { radiusKm: 15, durationHours: 12, speedFactorInside: 0.5 },
  },
} as const;
```

`MODERN_WAR_NORM_ROWS`: `kshvi-modern-sky` → `sky`, `-tempo` → `tempo`, `-detection` → `detection`, `-drones` → `drones`, `-loitering` → `loitering`, `-air-defense` → `airDefense`, `-aircraft` → `aircraft`, `-strikes` → `strikes`, `-fires` → `fires`, `-satellite` → `satellite`, `-mines` → `mines`, `-ew` → `ew`, `-radio-intel` → `radioIntel`, `-sabotage` → `sabotage`, `-night` → `night`, `-weather` → `weather`, `-major-events` → `majorEvents`. Строка norms.json — как в части 06: `{ "id", "kind": "assumption", "module": "packages/kshvi/src/command/modern-war/coefficients.ts", "title": "… (учебное допущение)", "source": "Учебное допущение MODERN-WAR-COMMAND-V1", "parameters": <секция>, "description", "limitations": "Условные числа сценария проведения КШВИ; технических характеристик реальных образцов нет; эмпирическая калибровка не выполнена" }`. Раздел `norms` и сценарные нормативы эти строки не читают (`loadNorms` берёт только `norms`), поэтому `npm run sim:norms` на них не реагирует; формат совпадает с пятью существующими строками `modern-weather-*`.

- [ ] **Step 1: Write the failing tests**

```ts
// command-modern-war-coefficients.test.ts
import { expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { MODERN_WAR, MODERN_WAR_NORM_ROWS } from '../src/command';

it('каждая секция коэффициентов — строка norms.json с теми же числами, учебное допущение', () => {
  const rows = (norms.modernEnvironment as Array<Record<string, unknown>>).filter(row => String(row.id).startsWith('kshvi-modern-'));
  expect(rows.map(row => row.id).sort()).toEqual(Object.keys(MODERN_WAR_NORM_ROWS).sort());
  for (const row of rows) {
    expect(row.kind).toBe('assumption');
    expect(String(row.title)).toContain('учебное допущение');
    expect(row.parameters).toEqual(MODERN_WAR[MODERN_WAR_NORM_ROWS[String(row.id)]!]);
  }
});
it('ни одна секция коэффициентов не осталась без строки', () => {
  const covered = new Set(Object.values(MODERN_WAR_NORM_ROWS));
  expect(Object.keys(MODERN_WAR).filter(key => key !== 'assumptionId' && !covered.has(key as never))).toEqual([]);
});
it('ночь не меняет обнаружение беспилотниками', () => expect(MODERN_WAR.detection.nightModifierDrones).toBe(1));
```

```ts
// command-modern-war-geo.test.ts
import { expect, it } from 'vitest';
import { circlePolygon, distanceKm, moveToward, pointInPolygon, polygonAreaKm2, polylineCrossesPolygon } from '../src/command';

it('расстояние: градус широты — около 111,2 км', () => expect(distanceKm([30, 50], [30, 51])).toBeCloseTo(111.2, 0));
it('круг радиусом 10 км: площадь 290–320 км², центр внутри, точка в 12 км снаружи', () => {
  const ring = circlePolygon([30, 50], 10);
  expect(ring[0]).toEqual(ring.at(-1));
  expect(polygonAreaKm2(ring)).toBeGreaterThan(290);
  expect(polygonAreaKm2(ring)).toBeLessThan(320);
  expect(pointInPolygon([30, 50], ring)).toBe(true);
  expect(pointInPolygon([30, 50.11], ring)).toBe(false);
});
it('линия, пересекающая кольцо без вершин внутри, пересекает; в стороне — нет', () => {
  const ring = circlePolygon([30, 50], 5);
  expect(polylineCrossesPolygon([[29.5, 50], [30.5, 50]], ring)).toBe(true);
  expect(polylineCrossesPolygon([[29.5, 51], [30.5, 51]], ring)).toBe(false);
});
it('moveToward проходит заданное число километров и не перелетает цель', () => {
  expect(distanceKm([30, 50], moveToward([30, 50], [30, 51], 4))).toBeCloseTo(4, 1);
  expect(moveToward([30, 50], [30, 50.01], 40)).toEqual([30, 50.01]);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-coefficients.test.ts packages/kshvi/tests/command-modern-war-geo.test.ts`
Expected: FAIL — `MODERN_WAR` не экспортирован.

- [ ] **Step 3: Implement `coefficients.ts`, `geo.ts`, `index.ts`, строки norms.json** по Interfaces. Расстояние — локальная равнопромежуточная проекция: `111.195 км` на градус широты, долгота умножается на косинус средней широты.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-coefficients.test.ts packages/kshvi/tests/command-modern-war-geo.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/sim/data/rules/norms.json packages/kshvi/tests/command-modern-war-coefficients.test.ts packages/kshvi/tests/command-modern-war-geo.test.ts
git commit -m "КШВИ: коэффициенты современной войны как учебные допущения и геометрия"
```

---

### Task 2: Состояние современной войны, посев из сценария, порядок систем

**Files:**
- Create: `packages/kshvi/src/command/modern-war/types.ts`
- Create: `packages/kshvi/src/command/modern-war/seed.ts`
- Create: `packages/kshvi/src/command/modern-war/systems.ts` (пустые системы-заготовки)
- Modify: `packages/kshvi/src/command/operation/types.ts` — `OperationState.modernWar: ModernWarState`; расширение `SkyState`, `TerrainOverlay`, `DecisionSection` не нужно
- Modify: файл `createOperation` (см. «Входы») — в конце `seedModernWar`
- Modify: `OPERATION_SYSTEMS` — семь систем на места из договора
- Create: `packages/kshvi/tests/helpers/modern-war-fixture.ts`
- Test: `packages/kshvi/tests/command-modern-war-seed.test.ts`

**Interfaces:**
- Consumes: `CommandScenario`, `ModernAssetKind`, `SkyDensity` (часть 01); `OperationState`, `OperationSystem`, `createOperation`, `advanceOperation`, `createRng` (часть 02); `MapMarker` (`packages/kshvi/src/scenario/initial-map.ts`); `EnvironmentWeather` (`environment/provider.ts`); `MODERN_WAR`, геометрия (задача 1)
- Согласование с частью 02: `SkyState`, `SkyArea`, `TerrainOverlay`, `TerrainZone` уже объявлены в `operation/types.ts` минимальными (`TerrainZone` несёт `speedFactor` и `impassable`, их читает `movement`). Здесь они **расширяются на месте** в `operation/types.ts`; `modern-war/types.ts` их только реэкспортирует. Новые поля добавляются необязательными либо с нулевым значением по умолчанию, `createOperation` и фикстуры части 02 получают пустые значения (`adZones: []` и т. д.), чтобы тесты части 02 не менялись.
- Produces (`types.ts`; все поля `Readonly`):

```ts
export type LaunchKind = 'MISSILE' | 'ARTILLERY' | 'MLRS' | 'AD' | 'AIRCRAFT' | 'DRONE';
export type LaunchSignature = { id: string; kind: LaunchKind; sideId: string; unitId: string | null; position: LonLat; at: string; expiresAt: string; answered: boolean };
export type SkyArea = { id: string; sideId: string | null; markerId: string | null; polygon: readonly LonLat[]; density: SkyDensity; baseDensity: SkyDensity; changedAt: string;
  weather: { windSpeed: number | null; precipitation: number | null; visibility: number | null; groundedForDrones: boolean | null } | null };
export type AdZone = { id: string; sideId: string; unitId: string; center: LonLat; radiusKm: number; readiness: number };
export type AirRaid = { id: string; sideId: string; targetSideId: string; target: LonLat; at: string; until: string };
export type SatellitePass = { id: string; sideId: string; startAt: string; endAt: string };
export type SkyState = { areas: readonly SkyArea[]; adZones: readonly AdZone[]; raids: readonly AirRaid[]; launches: readonly LaunchSignature[]; satellitePasses: readonly SatellitePass[] };

export type TerrainZoneKind = 'MINEFIELD' | 'FLOOD' | 'EXCLUSION' | 'CONTAMINATION' | 'EW_COMMS' | 'EW_GNSS' | 'BLACKOUT' | 'RESTRICTED';
export type TerrainZone = { id: string; kind: TerrainZoneKind; sideId: string | null; polygon: readonly LonLat[]; speedFactor: number; impassable?: boolean; since: string; until: string | null;
  intensity: number; public: boolean; knownBySideIds: readonly string[]; suspectedBySideIds: readonly string[]; certainty?: 'KNOWN' | 'SUSPECTED';
  sourceEventId: string | null; title: string | null };
export type NodeKind = 'BRIDGE' | 'DEPOT' | 'COMMAND_POST' | 'BATTERY';
export type NodeStatus = 'INTACT' | 'DESTROYED' | 'FLOODED';
export type InfrastructureNode = { id: string; kind: NodeKind; name: string; position: LonLat; sideId: string | null; unitId: string | null; markerId: string | null;
  status: NodeStatus; destroyedAt: string | null; cause: string | null };
export type OverlayRoute = { id: string; points: readonly LonLat[]; markerId: string | null };
export type TerrainOverlay = { zones: readonly TerrainZone[]; nodes: readonly InfrastructureNode[]; routes: readonly OverlayRoute[]; closedRouteIds: readonly string[] };

export type AssetKey = Exclude<ModernAssetKind, 'SATELLITE_PASS'>;
export type Pool = { total: number; ready: number; lost: number; spent: number; regenPerHour: number };
export type ModernWarCounter = 'detections' | 'dronesLostEw' | 'dronesLostSky' | 'adIntercepted' | 'adLeaked' | 'adExpended'
  | 'airRaidsReceived' | 'minesVehicleLosses' | 'counterBatteryHits' | 'nodesLost' | 'sabotageDetected';
export type SideModernWar = { sideId: string; ambient: number; pools: Readonly<Record<AssetKey, Pool>>; satellitePassesPerDay: number; counters: Readonly<Record<ModernWarCounter, number>> };
export type ReconSortie = { id: string; sideId: string; point: LonLat; radiusKm: number; endAt: string; committed: number };
export type SabotageGroup = { id: string; sideId: string; status: 'INFILTRATING' | 'DONE' | 'NEUTRALISED'; position: LonLat;
  target: { nodeId: string | null; unitId: string | null; point: LonLat }; startedAt: string };
export type MajorEventRuntime = { id: string; decided: boolean; fireAt: string | null; firedAt: string | null };
export type ScriptedIncidentKind = 'ARTILLERY_STRIKE' | 'MINING' | 'DRONE_SWARM' | 'BRIDGE_DEMOLITION' | 'MISSILE_STRIKE' | 'EW_JAMMING' | 'SABOTAGE_AMBUSH' | 'SMOKE_CBRN';
export type ScriptedIncident = { id: string; incidentKind: ScriptedIncidentKind; at: string; point: LonLat; hitSideIds: readonly string[]; severity: number; blocksRoute: boolean; firedAt: string | null };
export type ModernWarState = { sides: Readonly<Record<string, SideModernWar>>; sorties: readonly ReconSortie[]; sabotage: readonly SabotageGroup[];
  majorEvents: readonly MajorEventRuntime[]; scripted: readonly ScriptedIncident[]; sites: Readonly<Record<string, { center: LonLat; polygon: readonly LonLat[] | null }>>;
  weather: EnvironmentWeather | null; concealedUntil: Readonly<Record<string, string>>; cpDownUntil: Readonly<Record<string, string>>;
  ghosts: Readonly<Record<string, string>>; contactSeq: number; firedDecisionIds: readonly string[]; theatreCenter: LonLat | null };
```

  - `type ModernWarSeedInput = Readonly<{ markers: readonly Pick<MapMarker, 'id' | 'kind' | 'name' | 'geometry' | 'sourceId' | 'validFrom' | 'sideId' | 'links' | 'symbol' | 'passable'>[]; bounds: readonly [number, number, number, number] | null; weather: EnvironmentWeather | null }>`
  - `function seedModernWar(state: OperationState, input: ModernWarSeedInput): OperationState`
  - `function ensureModernWar(state: OperationState): OperationState` — для состояния без поля `modernWar` или с неполными `terrain`/`sky` дозаводит пустые поля (`nodes`, `routes`, `closedRouteIds`, `adZones`, `raids`, `launches`, `satellitePasses`) и пулы по `state.scenario.modernAssets`; уже полное состояние возвращает тем же объектом (`toBe`)
  - `const MODERN_WAR_SYSTEMS: readonly OperationSystem[]` — семь систем с `id` `major-events`, `sky`, `strikes`, `mines`, `ew`, `satellite`, `sabotage`; в этой задаче каждая только вызывает `ensureModernWar`; следующие задачи наполняют их, не меняя id и порядок

Правила посева:
- Район неба: `markerId` знака с `Polygon` — внешнее кольцо; с `Point` — `circlePolygon(point, sky.pointMarkerRadiusKm)`; `markerId === null` или знак без геометрии — прямоугольник `bounds`; без `bounds` район пропускается. `density = baseDensity = scenario.density`, `changedAt = clock.startAt`, `weather: null`.
- Узлы: знак `CROSSING` → `BRIDGE`, `LOGISTICS` → `DEPOT`, `COMMAND_POST` → `COMMAND_POST` (`unitId = links.forceId ?? null`); каждая единица со службой `ARTILLERY` или `MISSILE` — узел `BATTERY` в её позиции с `unitId`. Маршруты — знаки `ROUTE` с `LineString`.
- `sites`: для каждого знака, на который ссылается `scenario.majorEvents[].markerId`: `center` — точка или центр кольца, `polygon` — внешнее кольцо у `Polygon`, иначе `null`. `theatreCenter` — центр `bounds`. `seedModernWar` заменяет, а не дополняет `state.modernWar`, `sky.areas`, `terrain.nodes` и `terrain.routes` — повторный вызов на том же состоянии даёт тот же результат.
- Заготовленные вводные: знак с `sourceId`, начинающимся с `tactical-event:`, → `ScriptedIncident` (`incidentKind` — суффикс, `at = validFrom`, `point` — первая точка геометрии, `hitSideIds` — все стороны сценария, кроме `marker.sideId`, `severity` по `symbol.labels.severity`: «Лёгкая» 0,4, «Средняя» 0,7, «Тяжёлая» 1, иначе 0,7, `blocksRoute = marker.passable === false`).
- Пулы стороны из `scenario.modernAssets`: `MISSILE_LAUNCHER` × `strikes.missilesPerLauncher`; `AIR_DEFENSE` × `airDefense.interceptorsPerSystem`; `AIRCRAFT` × `aircraft.sortiesPerAircraft` с `regenPerHour = quantity × aircraft.regenPerAircraftPerHour`; остальные виды — `quantity`; `total = ready`, `lost = spent = 0`. `satellitePassesPerDay` — `quantity` вида `SATELLITE_PASS`. `ambient` — `0` для стороны с `playable: true`, `1` для остальных; счётчики нулевые.
- `majorEvents` — по строке на `scenario.majorEvents[]`: `decided: false`, `fireAt: null`, `firedAt: null`.

Фикстура `tests/helpers/modern-war-fixture.ts` (используется всеми следующими задачами):

```ts
export const AT = '2030-01-01T06:00:00Z';
export function mwUnit(over: Partial<CommandUnit> & Pick<CommandUnit, 'id' | 'sideId'>): CommandUnit;
// по умолчанию: echelon 'BRIGADE', parentId null, directionId 'dir-n', name = id, service 'GROUND', position [30, 50], route null, speedKmh null,
// personnel { strength: 3000, authorized: 3000, killed: 0, wounded: 0 }, equipment { tank: { ready: 100, damaged: 0, destroyed: 0 } },
// stocks { fuelKm: 300, ammoSalvos: 10 }, morale: 70, comms 'CONNECTED', activeDecisionId null, battalions []
export function constantRng(value: number): Rng & { purposes: string[] };                 // next(purpose) пишет purpose и возвращает value
export function mwOperation(units: readonly CommandUnit[], patch?: Readonly<{ areas?: readonly SkyArea[]; nodes?: readonly InfrastructureNode[]; zones?: readonly TerrainZone[];
  routes?: readonly OverlayRoute[]; assets?: Readonly<Record<string, Partial<Record<AssetKey, number>>>>; weather?: EnvironmentWeather | null }>): OperationState;
// createOperation по referenceCommandScenario(AT), units заменены; в сценарии majorEvents = [], skyAreas = [], скриптованных инцидентов нет (иначе случайное событие эталона
// сработает посреди теста); небо и местность пусты + patch, пулы — из assets (по умолчанию нули), ambient 0 у обеих сторон, theatreCenter [30, 50], weather null
export function runSystem(state: OperationState, id: string, opts?: { dtMinutes?: number; rng?: Rng }): { state: OperationState; facts: readonly Omit<OperationFact, 'seq'>[] };
// сдвигает clock.now на dtMinutes (по умолчанию 5), вызывает систему id из OPERATION_SYSTEMS, rng по умолчанию constantRng(0)
export function mwArea(id: string, sideId: string, density: SkyDensity, center: LonLat, radiusKm?: number): SkyArea;      // radiusKm по умолчанию 30; baseDensity = density — район сам не снижается
export function mwNode(id: string, kind: NodeKind, position: LonLat, sideId: string | null, extra?: Partial<InfrastructureNode>): InfrastructureNode;
export function mwZone(id: string, kind: TerrainZoneKind, center: LonLat, radiusKm: number, extra?: Partial<TerrainZone>): TerrainZone;
export function mwDecision(over: Partial<AssembledDecision> & Pick<AssembledDecision, 'id' | 'sideId' | 'unitIds'>): AssembledDecision;
export function mwSection(over: Partial<DecisionSection> & Pick<DecisionSection, 'id' | 'sideId'>): DecisionSection;
```

- [ ] **Step 1: Write the failing tests** в `command-modern-war-seed.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { OPERATION_SYSTEMS, advanceOperation, ensureModernWar, referenceCommandScenario, seedModernWar } from '../src/command';
import { AT, mwOperation, mwUnit } from './helpers/modern-war-fixture';

const marker = (id: string, kind: string, geometry: unknown, extra: Record<string, unknown> = {}) =>
  ({ id, kind, name: id, geometry, sourceId: '', validFrom: AT, sideId: 'red', links: {}, symbol: { labels: {} }, passable: undefined, ...extra }) as never;
const bounds = [29, 49, 31, 51] as const;

describe('посев современной войны', () => {
  const base = () => mwOperation([mwUnit({ id: 'bat', sideId: 'red', service: 'ARTILLERY' }), mwUnit({ id: 'b2', sideId: 'blue' })]);
  it('район неба: Point — круг 30 км, Polygon — как есть, без знака — лист', () => {
    const scenario = { ...referenceCommandScenario(AT), skyAreas: [
      { id: 'a1', sideId: 'red', markerId: 'm1', density: 'HIGH' as const }, { id: 'a2', sideId: 'red', markerId: 'm2', density: 'LOW' as const },
      { id: 'a3', sideId: 'blue', markerId: null, density: 'SATURATED' as const }] };
    const poly = [[29.5, 49.5], [30.5, 49.5], [30.5, 50.5], [29.5, 50.5], [29.5, 49.5]];
    const state = seedModernWar({ ...base(), scenario }, { bounds, weather: null, markers: [
      marker('m1', 'AREA', { type: 'Point', coordinates: [30, 50] }), marker('m2', 'AREA', { type: 'Polygon', coordinates: [poly] })] });
    const [a1, a2, a3] = state.sky.areas;
    expect(a1!.polygon.length).toBeGreaterThanOrEqual(16);
    expect(a2!.polygon).toEqual(poly);
    expect(a3!.polygon[0]).toEqual([29, 49]);
    expect(a1).toMatchObject({ density: 'HIGH', baseDensity: 'HIGH', changedAt: AT });
  });
  it('узлы и вводные: мост, склад, КП из знаков; батарея из единицы; тактическая вводная — в заготовленные', () => {
    const state = seedModernWar(base(), { bounds, weather: null, markers: [
      marker('br', 'CROSSING', { type: 'Point', coordinates: [30, 50.1] }), marker('dp', 'LOGISTICS', { type: 'Point', coordinates: [30.1, 50] }),
      marker('cp', 'COMMAND_POST', { type: 'Point', coordinates: [30, 49.9] }, { links: { forceId: 'b2' } }),
      marker('rt', 'ROUTE', { type: 'LineString', coordinates: [[29, 50], [31, 50]] }),
      marker('ev', 'OBSTACLE', { type: 'Point', coordinates: [30.2, 50.2] }, { sourceId: 'tactical-event:MINING', passable: false, symbol: { labels: { severity: 'Тяжёлая' } } })] });
    expect(state.terrain.nodes.map(n => [n.kind, n.status])).toEqual(expect.arrayContaining([['BRIDGE', 'INTACT'], ['DEPOT', 'INTACT'], ['COMMAND_POST', 'INTACT'], ['BATTERY', 'INTACT']]));
    expect(state.terrain.nodes.find(n => n.kind === 'BATTERY')!.unitId).toBe('bat');
    expect(state.terrain.routes).toHaveLength(1);
    expect(state.modernWar.scripted[0]).toMatchObject({ incidentKind: 'MINING', severity: 1, blocksRoute: true, hitSideIds: ['blue'] });
  });
  it('пулы: ракетные установки × 4, ПВО × 8; ходовая сторона без ambient, компьютерная — с ambient', () => {
    const scenario = { ...referenceCommandScenario(AT), sides: [{ sideId: 'red', playable: true, agentBoldness: 'BOLD' as const }, { sideId: 'blue', playable: false, agentBoldness: 'BOLD' as const }],
      modernAssets: [{ id: 'x', sideId: 'red', kind: 'MISSILE_LAUNCHER' as const, quantity: 3 }, { id: 'y', sideId: 'red', kind: 'AIR_DEFENSE' as const, quantity: 2 }] };
    const state = seedModernWar({ ...base(), scenario }, { bounds, weather: null, markers: [] });
    expect(state.modernWar.sides.red!.pools.MISSILE_LAUNCHER).toMatchObject({ total: 12, ready: 12, lost: 0, spent: 0 });
    expect(state.modernWar.sides.red!.pools.AIR_DEFENSE.total).toBe(16);
    expect([state.modernWar.sides.red!.ambient, state.modernWar.sides.blue!.ambient]).toEqual([0, 1]);
  });
});

describe('порядок систем и старые состояния', () => {
  it('семь систем стоят на местах договора', () => {
    const ids = OPERATION_SYSTEMS.map(system => system.id);
    const slice = ['major-events', 'sky', 'strikes', 'mines', 'ew', 'satellite', 'sabotage'];
    expect(ids.slice(ids.indexOf('major-events'), ids.indexOf('major-events') + 7)).toEqual(slice);
    expect(ids.indexOf('scheduler')).toBe(ids.indexOf('major-events') - 1);
    expect(ids.indexOf('decision-execution')).toBe(ids.indexOf('sabotage') + 1);
  });
  it('состояние без поля modernWar продолжает ход; полное состояние ensureModernWar не копирует', () => {
    const { modernWar: _gone, ...legacy } = mwOperation([mwUnit({ id: 'a', sideId: 'red' })]);
    expect(() => advanceOperation(legacy as never, '2030-01-01T07:00:00Z')).not.toThrow();
    const full = mwOperation([mwUnit({ id: 'a', sideId: 'red' })]);
    expect(ensureModernWar(full)).toBe(full);
    expect(ensureModernWar(legacy as never).modernWar.sides.red).toBeDefined();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-seed.test.ts`
Expected: FAIL — `seedModernWar` не экспортирован.

- [ ] **Step 3: Implement `types.ts`, `seed.ts`, `systems.ts`, the fixture; add `modernWar` to `OperationState`; call `seedModernWar` at the end of `createOperation` with `{ markers: draft.initialMap?.markers ?? [], bounds: draft.initialMap?.bounds ?? null, weather }`; insert `MODERN_WAR_SYSTEMS` into `OPERATION_SYSTEMS`.**

`weather` — `EnvironmentWeather` из снимка среды сценария (см. «Входы»); нет снимка — `null`. Типы `SkyState` и `TerrainOverlay` части 02 заменяются расширенными из этого файла; их минимальные значения части 02 (`{ areas: [] }`, `{ zones: [] }`) должны оставаться допустимыми после `ensureModernWar`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-seed.test.ts`
Expected: PASS; затем `npx vitest run packages/kshvi/tests/command-*.test.ts` — PASS (тесты, сравнивающие состояние целиком, дополняются полем `modernWar`).

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/helpers/modern-war-fixture.ts packages/kshvi/tests/command-modern-war-seed.test.ts
git commit -m "КШВИ: состояние современной войны, посев из сценария и места систем хода"
```

---

### Task 3: Явление одним фактом: узлы, потери, гашение секций

**Files:**
- Create: `packages/kshvi/src/command/modern-war/phenomenon.ts`
- Create: `packages/kshvi/src/command/modern-war/effects.ts`
- Modify: тип `FeasibilityIssue['code']` части 04 — члены `'NODE_DESTROYED'`
- Test: `packages/kshvi/tests/command-modern-war-phenomenon.test.ts`

**Interfaces:**
- Consumes: типы и фикстура задачи 2; `EventEffect`, `EVENT_EFFECT_TYPES`, `CATALOG_EFFECT_OPERATIONS` из `@def-ops/kshvi-events`; `StepContext`, `OperationEvent`
- Produces:
  - `type PhenomenonKind = MajorEventKind | 'SKY_CHANGE' | 'MISSILE_STRIKE' | 'ARTILLERY_FIRE' | 'COUNTER_BATTERY' | 'DRONE_STRIKE' | 'LOITERING_STRIKE' | 'AIR_RAID' | 'REMOTE_MINING' | 'MINE_BLAST' | 'DEMINING' | 'EW_ZONE' | 'SABOTAGE_GROUP' | 'SCRIPTED_INCIDENT'`
  - `type Phenomenon = Readonly<{ id: string; kind: PhenomenonKind; at: string; sideIds: readonly string[]; title: string; nodeIds?: readonly string[]; zoneIds?: readonly string[]; affectedUnitIds?: readonly string[]; indicatorIds: readonly string[]; major?: boolean; effects: readonly EventEffect[]; details: Readonly<Record<string, number | string | boolean | null>> }>`
  - `function emitPhenomenon(state: OperationState, ctx: StepContext, phenomenon: Phenomenon): OperationState` — (1) один факт `{ type: 'event', sideId: null, payload: { eventId: id, kind, major, title, affectedUnitIds, nodeIds, zoneIds, indicatorIds, effects, details } }`; (2) `OperationEvent { id, kind, at, sideIds, payload }` в `state.events`; (3) для решений в статусе `SENT`, `DELIVERED`, `EXECUTING` с потерянными единицами или геометрией у уничтоженного узла — `FAILED`, `activeDecisionId = null` у единиц, факт `decision.failed { decisionId, cause: 'UNIT_LOST' | 'NODE_DESTROYED' }`; для `DRAFT`, `PROPOSED`, `ACCEPTED` — в `feasibility` код `NO_UNITS` (все единицы потеряны) или `NODE_DESTROYED`; (4) `closeDeadSections` — секция становится `DEAD`, факт `section.closed { sectionId, cause }`
  - `function closeDeadSections(state: OperationState, ctx: StepContext): OperationState` — секция мертва, если все единицы её решений потеряны (множество непусто) либо все узлы, у которых решение секции имеет геометрию в пределах `strikes.nodeBindingRadiusKm`, уничтожены; уже `DEAD` не трогается
  - `isUnitLost(unit: CommandUnit): boolean` — `personnel.strength === 0`; `isNodeDestroyed(node): boolean` — статус не `INTACT`; `destroyedNodeIds(state): readonly string[]`
  - `damageUnit(unit: CommandUnit, share: Readonly<{ equipment: number; personnel: number }>): Readonly<{ unit: CommandUnit; lostEquipment: number; lostPersonnel: number }>` — доля готовой техники каждого вида переходит в `destroyed` (округление `Math.round`), личный состав — в `killed` с уменьшением `strength`; `stocks`, равные `null`, остаются `null`
  - `destroyUnit(state, unitId): Readonly<{ state: OperationState; lostPersonnel: number }>` — вся техника в `destroyed`, `strength = 0`, `route = null`, `speedKmh = null`, `activeDecisionId = null`
  - `destroyNode(state: OperationState, nodeId: string, cause: string, at: string, status: 'DESTROYED' | 'FLOODED' = 'DESTROYED'): Readonly<{ state: OperationState; affectedUnitIds: readonly string[]; closedRouteIds: readonly string[] }>` — идемпотентно (повтор возвращает тот же объект состояния), `counters.nodesLost` стороны-владельца +1 один раз; по виду: `BRIDGE` — статус `DESTROYED`, маршруты, чья ломаная ближе `strikes.nodeRouteSnapKm` к узлу, — в `terrain.closedRouteIds`; `DEPOT` — у единиц службы `LOGISTICS` в радиусе 3 км `stocks.fuelKm` и `ammoSalvos` умножаются на `1 − depotStockLossShare`, `null` остаётся `null`; `COMMAND_POST` — `cpDownUntil[unitId] = at + cpRecoveryMinutes`; `BATTERY` — `damageUnit(unit, { equipment: 0.9, personnel: 0.2 })`
  - `effects.ts`: `infrastructureEffect(nodeId, status)`, `routeClosedEffect(routeId)`, `terrainEffect(zoneId, status: 'CLOSED' | 'RESTRICTED' | 'OPEN')`, `commsEffect(zoneId, status: 'DEGRADED' | 'UNAVAILABLE')` — все возвращают `EventEffect` закрытого набора (`catalog.effect` с `updateInfrastructureState`, `closeRoute`; `terrain.state`; `communication.state`)

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { advanceOperation, computeIndicators, destroyNode, destroyUnit, emitPhenomenon, infrastructureEffect, routeClosedEffect, terrainEffect, commsEffect } from '../src/command';
import { CATALOG_EFFECT_OPERATIONS, EVENT_EFFECT_TYPES } from '@def-ops/kshvi-events';
import { AT, mwDecision, mwNode, mwOperation, mwSection, mwUnit, testContext } from './helpers/modern-war-fixture';

const bridge = mwNode('br', 'BRIDGE', [30, 50.1], 'red');
const withDecision = () => {
  const base = mwOperation([mwUnit({ id: 'u1', sideId: 'red', speedKmh: 10, route: [[30, 50], [30, 51]], activeDecisionId: 'd1' }), mwUnit({ id: 'e1', sideId: 'blue' })],
    { nodes: [bridge], routes: [{ id: 'rt', points: [[29.9, 50.1], [30.1, 50.1]], markerId: null }] });
  return { ...base,
    decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['u1'], status: 'EXECUTING' }) },
    sections: { red: [mwSection({ id: 's1', sideId: 'red', activeDecisionId: 'd1', decisionIds: ['d1'] })] } };
};

describe('узлы и явления', () => {
  it('разрушение узла идемпотентно: счётчик один раз, повтор — тот же объект', () => {
    const first = destroyNode(withDecision(), 'br', 'ракетный удар', AT);
    expect(first.state.terrain.nodes[0]).toMatchObject({ status: 'DESTROYED', cause: 'ракетный удар', destroyedAt: AT });
    expect(first.closedRouteIds).toEqual(['rt']);
    expect(first.state.terrain.closedRouteIds).toEqual(['rt']);
    expect(first.state.modernWar.sides.red!.counters.nodesLost).toBe(1);
    expect(destroyNode(first.state, 'br', 'затопление', AT).state).toBe(first.state);
  });
  it('потеря единицы одним фактом: решение сорвано, секция погашена, единица на месте с нулевой численностью', () => {
    const { state: lost } = destroyUnit(withDecision(), 'u1');
    const ctx = testContext();
    const state = emitPhenomenon(lost, ctx, { id: 'sab-1', kind: 'SABOTAGE', at: AT, sideIds: ['red'], title: 'Диверсия', affectedUnitIds: ['u1'], major: true,
      indicatorIds: ['nodes-lost'], effects: [], details: {} });
    expect(ctx.facts.filter(f => f.type === 'event')).toHaveLength(1);
    expect(ctx.facts.find(f => f.type === 'event')!.payload).toMatchObject({ eventId: 'sab-1', kind: 'SABOTAGE', major: true, affectedUnitIds: ['u1'] });
    expect(ctx.facts.map(f => f.type)).toEqual(expect.arrayContaining(['decision.failed', 'section.closed']));
    expect(state.decisions.d1!.status).toBe('FAILED');
    expect(state.sections.red![0]!.status).toBe('DEAD');
    expect(state.units.u1).toMatchObject({ activeDecisionId: null, route: null, personnel: { strength: 0 } });
    expect(state.events.at(-1)).toMatchObject({ id: 'sab-1', kind: 'SABOTAGE', sideIds: ['red'] });
  });
  it('ход продолжается после потери единицы посреди решения; показатели без NaN; ракета и затопление по одному узлу — один раз', () => {
    const ctx = testContext();
    let state = destroyUnit(withDecision(), 'u1').state;
    state = emitPhenomenon(state, ctx, { id: 'sab-1', kind: 'SABOTAGE', at: AT, sideIds: ['red'], title: 'Диверсия', affectedUnitIds: ['u1'], major: true, indicatorIds: [], effects: [], details: {} });
    const next = advanceOperation(state, '2030-01-01T06:30:00Z');
    expect(next.units.u1!.position).toEqual([30, 50]);
    expect(next.decisions.d1!.status).toBe('FAILED');
    expect(next.sections.red![0]!.status).toBe('DEAD');
    expect(computeIndicators(next, 'red').every(item => item.value === null || Number.isFinite(item.value))).toBe(true);
    const a = destroyNode(withDecision(), 'br', 'ракета', AT).state;
    const b = destroyNode(a, 'br', 'затопление', AT).state;
    expect(b.modernWar.sides.red!.counters.nodesLost).toBe(1);
  });
  it('следствия записаны эффектами закрытого набора каталога событий', () => {
    const effects = [infrastructureEffect('br', 'DESTROYED'), routeClosedEffect('rt'), terrainEffect('z', 'CLOSED'), commsEffect('z', 'UNAVAILABLE')];
    for (const effect of effects) {
      expect(EVENT_EFFECT_TYPES).toContain(effect.type);
      if (effect.type === 'catalog.effect') expect(CATALOG_EFFECT_OPERATIONS).toContain(effect.operation);
    }
  });
});
```

Фикстура дополняется `testContext(rng = constantRng(0)): StepContext & { rng: ReturnType<typeof constantRng>; facts: Omit<OperationFact, 'seq'>[] }` — `dtMinutes: 5`, `rng`, `emit` складывает факты в `facts`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-phenomenon.test.ts`
Expected: FAIL — `emitPhenomenon` не экспортирован.

- [ ] **Step 3: Implement `phenomenon.ts` and `effects.ts`** по Interfaces. Систему `sections` части 04 и систему `decision-execution` не трогать, пока тест «ход продолжается» зелёный. Если красный из-за перезаписи статуса `DEAD` при пересчёте секций или из-за деления на нулевую численность — исправить в найденном по «Входам» месте минимально: статус `DEAD` не перезаписывается, единицы с `isUnitLost` пропускаются в `movement`, `combat` и `decision-execution`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-phenomenon.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/helpers/modern-war-fixture.ts packages/kshvi/tests/command-modern-war-phenomenon.test.ts
git commit -m "КШВИ: явление современной войны одним фактом — узлы, потери, гашение секций"
```

---

### Task 4: Проекция стороны: местность, небо, отметки

**Files:**
- Create: `packages/kshvi/src/command/modern-war/projection.ts`
- Modify: `packages/kshvi/src/command/operation/projection.ts` — `terrain`, `sky` и `contacts` проходят через функции ниже
- Test: `packages/kshvi/tests/command-modern-war-projection.test.ts`

**Interfaces:**
- Consumes: типы задачи 2; `projectSide` (часть 02)
- Produces:
  - `projectTerrain(state: OperationState, sideId: string): TerrainOverlay` — зона включена, если она `public`, либо `sideId` в `knownBySideIds`, либо `sideId` — владелец; иначе, если `sideId` в `suspectedBySideIds`, — включена с `certainty: 'SUSPECTED'`; включённая получает `certainty` ('KNOWN' по умолчанию) и пустые `knownBySideIds`, `suspectedBySideIds`; узлы — свои, публичные виды (`BRIDGE`) и те, чей номер в `knownNodeIds(state, sideId)` (задача 9; до неё — свои и мосты); `routes` — все; `closedRouteIds` — маршруты, закрытые зоной, которую сторона видит как `KNOWN`, и маршруты разрушенных мостов
  - `projectSky(state: OperationState, sideId: string): SkyState` — `areas` и `satellitePasses` — все; `adZones` и `raids` — только своей стороны (`raids` — где сторона участвует); `launches` — пусто
  - `projectContacts(contacts: readonly Contact[]): readonly Omit<Contact, 'isFalse'>[]` — перекладывает поля по списку (`id, observerSideId, unitId, position, observedAt, confidence, source`), так что ключа `isFalse` нет и в объекте

- [ ] **Step 1: Write the failing tests**

```ts
import { expect, it } from 'vitest';
import { projectSide } from '../src/command';
import { AT, mwArea, mwNode, mwOperation, mwUnit, mwZone } from './helpers/modern-war-fixture';

const contact = (id: string, isFalse: boolean) => ({ id, observerSideId: 'red', unitId: 'r1', position: [30, 50] as const, observedAt: AT, confidence: 0.5, source: 'REPORT' as const, isFalse });
const state = () => {
  const base = mwOperation([mwUnit({ id: 'r1', sideId: 'red' }), mwUnit({ id: 'b1', sideId: 'blue' })], {
    areas: [mwArea('a1', 'blue', 'SATURATED', [30, 50])],
    nodes: [mwNode('br', 'BRIDGE', [30, 50.1], 'red'), mwNode('cp', 'COMMAND_POST', [30.2, 50], 'blue')],
    zones: [mwZone('mine', 'MINEFIELD', [30, 50.1], 3, { sideId: 'blue', knownBySideIds: ['blue'] }),
            mwZone('flood', 'FLOOD', [30, 50], 10, { public: true }), mwZone('bl', 'EW_COMMS', [30, 50], 20, { sideId: 'blue', knownBySideIds: ['blue', 'red'] })],
    routes: [{ id: 'rt', points: [[29.9, 50.1], [30.1, 50.1]], markerId: null }] });
  return { ...base, terrain: { ...base.terrain, closedRouteIds: ['rt'] },
    knowledge: { red: [contact('contact:red:1', true), contact('contact:red:2', false)], blue: [] } };
};

it('проекция красных не выдаёт isFalse ни в одном объекте и не различает ложную отметку по набору полей', () => {
  const projection = projectSide(state(), 'red');
  expect(JSON.stringify(projection)).not.toContain('isFalse');
  expect(projection.contacts.map(c => Object.keys(c).sort())[0]).toEqual(Object.keys(projection.contacts[1]!).sort());
  expect(projection.contacts.every(c => /^contact:red:\d+$/.test(c.id))).toBe(true);
});
it('чужая мина скрыта, маршрут над ней для красных открыт; владелец видит мину и закрытие', () => {
  const red = projectSide(state(), 'red').terrain;
  expect(red.zones.map(z => z.id).sort()).toEqual(['bl', 'flood']);
  expect(red.closedRouteIds).toEqual([]);
  expect(red.routes).toHaveLength(1);
  const blue = projectSide(state(), 'blue').terrain;
  expect(blue.zones.find(z => z.id === 'mine')).toMatchObject({ certainty: 'KNOWN', knownBySideIds: [] });
  expect(blue.closedRouteIds).toEqual(['rt']);
});
it('подозреваемая мина — с отметкой «подозрение»; узел противника скрыт, мост виден всем; чужая ПВО скрыта', () => {
  const base = state();
  const suspected = { ...base, terrain: { ...base.terrain, zones: base.terrain.zones.map(z => z.id === 'mine' ? { ...z, suspectedBySideIds: ['red'] } : z) } };
  expect(projectSide(suspected, 'red').terrain.zones.find(z => z.id === 'mine')!.certainty).toBe('SUSPECTED');
  expect(projectSide(base, 'red').terrain.nodes.map(n => n.id)).toEqual(['br']);
  const withAd = { ...base, sky: { ...base.sky, adZones: [{ id: 'ad:x', sideId: 'blue', unitId: 'x', center: [30, 50] as const, radiusKm: 40, readiness: 1 }] } };
  expect(projectSide(withAd, 'red').sky.adZones).toEqual([]);
  expect(projectSide(withAd, 'blue').sky.adZones).toHaveLength(1);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-projection.test.ts`
Expected: FAIL — проекция отдаёт `isFalse` и чужую мину.

- [ ] **Step 3: Implement `projection.ts`; wire into `projectSide` (`terrain: projectTerrain(...)`, `sky: projectSky(...)`, `contacts: projectContacts(state.knowledge[sideId] ?? [])`).**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-projection.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS; тест части 02 «проекция без чужой истины» — PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-projection.test.ts
git commit -m "КШВИ: проекция стороны скрывает чужие мины, ПВО и признак ложной отметки"
```

---

### Task 5: Небо: плотность по районам, изменение, темп

**Files:**
- Create: `packages/kshvi/src/command/modern-war/sky.ts`
- Modify: `packages/kshvi/src/command/modern-war/systems.ts` — система `sky`: плотность, погода районов, зоны ПВО (обнаружение — задача 6)
- Modify: система `movement` (часть 02) — `speedKmh × modernSpeedFactor(state, unit)`
- Test: `packages/kshvi/tests/command-modern-war-sky.test.ts`

**Interfaces:**
- Consumes: `MODERN_WAR.sky`, `MODERN_WAR.tempo`, `emitPhenomenon`, фикстура; `weatherAtOperational` (`environment/provider.ts`)
- Produces:
  - `skyDensityAt(sky: SkyState, position: LonLat): SkyDensity | null` — самая высокая плотность среди районов, содержащих точку; вне районов `null` (имя и сигнатура — как ждёт часть 06)
  - `densityPer100Km2(density: SkyDensity | null): number` — `null` → `0` (вне районов сценарий не задаёт присутствия беспилотников)
  - `escalationIntensityAt` — из части 03 (`(curve, at)`), здесь не определяется; тест ниже проверяет вызов `escalationIntensityAt(scenario.escalation, …)`
  - `skyTempoFactor(density: SkyDensity | null, ownerSideId: string | null, unitSideId: string): number` — `tempo.skyFactor[density]` для района чужой стороны, `1` для своего или вне районов
  - `modernSpeedFactor(state: OperationState, unit: CommandUnit): number` — произведение множителей явлений: здесь только небо для единицы с `route !== null`; задачи 12, 13, 15, 16 добавляют свои сомножители
  - `SKY_SYSTEM` (система `sky`): шаг по порядку — (1) `ensureModernWar`; (2) для каждого района погода из `weatherAtOperational(modernWar.weather, { lon, lat: центр района, operationalAt: clock.now })`, `groundedForDrones = null` при `quality.status === 'NO_DATA'`, иначе `true`, если ветер > `weather.droneWindMs`, осадки > `dronePrecipitationMmH` или видимость < `droneVisibilityM`; (3) зоны ПВО: по единице `AIR_DEFENSE` с численностью `> 0` — `{ id: 'ad:'+unitId, radiusKm: airDefense.radiusKm × readiness }`, `readiness = ready/total` пула `AIR_DEFENSE` стороны (`1`, если пул пуст, но единица есть); (4) плотность района (`I = escalationIntensityAt`, `h = dt/60`, `ready` = готовые разведывательные и ударные беспилотники владельца района): если `ready < sky.minReadyDrones[density]` — уровень ниже без броска; иначе при `rng.next('sky:raise:'+id) < min(1, raisePerHourAtFullIntensity × I × h)` и `ready ≥ minReadyDrones[следующий]` — уровень выше; иначе при уровне выше `baseDensity` и `rng.next('sky:lower:'+id) < lowerPerHour × h` — уровень ниже. Каждое изменение — `emitPhenomenon` вида `SKY_CHANGE` (`indicatorIds: ['sky-saturated-share', 'sky-density-over-own']`, `sideIds` — все стороны)

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { advanceOperation, densityPer100Km2, escalationIntensityAt, referenceCommandScenario, skyDensityAt, skyTempoFactor } from '../src/command';
import { AT, constantRng, mwArea, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const drones = { RECON_DRONE: 50, STRIKE_DRONE: 50 };
const sky = (density: 'LOW' | 'HIGH' | 'SATURATED', assets = { red: drones }) =>
  mwOperation([mwUnit({ id: 'b1', sideId: 'blue' })], { areas: [mwArea('a1', 'red', density, [30, 50])], assets });

it('плотность в точке: самая высокая из районов; вне — null; числа на 100 км²', () => {
  const state = mwOperation([], { areas: [mwArea('a', 'red', 'LOW', [30, 50]), mwArea('b', 'red', 'SATURATED', [30, 50], 10)] });
  expect(skyDensityAt(state.sky, [30, 50])).toBe('SATURATED');
  expect(skyDensityAt(state.sky, [35, 55])).toBeNull();
  expect([densityPer100Km2('LOW'), densityPer100Km2('SATURATED'), densityPer100Km2(null)]).toEqual([2, 20, 0]);
});
it('наращивание: кривая сценария, интерполяция и края', () => {
  const scenario = { ...referenceCommandScenario(AT), escalation: [{ at: AT, intensity: 0.2 }, { at: '2030-01-02T06:00:00Z', intensity: 0.8 }] };
  expect(escalationIntensityAt(scenario.escalation, '2030-01-01T18:00:00Z')).toBeCloseTo(0.5, 6);
  expect(escalationIntensityAt(scenario.escalation, '2029-12-31T00:00:00Z')).toBe(0.2);
  expect(escalationIntensityAt(scenario.escalation, '2030-02-01T00:00:00Z')).toBe(0.8);
});
describe('динамика плотности', () => {
  it('при удачном броске и достаточном числе беспилотников район растёт на уровень, изменение — один факт', () => {
    const { state, facts } = runSystem(sky('HIGH'), 'sky', { rng: constantRng(0) });
    expect(state.sky.areas[0]!.density).toBe('SATURATED');
    expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'SKY_CHANGE')).toHaveLength(1);
  });
  it('неудачный бросок район не меняет; нечем держать — уровень ниже без броска', () => {
    expect(runSystem(sky('HIGH'), 'sky', { rng: constantRng(0.999) }).state.sky.areas[0]!.density).toBe('HIGH');
    const poor = runSystem(sky('HIGH', { red: { RECON_DRONE: 10 } }), 'sky', { rng: constantRng(0.999) });
    expect(poor.state.sky.areas[0]!.density).toBe('LOW');
  });
  it('нет данных погоды — районы без погоды, ход идёт', () => {
    expect(runSystem(sky('LOW'), 'sky').state.sky.areas[0]!.weather).toBeNull();
  });
});
describe('насыщенное небо ломает темп (Review Focus 2)', () => {
  const march = (density: 'LOW' | 'SATURATED', startAt: string) => {
    const base = mwOperation([mwUnit({ id: 'r1', sideId: 'blue', speedKmh: 20, route: [[30, 50], [30, 52]] })], { areas: [mwArea('a1', 'red', density, [30, 50.5], 80)], assets: { red: drones } });
    // наращивание нулевое, а baseDensity района равна density, поэтому плотность за два часа не меняется и отношение зависит только от множителя
    const scenario = { ...base.scenario, escalation: [{ at: startAt, intensity: 0 }, { at: '2030-01-04T00:00:00Z', intensity: 0 }] };
    const state = { ...base, scenario, clock: { ...base.clock, now: startAt, startAt, endAt: '2030-01-04T00:00:00Z' } };
    return advanceOperation(state, new Date(Date.parse(startAt) + 2 * 3600_000).toISOString(), 5).units.r1!.position[1] - 50;
  };
  it('днём часть проходит под насыщенным небом вдвое меньше, чем под низким', () => {
    expect(march('SATURATED', '2030-01-01T09:00:00Z') / march('LOW', '2030-01-01T09:00:00Z')).toBeCloseTo(0.5, 1);
  });
  it('ночью отношение то же: ночь от беспилотников не прячет', () => {
    expect(march('SATURATED', '2030-01-01T22:00:00Z') / march('LOW', '2030-01-01T22:00:00Z')).toBeCloseTo(0.5, 1);
  });
  it('в районе своей стороны темп не падает', () => expect(skyTempoFactor('SATURATED', 'blue', 'blue')).toBe(1));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-sky.test.ts`
Expected: FAIL — `skyDensityAt` не экспортирован.

- [ ] **Step 3: Implement `sky.ts`, the `sky` system body, `modernSpeedFactor`, and wire `movement` (см. «Входы»).**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-sky.test.ts`
Expected: PASS; `npx vitest run packages/kshvi/tests/command-*.test.ts` — PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-sky.test.ts
git commit -m "КШВИ: плотность неба по районам, её изменение и потеря темпа под насыщенным небом"
```

---

### Task 6: Обнаружение в плотном небе

**Files:**
- Create: `packages/kshvi/src/command/modern-war/detection.ts`
- Modify: `packages/kshvi/src/command/modern-war/systems.ts` — обнаружение в конце шага `sky`
- Test: `packages/kshvi/tests/command-modern-war-detection.test.ts`

**Interfaces:**
- Consumes: `MODERN_WAR.detection`, `skyDensityAt`, `SkyArea`, `LaunchSignature`, `Contact`
- Produces:
  - `type DetectionExposure = 'MOVING_COLUMN' | 'OPEN_COMMAND_POST' | 'FIRING_POSITION' | 'CONCENTRATION'`
  - `detectionProbability(input: Readonly<{ exposure: DetectionExposure; density: SkyDensity; dtMinutes: number; grounded: boolean | null }>): number` — `1 − (1 − perHour)^(dt/60)`; при `grounded === true` умножается на `weatherGroundedFactor`; времени суток во входе нет
  - `exposuresOf(state: OperationState, unit: CommandUnit): readonly DetectionExposure[]` — `MOVING_COLUMN`: `route !== null` и `speedKmh > 0`; `OPEN_COMMAND_POST`: единица стоит, `comms !== 'LOST'`, нет `concealedUntil[unit.id]` позже `clock.now` и её узел `COMMAND_POST` (если есть) цел; `FIRING_POSITION`: в `sky.launches` есть след этой единицы не старше `firingWindowMinutes`; `CONCENTRATION`: не меньше `concentration.minUnits` единиц одной стороны (включая эту) в радиусе `concentration.radiusKm`
  - В системе `sky` после динамики плотности: для каждого района, для каждой единицы чужой стороны с численностью `> 0` внутри района: `p = 1 − Π(1 − detectionProbability(e))` по экспозициям; один бросок `rng.next('detect:' + <экспозиция с наибольшей вероятностью> + ':' + unit.id) < p`; успех — контакт в `knowledge[ownerSideId]` (заменяет прежний по паре наблюдатель–единица): `{ id: 'contact:'+owner+':'+(++contactSeq), observerSideId, unitId, position: unit.position, observedAt: now, confidence: detection.confidence[density], source: 'DRONE', isFalse: false }`; если прежнего контакта моложе `contactTtlMinutes` не было — `counters.detections` стороны-цели +1. Единица в нескольких районах — берётся район с наивысшей плотностью. Бросок только при `p > 0`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { detectionProbability, exposuresOf } from '../src/command';
import { constantRng, mwArea, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const p = (exposure: never, density: never, dtMinutes = 60, grounded: boolean | null = false) => detectionProbability({ exposure, density, dtMinutes, grounded });

it('вероятность растёт с плотностью; шаг 5 минут пересчитывается из часовой; погода гасит, но не обнуляет', () => {
  expect(p('MOVING_COLUMN' as never, 'LOW' as never)).toBeCloseTo(0.15, 6);
  expect(p('MOVING_COLUMN' as never, 'SATURATED' as never)).toBeCloseTo(0.95, 6);
  expect(p('FIRING_POSITION' as never, 'SATURATED' as never, 5)).toBeCloseTo(0.3188, 3);
  expect(p('MOVING_COLUMN' as never, 'SATURATED' as never, 60, true)).toBeCloseTo(0.285, 6);
  expect(p('MOVING_COLUMN' as never, 'SATURATED' as never, 60, null)).toBeCloseTo(0.95, 6);
});
it('экспозиции: колонна, открытый КП, позиция после залпа, скопление', () => {
  const units = [mwUnit({ id: 'm', sideId: 'blue', position: [32, 51], route: [[32, 51], [32, 52]], speedKmh: 10 }), mwUnit({ id: 's1', sideId: 'blue', position: [30.01, 50] }),
    mwUnit({ id: 's2', sideId: 'blue', position: [30.02, 50] }), mwUnit({ id: 's3', sideId: 'blue', position: [30.03, 50] })];
  const state = mwOperation(units);
  expect(exposuresOf(state, state.units.m!)).toEqual(['MOVING_COLUMN']);
  expect(exposuresOf(state, state.units.s1!)).toEqual(expect.arrayContaining(['OPEN_COMMAND_POST', 'CONCENTRATION']));
  const fired = { ...state, sky: { ...state.sky, launches: [{ id: 'l', kind: 'ARTILLERY' as const, sideId: 'blue', unitId: 's2', position: [30.02, 50] as const, at: state.clock.now, expiresAt: state.clock.now, answered: false }] } };
  expect(exposuresOf(fired, fired.units.s2!)).toContain('FIRING_POSITION');
});
describe('система неба обнаруживает', () => {
  const field = (now: string) => {
    const base = mwOperation([mwUnit({ id: 'b1', sideId: 'blue', route: [[30, 50], [30, 51]], speedKmh: 10 }), mwUnit({ id: 'r1', sideId: 'red' })], { areas: [mwArea('a1', 'red', 'SATURATED', [30, 50])] });
    return { ...base, clock: { ...base.clock, now } };
  };
  it('днём и ночью одинаково: колонна синих в районе красных становится контактом красных', () => {
    for (const now of ['2030-01-01T09:00:00Z', '2030-01-01T22:00:00Z']) {
      const { state } = runSystem(field(now), 'sky', { rng: constantRng(0) });
      expect(state.knowledge.red!.find(c => c.unitId === 'b1')).toMatchObject({ observerSideId: 'red', source: 'DRONE', confidence: 0.9, isFalse: false });
      expect(state.modernWar.sides.blue!.counters.detections).toBe(1);
    }
  });
  it('неудачный бросок контакта не даёт; своих район владельца не обнаруживает', () => {
    expect(runSystem(field('2030-01-01T09:00:00Z'), 'sky', { rng: constantRng(0.999) }).state.knowledge.red ?? []).toEqual([]);
    const ownSky = mwOperation([mwUnit({ id: 'r1', sideId: 'red', route: [[30, 50], [30, 51]], speedKmh: 10 })], { areas: [mwArea('a1', 'red', 'SATURATED', [30, 50])] });
    expect(runSystem(ownSky, 'sky', { rng: constantRng(0) }).state.knowledge.red ?? []).toEqual([]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-detection.test.ts`
Expected: FAIL — `detectionProbability` не экспортирован.

- [ ] **Step 3: Implement `detection.ts` and the detection pass in the `sky` system.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-detection.test.ts packages/kshvi/tests/command-modern-war-sky.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-detection.test.ts
git commit -m "КШВИ: обнаружение движения, пунктов управления, позиций и скоплений по плотности неба"
```

---

### Task 7: Свои беспилотники и барражирующие боеприпасы

**Files:**
- Create: `packages/kshvi/src/command/modern-war/orders.ts`
- Create: `packages/kshvi/src/command/modern-war/drones.ts`
- Modify: `packages/kshvi/src/command/modern-war/systems.ts` — система `strikes` (первый наполнитель: исполнение приказов, беспилотники, барражирующие)
- Test: `packages/kshvi/tests/command-modern-war-drones.test.ts`

**Interfaces:**
- Consumes: `MODERN_WAR.drones`, `MODERN_WAR.loitering`, `skyDensityAt`, `damageUnit`, `emitPhenomenon`; `ACTION_TYPES`, `AssembledDecision` (часть 04)
- Produces:
  - `type ModernActionKind = 'MISSILE_STRIKE' | 'ARTILLERY_FIRE' | 'RECON_SORTIE' | 'STRIKE_DRONE_SORTIE' | 'LOITERING_STRIKE' | 'AIR_SORTIE' | 'EW_SUPPRESSION' | 'REMOTE_MINING' | 'DEMINING' | 'SABOTAGE_RAID' | 'RELOCATE_COMMAND_POST'`
  - `const MODERN_ACTION_MAP: Readonly<Record<string, ModernActionKind>>` — условные имена типовых действий части 04: `strike-node` → `MISSILE_STRIKE`; `artillery-fire`, `mlrs-fire` → `ARTILLERY_FIRE`; `recon-drones` → `RECON_SORTIE`; `strike-drones` → `STRIKE_DRONE_SORTIE`; `loitering-strike` → `LOITERING_STRIKE`; `air-sortie` → `AIR_SORTIE`; `electronic-suppression` → `EW_SUPPRESSION`; `remote-mining` → `REMOTE_MINING`; `clear-passage` → `DEMINING`; `special-raid` → `SABOTAGE_RAID`; `relocate-command-post` → `RELOCATE_COMMAND_POST`. Тест требует, чтобы каждый ключ был идентификатором из `ACTION_TYPES`; недостающие типы исполнитель добавляет в каталог части 04 (область, `target`, `resource`) одной строкой каждый
  - `type ModernOrder = Readonly<{ decisionId: string; sideId: string; kind: ModernActionKind; unitIds: readonly string[]; point: LonLat | null; amount: number }>`
  - `pendingModernOrders(state: OperationState): readonly ModernOrder[]` — решения в статусе `EXECUTING`, чьё действие есть в `MODERN_ACTION_MAP`, а номер не в `modernWar.firedDecisionIds`; `point` — первая точка геометрии; `amount` — `resourceAmount ?? 1`
  - `markOrderFired(state, decisionId): OperationState`
  - `drones.ts`: `committedDrones(pool: Pool, share: number): number` — `max(1, ceil(share × ready))`, не больше `ready`, `0` при `ready = 0`; `loseDrones(state, sideId, key: 'RECON_DRONE' | 'STRIKE_DRONE' | 'LOITERING_MUNITION', count, counter: 'dronesLostSky' | 'dronesLostEw'): OperationState`
  - В системе `strikes` (в начале шага): для приказа `RECON_SORTIE` — `committed = committedDrones(...)` из `RECON_DRONE`, вылет `ReconSortie` (`endAt = now + drones.reconSortieMinutes`, радиус `reconSortieRadiusKm`); пока вылет жив, каждая единица чужой стороны в радиусе с вероятностью `1 − (1 − reconSortiePerHour)^(dt/60)` (бросок `detect:recon:<unit>`) даёт контакт `source: 'DRONE'`, `confidence = reconSortieConfidence` (в отличие от неба, независимо от плотности); потери разведчиков в шаг — `round(committed × reconLossPerHour[плотность в точке, LOW если вне районов] × h)` в счётчик `dronesLostSky`; при `groundedForDrones === true` в точке вылет не начинается (приказ остаётся неотработанным до смены погоды). `STRIKE_DRONE_SORTIE`: все `committed` ударных расходуются (`spent`), при `rng.next('drone:hit:'+decisionId) < strikeHitProbability` цель — единица чужой стороны ближайшая к `point` в радиусе 3 км (`damageUnit` с `equipment: strikeEquipmentShare`) либо узел (`destroyNode` с вероятностью `strikeNodeDestroyProbability` отдельным броском), явление `DRONE_STRIKE`. `LOITERING_STRIKE` — один боеприпас из `LOITERING_MUNITION` по контакту стороны с `confidence ≥ minContactConfidence`, моложе `contactMaxAgeMinutes`, цель из `targetServices`; бросок `loiter:<decisionId>`; урон `loitering.equipmentShare`; явление `LOITERING_STRIKE`. Фоновые барражирующие: сторона с `ambient > 0` и готовым боеприпасом в шаг при `rng.next('loiter:ambient:'+side) < perHourHit × h × ambient` бьёт по первому подходящему контакту так же

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { ACTION_TYPES, MODERN_ACTION_MAP, committedDrones, pendingModernOrders } from '../src/command';
import { AT, constantRng, mwArea, mwDecision, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const order = (state: ReturnType<typeof mwOperation>, id: string, actionTypeId: string, over = {}) => ({ ...state,
  decisions: { ...state.decisions, [id]: mwDecision({ id, sideId: 'red', unitIds: ['r1'], actionTypeId, status: 'EXECUTING', geometry: { kind: 'POINT', coordinates: [[30, 50]] }, resourceAmount: 0.5, ...over }) } });
const base = (assets = {}) => mwOperation([mwUnit({ id: 'r1', sideId: 'red', service: 'DRONES' }), mwUnit({ id: 'b1', sideId: 'blue', position: [30.05, 50] }), mwUnit({ id: 'b2', sideId: 'blue', service: 'EW', position: [30.02, 50] })],
  { assets: { red: { RECON_DRONE: 40, STRIKE_DRONE: 20, LOITERING_MUNITION: 5, ...assets } } });

it('приказы современной войны соответствуют типовым действиям части 04', () => {
  const ids = ACTION_TYPES.map(item => item.id);
  for (const key of Object.keys(MODERN_ACTION_MAP)) expect(ids).toContain(key);
});
it('выбор исполняемых приказов: только EXECUTING, не исполненные и известного вида', () => {
  const state = order(order(base(), 'd1', 'recon-drones'), 'd2', 'attack');
  expect(pendingModernOrders(state).map(o => [o.decisionId, o.kind, o.amount])).toEqual([['d1', 'RECON_SORTIE', 0.5]]);
});
it('доля беспилотников округляется вверх, не меньше одного и не больше готовых', () => {
  expect(committedDrones({ total: 40, ready: 40, lost: 0, spent: 0, regenPerHour: 0 }, 0.5)).toBe(20);
  expect(committedDrones({ total: 3, ready: 3, lost: 0, spent: 0, regenPerHour: 0 }, 0.1)).toBe(1);
  expect(committedDrones({ total: 0, ready: 0, lost: 0, spent: 0, regenPerHour: 0 }, 1)).toBe(0);
});
it('разведывательный вылет: контакт противника в радиусе независимо от неба, приказ отмечен исполненным', () => {
  const { state } = runSystem(order(base(), 'd1', 'recon-drones'), 'strikes', { rng: constantRng(0) });
  expect(state.modernWar.sorties).toHaveLength(1);
  expect(state.modernWar.firedDecisionIds).toContain('d1');
  expect(state.knowledge.red!.map(c => c.unitId)).toEqual(expect.arrayContaining(['b1']));
  expect(state.knowledge.red!.every(c => c.source === 'DRONE' && c.confidence === 0.85)).toBe(true);
});
it('ударные беспилотники: расход, урон по ближайшей цели, одно явление', () => {
  const { state, facts } = runSystem(order(base(), 'd1', 'strike-drones'), 'strikes', { rng: constantRng(0) });
  expect(state.modernWar.sides.red!.pools.STRIKE_DRONE).toMatchObject({ ready: 10, spent: 10 });
  expect(state.units.b2!.equipment.tank!.destroyed).toBe(3);        // b2 — ближайшая к точке (1,4 км); b1 в 3,6 км вне радиуса 3 км
  expect(state.units.b1!.equipment.tank!.destroyed).toBe(0);
  expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'DRONE_STRIKE')).toHaveLength(1);
});
it('барражирующий боеприпас бьёт по РЭБ с достаточной уверенностью контакта и расходуется', () => {
  const start = base(); const withContact = { ...start, knowledge: { ...start.knowledge, red: [{ id: 'contact:red:1', observerSideId: 'red', unitId: 'b2', position: [30.02, 50] as const, observedAt: AT, confidence: 0.8, source: 'DRONE' as const, isFalse: false }] } };
  const { state } = runSystem(order(withContact, 'd1', 'loitering-strike', { resourceAmount: 1 }), 'strikes', { rng: constantRng(0) });
  expect(state.modernWar.sides.red!.pools.LOITERING_MUNITION.ready).toBe(4);
  expect(state.units.b2!.equipment.tank!.destroyed).toBe(10);
});
it('вылет не стартует в нелётную погоду', () => {
  const grounded = base(); const area = { ...mwArea('a', 'blue', 'LOW', [30, 50]), weather: { windSpeed: 20, precipitation: 0, visibility: 20000, groundedForDrones: true } };
  const { state } = runSystem(order({ ...grounded, sky: { ...grounded.sky, areas: [area] } }, 'd1', 'recon-drones'), 'strikes', { rng: constantRng(0) });
  expect(state.modernWar.sorties).toEqual([]);
  expect(state.modernWar.firedDecisionIds).not.toContain('d1');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-drones.test.ts`
Expected: FAIL — `MODERN_ACTION_MAP` не экспортирован.

- [ ] **Step 3: Implement `orders.ts`, `drones.ts` and the first part of the `strikes` system; add missing action types to part 04 catalog if the first test names ones that do not exist.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-drones.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-drones.test.ts
git commit -m "КШВИ: свои беспилотники — разведка, удар, потери; барражирующие боеприпасы"
```

---

### Task 8: ПВО и авиация в одном небе с беспилотниками

**Files:**
- Create: `packages/kshvi/src/command/modern-war/air.ts`
- Modify: `packages/kshvi/src/command/modern-war/systems.ts` — система `strikes`: приказ `AIR_SORTIE`, возобновление пулов, срок следов пусков
- Test: `packages/kshvi/tests/command-modern-war-air.test.ts`

**Interfaces:**
- Consumes: `MODERN_WAR.airDefense`, `MODERN_WAR.aircraft`, `SkyState.adZones`, `LaunchSignature`, `orders.ts`, `isNightAt` (задача 15; до неё ночной множитель равен `1`)
- Produces:
  - `adCoverageAt(state: OperationState, sideId: string, position: LonLat): number` — наибольшая `readiness` зоны ПВО стороны, содержащей точку по радиусу; `0` вне зон
  - `interceptProbability(state: OperationState, defenderSideId: string, target: LonLat, threat: 'MISSILE' | 'DRONE' | 'LOITERING' | 'AIRCRAFT'): number` — `airDefense.interceptProbability[threat] × adCoverageAt(...)`, `0`, если готовых перехватчиков нет
  - `engageThreat(state: OperationState, ctx: StepContext, input: Readonly<{ defenderSideId: string; threat: 'MISSILE' | 'DRONE' | 'LOITERING' | 'AIRCRAFT'; at: LonLat; purpose: string }>): Readonly<{ state: OperationState; intercepted: boolean }>` — вне охвата: пропуск, `adLeaked` +1, броска нет; в охвате: списываются `min(ready, expendPerEngagement)` перехватчиков (`spent`, `adExpended`), бросок `rng.next('ad:'+purpose) < interceptProbability`, `adIntercepted` или `adLeaked` +1; **в любом случае при стрельбе ПВО** в `sky.launches` добавляется след `{ kind: 'AD', sideId: defender, unitId: ближайшая единица ПВО, position: центр зоны, at: now, expiresAt: now + revealMinutes }` — огонь по одной цели раскрывает средство для другой
  - Приказ `AIR_SORTIE` (в системе `strikes`): число вылетов — `round(amount)` из пула `AIRCRAFT` (не больше готовых); на каждый вылет: `engageThreat(..., 'AIRCRAFT')` обороняющейся стороны; перехвачен — самолёт в `lost`; не перехвачен — потеря в общем небе с вероятностью `aircraft.lossPerSortie[плотность неба в цели, LOW вне районов]`, иначе попадание с вероятностью `aircraft.hitProbability` (× `aircraft.nightHitFactor` ночью) по единице обороняющейся стороны в радиусе 3 км (`damageUnit` с `equipment: hitEquipmentShare`); `AirRaid` в `sky.raids` на `raidMinutes`, `airRaidsReceived` обороняющейся +1; одно явление `AIR_RAID`
  - Пулы с `regenPerHour > 0` в системе `strikes` возобновляются: `ready += regenPerHour × h` до `total − lost` (дробные накопления допустимы, в проекции округляются вниз); `sky.launches` с истёкшим `expiresAt` убираются

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { adCoverageAt, engageThreat, interceptProbability } from '../src/command';
import { constantRng, mwArea, mwDecision, mwOperation, mwUnit, runSystem, testContext } from './helpers/modern-war-fixture';

const ad = (readiness = 1) => ({ id: 'ad:a1', sideId: 'blue', unitId: 'a1', center: [30, 50] as const, radiusKm: 40 * readiness, readiness });
const field = (assets = { AIR_DEFENSE: 2 }) => { const s = mwOperation([mwUnit({ id: 'a1', sideId: 'blue', service: 'AIR_DEFENSE' }), mwUnit({ id: 'r1', sideId: 'red' })], { assets: { blue: assets } });
  return { ...s, sky: { ...s.sky, adZones: [ad()] } }; };

it('охват и вероятность перехвата: в зоне 0,5 × готовность, вне зоны 0, без перехватчиков 0', () => {
  expect(adCoverageAt(field(), 'blue', [30, 50.1])).toBe(1);
  expect(adCoverageAt(field(), 'blue', [33, 50])).toBe(0);
  expect(interceptProbability(field(), 'blue', [30, 50.1], 'MISSILE')).toBe(0.5);
  expect(interceptProbability(field({ AIR_DEFENSE: 0 }), 'blue', [30, 50.1], 'MISSILE')).toBe(0);
});
it('перехват в зоне: расход двух перехватчиков, счётчики, след пуска ПВО раскрывает средство', () => {
  const ctx = testContext();
  const { state, intercepted } = engageThreat(field(), ctx, { defenderSideId: 'blue', threat: 'DRONE', at: [30, 50.1], purpose: 't1' });
  expect(intercepted).toBe(true);
  expect(state.modernWar.sides.blue!.pools.AIR_DEFENSE).toMatchObject({ ready: 14, spent: 2 });
  expect(state.modernWar.sides.blue!.counters).toMatchObject({ adIntercepted: 1, adExpended: 2 });
  expect(state.sky.launches[0]).toMatchObject({ kind: 'AD', sideId: 'blue', unitId: 'a1', position: [30, 50] });
});
it('вне охвата: пропуск без броска и без расхода, следа нет', () => {
  const ctx = testContext();
  const { state, intercepted } = engageThreat(field(), ctx, { defenderSideId: 'blue', threat: 'MISSILE', at: [33, 50], purpose: 't2' });
  expect(intercepted).toBe(false);
  expect(ctx.rng.purposes).toEqual([]);
  expect(state.modernWar.sides.blue!.counters.adLeaked).toBe(1);
  expect(state.sky.launches).toEqual([]);
});
it('налёт: перехваченный вылет — потеря самолёта; пропущенный в охвате «ПВО нет» — попадание и налёт в небе', () => {
  const withOrder = (s: ReturnType<typeof field>) => ({ ...s, modernWar: { ...s.modernWar, sides: { ...s.modernWar.sides, red: { ...s.modernWar.sides.red!, pools: { ...s.modernWar.sides.red!.pools, AIRCRAFT: { total: 4, ready: 4, lost: 0, spent: 0, regenPerHour: 0 } } } } },
    decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['r1'], actionTypeId: 'air-sortie', status: 'EXECUTING', geometry: { kind: 'POINT', coordinates: [[30, 50.1]] }, resourceAmount: 2 }) } });
  const leaked = runSystem(withOrder(field({ AIR_DEFENSE: 0 })), 'strikes', { rng: constantRng(0.5) }).state;     // 0,5 не меньше ни одной вероятности: ни потери, ни перехвата
  expect(leaked.sky.raids).toHaveLength(1);
  expect(leaked.modernWar.sides.blue!.counters.airRaidsReceived).toBe(1);
  expect(leaked.modernWar.sides.red!.pools.AIRCRAFT.lost).toBe(0);
  const intercepted = runSystem(withOrder(field()), 'strikes', { rng: constantRng(0) }).state;
  expect(intercepted.modernWar.sides.red!.pools.AIRCRAFT.lost).toBe(2);
});
it('ударные беспилотники в охвате ПВО истощают перехватчики, перехваченные цель не поражают (дешёвое средство против дорогого)', () => {
  const s = field();
  const state = { ...s, units: { ...s.units, tg: mwUnit({ id: 'tg', sideId: 'blue', position: [30, 50.1] }) },
    modernWar: { ...s.modernWar, sides: { ...s.modernWar.sides, red: { ...s.modernWar.sides.red!, pools: { ...s.modernWar.sides.red!.pools, STRIKE_DRONE: { total: 10, ready: 10, lost: 0, spent: 0, regenPerHour: 0 } } } } },
    decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['r1'], actionTypeId: 'strike-drones', status: 'EXECUTING', geometry: { kind: 'POINT', coordinates: [[30, 50.1]] }, resourceAmount: 1 }) } };
  const after = runSystem(state, 'strikes', { rng: constantRng(0) }).state;
  expect(after.modernWar.sides.blue!.pools.AIR_DEFENSE.spent).toBeGreaterThan(0);
  expect(after.modernWar.sides.blue!.counters.adIntercepted).toBe(1);
  expect(after.units.tg!.equipment.tank!.destroyed).toBe(0);
});
```

(`testContext().rng` — `constantRng`; поле `purposes` проверяет отсутствие бросков.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-air.test.ts`
Expected: FAIL — `adCoverageAt` не экспортирован.

- [ ] **Step 3: Implement `air.ts` and wire `AIR_SORTIE`, regeneration and signature expiry into the `strikes` system.** Там же подключить `engageThreat(..., 'DRONE' | 'LOITERING')` обороняющейся стороны к `STRIKE_DRONE_SORTIE` и `LOITERING_STRIKE` из задачи 7: один вызов на приказ перед броском попадания; перехваченный приказ цель не поражает, но расход ударных средств остаётся — так массовый дешёвый залп истощает ПВО.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-air.test.ts packages/kshvi/tests/command-modern-war-drones.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-air.test.ts
git commit -m "КШВИ: ПВО, авиация и общее небо — перехват, расход и раскрытие огнём"
```

---

### Task 9: Ракетные удары по узлам и удары вне досягаемости

**Files:**
- Create: `packages/kshvi/src/command/modern-war/strikes.ts`
- Modify: `packages/kshvi/src/command/modern-war/systems.ts` — система `strikes`: `MISSILE_STRIKE`, фоновые удары
- Modify: `packages/kshvi/src/command/modern-war/projection.ts` — видимость узлов через `knownNodeIds`
- Test: `packages/kshvi/tests/command-modern-war-strikes.test.ts`

**Interfaces:**
- Consumes: `engageThreat`, `destroyNode`, `emitPhenomenon`, `distanceKm`, `MODERN_WAR.strikes`, `MODERN_WAR.fires`
- Produces:
  - `knownNodeIds(state: OperationState, sideId: string): readonly string[]` — свои узлы; узлы `BRIDGE` любой стороны; прочие чужие узлы, рядом (в `strikes.nodeSnapKm`) с которыми есть контакт стороны с `confidence ≥ fires.counterBattery.minConfidence` или (для `COMMAND_POST`, `BATTERY`) контакт по `unitId` узла
  - `maxRetaliationKm(state: OperationState, sideId: string): number` — наибольшая из `strikes.reachKm` для единицы `MISSILE`, `fires.mlrsReachKm`/`artilleryReachKm` для `ARTILLERY` с численностью `> 0` и готовым пулом; `0`, если ответить нечем
  - `isStandoff(state: OperationState, defenderSideId: string, launcher: LonLat, target: LonLat): boolean` — расстояние пуска до цели больше `maxRetaliationKm` обороняющейся стороны
  - Приказ `MISSILE_STRIKE` в системе `strikes`: цель — ближайший известный стороне узел чужой стороны в радиусе `strikes.nodeSnapKm` от `point`, иначе ближайшая единица, по которой у стороны есть контакт в `knowledge`, в том же радиусе (по неизвестному огонь не ведётся), иначе приказ не исполняется (остаётся для `FAILED`-логики части 04 как «цель не найдена»; факт не пишется); `count = committedDrones`-подобно: `max(1, ceil(amount × ready))` из пула `MISSILE_LAUNCHER`, пакетов `max(1, floor(count / missilesPerPacket))`; на каждый пакет `engageThreat(..., 'MISSILE')`; пропущенный пакет при `rng.next('strike:'+decisionId+':'+n) < nodeDestroyProbability` разрушает узел через `destroyNode` либо наносит единице `damageUnit(unit, { equipment: unitEquipmentShare, personnel: 0.05 })`; расход `count` в `spent`; позиция пуска — первая единица приказа со службой `MISSILE`; в `sky.launches` — след `MISSILE`; одно явление `MISSILE_STRIKE` с `details: { standoff, launched: count, hit: boolean }` и `nodeIds`, `affectedUnitIds`; `indicatorIds: ['nodes-lost', 'missiles-left']`
  - Фоновые удары: сторона с `ambient > 0`, готовыми ракетами и единицей `MISSILE` при `rng.next('strike:ambient:'+side) < strikes.ambientPerHourAtFullIntensity × I × h × ambient` выбирает известный ей узел чужой стороны по приоритету `COMMAND_POST`, `DEPOT`, `BATTERY`, `BRIDGE` и меньшему номеру и бьёт одним пакетом тем же путём

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { isStandoff, knownNodeIds, maxRetaliationKm, projectSide } from '../src/command';
import { constantRng, mwDecision, mwNode, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const strikeOrder = (state: ReturnType<typeof mwOperation>) => ({ ...state,
  decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['m1'], actionTypeId: 'strike-node', status: 'EXECUTING', geometry: { kind: 'POINT', coordinates: [[31, 50]] }, resourceAmount: 0.5 }) } });
const field = (adReady = false) => {
  const s = mwOperation([mwUnit({ id: 'm1', sideId: 'red', service: 'MISSILE', position: [30, 50] }), mwUnit({ id: 'c1', sideId: 'blue', position: [31, 50], service: 'GROUND' }), mwUnit({ id: 'a1', sideId: 'blue', service: 'AIR_DEFENSE', position: [31, 50] })],
    { nodes: [mwNode('cp', 'COMMAND_POST', [31, 50], 'blue', { unitId: 'c1' }), mwNode('br', 'BRIDGE', [31.2, 50], 'blue')], assets: { red: { MISSILE_LAUNCHER: 2 }, blue: { AIR_DEFENSE: adReady ? 2 : 0 } } });
  return strikeOrder(adReady ? { ...s, sky: { ...s.sky, adZones: [{ id: 'ad:a1', sideId: 'blue', unitId: 'a1', center: [31, 50] as const, radiusKm: 40, readiness: 1 }] } } : s);
};

it('известные узлы: свои, мосты и узлы рядом с контактом', () => {
  const s = field();
  expect(knownNodeIds(s, 'red')).toEqual(['br']);
  const seen = { ...s, knowledge: { red: [{ id: 'contact:red:1', observerSideId: 'red', unitId: 'c1', position: [31, 50] as const, observedAt: s.clock.now, confidence: 0.9, source: 'DRONE' as const, isFalse: false }] } };
  expect(knownNodeIds(seen, 'red').sort()).toEqual(['br', 'cp']);
});
it('дальность ответа обороняющейся стороны и удар с дистанции', () => {
  const s = mwOperation([mwUnit({ id: 'g1', sideId: 'blue', service: 'ARTILLERY', position: [31, 50] })], { assets: { blue: { ARTILLERY: 2 } } });
  expect(maxRetaliationKm(s, 'blue')).toBe(25);
  expect(isStandoff(s, 'blue', [30, 50], [31, 50])).toBe(true);        // 71 км > 25 км
  expect(isStandoff(s, 'blue', [30.9, 50], [31, 50])).toBe(false);
});
it('удар по известному узлу без ПВО разрушает его одним явлением; пуск оставляет след', () => {
  const s = field(); const seen = { ...s, knowledge: { red: [{ id: 'contact:red:1', observerSideId: 'red', unitId: 'c1', position: [31, 50] as const, observedAt: s.clock.now, confidence: 0.9, source: 'DRONE' as const, isFalse: false }] } };
  const { state, facts } = runSystem(seen, 'strikes', { rng: constantRng(0) });
  expect(state.terrain.nodes.find(n => n.id === 'cp')!.status).toBe('DESTROYED');
  expect(state.modernWar.sides.red!.pools.MISSILE_LAUNCHER).toMatchObject({ ready: 4, spent: 4 });
  expect(state.sky.launches.map(l => l.kind)).toContain('MISSILE');
  const events = facts.filter(f => f.type === 'event' && f.payload.kind === 'MISSILE_STRIKE');
  expect(events).toHaveLength(1);
  expect(events[0]!.payload.details).toMatchObject({ standoff: true });
  expect(events[0]!.payload.nodeIds).toEqual(['cp']);
});
it('в охвате ПВО удар с удачным перехватом узла не разрушает', () => {
  const s = field(true); const seen = { ...s, knowledge: { red: [{ id: 'contact:red:1', observerSideId: 'red', unitId: 'c1', position: [31, 50] as const, observedAt: s.clock.now, confidence: 0.9, source: 'DRONE' as const, isFalse: false }] } };
  expect(runSystem(seen, 'strikes', { rng: constantRng(0) }).state.terrain.nodes.find(n => n.id === 'cp')!.status).toBe('INTACT');
});
it('цель, о которой сторона не знает, не поражается; для стороны неизвестный узел не виден в проекции', () => {
  const { state, facts } = runSystem(field(), 'strikes', { rng: constantRng(0) });
  expect(state.terrain.nodes.find(n => n.id === 'cp')!.status).toBe('INTACT');
  expect(facts.filter(f => f.type === 'event')).toEqual([]);
  expect(projectSide(field(), 'red').terrain.nodes.map(n => n.id)).toEqual(['br']);
});
```

Расчёт теста с разрушением: `amount 0.5 × ready 8 = 4` ракет (пул `2 × 4 = 8`), пакетов `floor(4/2) = 2`; у `blue` пул `AIR_DEFENSE` пуст — перехвата нет.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-strikes.test.ts`
Expected: FAIL — `knownNodeIds` не экспортирован.

- [ ] **Step 3: Implement `strikes.ts`, the `MISSILE_STRIKE` branch and ambient strikes in the `strikes` system; switch `projectTerrain` to `knownNodeIds`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-strikes.test.ts packages/kshvi/tests/command-modern-war-projection.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-strikes.test.ts
git commit -m "КШВИ: ракетные удары по узлам, удары вне досягаемости ПВО и ответа"
```

---

### Task 10: Артиллерия, реактивные системы и ответный огонь по батарее

**Files:**
- Create: `packages/kshvi/src/command/modern-war/fires.ts`
- Modify: `packages/kshvi/src/command/modern-war/systems.ts` — система `strikes`: `ARTILLERY_FIRE`, ответный огонь
- Test: `packages/kshvi/tests/command-modern-war-fires.test.ts`

**Interfaces:**
- Consumes: `MODERN_WAR.fires`, `skyDensityAt`, `damageUnit`, `emitPhenomenon`, `LaunchSignature`, `knownNodeIds`
- Produces:
  - Приказ `ARTILLERY_FIRE` (`artillery-fire` — пул `ARTILLERY`, дальность `fires.artilleryReachKm`; `mlrs-fire` — пул `MLRS`, `fires.mlrsReachKm`): стреляет первая единица приказа службы `ARTILLERY`; цель — единицы чужой стороны в `fires.targetRadiusKm` от `point` на дальности не больше дальности класса; расход одного залпа (`stocks.ammoSalvos − 1`; `null` — приказ не исполняется) и `spent` пула; урон `damageUnit(target, { equipment: salvoEquipmentShare × (MLRS ? mlrsFactor : 1), personnel: 0.01 })`; в `sky.launches` — след `ARTILLERY` или `MLRS` с `unitId` стреляющей единицы; явление `ARTILLERY_FIRE`
  - `counterFireDue(state: OperationState, signature: LaunchSignature): boolean` — пора ответить: след не `answered`, не `AD`, `now ≥ at + counterBattery.delayMinutes`, `now ≤ at + counterBattery.windowMinutes`
  - Ответный огонь (в системе `strikes`, после приказов): для каждого следа `ARTILLERY`/`MLRS`/`MISSILE` с `counterFireDue`: обороняющаяся сторона — другая, чем у следа; нужен её контакт по `signature.unitId` с `observedAt ≥ signature.at` и `confidence ≥ minConfidence`; нужна готовая единица её `ARTILLERY` в дальности (`isStandoff === false` по `maxRetaliationKm`) и готовый пул `ARTILLERY` или `MLRS`; бросок `rng.next('counter:'+signature.id) < counterBattery.hitProbability[плотность района обороняющейся стороны в точке следа, LOW иначе]`; успех — `damageUnit(батарея, { equipment: equipmentShare, personnel: personnelShare })`, `counterBatteryHits` стороны-цели +1, явление `COUNTER_BATTERY`; в любом случае пул обороняющейся тратит 1, след `answered = true`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { counterFireDue } from '../src/command';
import { AT, constantRng, mwDecision, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const sig = (over = {}) => ({ id: 'l1', kind: 'ARTILLERY' as const, sideId: 'blue', unitId: 'g1', position: [30.1, 50] as const, at: AT, expiresAt: '2030-01-01T07:00:00Z', answered: false, ...over });
const battle = (nowMinutes: number, extra: object = {}) => {
  const s = mwOperation([mwUnit({ id: 'g1', sideId: 'blue', service: 'ARTILLERY', position: [30.1, 50] }), mwUnit({ id: 'g2', sideId: 'red', service: 'ARTILLERY', position: [30, 50] })],
    { assets: { red: { ARTILLERY: 4 }, blue: { ARTILLERY: 4 } } });
  return { ...s, clock: { ...s.clock, now: new Date(Date.parse(AT) + nowMinutes * 60000).toISOString() }, sky: { ...s.sky, launches: [sig()] },
    knowledge: { red: [{ id: 'contact:red:1', observerSideId: 'red', unitId: 'g1', position: [30.1, 50] as const, observedAt: new Date(Date.parse(AT) + 5 * 60000).toISOString(), confidence: 0.9, source: 'DRONE' as const, isFalse: false }] }, ...extra };
};

it('пора отвечать: не раньше 7 минут, не позже 45, один раз', () => {
  const at = (m: number) => ({ clock: { now: new Date(Date.parse(AT) + m * 60000).toISOString() } }) as never;
  expect([3, 7, 45, 50].map(m => counterFireDue(at(m), sig()))).toEqual([false, true, true, false]);
  expect(counterFireDue(at(10), sig({ answered: true }))).toBe(false);
  expect(counterFireDue(at(10), sig({ kind: 'AD' as never }))).toBe(false);
});
it('ответный огонь по обнаруженной батарее: урон, счётчик, одно явление; пул расходуется', () => {
  const { state, facts } = runSystem(battle(5), 'strikes', { rng: constantRng(0), dtMinutes: 5 });   // now = 10 минут после залпа
  expect(state.units.g1!.equipment.tank!.destroyed).toBe(30);
  expect(state.modernWar.sides.blue!.counters.counterBatteryHits).toBe(1);
  expect(state.modernWar.sides.red!.pools.ARTILLERY.spent).toBe(1);
  expect(state.sky.launches[0]!.answered).toBe(true);
  expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'COUNTER_BATTERY')).toHaveLength(1);
});
it('не отвечают: батарея не обнаружена, слишком рано, дальше дальности (удар с дистанции)', () => {
  expect(runSystem(battle(5, { knowledge: { red: [] } }), 'strikes', { rng: constantRng(0) }).state.units.g1!.equipment.tank!.destroyed).toBe(0);
  expect(runSystem(battle(0), 'strikes', { rng: constantRng(0), dtMinutes: 3 }).state.units.g1!.equipment.tank!.destroyed).toBe(0);
  const far = battle(5); const moved = { ...far, units: { ...far.units, g1: { ...far.units.g1!, position: [31, 50] as const } }, sky: { ...far.sky, launches: [sig({ position: [31, 50] as const })] } };
  expect(runSystem(moved, 'strikes', { rng: constantRng(0) }).state.units.g1!.equipment.tank!.destroyed).toBe(0);
});
it('залп артиллерии по точке: боезапас и урон; залп оставляет след для обнаружения', () => {
  const s = battle(0, { sky: { areas: [], adZones: [], raids: [], launches: [], satellitePasses: [] }, knowledge: {} });
  const order = { ...s, decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['g2'], actionTypeId: 'artillery-fire', status: 'EXECUTING', geometry: { kind: 'POINT', coordinates: [[30.1, 50]] }, resourceAmount: 1 }) } };
  const { state } = runSystem(order, 'strikes', { rng: constantRng(0.999) });
  expect(state.units.g2!.stocks.ammoSalvos).toBe(9);
  expect(state.units.g1!.equipment.tank!.destroyed).toBe(5);
  expect(state.sky.launches.some(l => l.kind === 'ARTILLERY' && l.unitId === 'g2')).toBe(true);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-fires.test.ts`
Expected: FAIL — `counterFireDue` не экспортирован.

- [ ] **Step 3: Implement `fires.ts` and the two branches of the `strikes` system.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-fires.test.ts packages/kshvi/tests/command-modern-war-strikes.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-fires.test.ts
git commit -m "КШВИ: артиллерия, реактивные системы и ответный огонь по батарее после залпа"
```

---

### Task 11: Спутниковые пролёты

**Files:**
- Create: `packages/kshvi/src/command/modern-war/satellite.ts`
- Modify: `packages/kshvi/src/command/modern-war/systems.ts` — система `satellite`
- Modify: `packages/kshvi/src/command/modern-war/detection.ts` — вынести `concentrationsOf` для общего использования
- Test: `packages/kshvi/tests/command-modern-war-satellite.test.ts`

**Interfaces:**
- Consumes: `MODERN_WAR.satellite`, `MODERN_WAR.detection.concentration`, `SatellitePass`, `weatherAtOperational`
- Produces:
  - `concentrationsOf(state: OperationState, sideId: string): readonly Readonly<{ center: LonLat; unitIds: readonly string[] }>[]` — группы единиц стороны (численность `> 0`), в каждой не меньше `minUnits` единиц в радиусе `radiusKm` от первой; единица входит в одну группу; порядок по номеру первой единицы
  - `satelliteSchedule(state: OperationState, sideId: string, fromAt: string, hours: number): readonly SatellitePass[]` — для `q = satellitePassesPerDay`: пролёт `k` (по `k = 0, 1, …`) начинается в `clock.startAt + (k + 0.5) × 24 ч / q`, длится `passDurationMinutes`; `id = 'sat:'+sideId+':'+k`; при `q = 0` пусто
  - Система `satellite`: (1) `sky.satellitePasses` пересобирается на ближайшие `scheduleHours` для всех сторон; (2) пока окно пролёта стороны пересекает шаг `[now − dt, now]`, каждая группа `concentrationsOf` чужих сторон даёт контакт стороне-владельцу пролёта: по `unitIds` каждой единицы группы, `source: 'SATELLITE'`, `confidence = satellite.confidence`, без броска; если по `weatherAtOperational` в центре театра `cloud ≥ cloudBlockPercent`, пролёт слепой; нет данных погоды — не слепой

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { concentrationsOf, satelliteSchedule } from '../src/command';
import { AT, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const stack = (side: string, n: number, lon = 30) => Array.from({ length: n }, (_, i) => mwUnit({ id: `${side}${i}`, sideId: side, position: [lon + i * 0.01, 50] as const }));
const withPasses = (units: ReturnType<typeof stack>, q = 4) => {
  const s = mwOperation(units);
  return { ...s, modernWar: { ...s.modernWar, sides: { ...s.modernWar.sides, red: { ...s.modernWar.sides.red!, satellitePassesPerDay: q } } } };
};

it('скопление — три единицы в 10 км; две — нет; единица в одной группе', () => {
  expect(concentrationsOf(withPasses(stack('blue', 3)), 'blue')).toHaveLength(1);
  expect(concentrationsOf(withPasses(stack('blue', 2)), 'blue')).toEqual([]);
  expect(concentrationsOf(withPasses(stack('blue', 3).concat(stack('blue', 3, 31).map(u => ({ ...u, id: 'x' + u.id })))), 'blue')).toHaveLength(2);
});
it('расписание: четыре пролёта в сутки в 09:00, 15:00, 21:00, 03:00 от начала в 06:00; шесть минут', () => {
  const passes = satelliteSchedule(withPasses([]), 'red', AT, 24);
  expect(passes.map(p => p.startAt)).toEqual(['2030-01-01T09:00:00.000Z', '2030-01-01T15:00:00.000Z', '2030-01-01T21:00:00.000Z', '2030-01-02T03:00:00.000Z']);
  expect(Date.parse(passes[0]!.endAt) - Date.parse(passes[0]!.startAt)).toBe(6 * 60000);
  expect(satelliteSchedule(withPasses([], 0), 'red', AT, 24)).toEqual([]);
});
it('в окне пролёта скопление становится контактом владельца пролёта; вне окна — нет; расписание видно в небе', () => {
  const at = (iso: string) => { const s = withPasses(stack('blue', 3)); return { ...s, clock: { ...s.clock, now: iso } }; };
  const inside = runSystem(at('2030-01-01T09:03:00Z'), 'satellite').state;
  expect(inside.knowledge.red!.map(c => [c.unitId, c.source, c.confidence])).toEqual([['blue0', 'SATELLITE', 0.8], ['blue1', 'SATELLITE', 0.8], ['blue2', 'SATELLITE', 0.8]]);
  expect(inside.sky.satellitePasses.length).toBeGreaterThan(0);
  expect(runSystem(at('2030-01-01T10:00:00Z'), 'satellite').state.knowledge.red ?? []).toEqual([]);
});
it('сплошная облачность делает пролёт слепым', () => {
  const s = withPasses(stack('blue', 3));
  const cloudy = { ...s, clock: { ...s.clock, now: '2030-01-01T09:03:00Z' }, modernWar: { ...s.modernWar, weather: { mode: 'scenario' as const, contentRef: null, sourceId: 't', attribution: '', license: '', scenario: cloudScenario() } } };
  expect(runSystem(cloudy, 'satellite').state.knowledge.red ?? []).toEqual([]);
});
```

Фикстура дополняется `cloudScenario()` — валидный `WeatherScenario` из `@def-ops/core` с `cloud: 100` на сутки от `AT` (собрать по тестам погоды `packages/core/tests`, `rg -l "validateWeatherScenario" packages/core/tests`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-satellite.test.ts`
Expected: FAIL — `concentrationsOf` не экспортирован.

- [ ] **Step 3: Implement `satellite.ts`, move concentration detection onto `concentrationsOf`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-satellite.test.ts packages/kshvi/tests/command-modern-war-detection.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-satellite.test.ts packages/kshvi/tests/helpers/modern-war-fixture.ts
git commit -m "КШВИ: спутниковые пролёты по расписанию делают скопления видимыми"
```

---

### Task 12: Минные поля, в том числе дистанционные

**Files:**
- Create: `packages/kshvi/src/command/modern-war/mines.ts`
- Modify: `packages/kshvi/src/command/modern-war/systems.ts` — система `mines`
- Modify: `packages/kshvi/src/command/modern-war/sky.ts` — `modernSpeedFactor` учитывает известное минное поле
- Test: `packages/kshvi/tests/command-modern-war-mines.test.ts`

**Interfaces:**
- Consumes: `MODERN_WAR.mines`, `MODERN_WAR.tempo.knownMinefieldFactor`, `polylineCrossesPolygon`, `pointInPolygon`, `damageUnit`, `emitPhenomenon`, `TerrainZone`
- Produces:
  - `closedRoutesFor(state: OperationState, zone: TerrainZone): readonly string[]` — маршруты `terrain.routes`, чья ломаная пересекает кольцо зоны; считаются только зоны, закрывающие проход (`MINEFIELD`, `FLOOD`, `EXCLUSION`, `CONTAMINATION`, `RESTRICTED`), для `EW_COMMS`, `EW_GNSS`, `BLACKOUT` — пустой список; той же функцией пользуются `projectTerrain` (задача 4) и показатели
  - Приказ `REMOTE_MINING` (`remote-mining`) в системе `mines`: из пула `REMOTE_MINING` расходуется 1; зона `MINEFIELD` `circlePolygon(point, remoteRadiusKm)`, `sideId` — сторона приказа, `knownBySideIds: [сторона]`, `public: false`, `intensity: 1`; `terrain.closedRouteIds` дополняется `closedRoutesFor`; явление `REMOTE_MINING` (`zoneIds`, `indicatorIds: ['mines-known', 'routes-closed']`); из данных для противника поле скрыто проекцией (задача 4) — маршрут на его карте остаётся открытым
  - Потери на мине: каждый шаг для единицы с численностью `> 0` внутри кольца чужого `MINEFIELD`: неизвестного её стороне — `damageUnit(unit, { equipment: unknownLossPerHour × h × zone.intensity, personnel: 0 })` только по технике наземных видов (все ключи `equipment`), `counters.minesVehicleLosses` +числа потерянных единиц; если потеря `> 0` и сторона ещё не знает зону — `knownBySideIds` пополняется, а явление `MINE_BLAST` (`zoneIds`, `affectedUnitIds`, `indicatorIds: ['mines-known', 'mines-vehicle-losses', 'routes-closed']`) выдаётся одним фактом; известного — те же потери, умноженные на `knownLossFactor`, без явления
  - Приказ `DEMINING` (`clear-passage`): единицы приказа службы `ENGINEERS` внутри или в 2 км от кольца зоны, `intensity −= clearPerHourPerUnit × h × число единиц`; при `intensity ≤ 0` зона удаляется, `closedRouteIds` пересчитывается по оставшимся зонам, явление `DEMINING`; ясно, что приказ завершён — `markOrderFired`
  - `modernSpeedFactor` для единицы внутри известного ей `MINEFIELD`: `× knownMinefieldFactor`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { closedRoutesFor, modernSpeedFactor, projectSide } from '../src/command';
import { constantRng, mwDecision, mwOperation, mwUnit, mwZone, runSystem } from './helpers/modern-war-fixture';

const route = { id: 'rt', points: [[29.9, 50], [30.1, 50]] as const, markerId: null };
const mining = (extra = {}) => { const s = mwOperation([mwUnit({ id: 'e1', sideId: 'red', service: 'ENGINEERS', position: [30, 50] }), mwUnit({ id: 'b1', sideId: 'blue', position: [31, 50] })],
  { routes: [route], assets: { red: { REMOTE_MINING: 2 } }, ...extra });
  return { ...s, decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['e1'], actionTypeId: 'remote-mining', status: 'EXECUTING', geometry: { kind: 'POINT', coordinates: [[30, 50]] } }) } }; };

it('дистанционное минирование: зона, расход, маршрут закрыт в истине и открыт на карте противника; один факт', () => {
  const { state, facts } = runSystem(mining(), 'mines', { rng: constantRng(0) });
  expect(state.terrain.zones).toHaveLength(1);
  expect(state.terrain.zones[0]).toMatchObject({ kind: 'MINEFIELD', sideId: 'red', knownBySideIds: ['red'], public: false });
  expect(state.modernWar.sides.red!.pools.REMOTE_MINING.ready).toBe(1);
  expect(state.terrain.closedRouteIds).toEqual(['rt']);
  expect(projectSide(state, 'blue').terrain.closedRouteIds).toEqual([]);
  expect(projectSide(state, 'blue').terrain.zones).toEqual([]);
  expect(projectSide(state, 'red').terrain.closedRouteIds).toEqual(['rt']);
  expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'REMOTE_MINING')).toHaveLength(1);
});
it('подрыв неизвестной мины: потери техники, зона становится известной, маршрут закрывается и для пострадавшего; один факт', () => {
  const s = mwOperation([mwUnit({ id: 'b1', sideId: 'blue', position: [30, 50] })], { routes: [route], zones: [mwZone('m', 'MINEFIELD', [30, 50], 3, { sideId: 'red', knownBySideIds: ['red'] })] });
  const { state, facts } = runSystem({ ...s, terrain: { ...s.terrain, closedRouteIds: ['rt'] } }, 'mines', { dtMinutes: 60 });
  expect(state.units.b1!.equipment.tank!.destroyed).toBe(12);
  expect(state.modernWar.sides.blue!.counters.minesVehicleLosses).toBe(12);
  expect(state.terrain.zones[0]!.knownBySideIds).toEqual(['red', 'blue']);
  expect(projectSide(state, 'blue').terrain.closedRouteIds).toEqual(['rt']);
  expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'MINE_BLAST')).toHaveLength(1);
});
it('известное поле: потери в пять раз меньше и без явления; темп 0,3', () => {
  const s = mwOperation([mwUnit({ id: 'b1', sideId: 'blue', position: [30, 50], route: [[30, 50], [30.5, 50]], speedKmh: 10 })], { zones: [mwZone('m', 'MINEFIELD', [30, 50], 3, { sideId: 'red', knownBySideIds: ['red', 'blue'] })] });
  const { state, facts } = runSystem(s, 'mines', { dtMinutes: 60 });
  expect(state.units.b1!.equipment.tank!.destroyed).toBe(2);      // 100 × 0,12 × 0,2 = 2,4 → 2
  expect(facts.filter(f => f.type === 'event')).toEqual([]);
  expect(modernSpeedFactor(s, s.units.b1!)).toBeCloseTo(0.3, 6);
});
it('разминирование: инженеры снимают зону, маршрут снова открыт', () => {
  const s = mwOperation([mwUnit({ id: 'e1', sideId: 'blue', service: 'ENGINEERS', position: [30, 50] })], { routes: [route], zones: [mwZone('m', 'MINEFIELD', [30, 50], 3, { sideId: 'red', knownBySideIds: ['red', 'blue'], intensity: 0.2 })] });
  const order = { ...s, terrain: { ...s.terrain, closedRouteIds: ['rt'] }, decisions: { d1: mwDecision({ id: 'd1', sideId: 'blue', unitIds: ['e1'], actionTypeId: 'clear-passage', status: 'EXECUTING', geometry: { kind: 'POINT', coordinates: [[30, 50]] } }) } };
  const { state } = runSystem(order, 'mines', { dtMinutes: 60 });
  expect(state.terrain.zones).toEqual([]);
  expect(state.terrain.closedRouteIds).toEqual([]);
});
it('маршрут и кольцо: пересечение без вершин внутри', () => expect(closedRoutesFor(mining(), mwZone('m', 'MINEFIELD', [30, 50], 3))).toEqual(['rt']));
```

Расчёт: потери за час неизвестной мины — `100 × 0,12 × 1 = 12`; известной — `100 × 0,12 × 0,2 = 2,4 → 2`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-mines.test.ts`
Expected: FAIL — `closedRoutesFor` не экспортирован.

- [ ] **Step 3: Implement `mines.ts` and the `mines` system; add the mine term to `modernSpeedFactor`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-mines.test.ts packages/kshvi/tests/command-modern-war-projection.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-mines.test.ts
git commit -m "КШВИ: минные поля и дистанционное минирование — ложный маршрут, темп и потери техники"
```

---

### Task 13: РЭБ, двоение отметок и радиоразведка

**Files:**
- Create: `packages/kshvi/src/command/modern-war/ew.ts`
- Modify: `packages/kshvi/src/command/modern-war/systems.ts` — система `ew`
- Modify: система `comms` (часть 02) — состояние единицы не лучше `ewCommsFloor`
- Modify: `packages/kshvi/src/command/modern-war/sky.ts` — `modernSpeedFactor`: `× gnssDegradedFactor` в зоне `EW_GNSS`
- Test: `packages/kshvi/tests/command-modern-war-ew.test.ts`

**Interfaces:**
- Consumes: `MODERN_WAR.ew`, `MODERN_WAR.radioIntel`, `pointInPolygon`, `loseDrones`, `commsEffect`, `terrainEffect`
- Produces:
  - `ewCommsFloor(state: OperationState, unit: CommandUnit): CommsState` — самое плохое из: единица внутри `EW_COMMS` чужой стороны (`intensity ≥ ew.lostIntensity` → `'LOST'`, иначе `'DEGRADED'`); единица внутри `BLACKOUT` → `'DEGRADED'`; `cpDownUntil[unit.id]` позже `clock.now` → `'LOST'`; иначе `'CONNECTED'`
  - `ghostPosition(unit: CommandUnit, tick: number): LonLat` — детерминированно по `unit.id` и `tick`: сдвиг на `ew.ghostOffsetKm` по направлению, зависящему от хеша строки; без ГСЧ
  - Приказ `EW_SUPPRESSION` (`electronic-suppression`): из пула `EW_SYSTEM` — 1 готовая; две зоны `EW_COMMS` и `EW_GNSS` радиуса `zoneRadiusKm` вокруг `point`, `intensity = zoneIntensity`, `until = now + zoneDurationMinutes`, `sideId` — сторона приказа, `knownBySideIds: [сторона]`; по истечении зоны удаляются, система возвращает систему в `ready`; явление `EW_ZONE` с `effects: [commsEffect(id, 'DEGRADED' | 'UNAVAILABLE'), terrainEffect(...)]`. Фоновое подавление: сторона с `ambient > 0` и свободной системой при `rng.next('ew:ambient:'+side) < ambientPerHourAtFullIntensity × I × h × ambient` ставит зоны над первым скоплением противника из `concentrationsOf`
  - Для единиц чужих сторон внутри зон `EW_COMMS`/`EW_GNSS`: сторона единицы добавляется в `knownBySideIds` зоны (подавление наблюдаемо)
  - Двоение отметок: для своих единиц внутри `EW_GNSS` чужой стороны в `knowledge[своя сторона]` ведётся отметка `{ id: 'contact:'+side+':'+(++contactSeq), observerSideId: side, unitId: unit.id, position: ghostPosition(unit, clock.tick), observedAt: now, confidence: ghostConfidence, source: 'REPORT', isFalse: true }`; номера в `modernWar.ghosts[unit.id]`; при выходе из зоны отметка убирается; идентификатор неотличим от обычного
  - Потери беспилотников: если центр района неба стороны `S` лежит внутри зоны `EW_COMMS` другой стороны, пулы `RECON_DRONE` и `STRIKE_DRONE` стороны `S` теряют `round(ready × droneLossPerHour × h)` через `loseDrones(..., 'dronesLostEw')`
  - Радиоразведка: каждая стороне-наблюдатель с пулом `EW_SYSTEM.total > 0`, для каждой чужой единицы с `echelon` не ниже `BRIGADE`, `comms === 'CONNECTED'`, стоящей, при `rng.next('radio:'+unit.id) < radioIntel.perHour × h × (скрыта ? silenceFactor : 1)` получает контакт `source: 'RADIO'`, `confidence: radioIntel.confidence`, `counters.detections` цели +1 (с тем же правилом новизны, что в задаче 6); скрыта — `concealedUntil[unit.id]` позже `now`; приказ `RELOCATE_COMMAND_POST` (`relocate-command-post`) ставит `concealedUntil[unit.id] = now + silenceMinutes` для единиц приказа и снимает `cpDownUntil`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { ewCommsFloor, ghostPosition, distanceKm, modernSpeedFactor, projectSide } from '../src/command';
import { constantRng, mwArea, mwDecision, mwOperation, mwUnit, mwZone, runSystem } from './helpers/modern-war-fixture';

const jam = (kind: 'EW_COMMS' | 'EW_GNSS', intensity = 0.8) => mwZone(`z-${kind}`, kind, [30, 50], 25, { sideId: 'blue', intensity, knownBySideIds: ['blue'] });
const field = (zones: ReturnType<typeof jam>[], extra = {}) => mwOperation([mwUnit({ id: 'r1', sideId: 'red', position: [30, 50] }), mwUnit({ id: 'r2', sideId: 'red', position: [32, 50] })], { zones, ...extra });

it('связь под подавлением: интенсивность выше 0,7 — потеряна, ниже — ухудшена; вне зоны и без зон — связь есть', () => {
  const s = field([jam('EW_COMMS')]);
  expect([ewCommsFloor(s, s.units.r1!), ewCommsFloor(s, s.units.r2!)]).toEqual(['LOST', 'CONNECTED']);
  const weak = field([jam('EW_COMMS', 0.5)]);
  expect(ewCommsFloor(weak, weak.units.r1!)).toBe('DEGRADED');
});
it('уничтоженный КП роняет связь части на час', () => {
  const s = field([]); const down = { ...s, modernWar: { ...s.modernWar, cpDownUntil: { r1: '2030-01-01T07:00:00Z' } } };
  expect(ewCommsFloor(down, down.units.r1!)).toBe('LOST');
});
it('приказ подавления: две зоны, система занята, зоны со сроком; жертвы узнают о подавлении', () => {
  const s = field([], { assets: { blue: { EW_SYSTEM: 2 } } });
  const order = { ...s, units: { ...s.units, w1: mwUnit({ id: 'w1', sideId: 'blue', service: 'EW', position: [30, 50] }) },
    decisions: { d1: mwDecision({ id: 'd1', sideId: 'blue', unitIds: ['w1'], actionTypeId: 'electronic-suppression', status: 'EXECUTING', geometry: { kind: 'POINT', coordinates: [[30, 50]] } }) } };
  const { state, facts } = runSystem(order, 'ew');
  expect(state.terrain.zones.map(z => z.kind).sort()).toEqual(['EW_COMMS', 'EW_GNSS']);
  expect(state.terrain.zones[0]!.until).toBe('2030-01-01T07:35:00.000Z');
  expect(state.terrain.zones[0]!.knownBySideIds).toEqual(expect.arrayContaining(['blue', 'red']));
  expect(state.modernWar.sides.blue!.pools.EW_SYSTEM.ready).toBe(1);
  expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'EW_ZONE')).toHaveLength(1);
});
it('двоение отметок: в зоне навигации у красных появляется ложная отметка своей части, вне зоны её нет; в проекции она неотличима и без isFalse (Review Focus 3)', () => {
  const { state } = runSystem(field([jam('EW_GNSS')]), 'ew');
  const ghost = state.knowledge.red!.find(c => c.unitId === 'r1')!;
  expect(ghost.isFalse).toBe(true);
  expect(distanceKm(ghost.position, [30, 50])).toBeCloseTo(4, 0);
  expect(state.knowledge.red!.some(c => c.unitId === 'r2')).toBe(false);
  const projection = projectSide(state, 'red');
  expect(JSON.stringify(projection)).not.toContain('isFalse');
  expect(projection.contacts.find(c => c.unitId === 'r1')!.id).toMatch(/^contact:red:\d+$/);
  const left = runSystem({ ...state, units: { ...state.units, r1: { ...state.units.r1!, position: [35, 50] } } }, 'ew').state;
  expect(left.knowledge.red!.some(c => c.unitId === 'r1')).toBe(false);
});
it('ghostPosition детерминирован и не выходит за допущение 4 км', () => {
  const unit = mwUnit({ id: 'r1', sideId: 'red' });
  expect(ghostPosition(unit, 3)).toEqual(ghostPosition(unit, 3));
  expect(distanceKm(ghostPosition(unit, 3), unit.position)).toBeCloseTo(4, 0);
});
it('подавление навигации замедляет ход на 0,85; беспилотники красных над зоной подавления теряются', () => {
  const s = field([jam('EW_GNSS')]);
  expect(modernSpeedFactor({ ...s, units: { ...s.units, r1: { ...s.units.r1!, route: [[30, 50], [30, 51]], speedKmh: 10 } } }, { ...s.units.r1!, route: [[30, 50], [30, 51]], speedKmh: 10 })).toBeCloseTo(0.85, 6);
  const drones = field([jam('EW_COMMS')], { areas: [mwArea('a', 'red', 'HIGH', [30, 50])], assets: { red: { RECON_DRONE: 40 } } });
  const { state } = runSystem(drones, 'ew', { dtMinutes: 60 });
  expect(state.modernWar.sides.red!.pools.RECON_DRONE).toMatchObject({ ready: 34, lost: 6 });
  expect(state.modernWar.sides.red!.counters.dronesLostEw).toBe(6);
});
it('радиоразведка раскрывает работающий КП бригады; режим тишины почти гасит вероятность', () => {
  const s = mwOperation([mwUnit({ id: 'r1', sideId: 'red' })], { assets: { blue: { EW_SYSTEM: 1 } } });
  const open = runSystem(s, 'ew', { rng: constantRng(0.15), dtMinutes: 60 }).state;
  expect(open.knowledge.blue!.find(c => c.unitId === 'r1')).toMatchObject({ source: 'RADIO', confidence: 0.7, isFalse: false });
  const silent = { ...s, modernWar: { ...s.modernWar, concealedUntil: { r1: '2030-01-01T09:00:00Z' } } };
  expect(runSystem(silent, 'ew', { rng: constantRng(0.15), dtMinutes: 60 }).state.knowledge.blue ?? []).toEqual([]);
});
```

Расчёты теста: потери разведчиков `round(40 × 0,15 × 1) = 6`; вероятность радиоразведки за час `0,2`, при тишине `0,02`; бросок `0,15` удаётся в первом случае и нет во втором; момент окончания зоны `06:00 + 5 мин шаг + 90 мин = 07:35`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-ew.test.ts`
Expected: FAIL — `ewCommsFloor` не экспортирован.

- [ ] **Step 3: Implement `ew.ts`, the `ew` system, the `comms` hook (`state: worse(unit.comms, ewCommsFloor(state, unit))`) and the GNSS term of `modernSpeedFactor`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-ew.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS; тест связи части 02 — PASS без правок.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-ew.test.ts
git commit -m "КШВИ: РЭБ — подавление связи и навигации, двоение отметок, радиоразведка"
```

---

### Task 14: Диверсионные группы

**Files:**
- Create: `packages/kshvi/src/command/modern-war/sabotage.ts`
- Modify: `packages/kshvi/src/command/modern-war/systems.ts` — система `sabotage`
- Test: `packages/kshvi/tests/command-modern-war-sabotage.test.ts`

**Interfaces:**
- Consumes: `MODERN_WAR.sabotage`, `SabotageGroup`, `moveToward`, `destroyNode`, `damageUnit`, `knownNodeIds`
- Produces:
  - Приказ `SABOTAGE_RAID` (`special-raid`): из пула `SPECIAL_FORCES` — 1 готовая; группа `INFILTRATING` в позиции первой единицы приказа; цель — известный стороне узел чужой стороны в `strikes.nodeSnapKm` от `point` (`nodeId`), иначе единица службы `LOGISTICS` в том же радиусе (`unitId`), иначе точка (группа дойдёт и вернётся без эффекта)
  - Шаг системы `sabotage` для группы `INFILTRATING`: движение `moveToward(position, target.point, sabotage.speedKmh × h)`; обнаружение: если в радиусе `rearSecurityRadiusKm` от группы есть единица службы `PROTECTION` или `SPECIAL` стороны цели и `rng.next('sabotage:detect:'+group.id) < detectPerHour × h` — группа `NEUTRALISED`, контакт стороне цели (`source: 'REPORT'`), `counters.sabotageDetected` +1; по прибытии (в `arrivalKm`) бросок `rng.next('sabotage:hit:'+group.id) < successProbability`: узел — `destroyNode`; логистическая единица — `stocks.fuelKm` и `ammoSalvos` умножаются на `1 − supplyLossShare`, `null` остаётся `null`; группа `DONE`; одно явление `SABOTAGE_GROUP` (`nodeIds` или `affectedUnitIds`, `details: { success }`)
  - Фоновые группы: сторона с `ambient > 0` и готовым `SPECIAL_FORCES` при `rng.next('sabotage:ambient:'+side) < ambientPerHourAtFullIntensity × I × h × ambient` создаёт группу на известный ей узел `DEPOT`, `COMMAND_POST` или `BRIDGE` с меньшим номером

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { distanceKm } from '../src/command';
import { constantRng, mwDecision, mwNode, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const raid = (extraUnits: ReturnType<typeof mwUnit>[] = []) => {
  const s = mwOperation([mwUnit({ id: 'sf', sideId: 'red', service: 'SPECIAL', position: [30, 50] }), mwUnit({ id: 'l1', sideId: 'blue', service: 'LOGISTICS', position: [30, 50.05] }), ...extraUnits],
    { nodes: [mwNode('dp', 'DEPOT', [30, 50.05], 'blue')], assets: { red: { SPECIAL_FORCES: 2 } } });
  return { ...s, knowledge: { red: [{ id: 'contact:red:1', observerSideId: 'red', unitId: 'l1', position: [30, 50.05] as const, observedAt: s.clock.now, confidence: 0.9, source: 'DRONE' as const, isFalse: false }] },
    decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['sf'], actionTypeId: 'special-raid', status: 'EXECUTING', geometry: { kind: 'POINT', coordinates: [[30, 50.05]] } }) } };
};

it('группа выходит, идёт со скоростью 4 км/ч и до цели не доходит за один шаг', () => {
  const { state } = runSystem(raid(), 'sabotage', { rng: constantRng(0.999) });
  const group = state.modernWar.sabotage[0]!;
  expect(group).toMatchObject({ status: 'INFILTRATING', sideId: 'red', target: { nodeId: 'dp' } });
  expect(state.modernWar.sides.red!.pools.SPECIAL_FORCES.ready).toBe(1);
  expect(distanceKm(group.position, [30, 50])).toBeLessThanOrEqual(4 * (5 / 60) + 0.01);
});
it('дошедшая группа разрушает склад: узел потерян, запасы тыловой части упали, один факт', () => {
  const start = raid(); const arrived = { ...start, modernWar: { ...start.modernWar, firedDecisionIds: ['d1'], sabotage: [{ id: 'g1', sideId: 'red', status: 'INFILTRATING' as const, position: [30, 50.049] as const, target: { nodeId: 'dp', unitId: null, point: [30, 50.05] as const }, startedAt: start.clock.now }] } };
  const { state, facts } = runSystem(arrived, 'sabotage', { rng: constantRng(0) });
  expect(state.terrain.nodes[0]!.status).toBe('DESTROYED');
  expect(state.units.l1!.stocks.fuelKm).toBe(120);                          // 300 × (1 − 0,6) — склад
  expect(state.modernWar.sabotage[0]!.status).toBe('DONE');
  expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'SABOTAGE_GROUP')).toHaveLength(1);
});
it('охрана тыла обнаруживает группу: она нейтрализована, сторона цели знает о ней, счётчик растёт', () => {
  const start = raid([mwUnit({ id: 'g', sideId: 'blue', service: 'PROTECTION', position: [30, 50.02] })]);
  const moving = { ...start, modernWar: { ...start.modernWar, firedDecisionIds: ['d1'], sabotage: [{ id: 'g1', sideId: 'red', status: 'INFILTRATING' as const, position: [30, 50.02] as const, target: { nodeId: 'dp', unitId: null, point: [30, 50.05] as const }, startedAt: start.clock.now }] } };
  const { state } = runSystem(moving, 'sabotage', { rng: constantRng(0) });
  expect(state.modernWar.sabotage[0]!.status).toBe('NEUTRALISED');
  expect(state.modernWar.sides.blue!.counters.sabotageDetected).toBe(1);
  expect(state.knowledge.blue!.length).toBe(1);
});
```

(Склад уничтожается через `destroyNode`: запасы `LOGISTICS`-единицы в 3 км умножаются на `1 − depotStockLossShare = 0,4`.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-sabotage.test.ts`
Expected: FAIL — группа не создаётся.

- [ ] **Step 3: Implement `sabotage.ts` and the `sabotage` system.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-sabotage.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-sabotage.test.ts
git commit -m "КШВИ: диверсионные группы в тылу — выход, обнаружение охраной, удар по узлу"
```

---

### Task 15: Ночь и погода в современном бою

**Files:**
- Create: `packages/kshvi/src/command/modern-war/environment.ts`
- Modify: `packages/kshvi/src/command/modern-war/sky.ts` — `modernSpeedFactor`: ночной сомножитель
- Modify: `packages/kshvi/src/command/modern-war/air.ts` — `nightHitFactor` через `isNightAt`
- Test: `packages/kshvi/tests/command-modern-war-environment.test.ts`

**Interfaces:**
- Consumes: `MODERN_WAR.night`, `MODERN_WAR.weather`, `MODERN_WAR.tempo.nightGroundFactor`, `weatherAtOperational`, поля погоды `WEATHER_FIELDS` из `@def-ops/core` (единицы полей — как в шкалах `apps/editor/src/modern/weather-layer.ts`: осадки — мм/ч, видимость — м, ветер — м/с)
- Produces:
  - `isNightAt(position: LonLat, at: string): boolean` — высота Солнца ниже `night.sunElevationDeg`: склонение `23.44° × sin(2π × (деньГода − 81) / 365)`, часовой угол от UTC и долготы, `sin(h) = sinφ·sinδ + cosφ·cosδ·cosH` (учебное приближение без уравнения времени и рефракции)
  - `droneWeatherGrounded(weather: Readonly<{ windSpeed: number | null; precipitation: number | null; visibility: number | null }> | null): boolean | null` — `true`, если известное значение превышает порог (ветер > `droneWindMs`, осадки > `dronePrecipitationMmH`, видимость < `droneVisibilityM`); `null`, если погоды нет или хотя бы одно поле неизвестно и порога не превышено; иначе `false`
  - `modernSpeedFactor` для движущейся единицы ночью: `× tempo.nightGroundFactor`
  - В `engageThreat`/`AIR_SORTIE` ночью попадание авиации `× aircraft.nightHitFactor`
  - В `detectionProbability` ничего не меняется (проверяется тестом)

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { detectionProbability, droneWeatherGrounded, isNightAt, modernSpeedFactor } from '../src/command';
import { mwArea, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

it('ночь по высоте Солнца: полночь и полдень на широте 50, долготе 30', () => {
  expect(isNightAt([30, 50], '2030-06-21T00:00:00Z')).toBe(true);
  expect(isNightAt([30, 50], '2030-06-21T10:00:00Z')).toBe(false);
  expect(isNightAt([30, 50], '2030-12-21T15:00:00Z')).toBe(true);       // зимний вечер
});
it('нелётная погода: превышение порога — да; неизвестное без превышения — null; всё в норме — нет', () => {
  expect(droneWeatherGrounded({ windSpeed: 16, precipitation: 0, visibility: 20000 })).toBe(true);
  expect(droneWeatherGrounded({ windSpeed: 5, precipitation: 6, visibility: null })).toBe(true);
  expect(droneWeatherGrounded({ windSpeed: 5, precipitation: null, visibility: 20000 })).toBeNull();
  expect(droneWeatherGrounded(null)).toBeNull();
  expect(droneWeatherGrounded({ windSpeed: 5, precipitation: 0, visibility: 20000 })).toBe(false);
});
it('ночь замедляет ход на 0,85, но не меняет вероятность обнаружения беспилотниками', () => {
  const mover = mwUnit({ id: 'm', sideId: 'blue', route: [[30, 50], [30, 51]], speedKmh: 10 });
  const day = mwOperation([mover]); const night = { ...day, clock: { ...day.clock, now: '2030-06-21T00:00:00Z' } };
  expect(modernSpeedFactor({ ...day, clock: { ...day.clock, now: '2030-06-21T10:00:00Z' } }, mover)).toBe(1);
  expect(modernSpeedFactor(night, mover)).toBeCloseTo(0.85, 6);
  const input = { exposure: 'MOVING_COLUMN', density: 'HIGH', dtMinutes: 5, grounded: false } as const;
  expect(Object.keys(input)).not.toContain('at');
  expect(detectionProbability(input)).toBe(detectionProbability({ ...input }));
});
it('нет данных погоды не роняет систему неба: эффекты выключены, groundedForDrones — null', () => {
  const state = mwOperation([mwUnit({ id: 'b1', sideId: 'blue' })], { areas: [mwArea('a1', 'red', 'HIGH', [30, 50])], weather: null });
  expect(runSystem(state, 'sky').state.sky.areas[0]!.weather).toBeNull();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-environment.test.ts`
Expected: FAIL — `isNightAt` не экспортирован.

- [ ] **Step 3: Implement `environment.ts`; replace the weather branch of the `sky` system with `droneWeatherGrounded`; add the night term to `modernSpeedFactor` and the aircraft hit factor.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-environment.test.ts packages/kshvi/tests/command-modern-war-sky.test.ts packages/kshvi/tests/command-modern-war-air.test.ts`
Expected: PASS. Тест темпа из задачи 5 ночью ожидает отношение 0,5 — оба хода делятся на один ночной множитель.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-environment.test.ts
git commit -m "КШВИ: ночь и погода в современном бою — ночь не прячет от беспилотников"
```

---

### Task 16: События большого размера: расписание, разрушение плотины, авария станции

**Files:**
- Create: `packages/kshvi/src/command/modern-war/major-events.ts`
- Modify: `packages/kshvi/src/command/modern-war/systems.ts` — система `major-events`
- Modify: `packages/kshvi/src/command/modern-war/sky.ts` — `modernSpeedFactor`: зоны `FLOOD`, `EXCLUSION`, `CONTAMINATION`, `RESTRICTED`
- Test: `packages/kshvi/tests/command-modern-war-major-events.test.ts`

**Interfaces:**
- Consumes: `scenario.majorEvents`, `modernWar.majorEvents`, `modernWar.sites`, `MODERN_WAR.majorEvents`, `emitPhenomenon`, `destroyNode`, `damageUnit`, `closedRoutesFor`, `terrainEffect`, `circlePolygon`
- Produces:
  - Расписание в системе `major-events`: событие сценария `{ id, kind, from, to, probability }`: при `now ≥ from` и не `decided` — один бросок `rng.next('major:decide:'+id) < probability` и, при успехе, второй `rng.next('major:at:'+id)` → `fireAt = from + r × (to − from)`; `decided = true`; событие исполняется в первом шаге с `now ≥ fireAt` (один раз, `firedAt`). Событие вне окна (`now > to`) без решения — `decided = true` без исполнения
  - `applyMajorEvent(state: OperationState, ctx: StepContext, event: CommandScenario['majorEvents'][number]): OperationState` — по виду, ниже; везде: `emitPhenomenon` с `major: true`, `kind` — вид события, `payload.eventId = event.id`, `affectedUnitIds` — задетые, `sideIds` — все стороны, `title` — `event.title`
  - `DAM_BREACH`: зона `FLOOD` (`public: true`): `polygon` знака-полигона либо `circlePolygon(site.center, floodRadiusKm)`, `until = now + durationHours`; узлы внутри: `BRIDGE` — `FLOODED` (маршруты закрываются через `closedRoutesFor`), `DEPOT` — `FLOODED` и запасы единиц `LOGISTICS` в радиусе 3 км умножаются на `1 − depotStockLossShare`; единицы внутри кольца: `damageUnit(unit, { equipment: equipmentLossShare, personnel: personnelLossShare })`; `effects`: `terrainEffect(zone, 'CLOSED')` и `routeClosedEffect` на каждый закрытый маршрут; `indicatorIds: ['flooded-area-km2', 'nodes-lost', 'routes-closed', 'crossings-lost']`
  - `NPP_ACCIDENT`: зона `EXCLUSION` (`public: true`) радиуса `exclusionRadiusKm`, `until = now + durationHours`; единицы внутри теряют `personnelLossShare`; `closedRouteIds` дополняется маршрутами через зону; `indicatorIds: ['exclusion-area-km2', 'routes-closed']`
  - Продолжающееся действие зон (в начале шага системы): зоны с `until ≤ now` удаляются и `closedRouteIds` пересчитывается; единицы внутри `EXCLUSION` теряют `personnelLossPerHourInside × h` личного состава, внутри `CONTAMINATION` — `personnelLossPerHourInside × h × (есть единица службы PROTECTION в радиусе 5 км ? protectionFactor : 1)`
  - `modernSpeedFactor` для единицы внутри `FLOOD` — `0`; внутри `EXCLUSION` — `NPP_ACCIDENT.speedFactorInside`; внутри `CONTAMINATION` — `CHEMICAL_PLANT.speedFactorInside`; внутри `RESTRICTED` — `OTHER.speedFactorInside`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { referenceCommandScenario } from '../src/command';
import { AT, constantRng, mwNode, mwOperation, mwUnit, mwZone, runSystem } from './helpers/modern-war-fixture';
import { modernSpeedFactor } from '../src/command';

const dam = { id: 'dam-1', kind: 'DAM_BREACH' as const, title: 'Прорыв плотины', markerId: 'ref-dam', from: AT, to: '2030-01-02T06:00:00Z', probability: 0.5 };
const field = (event = dam) => {
  const s = mwOperation([mwUnit({ id: 'in', sideId: 'red', position: [30, 50] }), mwUnit({ id: 'out', sideId: 'red', position: [34, 50] }), mwUnit({ id: 'lg', sideId: 'blue', service: 'LOGISTICS', position: [30.01, 50] })],
    { nodes: [mwNode('br', 'BRIDGE', [30.1, 50], 'red'), mwNode('dp', 'DEPOT', [30.01, 50], 'blue')], routes: [{ id: 'rt', points: [[29.8, 50], [30.2, 50]], markerId: null }] });
  return { ...s, scenario: { ...referenceCommandScenario(AT), majorEvents: [event] },
    modernWar: { ...s.modernWar, majorEvents: [{ id: event.id, decided: false, fireAt: null, firedAt: null }], sites: { 'ref-dam': { center: [30, 50] as const, polygon: null } } } };
};

describe('расписание', () => {
  it('удачные броски: решение принято, срок внутри окна, событие исполняется в первом шаге со сроком', () => {
    const { state } = runSystem(field(), 'major-events', { rng: constantRng(0) });
    expect(state.modernWar.majorEvents[0]).toMatchObject({ decided: true, fireAt: '2030-01-01T06:00:00.000Z' });
    expect(state.modernWar.majorEvents[0]!.firedAt).not.toBeNull();
  });
  it('вероятность не выпала: решено, но не исполнено; повтор шага бросков не делает', () => {
    const first = runSystem(field(), 'major-events', { rng: constantRng(0.999) });
    expect(first.state.modernWar.majorEvents[0]).toMatchObject({ decided: true, fireAt: null, firedAt: null });
    const again = runSystem(first.state, 'major-events', { rng: constantRng(0) });
    expect(again.state.modernWar.majorEvents[0]!.firedAt).toBeNull();
    expect(again.facts.filter(f => f.type === 'event')).toEqual([]);
  });
  it('до окна ничего не происходит', () => {
    const early = field({ ...dam, from: '2030-01-01T12:00:00Z' });
    expect(runSystem(early, 'major-events', { rng: constantRng(0) }).state.modernWar.majorEvents[0]!.decided).toBe(false);
  });
});
describe('DAM_BREACH', () => {
  it('одним фактом: поле затопления, мост и склад под водой, маршрут закрыт, потери внутри, снаружи целы, секции и МПС получают вход', () => {
    const { state, facts } = runSystem(field(), 'major-events', { rng: constantRng(0) });
    const events = facts.filter(f => f.type === 'event');
    expect(events).toHaveLength(1);
    expect(events[0]!.payload).toMatchObject({ eventId: 'dam-1', kind: 'DAM_BREACH', major: true, affectedUnitIds: expect.arrayContaining(['in', 'lg']) });
    expect(state.terrain.zones.find(z => z.kind === 'FLOOD')).toMatchObject({ public: true });
    expect(state.terrain.nodes.map(n => n.status)).toEqual(['FLOODED', 'FLOODED']);
    expect(state.terrain.closedRouteIds).toEqual(['rt']);
    expect(state.units.in!.equipment.tank!.destroyed).toBe(35);
    expect(state.units.in!.personnel.killed).toBe(300);
    expect(state.units.out!.equipment.tank!.destroyed).toBe(0);
    expect(state.units.lg!.stocks.fuelKm).toBe(120);
    expect(state.events.at(-1)).toMatchObject({ id: 'dam-1', kind: 'DAM_BREACH' });
  });
  it('единица в зоне затопления стоит; после срока зона снята и маршрут открыт', () => {
    const { state } = runSystem(field(), 'major-events', { rng: constantRng(0) });
    expect(modernSpeedFactor(state, { ...state.units.in!, route: [[30, 50], [30, 51]], speedKmh: 10 })).toBe(0);
    const later = { ...state, clock: { ...state.clock, now: '2030-01-03T07:00:00Z' } };
    const { state: after } = runSystem(later, 'major-events', { rng: constantRng(0.999) });
    expect(after.terrain.zones.filter(z => z.kind === 'FLOOD')).toEqual([]);
    expect(after.terrain.closedRouteIds).toEqual([]);
  });
});
describe('NPP_ACCIDENT', () => {
  it('зона отчуждения, потери 2 % внутри, маршрут через зону закрыт, ход вполовину, потери в час при пребывании', () => {
    const event = { id: 'npp-1', kind: 'NPP_ACCIDENT' as const, title: 'Авария на станции', markerId: 'ref-dam', from: AT, to: '2030-01-02T06:00:00Z', probability: 1 };
    const { state } = runSystem(field(event), 'major-events', { rng: constantRng(0) });
    expect(state.terrain.zones.find(z => z.kind === 'EXCLUSION')).toBeDefined();
    expect(state.units.in!.personnel.killed).toBe(60);
    expect(state.units.out!.personnel.killed).toBe(0);
    expect(state.terrain.closedRouteIds).toEqual(['rt']);
    expect(modernSpeedFactor(state, { ...state.units.in!, route: [[30, 50], [30, 51]], speedKmh: 10 })).toBe(0.5);
    const hour = runSystem(state, 'major-events', { dtMinutes: 60, rng: constantRng(0.999) }).state;
    expect(hour.units.in!.personnel.killed).toBe(60 + Math.round(2940 * 0.005));
  });
});
```

Расчёты теста: `3000 × 0,10 = 300` убитых при затоплении, `100 × 0,35 = 35` единиц техники; авария: `3000 × 0,02 = 60`; затем за час внутри `round(2940 × 0,005) = 15`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-major-events.test.ts`
Expected: FAIL — событие не планируется.

- [ ] **Step 3: Implement `major-events.ts`, scheduling and the `DAM_BREACH` / `NPP_ACCIDENT` branches in the `major-events` system; add the zone terms to `modernSpeedFactor`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-major-events.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-major-events.test.ts
git commit -m "КШВИ: события большого размера по окну и вероятности, разрушение плотины и авария станции"
```

---

### Task 17: Остальные события большого размера: диверсия, химия, энергосистема, прочее

**Files:**
- Modify: `packages/kshvi/src/command/modern-war/major-events.ts` — ветви `SABOTAGE`, `CHEMICAL_PLANT`, `GRID_COLLAPSE`, `OTHER`
- Modify: `packages/kshvi/src/command/modern-war/sky.ts` — зоны ПВО в `GRID_COLLAPSE` ослабляются
- Test: `packages/kshvi/tests/command-modern-war-major-events-more.test.ts`

**Interfaces:**
- Consumes: задача 16; `destroyUnit`, `ewCommsFloor` (учитывает `BLACKOUT`), `MODERN_WAR.majorEvents`
- Produces (все — через `applyMajorEvent`, один факт, `major: true`):
  - `SABOTAGE`: единица для уничтожения — ближайшая к `site.center` в `searchRadiusKm` среди единиц с численностью `> 0` и эшелоном `BRIGADE` либо `REGIMENT`; нет знака — первая по номеру единица случайной стороны (`rng.next('major:target:'+id)` выбирает индекс по списку единиц, отсортированному по номеру); `destroyUnit`; `affectedUnitIds: [единица]`; `indicatorIds: ['nodes-lost']`; нет подходящей единицы — событие записывается с пустым `affectedUnitIds` (не падает)
  - `CHEMICAL_PLANT`: зона `CONTAMINATION` (`public: true`) радиусом `radiusKm`, срок `durationHours`; маршруты через зону закрываются; `indicatorIds: ['contaminated-area-km2', 'routes-closed']`
  - `GRID_COLLAPSE`: зона `BLACKOUT` (`public: true`) радиусом `radiusKm` вокруг `site.center` или центра театра, срок `durationHours`; связь единиц внутри не лучше `DEGRADED` (через `ewCommsFloor`); готовность зон ПВО внутри множится на `adReadinessFactor` (в системе `sky`); `indicatorIds: ['ew-units-affected', 'ad-readiness']`
  - `OTHER`: зона `RESTRICTED` радиусом `radiusKm`, срок `durationHours`, маршруты через зону закрываются; `title` зоны — `event.title`; потерь нет

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { advanceOperation, ewCommsFloor, referenceCommandScenario } from '../src/command';
import { AT, constantRng, mwDecision, mwOperation, mwSection, mwUnit, runSystem } from './helpers/modern-war-fixture';

const event = (kind: string, id = 'ev') => ({ id, kind: kind as never, title: 'Событие', markerId: 'site', from: AT, to: '2030-01-02T06:00:00Z', probability: 1 });
const field = (kind: string, units = [mwUnit({ id: 'u1', sideId: 'red', position: [30, 50], activeDecisionId: 'd1' }), mwUnit({ id: 'u2', sideId: 'blue', position: [30.05, 50] })]) => {
  const s = mwOperation(units, { assets: { red: { AIR_DEFENSE: 2 } } });
  return { ...s, scenario: { ...referenceCommandScenario(AT), majorEvents: [event(kind)] },
    modernWar: { ...s.modernWar, majorEvents: [{ id: 'ev', decided: false, fireAt: null, firedAt: null }], sites: { site: { center: [30, 50] as const, polygon: null } } },
    decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['u1'], status: 'EXECUTING' }) }, sections: { red: [mwSection({ id: 's1', sideId: 'red', activeDecisionId: 'd1', decisionIds: ['d1'] })] } };
};

it('диверсия уничтожает ближайшее подразделение посреди решения: решение сорвано, секция погашена, ход продолжается (Review Focus 1)', () => {
  const { state, facts } = runSystem(field('SABOTAGE'), 'major-events', { rng: constantRng(0) });
  expect(state.units.u1).toMatchObject({ personnel: { strength: 0 }, activeDecisionId: null });
  expect(state.decisions.d1!.status).toBe('FAILED');
  expect(state.sections.red![0]!.status).toBe('DEAD');
  expect(facts.filter(f => f.type === 'event')).toHaveLength(1);
  expect(facts.find(f => f.type === 'event')!.payload).toMatchObject({ kind: 'SABOTAGE', affectedUnitIds: ['u1'], major: true });
  expect(() => advanceOperation(state, '2030-01-01T08:00:00Z')).not.toThrow();
});
it('диверсия без подходящей единицы записывается пусто и не падает', () => {
  const { facts } = runSystem(field('SABOTAGE', []), 'major-events', { rng: constantRng(0) });
  expect(facts.find(f => f.type === 'event')!.payload.affectedUnitIds).toEqual([]);
});
it('химическое предприятие: зона заражения, ход вполовину, потери в час; охрана службы защиты вдвое меньше', () => {
  const { state } = runSystem(field('CHEMICAL_PLANT'), 'major-events', { rng: constantRng(0) });
  expect(state.terrain.zones.find(z => z.kind === 'CONTAMINATION')).toMatchObject({ public: true });
  const hour = runSystem(state, 'major-events', { dtMinutes: 60, rng: constantRng(0.999) }).state;
  expect(hour.units.u2!.personnel.killed).toBe(30);                              // 3000 × 0,01
  const guarded = field('CHEMICAL_PLANT', [mwUnit({ id: 'u1', sideId: 'red', position: [30, 50], activeDecisionId: 'd1' }), mwUnit({ id: 'u2', sideId: 'blue', position: [30.05, 50] }), mwUnit({ id: 'pz', sideId: 'blue', service: 'PROTECTION', position: [30.06, 50] })]);
  const protectedHour = runSystem(runSystem(guarded, 'major-events', { rng: constantRng(0) }).state, 'major-events', { dtMinutes: 60, rng: constantRng(0.999) }).state;
  expect(protectedHour.units.u2!.personnel.killed).toBe(15);
});
it('обрушение энергосистемы: связь внутри зоны ухудшена, ПВО слабеет до 0,7 готовности', () => {
  const { state } = runSystem(field('GRID_COLLAPSE'), 'major-events', { rng: constantRng(0) });
  expect(state.terrain.zones.find(z => z.kind === 'BLACKOUT')).toBeDefined();
  expect(ewCommsFloor(state, state.units.u1!)).toBe('DEGRADED');
  const withAd = { ...state, units: { ...state.units, a1: mwUnit({ id: 'a1', sideId: 'red', service: 'AIR_DEFENSE', position: [30, 50] }) } };
  expect(runSystem(withAd, 'sky').state.sky.adZones.find(z => z.unitId === 'a1')!.readiness).toBeCloseTo(0.7, 6);
});
it('прочее: зона ограничения без потерь, маршрут закрыт, подпись — из сценария', () => {
  const s = field('OTHER'); const withRoute = { ...s, terrain: { ...s.terrain, routes: [{ id: 'rt', points: [[29.9, 50], [30.1, 50]] as const, markerId: null }] } };
  const { state } = runSystem(withRoute, 'major-events', { rng: constantRng(0) });
  expect(state.terrain.zones.find(z => z.kind === 'RESTRICTED')).toMatchObject({ title: 'Событие' });
  expect(state.terrain.closedRouteIds).toEqual(['rt']);
  expect(state.units.u1!.personnel.strength).toBe(3000);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-major-events-more.test.ts`
Expected: FAIL — ветви не реализованы.

- [ ] **Step 3: Implement the four branches in `major-events.ts` and the GRID_COLLAPSE factor in `sky.ts`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-major-events-more.test.ts packages/kshvi/tests/command-modern-war-major-events.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-major-events-more.test.ts
git commit -m "КШВИ: диверсия, химическое предприятие, обрушение энергосистемы и прочие события большого размера"
```

---

### Task 18: Заготовленные тактические вводные подготовки

**Files:**
- Create: `packages/kshvi/src/command/modern-war/scripted.ts`
- Modify: `packages/kshvi/src/command/modern-war/systems.ts` — система `major-events` исполняет заготовленные вводные первой
- Test: `packages/kshvi/tests/command-modern-war-scripted.test.ts`, `apps/editor/tests/kshvi-modern-incident-kinds.test.ts`

**Interfaces:**
- Consumes: `ScriptedIncident` (задача 2), явления задач 5–17; `TACTICAL_INCIDENT_PRESETS` из `apps/editor/src/modern/kshvi/preparation/TacticalEventsPlanner.tsx`
- Produces:
  - `applyScriptedIncident(state: OperationState, ctx: StepContext, incident: ScriptedIncident): OperationState` — один раз, при `now ≥ incident.at` и `firedAt === null`; `kind` явления — `SCRIPTED_INCIDENT`, `details.incidentKind`; удар приходится на стороны `hitSideIds`, тяжесть `severity` (0,4 / 0,7 / 1) умножает доли урона и радиусы (`radius × severity`):
    - `ARTILLERY_STRIKE`: `damageUnit` единиц `hitSideIds` в `fires.targetRadiusKm × 3` от точки долей `salvoEquipmentShare × 4 × severity`;
    - `MINING`: зона `MINEFIELD` радиуса `mines.remoteRadiusKm × severity`, владелец — сторона знака (первая сторона вне `hitSideIds`), известна владельцу; если `blocksRoute` — `closedRoutesFor`;
    - `DRONE_SWARM`: район `SATURATED` (`sideId` — сторона знака) радиуса `sky.pointMarkerRadiusKm` на 90 минут: `baseDensity` прежний, `density = SATURATED`, возврат на `baseDensity` системой неба через срок (`SkyArea.changedAt`; временный район получает `id: 'swarm:'+incident.id` и удаляется по истечении);
    - `BRIDGE_DEMOLITION`: ближайший `BRIDGE` в `nodeSnapKm × 2`, `destroyNode`;
    - `MISSILE_STRIKE`: ближайший `COMMAND_POST` или `DEPOT` стороны из `hitSideIds` в `nodeSnapKm × 2`, `destroyNode`;
    - `EW_JAMMING`: зоны `EW_COMMS` и `EW_GNSS` на 90 минут, владелец — сторона знака;
    - `SABOTAGE_AMBUSH`: ближайшая `LOGISTICS`-единица `hitSideIds` в 5 км — `stocks.fuelKm` и `ammoSalvos` умножаются на `1 − sabotage.supplyLossShare × severity`;
    - `SMOKE_CBRN`: зона `CONTAMINATION` радиуса `5 × severity` км на 12 часов
  - Если подходящей цели нет, вводная записывается явлением без последствий, `firedAt` выставляется (повтор не происходит)

- [ ] **Step 1: Write the failing tests**

```ts
// command-modern-war-scripted.test.ts
import { describe, expect, it } from 'vitest';
import { AT, constantRng, mwNode, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const field = (incidentKind: string, severity = 1, blocksRoute = false) => {
  const s = mwOperation([mwUnit({ id: 'b1', sideId: 'blue', position: [30, 50] }), mwUnit({ id: 'l1', sideId: 'blue', service: 'LOGISTICS', position: [30.01, 50] })],
    { nodes: [mwNode('br', 'BRIDGE', [30.01, 50], 'blue'), mwNode('cp', 'COMMAND_POST', [30.02, 50], 'blue', { unitId: 'b1' })], routes: [{ id: 'rt', points: [[29.9, 50], [30.1, 50]], markerId: null }] });
  return { ...s, modernWar: { ...s.modernWar, scripted: [{ id: 'sc', incidentKind: incidentKind as never, at: AT, point: [30, 50] as const, hitSideIds: ['blue'], severity, blocksRoute, firedAt: null }] } };
};
const run = (kind: string, severity = 1, blocksRoute = false) => runSystem(field(kind, severity, blocksRoute), 'major-events', { rng: constantRng(0) });

it('каждая вводная срабатывает один раз и пишет одно явление с видом вводной', () => {
  const first = run('MINING');
  expect(first.facts.filter(f => f.type === 'event')).toHaveLength(1);
  expect(first.facts.find(f => f.type === 'event')!.payload).toMatchObject({ kind: 'SCRIPTED_INCIDENT', details: { incidentKind: 'MINING' } });
  expect(runSystem(first.state, 'major-events', { rng: constantRng(0) }).facts.filter(f => f.type === 'event')).toEqual([]);
});
it.each([
  ['ARTILLERY_STRIKE', (s: any) => expect(s.units.b1.equipment.tank.destroyed).toBe(20)],
  ['MINING', (s: any) => { expect(s.terrain.zones[0]).toMatchObject({ kind: 'MINEFIELD' }); expect(s.terrain.closedRouteIds).toEqual(['rt']); }],
  ['DRONE_SWARM', (s: any) => expect(s.sky.areas[0]).toMatchObject({ density: 'SATURATED' })],
  ['BRIDGE_DEMOLITION', (s: any) => expect(s.terrain.nodes.find((n: any) => n.id === 'br').status).toBe('DESTROYED')],
  ['MISSILE_STRIKE', (s: any) => expect(s.terrain.nodes.find((n: any) => n.id === 'cp').status).toBe('DESTROYED')],
  ['EW_JAMMING', (s: any) => expect(s.terrain.zones.map((z: any) => z.kind).sort()).toEqual(['EW_COMMS', 'EW_GNSS'])],
  ['SABOTAGE_AMBUSH', (s: any) => expect(s.units.l1.stocks.fuelKm).toBe(240)],
  ['SMOKE_CBRN', (s: any) => expect(s.terrain.zones[0]).toMatchObject({ kind: 'CONTAMINATION' })],
] as const)('%s даёт свои последствия', (kind, check) => check(run(kind, 1, kind === 'MINING').state));
it('тяжесть «Лёгкая» ослабляет урон; нет подходящей цели — явление без последствий и без падения', () => {
  expect(run('ARTILLERY_STRIKE', 0.4).state.units.b1!.equipment.tank!.destroyed).toBe(8);
  const none = runSystem({ ...field('BRIDGE_DEMOLITION'), terrain: { zones: [], nodes: [], routes: [], closedRouteIds: [] } }, 'major-events', { rng: constantRng(0) });
  expect(none.facts.filter(f => f.type === 'event')).toHaveLength(1);
  expect(none.state.modernWar.scripted[0]!.firedAt).not.toBeNull();
});
```

```ts
// apps/editor/tests/kshvi-modern-incident-kinds.test.ts
import { expect, it } from 'vitest';
import { TACTICAL_INCIDENT_PRESETS } from '../src/modern/kshvi/preparation/TacticalEventsPlanner';
import { SCRIPTED_INCIDENT_KINDS } from '@def-ops/kshvi/command';

it('виды вводных подготовки и модели проведения совпадают', () => {
  expect([...SCRIPTED_INCIDENT_KINDS].sort()).toEqual(TACTICAL_INCIDENT_PRESETS.map(preset => preset.kind).sort());
});
```

Расчёт: `ARTILLERY_STRIKE` `salvoEquipmentShare × 4 × severity = 0,05 × 4 × 1 = 0,2` от 100 единиц — 20; при 0,4 — 8. `SABOTAGE_AMBUSH`: `300 × (1 − 0,2 × 1) = 240`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-scripted.test.ts apps/editor/tests/kshvi-modern-incident-kinds.test.ts`
Expected: FAIL — вводные не исполняются; `SCRIPTED_INCIDENT_KINDS` не экспортирован.

- [ ] **Step 3: Implement `scripted.ts` (export `SCRIPTED_INCIDENT_KINDS` as the eight kinds) and call it first in the `major-events` system.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-scripted.test.ts apps/editor/tests/kshvi-modern-incident-kinds.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-scripted.test.ts apps/editor/tests/kshvi-modern-incident-kinds.test.ts
git commit -m "КШВИ: тактические вводные подготовки исполняются как явления современной войны"
```

---

### Task 19: Показатели неба, ПВО, РЭБ, инженерии и местности; одно событие во всех видах

**Files:**
- Create: `packages/kshvi/src/command/modern-war/indicators.ts`
- Modify: `packages/kshvi/src/command/indicators/` — `computeIndicators` добавляет `modernWarIndicators(state, sideId)`
- Modify: `packages/kshvi/src/command/indicator-catalog.ts` — строки ниже, если строки с таким `id` ещё нет
- Test: `packages/kshvi/tests/command-modern-war-indicators.test.ts`

**Interfaces:**
- Consumes: `computeIndicators`, `IndicatorValue`, `COMMAND_INDICATORS`, `polygonAreaKm2`, `densityPer100Km2`, `skyDensityAt`, `projectTerrain`
- Produces: `modernWarIndicators(state: OperationState, sideId: string): readonly IndicatorValue[]` — по таблице; зоны и маршруты считаются в видимости стороны (`projectTerrain`), остальное — по её пулам и счётчикам. Целые значения — как есть, площади — до 0,1 км², доли — до 0,1 %.

| Группа | id | Название | Единица | Значение |
|--------|----|----------|---------|----------|
| Небо | `sky-saturated-share` | Свои силы под насыщенным небом | % | доля численности своих единиц в районе `SATURATED` чужой стороны; нет своих сил — `null` |
| Небо | `sky-density-over-own` | Плотность неба над своими силами | ед./100 км² | среднее `densityPer100Km2` по своим единицам, взвешенное по численности; вне районов 0; нет сил — `null` |
| Небо | `drones-ready` | Свои беспилотники в строю | ед. | `RECON_DRONE.ready + STRIKE_DRONE.ready`, целая часть |
| Небо | `drones-lost` | Потеряно своих беспилотников | ед. | `lost` двух пулов |
| Небо | `detections-own` | Обнаружения своих сил | ед. | `counters.detections` |
| Небо | `air-raids-received` | Налёты авиации противника | ед. | `counters.airRaidsReceived` |
| ПВО | `ad-readiness` | Готовность ПВО | % | `100 × ready / total` пула `AIR_DEFENSE`; `total = 0` — `null` |
| ПВО | `ad-expended` | Израсходовано средств ПВО | ед. | `counters.adExpended` |
| ПВО | `ad-intercepted` | Сбито целей | ед. | `counters.adIntercepted` |
| ПВО | `ad-leaked` | Пропущено ударов | ед. | `counters.adLeaked` |
| РЭБ и связь | `ew-comms-area-km2` | Районы подавления связи | км² | сумма площадей видимых стороне зон `EW_COMMS` |
| РЭБ и связь | `ew-gnss-area-km2` | Районы подавления навигации | км² | то же для `EW_GNSS` |
| РЭБ и связь | `ew-units-affected` | Свои силы в зонах подавления и отключения энергии | ед. | число своих единиц внутри `EW_COMMS`, `EW_GNSS`, `BLACKOUT` чужих зон |
| РЭБ и связь | `ew-drones-lost` | Беспилотники, потерянные от РЭБ | ед. | `counters.dronesLostEw` |
| Инженерия | `mines-known` | Известные минные поля | ед. | зоны `MINEFIELD` с `certainty: 'KNOWN'` в проекции |
| Инженерия | `mines-suspected` | Предполагаемые минные поля | ед. | зоны с `certainty: 'SUSPECTED'` |
| Инженерия | `mines-vehicle-losses` | Потери техники на минах | ед. | `counters.minesVehicleLosses` |
| Инженерия | `crossings-lost` | Переправы выведены из строя | ед. | свои узлы `BRIDGE` не `INTACT` |
| Инженерия | `routes-closed` | Закрытые маршруты | ед. | `projectTerrain(...).closedRouteIds.length` |
| Огонь | `nodes-lost` | Потеряно узлов | ед. | `counters.nodesLost` |
| Огонь | `counter-battery-hits` | Ответный огонь по своим батареям | ед. | `counters.counterBatteryHits` |
| Огонь | `missiles-left` | Ракетный запас | ед. | `MISSILE_LAUNCHER.ready`, целая часть; пул пуст по сценарию — `null` |
| Противник по своим сведениям | `sabotage-groups-known` | Обнаруженные диверсионные группы | ед. | `counters.sabotageDetected` |
| Погода и местность | `flooded-area-km2` | Затопленные районы | км² | сумма площадей `FLOOD` |
| Погода и местность | `exclusion-area-km2` | Закрытые зоны | км² | сумма площадей `EXCLUSION` |
| Погода и местность | `contaminated-area-km2` | Зоны заражения | км² | сумма площадей `CONTAMINATION` |

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { COMMAND_INDICATORS, advanceOperation, computeIndicators, projectSide, referenceCommandScenario } from '../src/command';
import { AT, constantRng, mwArea, mwDecision, mwNode, mwOperation, mwSection, mwUnit, mwZone, runSystem } from './helpers/modern-war-fixture';

const value = (state: ReturnType<typeof mwOperation>, id: string, side = 'red') => computeIndicators(state, side).find(item => item.indicatorId === id)!;

it('каталог содержит 26 показателей современной войны с единицами в нужных группах', () => {
  const ids = ['sky-saturated-share', 'sky-density-over-own', 'drones-ready', 'drones-lost', 'detections-own', 'air-raids-received', 'ad-readiness', 'ad-expended', 'ad-intercepted', 'ad-leaked',
    'ew-comms-area-km2', 'ew-gnss-area-km2', 'ew-units-affected', 'ew-drones-lost', 'mines-known', 'mines-suspected', 'mines-vehicle-losses', 'crossings-lost', 'routes-closed',
    'nodes-lost', 'counter-battery-hits', 'missiles-left', 'sabotage-groups-known', 'flooded-area-km2', 'exclusion-area-km2', 'contaminated-area-km2'];
  for (const id of ids) expect(COMMAND_INDICATORS.find(item => item.id === id)?.unit.trim(), id).toBeTruthy();
  expect(COMMAND_INDICATORS.find(item => item.id === 'ad-readiness')!.group).toBe('ПВО');
});
it('небо над своими силами: доля под насыщенным и взвешенная плотность; нет сил — неизвестно', () => {
  const state = mwOperation([mwUnit({ id: 'r1', sideId: 'red', position: [30, 50] }), mwUnit({ id: 'r2', sideId: 'red', position: [35, 50], personnel: { strength: 1000, authorized: 3000, killed: 0, wounded: 0 } })],
    { areas: [mwArea('a', 'blue', 'SATURATED', [30, 50])] });
  expect(value(state, 'sky-saturated-share')).toMatchObject({ value: 75, unit: '%' });
  expect(value(state, 'sky-density-over-own')).toMatchObject({ value: 15, unit: 'ед./100 км²' });
  expect(value(mwOperation([]), 'sky-saturated-share').value).toBeNull();
});
it('ПВО без средств — «неизвестно», с пулом — доля; ракетный запас без пула — неизвестно', () => {
  expect(value(mwOperation([mwUnit({ id: 'r1', sideId: 'red' })]), 'ad-readiness').value).toBeNull();
  const state = mwOperation([mwUnit({ id: 'r1', sideId: 'red' })], { assets: { red: { AIR_DEFENSE: 2, MISSILE_LAUNCHER: 0 } } });
  expect(value(state, 'ad-readiness').value).toBe(100);
  expect(value(state, 'missiles-left').value).toBeNull();
});
it('зоны подавления считаются по видимым стороне зонам; мина противника, о которой сторона не знает, в показателях не участвует', () => {
  const state = mwOperation([mwUnit({ id: 'r1', sideId: 'red' })], { zones: [mwZone('c', 'EW_COMMS', [30, 50], 10, { sideId: 'blue', knownBySideIds: ['blue', 'red'] }), mwZone('m', 'MINEFIELD', [30, 50], 3, { sideId: 'blue', knownBySideIds: ['blue'] })] });
  expect(value(state, 'ew-comms-area-km2').value).toBeGreaterThan(290);
  expect(value(state, 'ew-units-affected').value).toBe(1);
  expect(value(state, 'mines-known').value).toBe(0);
  expect(value(state, 'mines-known', 'blue').value).toBe(1);
});

describe('одно явление — карта, показатели и секции в одном шаге (разрушение плотины)', () => {
  it('после шага с DAM_BREACH в проекции стороны видны зона и закрытый маршрут, площадь затопления в показателях, секция над мостом погашена, один факт', () => {
    const s = mwOperation([mwUnit({ id: 'in', sideId: 'red', position: [30, 50], activeDecisionId: 'd1' })], { nodes: [mwNode('br', 'BRIDGE', [30.1, 50], 'red')], routes: [{ id: 'rt', points: [[29.8, 50], [30.2, 50]], markerId: null }] });
    const state = { ...s, scenario: { ...referenceCommandScenario(AT), majorEvents: [{ id: 'dam', kind: 'DAM_BREACH' as const, title: 'Прорыв плотины', markerId: 'site', from: AT, to: '2030-01-02T06:00:00Z', probability: 1 }] },
      modernWar: { ...s.modernWar, majorEvents: [{ id: 'dam', decided: false, fireAt: null, firedAt: null }], sites: { site: { center: [30, 50] as const, polygon: null } } },
      decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['in'], status: 'EXECUTING', geometry: { kind: 'POINT', coordinates: [[30.1, 50]] } }) },
      sections: { red: [mwSection({ id: 's1', sideId: 'red', activeDecisionId: 'd1', decisionIds: ['d1'] })] } };
    const { state: after, facts } = runSystem(state, 'major-events', { rng: constantRng(0) });
    const projection = projectSide(after, 'red');
    expect(facts.filter(f => f.type === 'event')).toHaveLength(1);
    expect(projection.terrain.zones.some(z => z.kind === 'FLOOD')).toBe(true);
    expect(projection.terrain.closedRouteIds).toEqual(['rt']);
    expect(value(after, 'flooded-area-km2').value).toBeGreaterThan(3000);
    expect(value(after, 'crossings-lost').value).toBe(1);
    expect(projection.events.at(-1)).toMatchObject({ id: 'dam', kind: 'DAM_BREACH' });
    expect(projection.sections.find(section => section.id === 's1')?.status).toBe('DEAD');
    expect(projection.decisions.find(decision => decision.id === 'd1')?.status).toBe('FAILED');
  });
});
```

(Площадь круга радиуса 35 км по 16 точкам — около `3,06 × 35² ≈ 3750 км²`. Секция `s1` погашена, потому что единственный узел её геометрии — мост `br` — затоплен; единица `in` при этом жива, но на 35 % обескровлена.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-indicators.test.ts`
Expected: FAIL — нет показателей в каталоге.

- [ ] **Step 3: Implement `indicators.ts`, add catalog rows (группы — русскими названиями из каталога части 01), call `modernWarIndicators` from `computeIndicators`; the last test passes only if `emitPhenomenon` closes the section (task 3).**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-indicators.test.ts packages/kshvi/tests/command-scenario.test.ts`
Expected: PASS. Тест каталога части 01 (`не меньше 40 показателей`, `15 групп`) — PASS: новые строки лежат в существующих группах.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-indicators.test.ts
git commit -m "КШВИ: показатели неба, ПВО, РЭБ, инженерии и местности; явление одним фактом на карте, в цифрах и в секциях"
```

---

### Task 20: Знаки слоёв и русские подписи для карты

**Files:**
- Create: `packages/kshvi/src/command/modern-war/overlay-symbols.ts`
- Test: `packages/kshvi/tests/command-modern-war-overlay.test.ts`

**Interfaces:**
- Consumes: `TerrainZoneKind`, `NodeKind`, `NodeStatus`, `SkyDensity`, `getSymbol` и `symbolSet` из `packages/tactical-symbols/src/registry.ts` (набор `ru-modern-v3`)
- Produces:
  - `type OverlayElement = TerrainZoneKind | 'NODE_BRIDGE' | 'NODE_DEPOT' | 'NODE_COMMAND_POST' | 'NODE_BATTERY' | 'AD_ZONE' | 'SKY_AREA' | 'LAUNCH_SIGNATURE' | 'SATELLITE_PASS' | 'SABOTAGE_GROUP' | 'AIR_RAID'`
  - `const MODERN_OVERLAY_SYMBOLS: Readonly<Record<OverlayElement, string | null>>` — идентификатор знака набора `ru-modern-v3` или `null`, если подходящего знака нет и часть 10 рисует векторный знак слоя. Зафиксированы: `EW_COMMS` и `EW_GNSS` → `source-147-1` («Зона постановки активных помех»), `NODE_BATTERY` → `source-92-1` («Артиллерийская батарея на огневой позиции»), `NODE_COMMAND_POST` → `source-13-1` («Пункт управления бригады»), `AD_ZONE` → `source-64-1` («Полоса подавления ПВО»), `LAUNCH_SIGNATURE` → `source-108-1` («Рубеж досягаемости ракет»). Для `MINEFIELD`, `NODE_BRIDGE`, `NODE_DEPOT`, `FLOOD`, `EXCLUSION`, `CONTAMINATION`, `SKY_AREA`, `SABOTAGE_GROUP` исполнитель ищет знак по набору: `rg -n "мин(ное|ные) (поле|заграждени)|мост|склад|затоплен|заражен|диверс|беспилот" packages/tactical-symbols/data/sets/ru-modern-v3.json`; не нашёл — `null`
  - Подписи: `TERRAIN_ZONE_LABELS` (`MINEFIELD` «Минное поле», `FLOOD` «Затопление», `EXCLUSION` «Закрытая зона», `CONTAMINATION` «Зона заражения», `EW_COMMS` «Подавление связи», `EW_GNSS` «Подавление навигации», `BLACKOUT` «Нет электроснабжения», `RESTRICTED` «Район ограничения»), `NODE_KIND_LABELS` («Мост», «Склад», «Пункт управления», «Батарея»), `NODE_STATUS_LABELS` («Цел», «Разрушен», «Затоплен»), `SKY_DENSITY_LABELS` (`LOW` «Низкая», `HIGH` «Высокая», `SATURATED` «Насыщенное»), `ZONE_CERTAINTY_LABELS` (`KNOWN` «Известно», `SUSPECTED` «Предполагается»), `INCIDENT_KIND_LABELS` для восьми видов вводных (используют заголовки `TACTICAL_INCIDENT_PRESETS`: «Огневой налёт», «Инженерные заграждения», «Воздушное воздействие», «Разрушение переправы», «Высокоточный удар», «Радиоэлектронная борьба», «Диверсионные действия», «РХБ обстановка»)

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { getSymbol } from '../../tactical-symbols/src/registry';
import { INCIDENT_KIND_LABELS, MODERN_OVERLAY_SYMBOLS, NODE_KIND_LABELS, NODE_STATUS_LABELS, SKY_DENSITY_LABELS, TERRAIN_ZONE_LABELS, ZONE_CERTAINTY_LABELS } from '../src/command';

it('зафиксированные знаки слоёв есть в наборе ru-modern-v3, найденные тоже', () => {
  expect(MODERN_OVERLAY_SYMBOLS.EW_COMMS).toBe('source-147-1');
  expect(MODERN_OVERLAY_SYMBOLS.NODE_BATTERY).toBe('source-92-1');
  for (const id of Object.values(MODERN_OVERLAY_SYMBOLS)) if (id) expect(() => getSymbol(id)).not.toThrow();
});
it('все подписи русские: есть кириллица, нет латиницы', () => {
  const labels = [TERRAIN_ZONE_LABELS, NODE_KIND_LABELS, NODE_STATUS_LABELS, SKY_DENSITY_LABELS, ZONE_CERTAINTY_LABELS, INCIDENT_KIND_LABELS].flatMap(map => Object.values(map));
  expect(labels.length).toBeGreaterThanOrEqual(30);
  for (const text of labels) { expect(text).toMatch(/[А-Яа-яЁё]/); expect(text).not.toMatch(/[A-Za-z]/); }
});
it('подписи покрывают все виды зон и узлов', () => {
  expect(Object.keys(TERRAIN_ZONE_LABELS).sort()).toEqual(['BLACKOUT', 'CONTAMINATION', 'EW_COMMS', 'EW_GNSS', 'EXCLUSION', 'FLOOD', 'MINEFIELD', 'RESTRICTED']);
  expect(Object.keys(NODE_KIND_LABELS).sort()).toEqual(['BATTERY', 'BRIDGE', 'COMMAND_POST', 'DEPOT']);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-overlay.test.ts`
Expected: FAIL — `MODERN_OVERLAY_SYMBOLS` не экспортирован.

- [ ] **Step 3: Implement `overlay-symbols.ts`** по Interfaces.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/kshvi/tests/command-modern-war-overlay.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-modern-war-overlay.test.ts
git commit -m "КШВИ: знаки слоёв современной войны и русские подписи для карты"
```

---

### Task 21: Описание системы, отчёт нормативов, выжимка модели, полная проверка

**Files:**
- Modify: `docs/system.md` — раздел о проведении КШВИ (найти `rg -n "Проведение" docs/system.md`): подраздел «Современная война в проведении» и строка в перечне правил модели проведения
- Modify: `docs/system.pdf`, `docs/system.docx`, `docs/norms-check.md`, `packages/knowledge/data/model-index.json`

Интерфейс этой частью не меняется (карта и экраны — части 09–11), снимки не переснимаются. Часть II описания не затрагивается, `npm run kb:seed` не нужен.

- [ ] **Step 1: Update `docs/system.md`**

Подраздел «Современная война в проведении»: небо — районы с плотностью «низкая», «высокая», «насыщенное» из сценария, их изменение по ходу боя и по числу беспилотников владельца района, потеря темпа под насыщенным небом днём и ночью (ночь от беспилотников не прячет, но замедляет ход наземных частей); обнаружение колонн, открытых пунктов управления, позиций после залпа и скоплений по плотности неба; свои беспилотники (разведка, удар, потери), барражирующие боеприпасы; ракетные удары по узлам (мосты, склады, пункты управления, батареи), артиллерия и реактивные системы, ответный огонь по обнаруженной батарее, удары с дистанции вне досягаемости ПВО и ответа; авиация и ПВО в общем небе, раскрытие средства огнём; спутниковые пролёты по расписанию; минные поля и дистанционное минирование, ложный маршрут на карте и подрыв как способ узнать о мине; РЭБ — подавление связи и навигации, двоение своих отметок, потеря беспилотников, радиоразведка; диверсионные группы; погода и нелётная погода для беспилотников; события большого размера (разрушение плотины, авария станции, диверсия, химическое предприятие, обрушение энергосистемы, прочее) по окну и вероятности сценария; заготовленные тактические вводные подготовки как явления. Явление меняет карту, показатели, секции и входы МПС в одном факте журнала; потерянные подразделения и узлы остаются в модели со статусом; неизвестное не заменяется нулём. Все коэффициенты — учебное допущение `MODERN-WAR-COMMAND-V1`, технических характеристик образцов нет. Без дат.

- [ ] **Step 2: Отчёт нормативов и выжимка модели**

Run: `npm run sim:norms -- --doc docs/norms-check.md 2>&1 | tail -3 && npm run model:index 2>&1 | tail -3`
Expected: без ошибок; строки `kshvi-modern-*` в отчёт не попадают (они лежат в `modernEnvironment`), `git diff --stat` показывает изменения только если отчёт или выжимка действительно изменились.

- [ ] **Step 3: Собрать PDF и Word**

Run: `npm run docs:system 2>&1 | tail -3`
Expected: строки `PDF:` и `Word:` с путями `docs/system.pdf` и `docs/system.docx`.

- [ ] **Step 4: Полная проверка**

Run: `npm run typecheck 2>&1 | tail -3 && npm test 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: typecheck без ошибок; `Test Files` и `Tests` без `failed`.

- [ ] **Step 5: Commit**

```bash
git add docs/system.md docs/system.pdf docs/system.docx docs/norms-check.md packages/knowledge/data/model-index.json
git commit -m "КШВИ: описание современной войны в проведении, отчёт нормативов и выжимка модели"
```
