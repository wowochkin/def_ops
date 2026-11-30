# Часть 10. Экран 2: живая карта — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** второе окно командной комнаты показывает живую оперативную карту стороны: местность и погоду из зафиксированного снимка сценария, насыщенный исходный лист, все слои современной войны, плавно движущиеся силы, стареющие сведения о противнике, старый и новый приказ, а по запросу конструктора с экрана 3 принимает от команды точку, район, рубеж или маршрут и возвращает их по шине окон.

**Architecture:** карту рисует тот же движок, что в «Карте и погоде» подготовки: `InitialMapCanvas` → `EnvironmentMapPreview` (MapLibre, ru-modern-v3, растры погоды `weatherRasters`); он получает небольшой хук `onReady`, а экран один раз вешает на созданную карту собственные GeoJSON-слои `kshvi-live-*`. Карта создаётся один раз на сеанс; каждый такт часов (раз в секунду) обновляются только данные медленных слоёв через `setData`, а положения сил и подвижные зоны интерполируются между тактами в цикле кадров 30 к/с. Исходный лист и снимок среды берутся один раз; лист — отдельным запросом, ограниченным стороной.

**Tech Stack:** TypeScript, React, MapLibre GL (`maplibre-gl`), Vitest (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 8.2, 10, 17, 5а.5 «Куда»; этапы 79–83 и 86з, 86и раздела 21).

**Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md` (раздел «Общие интерфейсы»: `SideProjection`, `DecisionGeometry`, `CommandBus` — имена дословно).

## Входы от частей 02–08, которых нет в общем договоре

Части 01–08 считаются смерженными. Перед задачей, которая от них зависит, исполнитель находит имя одной командой и, если оно другое, меняет только указанное место:

- Данные слоёв современной войны (часть 05). Договор даёт только `terrain.zones[]` и `sky.areas[]` (пустые заготовки части 02). План читает остальное из проекции через один адаптер `readMapLayerData` (задача 3) по следующим ожидаемым именам; проверка: `rg -n "airDefense|satellite|isNight|MINEFIELD|STRIKE" packages/kshvi/src/command`.

  | Слой | Ожидаемое место в `SideProjection` | Кто даёт |
  |---|---|---|
  | мины, затопление, зона запрета, заражение, разрушенные узлы | `terrain.zones[]`: `{ id; kind: TerrainZoneKind; ring: LonLat[]; since: string \| null; label: string \| null }` | часть 05 |
  | плотность неба | `sky.areas[]`: `{ id; ring; density: 'LOW' \| 'HIGH' \| 'SATURATED'; detectsMovement: boolean }` | часть 05 |
  | прикрытие ПВО и дыры | `sky.airDefense[]`: `{ id; ring; kind: 'COVER' \| 'GAP' }` | часть 05 |
  | РЭБ | `sky.ew[]`: `{ id; ring; jams: 'COMMS' \| 'NAV' \| 'BOTH' }` | часть 05 |
  | пролёты спутников | `sky.satellitePasses[]`: `{ id; track: LonLat[]; swathKm; from; to }` | часть 05 |
  | ночь | `sky.isNight: boolean` | часть 05 |
  | удары | `events[]` с `kind === 'STRIKE'`, `payload: { position: LonLat; effect: 'HIT' \| 'FIRE' \| 'DESTROYED_NODE'; label?: string }` | часть 05 |

  Если части 05 в ветке нет или имена другие, адаптер отдаёт пустые слои (тест «минимальный договор» остаётся зелёным), а расхождение правится только в `readMapLayerData`. Проекция стороны не должна содержать зон, неизвестных стороне (чужие ПВО и РЭБ — только обнаруженные); это обязанность части 05, здесь проверяется только отсутствие чтения скрытого.
- Шина окон (часть 08): `apps/editor/src/modern/kshvi/command/command-bus.ts` — `commandBus(): CommandBus` с `send(msg)` и `on(handler): () => void` (как `ExpoBus`); проверка: `rg -n "export (interface|type) CommandBus" apps/editor/src/modern/kshvi/command`. Окно создаёт шину само и передаёт в экран пропсом.
- Подписка окна на проекцию (часть 08): `useSideProjection(sessionId, sideId)` и способ получения идентификатора учения клиентом — `rg -n "command/projection" apps/editor/src`; `getCommandSheet` (задача 2) получает идентификатор учения тем же способом.
- Место монтирования экрана 2 в окне (часть 08): `rg -n "OperationMapScreen|kshviCommandScreen" apps/editor/src`. Если там заглушка — заменить её (задача 8, шаг 7).
- Формат `DecisionGeometry` для `AREA` в конструкторе части 04: план принимает кольцо без повторения первой точки, не меньше трёх вершин; если проверка части 04 требует замкнутое кольцо — меняется только `finishPick` (задача 6).

## Global Constraints

- Приложение смотрят командой `npm run desktop:app` из корня репозитория. Отдельный `npm run dev` для просмотра комнаты не используется.
- Язык интерфейса, подписей и коммитов — русский; на карте и в панелях нет английских подписей состояний. Каждая цифра имеет единицу измерения («12 мин назад», «80 %», «24×» только вместе со словом «темп») (спецификация, разделы 2, 17).
- Карта читается как карта: север сверху (вращение отключено), масштабная линейка, местность, легенда (раздел 8.2). Лист целиком в кадре, карта не «перелетает» к месту события; приблизить участок можно, возврат к целому листу — одно действие (раздел 8.2).
- Оборудование: обычный телевизор не меньше 1920×1080, одна клавиатура и мышь, сенсора нет. Подписи на карте не мельче 16 пк, текст панелей не мельче 18 пк, линии на карте не тоньше 3 пк; панель слоёв всегда на виду, но все действия доступны с клавиатуры (разделы 5а.2, 8, 86и).
- Плавное движение без рывков на трёх окнах одновременно: целевая частота кадров 30 к/с, при перегрузке снижается до 15 и 10 к/с (раздел 8.2).
- Тёмная тема; единая цветовая семантика: свои — синий, противник — красный, неподтверждённое — серый пунктир, старый приказ — сплошной, новый — пунктир цвета области (раздел 17).
- Окно получает только проекцию своей стороны: `isFalse` не существует на клиенте; истина другой стороны на карте не рисуется (разделы 3.2, 16).
- Закрытый контур: карта и погода идут только через шлюз `/api/kshvi/environment/snapshots/...`, никаких внешних адресов.
- Каждое новое событие большого размера, удар или контакт дорисовывается поверх листа и отмечается кольцом на 10 оперативных минут (раздел 8.2).
- Описание системы обновляется вместе с доработкой: `docs/system.md`, снимок `docs/img/kshvi-command-screen2.jpg`, `npm run docs:system` (AGENTS.md).
- Проверки во время работы — `npx vitest run <файл>`; перед коммитом каждой задачи — `npm run typecheck 2>&1 | tail -3`; полный `npm test 2>&1 | grep -E "Test Files|Tests |FAIL"` — один раз перед последним коммитом. Коммиты на русском.

## Review Focus

- Карта не пересоздаётся на такте: сто проекций подряд — один `new Map`, ни одного `setStyle`, исходные знаки перерисованы один раз, число слоёв и источников не растёт; после размонтирования сняты слушатели, остановлен цикл кадров — тесты в задачах 4, 7, 8.
- Ложное и скрытое не рисуется как истина: поле `isFalse` нигде не читается (статический тест по исходникам слоя), контакт всегда подписан «по сведениям: N мин назад, N %», неподтверждённый — пунктиром и со знаком «?»; единица без связи не двигается (не раскрывает позицию), лист стороны не содержит чужих и служебных знаков — тесты в задачах 1, 4, 5.
- Указанная геометрия идёт туда и обратно по шине без искажений: `requestId` возвращается тот же, координаты те же, второй запрос заменяет первый, Esc отправляет отказ, клик вне рамки листа и двойной клик не добавляют лишних вершин, клик по силе во время указания не меняет выбор — тесты в задачах 6 и 8.
- Неполный вход не роняет экран: проекция без `environment` (операция, созданная до этой части), снимок с другим хешем манифеста, пустые списки сил и контактов, кольцо зоны из двух вершин — понятное русское сообщение или пустой слой — тесты в задачах 3, 7, 8.
- Долгий бой: за три часа показа утечек нет — повторяющиеся такты не добавляют слушателей и слоёв; после скрытия окна и возврата силы не «едут» через весь лист, а встают на актуальные места — тесты в задачах 4 и 8.

Каждая строка закреплена тестом в задаче, которая владеет соответствующим кодом.

---

## Структура файлов

Новая папка `apps/editor/src/modern/kshvi/command/map/` — чистые функции и слой MapLibre; экран и его стили — в `command/screens/`.

| Файл | Ответственность |
|---|---|
| `packages/kshvi/src/command/operation/sheet.ts` | `commandSheet`, `sheetForSide` — лист стороны без чужого и служебного |
| `command/map/operation-layers.ts` | слои карты, видимость, подписи |
| `command/map/info-age.ts` | возраст сведений, прозрачность, подписи достоверности |
| `command/map/map-data.ts` | `readMapLayerData` — единственное место, где читаются данные части 05 |
| `command/map/unit-motion.ts` | интерполяция положений и колец между тактами |
| `command/map/frame-loop.ts` | цикл кадров 30 к/с с адаптацией |
| `command/map/sheet-index.ts` | убрать из листа живые силы, найти знак силы |
| `command/map/features-forces.ts` | силы, контакты, маршруты, цели |
| `command/map/features-environment.ts` | небо, ПВО, РЭБ, мины, затопление, зона запрета, удары, спутники |
| `command/map/features-orders.ts` | старый и новый приказ, геометрия решения |
| `command/map/area-colors.ts` | цвета областей штаба и смысловые цвета |
| `command/map/pick-session.ts` | автомат указания геометрии |
| `command/map/live-layers.ts` | описание слоёв `kshvi-live-*`, установка и обновление на карте |
| `command/map/weather-frame.ts` | растры погоды на оперативное время |
| `command/map/useEnvironmentSnapshot.ts` | снимок среды, погода, лист стороны, устойчивые ссылки |
| `command/map/LayerPanel.tsx`, `MapLegend.tsx`, `PickOverlay.tsx` | панель слоёв, легенда, баннер и «призрак» курсора |
| `command/screens/OperationMapScreen.tsx`, `operation-map.css` | сборка экрана |
| `preparation/InitialMapCanvas.tsx` | хук `onReady`, проброс растров погоды, экспорт двух функций |
| `tests/helpers/fake-maplibre.ts`, `tests/helpers/command-map-fixture.ts` | заглушка MapLibre и плотная проекция для тестов и снимка |

Пути относительно `apps/editor/src/modern/kshvi/`, если не указано иное. Тесты — `apps/editor/tests/kshvi-command-map-*.test.ts(x)`.

Соответствие этапам раздела 21: 79 — задачи 1, 2, 7; 80 — задачи 5, 7, 8 (лист, легенда); 81 — задачи 3, 5, 7; 82 — задачи 4, 7, 8; 83 — задачи 3, 5, 6, 8; 86з — задачи 6, 8; 86и — задачи 7, 8, 9.

---

### Task 1: Среда и лист стороны в операции и проекции

**Files:**
- Create: `packages/kshvi/src/command/operation/sheet.ts`
- Modify: `packages/kshvi/src/command/operation/types.ts` (поля `environment`, `initialMap` в `OperationState`)
- Modify: файл `createOperation` (`rg -n "export function createOperation" packages/kshvi/src/command`) — заполнить поля из `draft.initialMap`
- Modify: `packages/kshvi/src/command/operation/projection.ts` (поле `environment` в `SideProjection`, заполнение в `projectSide`)
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт `./operation/sheet`)
- Test: `packages/kshvi/tests/command-sheet.test.ts`

**Interfaces:**
- Consumes: `projectInitialMap`, `InitialSituationMap`, `MapMarker`, `Bounds` (`packages/kshvi/src/scenario/initial-map.ts`); `OperationState`, `SideProjection`, `createOperation` (часть 02); `referenceCommandScenario` (часть 01).
- Produces:
  - в `OperationState`: `environment: Readonly<{ snapshotId: string; manifestSha256: string; bounds: Bounds }> | null` и `initialMap: InitialSituationMap | null` (`null`, если в подготовке нет исходной карты; в сохранённых ранее состояниях полей нет — читать как `null`);
  - в `SideProjection`: `environment: OperationState['environment']` (сама карта в проекцию не входит: проекция уходит раз в секунду);
  - `function commandSheet(map: InitialSituationMap, sideId: string): InitialSituationMap`;
  - `function sheetForSide(state: OperationState, sideId: string): InitialSituationMap | null`.

Правило `commandSheet`: взять `projectInitialMap(map, { mode: 'INSTANCE', sideId, instanceId: \`command:${sideId}\`, role: 'COMMANDER' })`, затем убрать маркеры слоёв `ACTUAL` и `STAFF_COMMENTS`, убрать маркеры чужой стороны (`marker.sideId !== sideId`), кроме лежащих на слое `OBSERVATIONS` или с `visibility.sideIds`, явно содержащим `sideId`; `history` очистить. Результат — `state: 'DRAFT'`, без `sha256` (как у `projectInitialMap`).

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-sheet.test.ts` (карта собирается `createInitialSituationMap` с маркерами-заготовками; помощник `marker(overrides)` — минимальный `MapMarker`)

```ts
it('лист стороны не содержит чужих, служебных и скрытых знаков', () => {
  const sheet = commandSheet(mapWith([
    marker({ id: 'own-post', sideId: 'blue', layerId: 'PERSONAL_SITUATION' }),
    marker({ id: 'enemy-true', sideId: 'red', layerId: 'TRUE_FORCES' }),
    marker({ id: 'enemy-seen', sideId: 'red', layerId: 'OBSERVATIONS' }),
    marker({ id: 'enemy-shared', sideId: 'red', layerId: 'REFERENCE', visibility: { sideIds: ['blue'] } }),
    marker({ id: 'staff-note', sideId: 'blue', layerId: 'STAFF_COMMENTS' }),
    marker({ id: 'actual', sideId: 'blue', layerId: 'ACTUAL' }),
    marker({ id: 'staff-only', sideId: 'blue', layerId: 'REFERENCE', visibility: { staffOnly: true } }),
    marker({ id: 'for-red', sideId: 'blue', layerId: 'REFERENCE', visibility: { sideIds: ['red'] } }),
  ]), 'blue');
  expect(sheet.markers.map(item => item.id).sort()).toEqual(['enemy-seen', 'enemy-shared', 'own-post']);
  expect(sheet.history).toEqual([]);
  expect(sheet.sha256).toBeUndefined();
});
it('createOperation кладёт среду и карту; проекция отдаёт только среду', () => {
  const state = createOperation({ sessionId: 's1', mode: 'TEAM_VS_COMPUTER', draft: referenceDraftWithMap(), seed: 'x' });
  expect(state.environment).toEqual(state.initialMap!.environment);
  const projection = projectSide(state, 'blue');
  expect(projection.environment).toEqual(state.environment);
  expect(JSON.stringify(projection)).not.toContain('"markers"');
});
it('операция без карты и сохранённая до части 10 читаются как «без листа»', () => {
  const noMap = createOperation({ sessionId: 's2', mode: 'TEAM_VS_COMPUTER', draft: { ...referenceDraftWithMap(), initialMap: null }, seed: 'x' });
  expect([noMap.environment, noMap.initialMap]).toEqual([null, null]);
  const legacy = { ...noMap, environment: undefined, initialMap: undefined } as never;   // состояние, сохранённое до этой части
  expect(projectSide(legacy, 'blue').environment).toBeNull();
  expect(sheetForSide(legacy, 'blue')).toBeNull();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/kshvi/tests/command-sheet.test.ts`
Expected: FAIL (`commandSheet` не определена).

- [ ] **Step 3: Implement** `sheet.ts`, поля состояния и проекции по описанию выше; `createOperation` берёт `draft.initialMap?.environment ?? null` и `draft.initialMap ?? null`; `projectSide` читает `state.environment ?? null`, `sheetForSide` — `state.initialMap ? commandSheet(state.initialMap, sideId) : null`. `projectTruth` и журнал не меняются.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/kshvi/tests/command-sheet.test.ts && npm run typecheck 2>&1 | tail -3`
Expected: PASS, typecheck без ошибок.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-sheet.test.ts
git commit -m "КШВИ: среда и лист стороны в операции проведения"
```

---

### Task 2: Маршрут листа стороны и метод клиента

**Files:**
- Modify: `services/kshvi/src/command/command-routes.ts` (маршрут `GET …/command/sheet?side=`)
- Modify: `apps/editor/src/modern/kshvi/kshvi-api.ts` (метод `getCommandSheet` в интерфейсе `KshviClient` и в `ExerciseClient`)
- Test: `services/kshvi/tests/command-sheet-route.test.ts`, `apps/editor/tests/kshvi-command-map-sheet-client.test.ts`

**Interfaces:**
- Consumes: `sheetForSide` (задача 1); охранник стороны маршрута `projection` из части 02 (тот же код полномочий и та же проверка принадлежности к стороне); клиентский запрос проекции из части 08.
- Produces:
  - `GET /kshvi/exercises/:id/sessions/:sessionId/command/sheet?side=` → `InitialSituationMap` стороны; ошибки: те же, что у `projection` (чужая сторона — отказ тем же кодом), `404 command_sheet_missing` с текстом «Исходный лист сеанса недоступен» при `sheetForSide === null`;
  - `KshviClient.getCommandSheet(sessionId: string, side: string): Promise<InitialSituationMap>` — идентификатор учения получается тем же способом, что в запросе проекции.

Снимок среды экран берёт существующим `KshviClient.getEnvironmentSnapshot(snapshotId)` (`GET /kshvi/environment/snapshots/:id`, он же в `ConductSessionMap`): снимок — общедоступные подложки и погода без данных о силах, поэтому сторонним ограничением защищён только лист, а целостность снимка проверяет экран сверкой `manifestSha256` с `projection.environment` (задача 7).

- [ ] **Step 1: Write the failing tests**

```ts
// services/kshvi/tests/command-sheet-route.test.ts — по образцу теста маршрута projection из части 02
it('участник стороны получает свой лист', async () => {
  const response = await get(`/command/sheet?side=blue`, blueParticipant);
  expect(response.status).toBe(200);
  expect((await response.json()).markers.every((m: { sideId: string }) => m.sideId === 'blue' || m.layerId === 'OBSERVATIONS')).toBe(true);
});
it('участник стороны не получает лист чужой стороны', async () => {
  expect((await get(`/command/sheet?side=red`, blueParticipant)).status).toBe(projectionDeniedStatus);
});
it('операция без карты отвечает 404 command_sheet_missing', async () => {
  const response = await get(`/command/sheet?side=blue`, blueParticipant, operationWithoutMap);
  expect([response.status, (await response.json()).code]).toEqual([404, 'command_sheet_missing']);
});
// apps/editor/tests/kshvi-command-map-sheet-client.test.ts
it('getCommandSheet вызывает маршрут листа и возвращает карту', async () => {
  const fetcher = vi.fn(async () => Response.json(sheetFixture));
  const client = new ExerciseClient({ fetch: fetcher });
  await expect(client.getCommandSheet('s1', 'blue')).resolves.toEqual(sheetFixture);
  expect(String(fetcher.mock.calls[0]![0])).toMatch(/\/command\/sheet\?side=blue$/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run services/kshvi/tests/command-sheet-route.test.ts apps/editor/tests/kshvi-command-map-sheet-client.test.ts`
Expected: FAIL (маршрута и метода нет).

- [ ] **Step 3: Implement** маршрут рядом с `projection` с тем же охранником и метод клиента рядом с методом проекции; отсутствие листа — `HttpError(404, 'command_sheet_missing', 'Исходный лист сеанса недоступен')`.

- [ ] **Step 4: Run test to verify it passes**

Run: тот же вызов `npx vitest run …`, затем `npm run typecheck 2>&1 | tail -3`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src/command services/kshvi/tests/command-sheet-route.test.ts apps/editor/src/modern/kshvi/kshvi-api.ts apps/editor/tests/kshvi-command-map-sheet-client.test.ts
git commit -m "КШВИ: маршрут и клиент листа стороны для живой карты"
```

---

### Task 3: Слои, старение сведений и данные слоёв

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/map/operation-layers.ts`
- Create: `apps/editor/src/modern/kshvi/command/map/info-age.ts`
- Create: `apps/editor/src/modern/kshvi/command/map/map-data.ts`
- Create: `apps/editor/tests/helpers/command-map-fixture.ts`
- Test: `apps/editor/tests/kshvi-command-map-core.test.ts`

**Interfaces:**
- Consumes: `SideProjection`, `LonLat`, `Contact`, `StaffAreaId` (договор); ожидаемые имена частей 05 (таблица «Входы»).
- Produces (`operation-layers.ts`):

```ts
export type OperationLayerId = 'OWN_FORCES' | 'OBJECTIVES' | 'ORDERS' | 'ENEMY' | 'SKY' | 'AIR_DEFENSE' | 'EW'
  | 'MINES' | 'STRIKES' | 'SATELLITE' | 'FLOOD' | 'EXCLUSION' | 'INFRASTRUCTURE' | 'SUPPLY' | 'COMMS' | 'WEATHER';
export const OPERATION_LAYERS: readonly Readonly<{ id: OperationLayerId; label: string; group: 'FORCES' | 'SKY' | 'GROUND' | 'ENVIRONMENT' }>[];
// подписи: 'Свои силы', 'Задачи и рубежи', 'Приказы', 'Противник по сведениям', 'Плотность неба', 'Прикрытие ПВО',
// 'РЭБ', 'Минные поля', 'Удары', 'Пролёты спутников', 'Затопление', 'Зона запрета', 'Разрушенные узлы',
// 'Подвоз', 'Связь', 'Погода'
export type LayerVisibility = Readonly<Record<OperationLayerId, boolean>>;
export function defaultVisibility(): LayerVisibility;                        // все слои включены
export function toggleLayer(visibility: LayerVisibility, id: OperationLayerId): LayerVisibility;
export function visibleLayerIds(visibility: LayerVisibility): ReadonlySet<OperationLayerId>;
```

- Produces (`info-age.ts`):

```ts
export const FRESH_MINUTES = 15; export const STALE_MINUTES = 360; export const MIN_OPACITY = 0.25; export const NEW_HIGHLIGHT_MINUTES = 10;
export type ConfidenceClass = 'CONFIRMED' | 'PROBABLE' | 'UNCONFIRMED';
export const CONFIDENCE_LABELS: Readonly<Record<ConfidenceClass, string>>;    // 'Подтверждено', 'Вероятно', 'Не подтверждено'
export const CONTACT_SOURCE_LABELS: Readonly<Record<Contact['source'], string>>;  // разведка, спутник, беспилотник, радиоразведка, донесение
export function ageMinutes(observedAt: string, nowIso: string): number;      // оперативные минуты, не меньше 0; неразборчивая дата — Infinity
export function ageOpacity(ageMinutes: number): number;                       // 1 до 15 мин, линейно до 0,25 к 360 мин
export function ageLabel(ageMinutes: number): string;
export function confidenceClass(confidence: number): ConfidenceClass;         // ≥0,75 / ≥0,4 / ниже
```

- Produces (`map-data.ts`): типы `TerrainZoneKind` (`'MINEFIELD_KNOWN' | 'MINEFIELD_SUSPECTED' | 'MINEFIELD_REVEALED' | 'FLOOD' | 'MUD' | 'EXCLUSION' | 'CONTAMINATION' | 'DESTROYED'`), `MapZone`, `SkyArea`, `CoverArea`, `EwArea`, `SatellitePass`, `StrikeMark` (формы — из таблицы «Входы», `ring: readonly LonLat[]`); `const ZONE_KIND_LAYER: Readonly<Record<TerrainZoneKind, OperationLayerId>>` (мины → `MINES`; `FLOOD`, `MUD` → `FLOOD`; `EXCLUSION`, `CONTAMINATION` → `EXCLUSION`; `DESTROYED` → `INFRASTRUCTURE`); `type MapLayerData = Readonly<{ zones; skyAreas; airDefense; ew; satellitePasses; strikes; isNight: boolean }>`; `function readMapLayerData(projection: SideProjection): MapLayerData`.
- Produces (`tests/helpers/command-map-fixture.ts`): `function denseProjection(overrides?: Partial<SideProjection>): SideProjection` — плотная проекция стороны `blue` на эталонном сценарии части 01: 24 своих единицы (в том числе колонна с маршрутом, единица без связи, единица подвоза), 15 контактов разного возраста и достоверности, зоны всех видов, по два района неба, ПВО, РЭБ, пролёт спутника, три удара, активное решение, черновик и предложенное решение, цели с сроками; `const FIXTURE_NOW`.

- [ ] **Step 1: Write the failing tests** в `kshvi-command-map-core.test.ts`

```ts
it('прозрачность сведений: свежее — 1, к шести часам — 0,25, ниже не падает', () => {
  expect([ageOpacity(0), ageOpacity(15), ageOpacity(187.5), ageOpacity(360), ageOpacity(10_000), ageOpacity(-5)])
    .toEqual([1, 1, 0.625, 0.25, 0.25, 1]);
  expect(ageOpacity(Infinity)).toBe(MIN_OPACITY);
});
it('возраст в оперативных минутах и подпись с единицей', () => {
  expect(ageMinutes('2030-01-01T06:00:00Z', '2030-01-01T06:12:30Z')).toBe(12.5);
  expect(ageMinutes('2030-01-01T07:00:00Z', '2030-01-01T06:00:00Z')).toBe(0);
  expect(ageMinutes('не дата', FIXTURE_NOW)).toBe(Infinity);
  expect([0.4, 12, 60, 185, 1500, 3000].map(ageLabel))
    .toEqual(['только что', '12 мин назад', '1 ч назад', '3 ч 5 мин назад', '1 сут. 1 ч назад', '2 сут. 2 ч назад']);
  expect(ageLabel(Infinity)).toBe('давно');
});
it('достоверность делится на три класса', () => {
  expect([0.9, 0.75, 0.5, 0.4, 0.39, 0].map(confidenceClass))
    .toEqual(['CONFIRMED', 'CONFIRMED', 'PROBABLE', 'PROBABLE', 'UNCONFIRMED', 'UNCONFIRMED']);
});
it('слои: все включены, переключение не меняет остальные, подписи русские', () => {
  const all = defaultVisibility();
  expect(Object.values(all).every(Boolean)).toBe(true);
  const next = toggleLayer(all, 'SKY');
  expect(next.SKY).toBe(false);
  expect(visibleLayerIds(next).has('EW')).toBe(true);
  expect(OPERATION_LAYERS.map(layer => layer.id).sort()).toEqual(Object.keys(all).sort());
  expect(OPERATION_LAYERS.every(layer => /[а-яё]/i.test(layer.label))).toBe(true);
});
it('минимальный договор: без данных части 05 слои пусты и экран не падает', () => {
  const data = readMapLayerData(denseProjection({ terrain: { zones: [] }, sky: { areas: [] }, events: [] } as never));
  expect(data).toEqual({ zones: [], skyAreas: [], airDefense: [], ew: [], satellitePasses: [], strikes: [], isNight: false });
});
it('кольцо из двух вершин и нечисловая координата отбрасываются, остальное читается', () => {
  const data = readMapLayerData(denseProjection());
  expect(data.zones.length).toBeGreaterThan(0);
  const broken = readMapLayerData(denseProjection({ terrain: { zones: [
    { id: 'z1', kind: 'FLOOD', ring: [[30, 50], [31, 50]], since: null, label: null },
    { id: 'z2', kind: 'FLOOD', ring: [[30, 50], [31, 50], [31, Number.NaN]], since: null, label: null },
    { id: 'z3', kind: 'FLOOD', ring: [[30, 50], [31, 50], [31, 51]], since: null, label: null },
  ] } } as never));
  expect(broken.zones.map(zone => zone.id)).toEqual(['z3']);
});
it('удары берутся только из событий STRIKE с точкой', () => {
  const strikes = readMapLayerData(denseProjection()).strikes;
  expect(strikes).toHaveLength(3);
  expect(strikes.every(item => Number.isFinite(item.position[0]))).toBe(true);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-map-core.test.ts`
Expected: FAIL (модули не найдены).

- [ ] **Step 3: Implement** три модуля и помощник тестов. `ageLabel`: меньше 1 мин — «только что»; до 60 мин — «N мин назад» (округление вниз); до 24 ч — «H ч назад» или «H ч M мин назад»; дальше — «D сут. H ч назад» (нулевая часть опускается, кроме суток); `Infinity` — «давно». `readMapLayerData` читает поля по таблице «Входы» через узкую структурную проверку (`Array.isArray`, конечные числа) и не бросает на чужой форме.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run apps/editor/tests/kshvi-command-map-core.test.ts && npm run typecheck 2>&1 | tail -3`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/map apps/editor/tests/helpers/command-map-fixture.ts apps/editor/tests/kshvi-command-map-core.test.ts
git commit -m "КШВИ: слои карты, старение сведений и чтение данных слоёв"
```

---

### Task 4: Непрерывное движение и цикл кадров

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/map/unit-motion.ts`
- Create: `apps/editor/src/modern/kshvi/command/map/frame-loop.ts`
- Test: `apps/editor/tests/kshvi-command-map-motion.test.ts`

**Interfaces:**
- Consumes: `CommandUnit`, `LonLat` (договор).
- Produces (`unit-motion.ts`):

```ts
export const MOTION_SNAP_KM = 80; export const MIN_SEGMENT_MS = 200; export const MAX_SEGMENT_MS = 5000;
export type MotionTrack = Readonly<{ from: LonLat; to: LonLat; startMs: number; durationMs: number; frozen: boolean }>;
export type MotionBook = Readonly<Record<string, MotionTrack>>;
export function distanceKm(a: LonLat, b: LonLat): number;
export function positionAt(track: MotionTrack, nowMs: number): LonLat;       // линейно, t зажат в [0, 1]
export function retarget(book: MotionBook, units: readonly Pick<CommandUnit, 'id' | 'position' | 'comms'>[], nowMs: number): MotionBook;
export function sampleBook(book: MotionBook, nowMs: number): Readonly<Record<string, LonLat>>;
export type AreaTrack = Readonly<{ from: readonly LonLat[]; to: readonly LonLat[]; startMs: number; durationMs: number }>;
export type AreaBook = Readonly<Record<string, AreaTrack>>;
export function interpolateRing(from: readonly LonLat[], to: readonly LonLat[], t: number): readonly LonLat[];   // разное число вершин — сразу `to`
export function retargetAreas(book: AreaBook, areas: readonly Readonly<{ id: string; ring: readonly LonLat[] }>[], nowMs: number): AreaBook;
export function sampleAreas(book: AreaBook, nowMs: number): Readonly<Record<string, readonly LonLat[]>>;
```

Правила `retarget`: новая единица — `from = to = position`; положение не изменилось — дорожка без изменений; изменилось — новая дорожка из **показываемого сейчас** положения в новое, длительность — время с `startMs` предыдущей дорожки, зажатое в `[MIN_SEGMENT_MS, MAX_SEGMENT_MS]`; расстояние от показываемого до нового больше `MOTION_SNAP_KM` — мгновенная постановка; единица с `comms === 'LOST'` не получает новой цели (`frozen: true`, показывается там, где была), новая единица без связи ставится в `position`; единицы, которых нет во входе, удаляются. `retargetAreas` — те же правила без `frozen` и без порога по расстоянию.

- Produces (`frame-loop.ts`):

```ts
export const FRAME_INTERVAL_MS: Readonly<Record<30 | 15 | 10, number>>;       // 1000/30, 1000/15, 100
export function chooseFps(recentDrawMs: readonly number[]): 30 | 15 | 10;      // окно из 30 кадров; среднее > 20 мс → 10, > 10 мс → 15, иначе 30; меньше 30 замеров — 30
export type FrameLoopOptions = Readonly<{
  draw(nowMs: number): void;
  schedule?(callback: (nowMs: number) => void): number;                         // по умолчанию requestAnimationFrame
  cancel?(id: number): void;
  isHidden?(): boolean;                                                         // по умолчанию document.hidden
}>;
export type FrameLoop = Readonly<{ start(): void; stop(): void; fps(): 30 | 15 | 10 }>;
export function createFrameLoop(options: FrameLoopOptions): FrameLoop;
```

Цикл вызывает `draw` не чаще заданной частоты, замеряет длительность `draw` через `performance.now()`, пересчитывает `chooseFps` после каждого кадра; пока окно скрыто, `draw` не вызывается, но планирование продолжается; `stop` отменяет запланированный кадр и больше ничего не планирует.

- [ ] **Step 1: Write the failing tests**

```ts
it('единица идёт между тактами без скачка: новая цель стартует из показываемого места', () => {
  let book = retarget({}, [{ id: 'u', position: [30, 50], comms: 'CONNECTED' }], 0);
  book = retarget(book, [{ id: 'u', position: [30.1, 50], comms: 'CONNECTED' }], 1000);
  expect(sampleBook(book, 1000).u).toEqual([30, 50]);
  expect(sampleBook(book, 1500).u[0]).toBeCloseTo(30.05, 6);
  const mid = sampleBook(book, 1500).u;
  book = retarget(book, [{ id: 'u', position: [30.2, 50], comms: 'CONNECTED' }], 1500);
  expect(sampleBook(book, 1500).u).toEqual(mid);
});
it('одинаковое положение не перезапускает дорожку', () => {
  const book = retarget({}, [{ id: 'u', position: [30, 50], comms: 'CONNECTED' }], 0);
  expect(retarget(book, [{ id: 'u', position: [30, 50], comms: 'CONNECTED' }], 900)).toBe(book);
});
it('скачок дальше 80 км — постановка на место; длительность зажата в 200…5000 мс', () => {
  let book = retarget({}, [{ id: 'u', position: [30, 50], comms: 'CONNECTED' }], 0);
  book = retarget(book, [{ id: 'u', position: [33, 50], comms: 'CONNECTED' }], 600_000);   // после скрытого окна
  expect(sampleBook(book, 600_000).u).toEqual([33, 50]);
  book = retarget(book, [{ id: 'u', position: [33.01, 50], comms: 'CONNECTED' }], 600_100);
  expect(book.u.durationMs).toBe(MIN_SEGMENT_MS);
});
it('единица без связи не двигается и не раскрывает новую позицию', () => {
  let book = retarget({}, [{ id: 'u', position: [30, 50], comms: 'CONNECTED' }], 0);
  book = retarget(book, [{ id: 'u', position: [30.05, 50], comms: 'LOST' }], 1000);
  expect(sampleBook(book, 5000).u).toEqual([30, 50]);
  expect(book.u.frozen).toBe(true);
});
it('исчезнувшая единица удаляется из книги', () => {
  const book = retarget({}, [{ id: 'a', position: [1, 1], comms: 'CONNECTED' }], 0);
  expect(Object.keys(retarget(book, [], 10))).toEqual([]);
});
it('кольца: интерполяция по вершинам; разное число вершин — сразу новое', () => {
  const a = [[0, 0], [2, 0], [2, 2]] as const, b = [[1, 1], [3, 1], [3, 3]] as const;
  expect(interpolateRing(a, b, 0.5)).toEqual([[0.5, 0.5], [2.5, 0.5], [2.5, 2.5]]);
  expect(interpolateRing(a, [[0, 0], [1, 1]], 0.5)).toEqual([[0, 0], [1, 1]]);
});
it('цикл кадров: 30 к/с при 60 Гц развёртки, остановка, пауза в скрытом окне', () => {
  const sim = fakeRaf(); const drawn: number[] = [];
  const loop = createFrameLoop({ draw: now => drawn.push(now), ...sim.hooks });
  loop.start(); sim.run(1000, 1000 / 60);
  expect(drawn.length).toBeGreaterThanOrEqual(29); expect(drawn.length).toBeLessThanOrEqual(31);
  sim.hidden = true; const before = drawn.length; sim.run(500, 1000 / 60);
  expect(drawn.length).toBe(before);
  loop.stop(); sim.run(500, 1000 / 60); expect(sim.pending()).toBe(0);
});
it('при тяжёлом кадре частота снижается и возвращается', () => {
  expect(chooseFps(Array(30).fill(4))).toBe(30);
  expect(chooseFps(Array(30).fill(12))).toBe(15);
  expect(chooseFps(Array(30).fill(25))).toBe(10);
  expect(chooseFps(Array(10).fill(25))).toBe(30);
});
```

Помощник `fakeRaf()` — в этом же файле: ручные часы, `schedule/cancel`, `run(totalMs, stepMs)`, поле `hidden`, `pending()`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-map-motion.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** оба модуля по правилам выше. `distanceKm` — гаверсинус. Время `nowMs` приходит снаружи (не из `Date.now()` внутри), чтобы тесты были детерминированы.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run apps/editor/tests/kshvi-command-map-motion.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/map/unit-motion.ts apps/editor/src/modern/kshvi/command/map/frame-loop.ts apps/editor/tests/kshvi-command-map-motion.test.ts
git commit -m "КШВИ: плавное движение сил между тактами и цикл кадров 30 к/с"
```

---

### Task 5: Построители данных слоёв

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/map/area-colors.ts`
- Create: `apps/editor/src/modern/kshvi/command/map/sheet-index.ts`
- Create: `apps/editor/src/modern/kshvi/command/map/features-forces.ts`
- Create: `apps/editor/src/modern/kshvi/command/map/features-environment.ts`
- Create: `apps/editor/src/modern/kshvi/command/map/features-orders.ts`
- Test: `apps/editor/tests/kshvi-command-map-features.test.ts`

**Interfaces:**
- Consumes: всё из задач 3–4; `InitialSituationMap`, `MapMarker`, `MapSymbolUse` (`packages/kshvi/src/scenario/initial-map.ts`); `AssembledDecision`, `DecisionGeometry` (часть 04); `STAFF_AREAS` (часть 01).
- Produces (`area-colors.ts`): `AREA_COLORS: Readonly<Record<StaffAreaId, string>>` (восемь различимых оттенков без синего и красного: фиолетовый `#b388ff`, бирюзовый `#2ee6c5`, оранжевый `#ffa040`, салатовый `#c6e84a`, розовый `#ff7eb6`, голубой `#5de0ff`, песочный `#d8b98a`, жёлтый `#ffe14d` — в порядке `STAFF_AREAS`); `COMMANDER_COLOR = '#f5f5f5'`; `SEMANTIC_COLORS = { own: '#4f9dff', enemy: '#ff5347', unconfirmed: '#9aa3ad', overdue: '#ff3b6b', soon: '#ffb020' }`; `function areaColor(area: StaffAreaId | null): string`. Часть 11 берёт цвета панелей отсюда.
- Produces (`sheet-index.ts`): `type SheetIndex = Readonly<{ symbolFor(unitId: string): MapSymbolUse | null; isBlue(sideId: string): boolean; markerGeometry(markerId: string): MapGeometry | null }>`; `function buildSheetIndex(sheet: InitialSituationMap | null): SheetIndex`; `function stripLiveForceMarkers(sheet: InitialSituationMap): InitialSituationMap` — убирает маркеры `kind === 'FORCE'` с `links.forceId` (их живое положение рисуют слои сил), остальные (рубежи, границы, маршруты, районы, пункты, препятствия, переправы, задачи, силы без `forceId`) остаются.
- Produces (`features-forces.ts`; `type FC = GeoJSON.FeatureCollection`):
  - `buildUnitFeatures(input: Readonly<{ units: readonly CommandUnit[]; positions: Readonly<Record<string, LonLat>>; sheet: SheetIndex; selectedUnitId: string | null }>): FC` — точка на единицу в `positions[id]` (не в `unit.position`; нет в `positions` — в `unit.position`); свойства: `id`, `layer` (`'SUPPLY'` для службы `LOGISTICS`, иначе `'OWN_FORCES'`), `image` (идентификатор образа знака из листа; нет знака — свойства нет), `caption` (название и «N % состава» от `personnel.strength / authorized`, при `authorized === 0` — без процента), `comms`, `echelon`;
  - `buildContactFeatures(input: Readonly<{ contacts: readonly Omit<Contact, 'isFalse'>[]; nowIso: string; sheet: SheetIndex }>): FC` — по одному контакту на `unitId` (самый свежий, при равенстве — с большей достоверностью); свойства: `id`, `image`, `opacity` (`ageOpacity`), `confidence` (`ConfidenceClass`), `caption` вида «Название\n12 мин назад · 80 % · разведка» (нет названия в листе — «Противник»), `isNew` (`ageMinutes ≤ NEW_HIGHLIGHT_MINUTES`);
  - `buildRouteFeatures(units): FC` — линия `unit.route` для единиц с маршрутом, свойство `layer` как у единицы;
  - `type ObjectiveStatus = 'OK' | 'SOON' | 'OVERDUE'`; `objectiveStatus(deadlineAt: string, nowIso: string): ObjectiveStatus` (просрочено; не позже 60 минут до срока; иначе OK); `buildObjectiveFeatures(input: Readonly<{ objectives: SideProjection['objectives']; nowIso: string; sheet: SheetIndex }>): FC` — подпись «Название · срок HH:MM» в середине линии рубежа `lineMarkerId` (нет маркера — цель не рисуется), свойства `status`, `layer: 'OBJECTIVES'`.
- Produces (`features-environment.ts`): `buildZoneFeatures(data: MapLayerData): FC` (зоны и ПВО: полигон с замкнутым кольцом; свойства `layer` по `ZONE_KIND_LAYER` или `'AIR_DEFENSE'`, `kind`, `label`; спутниковые полосы: линия трека, `layer: 'SATELLITE'`); `buildMovingAreaFeatures(input: Readonly<{ skyAreas: readonly SkyArea[]; ew: readonly EwArea[]; rings: Readonly<Record<string, readonly LonLat[]>> }>): FC` (небо и РЭБ с интерполированными кольцами; свойства `layer: 'SKY' | 'EW'`, `density`/`jams`, `detectsMovement`); `buildStrikeFeatures(data: MapLayerData, nowIso: string): FC` (точка; `layer: 'STRIKES'`, `effect`, `isNew`).
- Produces (`features-orders.ts`): `type OrderRole = 'ACTIVE' | 'PLANNED'`; `function classifyOrders(decisions: readonly AssembledDecision[]): readonly Readonly<{ decision: AssembledDecision; role: OrderRole; superseded: boolean }>[]` — `SENT`, `DELIVERED`, `EXECUTING` → `ACTIVE`; `DRAFT`, `PROPOSED`, `ACCEPTED` → `PLANNED`; остальные не попадают в результат; `ACTIVE` с общей единицей у любого `PLANNED` получает `superseded: true`; `function geometryToFeature(geometry: DecisionGeometry, properties: Readonly<Record<string, unknown>>): GeoJSON.Feature` (`POINT` → Point; `AREA` → Polygon с замкнутым кольцом; `ROUTE`, `LINE` → LineString); `function buildOrderFeatures(input: Readonly<{ decisions: readonly AssembledDecision[]; openDraftId: string | null }>): FC` — решения без геометрии пропускаются; свойства `role`, `superseded`, `color` (`areaColor(assembledBy.area)`), `status`, `emphasis` (1 для `openDraftId`), `caption` («Действует» / «Новый приказ, не отправлен» / «Новый приказ, на согласовании»).

- [ ] **Step 1: Write the failing tests** в `kshvi-command-map-features.test.ts`

```ts
import { readFileSync } from 'node:fs';
const projection = denseProjection();

it('лист без живых сил: рубежи и пункты остаются, силы с forceId убираются', () => {
  const sheet = stripLiveForceMarkers(sheetFixture());
  expect(sheet.markers.map(m => m.id).sort()).toEqual(['boundary-1', 'force-without-link', 'post-1', 'task-1']);
});
it('силы рисуются в показываемых положениях, подвоз — на своём слое', () => {
  const fc = buildUnitFeatures({ units: projection.ownUnits, positions: { [projection.ownUnits[0]!.id]: [31, 50] },
    sheet: buildSheetIndex(sheetFixture()), selectedUnitId: null });
  const first = fc.features.find(f => f.properties!.id === projection.ownUnits[0]!.id)!;
  expect((first.geometry as GeoJSON.Point).coordinates).toEqual([31, 50]);
  expect(fc.features.find(f => f.properties!.layer === 'SUPPLY')).toBeDefined();
});
it('контакт: один на единицу, подписан возрастом и достоверностью, тускнеет', () => {
  const fc = buildContactFeatures({ contacts: projection.contacts, nowIso: FIXTURE_NOW, sheet: buildSheetIndex(null) });
  const ids = fc.features.map(f => f.properties!.id);
  expect(new Set(projection.contacts.map(c => c.unitId)).size).toBe(fc.features.length);
  const old = fc.features.find(f => f.properties!.confidence === 'UNCONFIRMED')!;
  expect(old.properties!.caption).toMatch(/\d+ (мин|ч|сут\.).*назад · \d+ %/);
  expect(old.properties!.opacity).toBeLessThan(1);
  expect(ids).toHaveLength(new Set(ids).size);
});
it('ложное не раскрывается: признак истины не влияет на рисунок и не читается в слое', () => {
  const real = buildContactFeatures({ contacts: projection.contacts, nowIso: FIXTURE_NOW, sheet: buildSheetIndex(null) });
  const marked = buildContactFeatures({ contacts: projection.contacts.map(c => ({ ...c, isFalse: true })) as never, nowIso: FIXTURE_NOW, sheet: buildSheetIndex(null) });
  expect(marked).toEqual(real);
  for (const file of ['features-forces', 'features-environment', 'features-orders', 'sheet-index', 'map-data'])
    expect(readFileSync(`apps/editor/src/modern/kshvi/command/map/${file}.ts`, 'utf8')).not.toMatch(/isFalse/);
});
it('цели: просрочено, скоро, в порядке', () => {
  expect(['2030-01-01T05:00:00Z', '2030-01-01T06:30:00Z', '2030-01-01T09:00:00Z'].map(d => objectiveStatus(d, '2030-01-01T06:00:00Z')))
    .toEqual(['OVERDUE', 'SOON', 'OK']);
});
it('приказы: старый действует, новый — предварительно; старый, который заменяют, помечен', () => {
  const rows = classifyOrders([
    decision('d1', 'EXECUTING', ['u1']), decision('d2', 'DRAFT', ['u1']), decision('d3', 'ACCEPTED', ['u9']),
    decision('d4', 'DONE', ['u1']), decision('d5', 'REJECTED', ['u1']), decision('d6', 'SENT', ['u7']),
  ]);
  expect(rows.map(r => [r.decision.id, r.role, r.superseded])).toEqual([
    ['d1', 'ACTIVE', true], ['d2', 'PLANNED', false], ['d3', 'PLANNED', false], ['d6', 'ACTIVE', false]]);
});
it('геометрия решения превращается в объект карты; район замыкается', () => {
  const area = geometryToFeature({ kind: 'AREA', coordinates: [[30, 50], [31, 50], [31, 51]] }, {});
  const ring = (area.geometry as GeoJSON.Polygon).coordinates[0]!;
  expect([ring.length, ring[0]]).toEqual([4, ring[3]]);
  expect(geometryToFeature({ kind: 'POINT', coordinates: [[30, 50]] }, {}).geometry.type).toBe('Point');
  expect(geometryToFeature({ kind: 'ROUTE', coordinates: [[30, 50], [31, 51]] }, {}).geometry.type).toBe('LineString');
});
it('открытый черновик выделен цветом своей области', () => {
  const fc = buildOrderFeatures({ decisions: [decision('d2', 'DRAFT', ['u1'], 'FIRES')], openDraftId: 'd2' });
  expect(fc.features[0]!.properties).toMatchObject({ role: 'PLANNED', emphasis: 1, color: AREA_COLORS.FIRES });
});
it('зоны: затопление, мины и ПВО лежат на своих слоях; удар свежий — с кольцом', () => {
  const zones = buildZoneFeatures(readMapLayerData(projection));
  expect(new Set(zones.features.map(f => f.properties!.layer))).toEqual(
    new Set(['MINES', 'FLOOD', 'EXCLUSION', 'INFRASTRUCTURE', 'AIR_DEFENSE', 'SATELLITE']));
  const strikes = buildStrikeFeatures(readMapLayerData(projection), FIXTURE_NOW);
  expect(strikes.features.some(f => f.properties!.isNew === true)).toBe(true);
});
it('цвета областей различимы между собой и со своими и противником', () => {
  const all = [...Object.values(AREA_COLORS), COMMANDER_COLOR];
  expect(new Set(all).size).toBe(9);
  for (const color of Object.values(AREA_COLORS))
    for (const sem of [SEMANTIC_COLORS.own, SEMANTIC_COLORS.enemy]) expect(rgbDistance(color, sem)).toBeGreaterThan(60);
});
it('бюджет кадра: 300 сил и 40 районов собираются быстро', () => {
  const units = manyUnits(300), rings = manyRings(40);
  const times = Array.from({ length: 50 }, () => { const t = performance.now();
    buildUnitFeatures({ units, positions: {}, sheet: buildSheetIndex(null), selectedUnitId: null });
    buildMovingAreaFeatures(rings); return performance.now() - t; }).sort((a, b) => a - b);
  expect(times[25]).toBeLessThan(20);
});
```

Помощники `sheetFixture`, `decision`, `manyUnits`, `manyRings`, `rgbDistance` — в начале файла (минимальные литералы).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-map-features.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** пять модулей. Построители чистые, не читают часы и не обращаются к MapLibre; единственный вход времени — аргумент `nowIso`. В `features-forces.ts` и остальных нет ссылок на поле `isFalse` (даже в комментариях).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run apps/editor/tests/kshvi-command-map-features.test.ts && npm run typecheck 2>&1 | tail -3`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/map apps/editor/tests/kshvi-command-map-features.test.ts
git commit -m "КШВИ: построители слоёв живой карты: силы, контакты, зоны, приказы"
```

---

### Task 6: Указание геометрии на карте

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/map/pick-session.ts`
- Modify: `apps/editor/src/modern/kshvi/command/command-bus.ts` (член `{ type: 'pickCancelled'; requestId: string }` в `CommandBusMsg`)
- Test: `apps/editor/tests/kshvi-command-map-pick.test.ts`

**Interfaces:**
- Consumes: `DecisionGeometry`, `LonLat`, `Bounds` (договор, `initial-map.ts`); `StaffAreaId`, `STAFF_AREA_LABELS` (часть 01); `CommandBusMsg` (часть 08).
- Produces:

```ts
export const PICK_MIN_POINTS: Readonly<Record<DecisionGeometry['kind'], number>>;   // POINT 1, LINE 2, ROUTE 2, AREA 3
export type PickState = Readonly<{ requestId: string; kind: DecisionGeometry['kind']; points: readonly LonLat[] }>;
export function startPick(requestId: string, kind: DecisionGeometry['kind']): PickState;
export function addPickPoint(state: PickState, point: LonLat, bounds: Bounds): Readonly<{ state: PickState; geometry: DecisionGeometry | null }>;
export function removeLastPoint(state: PickState): PickState;
export function finishPick(state: PickState): DecisionGeometry | null;               // null, пока точек меньше PICK_MIN_POINTS
export function pickPreviewFeatures(state: PickState | null, cursor: LonLat | null): GeoJSON.FeatureCollection;
export function pickHint(state: PickState, area: StaffAreaId | null): string;
```

Правила: `POINT` завершается первым же допустимым кликом (`geometry` не `null`); остальные виды копят точки, `geometry` у `addPickPoint` — `null`; точка вне `bounds` игнорируется (то же состояние); точка, совпадающая с последней в пределах `1e-6°`, игнорируется (защита от двойного клика); `AREA` отдаётся кольцом без повторения первой точки; `pickPreviewFeatures` — вершины, ломаная (для района — замкнутый контур с заливкой) и «резинка» от последней точки к курсору (объект со свойством `kind: 'rubber-band'`; вершины — `kind: 'vertex'`; свойство `color` не задаётся — цвет области накладывает слой по `focusArea`, поэтому слою указания нужен `owner: null` и цвет из свойства `color`, которое экран дописывает в каждый объект перед `setData`); `pickHint` называет область и вид указания по-русски и перечисляет клавиши: «Огонь: отметьте район — 2 из 3 точек минимум. Enter — завершить, Backspace — убрать точку, Esc — отмена» (для `POINT`: «Отметьте точку. Esc — отмена»).

- [ ] **Step 1: Write the failing tests**

```ts
const bounds = [30, 50, 32, 52] as const;
it('точка завершается первым кликом', () => {
  const r = addPickPoint(startPick('r1', 'POINT'), [31, 51], bounds);
  expect(r.geometry).toEqual({ kind: 'POINT', coordinates: [[31, 51]] });
});
it('район копит точки и отдаётся кольцом без повтора первой', () => {
  let s = startPick('r1', 'AREA');
  for (const p of [[30.5, 50.5], [31.5, 50.5], [31, 51.5]] as const) s = addPickPoint(s, p, bounds).state;
  expect(addPickPoint(s, [31, 51], bounds).geometry).toBeNull();
  expect(finishPick(s)).toEqual({ kind: 'AREA', coordinates: [[30.5, 50.5], [31.5, 50.5], [31, 51.5]] });
});
it('рубеж и маршрут не завершаются раньше двух точек', () => {
  for (const kind of ['LINE', 'ROUTE'] as const) {
    let s = addPickPoint(startPick('r', kind), [31, 51], bounds).state;
    expect(finishPick(s)).toBeNull();
    s = addPickPoint(s, [31.2, 51.1], bounds).state;
    expect(finishPick(s)).toEqual({ kind, coordinates: [[31, 51], [31.2, 51.1]] });
  }
});
it('клик вне рамки листа и повтор той же точки игнорируются', () => {
  let s = startPick('r', 'ROUTE');
  expect(addPickPoint(s, [40, 51], bounds).state).toBe(s);
  s = addPickPoint(s, [31, 51], bounds).state;
  expect(addPickPoint(s, [31, 51], bounds).state).toBe(s);
});
it('Backspace убирает последнюю точку и не уходит ниже нуля', () => {
  let s = addPickPoint(startPick('r', 'ROUTE'), [31, 51], bounds).state;
  expect(removeLastPoint(removeLastPoint(s)).points).toEqual([]);
});
it('подсказка называет область и клавиши; предпросмотр замкнут для района и тянется к курсору', () => {
  expect(pickHint(startPick('r', 'AREA'), 'FIRES')).toBe(
    `${STAFF_AREA_LABELS.FIRES}: отметьте район — 0 из 3 точек минимум. Enter — завершить, Backspace — убрать точку, Esc — отмена`);
  const s = addPickPoint(addPickPoint(startPick('r', 'AREA'), [30.5, 50.5], bounds).state, [31, 50.5], bounds).state;
  const fc = pickPreviewFeatures(s, [31, 51]);
  expect(fc.features.some(f => f.geometry.type === 'Point')).toBe(true);
  expect(fc.features.some(f => f.properties!.kind === 'rubber-band')).toBe(true);
  expect(pickPreviewFeatures(null, null).features).toEqual([]);
});
it('шина умеет сообщить об отказе от указания', () => {
  const msg = { type: 'pickCancelled', requestId: 'r1' } satisfies CommandBusMsg;
  expect(msg.requestId).toBe('r1');
});
```

Строка подсказки в тесте точная; для остальных видов («рубеж», «маршрут») формулировка по тому же образцу: «отметьте рубеж», «отметьте маршрут».

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-map-pick.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** модуль; в `command-bus.ts` добавить член объединения (приём `pickCancelled` в конструкторе — забота части 11; это записано в «Выход» ниже).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run apps/editor/tests/kshvi-command-map-pick.test.ts && npm run typecheck 2>&1 | tail -3`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/map/pick-session.ts apps/editor/src/modern/kshvi/command/command-bus.ts apps/editor/tests/kshvi-command-map-pick.test.ts
git commit -m "КШВИ: автомат указания точки, района, рубежа и маршрута на карте"
```

---

### Task 7: Движок карты: хук готовности, живые слои, снимок и погода

**Files:**
- Modify: `apps/editor/src/modern/kshvi/preparation/InitialMapCanvas.tsx` (`EnvironmentMapPreview`: свойство `onReady`; `InitialMapCanvas`: проброс `weatherRasters`, `onReady`, `label`; экспорт `ensureSymbolImages`, `isBlueSide`, `liveSymbolImageId`)
- Create: `apps/editor/src/modern/kshvi/command/map/live-layers.ts`
- Create: `apps/editor/src/modern/kshvi/command/map/weather-frame.ts`
- Create: `apps/editor/src/modern/kshvi/command/map/useEnvironmentSnapshot.ts`
- Create: `apps/editor/tests/helpers/fake-maplibre.ts`
- Test: `apps/editor/tests/kshvi-command-map-engine.test.tsx`

**Interfaces:**
- Consumes: `EnvironmentSnapshot`, `EnvironmentWeather`, `weatherAtOperational`, `Bounds` (`packages/kshvi/src/environment/provider.ts`); `weatherRasters`, `WeatherRaster`, `MapWeatherField` (`apps/editor/src/modern/weather-layer.ts`); `weatherGrid` (`@def-ops/core`); `KshviClient.getEnvironmentSnapshot`, `getEnvironmentSnapshotWeather`, `getCommandSheet`; `OperationLayerId`, `AREA_COLORS`, `SEMANTIC_COLORS` (задачи 3, 5).
- Produces (`InitialMapCanvas.tsx`):

```ts
export type MapReadyTools = Readonly<{ fitSheet(): void; lib: typeof import('maplibre-gl'); font: string[] | null }>;
// EnvironmentMapPreview / InitialMapCanvas: onReady?(canvas: MapLibreMap, tools: MapReadyTools): void | (() => void)
export async function ensureSymbolImages(canvas: MapLibreMap, map: InitialSituationMap): Promise<void>;
export function isBlueSide(map: InitialSituationMap, sideId: string): boolean;
export function liveSymbolImageId(symbol: MapSymbolUse, blue: boolean): string;   // `${markerImageId(symbol)}:${blue ? 'blue' : 'orig'}` — тот же ключ, что у `ensureSymbolImages`
```

`onReady` вызывается один раз после события `load` и первого `updateWeather()`, читается из `latest` (смена ссылки на функцию карту не пересоздаёт); возвращённая функция вызывается при уничтожении карты (в очистке эффекта `[style, bounds]`, до `remove()`). Поведение подготовки (`ConductSessionMap`, `EnvironmentMapPreparation`, редактор исходной карты) не меняется.

- Produces (`live-layers.ts`):

```ts
export type LiveSourceId = 'units' | 'movingAreas' | 'contacts' | 'routes' | 'zones' | 'strikes' | 'orders' | 'objectives' | 'pick';
export type LiveLayerSpec = Readonly<{ owner: OperationLayerId | null; spec: LayerSpecification }>;   // owner null — слой не отключается панелью (указание)
export const LIVE_TEXT_PX = 16; export const LIVE_MIN_LINE_PX = 3;
export function liveLayerSpecs(font: string[] | null): readonly LiveLayerSpec[];     // идентификаторы `kshvi-live-*`, источники `kshvi-live-<id>`
export type LiveLayerHandle = Readonly<{
  setData(id: LiveSourceId, data: GeoJSON.FeatureCollection): void;                  // повторная та же ссылка не вызывает setData
  setVisibility(visible: ReadonlySet<OperationLayerId>): void;                       // layout.visibility 'none' | 'visible', перекладывает только изменившееся
  setSelected(unitId: string | null): void;                                          // setFilter кольца выбора
  setPulse(radiusPx: number): void;                                                  // setPaintProperty радиуса кольца нового
  raise(): void;                                                                     // переложить слои `kshvi-live-*` выше слоёв `kshvi-initial-*`; без работы, если уже сверху
  dispose(): void;
}>;
export function installLiveLayers(canvas: MapLibreMap, font: string[] | null): LiveLayerHandle;
export function pulseRadius(nowMs: number): number;                                  // 18 + 8·(0,5 + 0,5·sin(2π·t/1600)) пк
```

Имена слоёв, на которые ссылаются тесты: `kshvi-live-sky-fill`, `kshvi-live-ew-fill`, `kshvi-live-selected`, `kshvi-live-new-ring`; остальные — по `kshvi-live-<вид>[-<часть>]`.

Слои: единицы — иконка по `image` (размер от масштаба: 0,45 при zoom 5, 0,8 при 9, 1,1 при 12), для единиц без образа — круг радиуса 9 с подписью эшелона; подпись единицы 16 пк с ореолом; кольцо связи для `comms !== 'CONNECTED'` (пунктир, владелец `COMMS`), для `LOST` — серое; кольцо выбора (белое, 4 пк, фильтр по `id`); контакты — иконка (или красный ромб) с `icon-opacity`/`text-opacity` из `opacity`, кольцо пунктиром для `UNCONFIRMED` (`SEMANTIC_COLORS.unconfirmed`), красное кольцо «нового» `isNew`; подпись контакта 16 пк с переносами; зоны — заливка с прозрачностью 0,25 и контур 3 пк по видам (мины — штриховка точками и красный контур, затопление — голубая, зона запрета — оранжевая с жирной границей, ПВО: покрытие зелёная, дыра — красная пунктирная); небо — три градации заливки по `density`, граница жирнее для `detectsMovement`; РЭБ — фиолетовая сетка; спутник — линия 3 пк и полоса; удары — круг и подпись, кольцо «нового»; приказы — линия 5 пк (`ACTIVE` сплошная цвета области, `PLANNED` пунктир `[2, 1.5]` цвета области с белой подложкой 8 пк, `superseded` — прозрачность 0,35, `emphasis` — ширина ×1,5), подпись; цели — подпись на линии, цвет по `status` (`SEMANTIC_COLORS.overdue`/`soon`/белый); указание — вершины, линия и резинка в цвете области (`color` свойства).

- Produces (`weather-frame.ts`):

```ts
export const WEATHER_FIELDS: readonly Readonly<{ id: MapWeatherField; label: string }>[];   // precipitation 'Осадки', visibility 'Видимость', windSpeed 'Ветер', cloud 'Облачность'
export const WEATHER_REFRESH_MINUTES = 30; export const WEATHER_GRID = 9;
export function weatherFrameKey(nowIso: string): number;                           // номер получасового окна оперативного времени
export function buildWeatherRasters(weather: EnvironmentWeather, bounds: Bounds, nowIso: string, field: MapWeatherField): WeatherRaster[];
```

`buildWeatherRasters`: узлы сетки `WEATHER_GRID × WEATHER_GRID` по `weatherGrid`, для каждого — `weatherAtOperational(weather, { lon, lat, operationalAt: nowIso }).state` (вне интервала или покрытия — `null`), затем `weatherRasters({ bounds, cols, rows }, cells, field)`; ошибка расчёта → пустой массив.

- Produces (`useEnvironmentSnapshot.ts`):

```ts
export type SnapshotState = Readonly<
  | { status: 'missing'; message: string }                      // проекция без environment
  | { status: 'loading' }
  | { status: 'error'; message: string }                        // в том числе несовпадение manifestSha256
  | { status: 'ready'; snapshot: EnvironmentSnapshot; weather: EnvironmentWeather }>;
export function useEnvironmentSnapshot(client: KshviClient, environment: SideProjection['environment'] | undefined): SnapshotState;
export function useCommandSheet(client: KshviClient, sessionId: string, sideId: string, key: string | null): InitialSituationMap | null | 'error';
export function useStableByKey<T>(value: T, key: string | null): T;     // пока ключ тот же, возвращает прежнюю ссылку
```

`useEnvironmentSnapshot` грузит снимок по `snapshotId` один раз (повторные проекции с теми же `snapshotId` и `manifestSha256` ничего не запрашивают), погоду — `getEnvironmentSnapshotWeather`, если у снимка `contentRef` без `scenario` и `dataset`, иначе берёт `snapshot.weather`; хеш манифеста снимка обязан совпасть с `environment.manifestSha256`, иначе `error` с текстом «Снимок среды не совпадает с зафиксированным в сценарии». Тексты: `missing` — «Карта сеанса недоступна: в операции нет зафиксированной среды», `error` по умолчанию — `cause.message`. `useCommandSheet` грузит лист один раз на пару сторона/ключ.

- Produces (`tests/helpers/fake-maplibre.ts`): `class FakeMap` (создание фиксируется в `FakeMap.instances`; все методы MapLibre, которыми пользуются движок и слои, — `on/off/once` с обработчиками по слою, `fire(type, event)`, `addSource/getSource` с `setData`/`updateImage` как `vi.fn`, `addLayer/getLayer/removeLayer/moveLayer`, `getStyle().layers`, `setFilter/setPaintProperty/setLayoutProperty`, `addImage/hasImage`, `fitBounds/getZoom/setZoom`, `project/unproject`, `queryRenderedFeatures`, `getCanvas().style`, `dragRotate`, `touchZoomRotate`, `doubleClickZoom`, `addControl`, `remove`, `setStyle`), `fakeMapLibreModule()` для `vi.mock('maplibre-gl', …)` с `Map`, `NavigationControl`, `ScaleControl`.

- [ ] **Step 1: Write the failing tests** в `kshvi-command-map-engine.test.tsx` (`@vitest-environment happy-dom`, `vi.mock('maplibre-gl', () => fakeMapLibreModule())`)

```ts
it('onReady вызывается один раз; смена ссылки на функцию не пересоздаёт карту; очистка вызывается при размонтировании', async () => {
  const cleanup = vi.fn(); const first = vi.fn(() => cleanup);
  const view = render(<EnvironmentMapPreview style={style} bounds={bounds} onReady={first} />);
  await waitFor(() => expect(first).toHaveBeenCalledTimes(1));
  view.rerender(<EnvironmentMapPreview style={style} bounds={bounds} onReady={vi.fn()} />);
  expect(FakeMap.instances).toHaveLength(1);
  expect(first.mock.calls[0]![1]).toEqual(expect.objectContaining({ fitSheet: expect.any(Function) }));
  view.unmount();
  expect(cleanup).toHaveBeenCalledTimes(1);
});
it('слои: все идентификаторы kshvi-live-*, стиль проходит проверку спецификации MapLibre', () => {
  const specs = liveLayerSpecs(['Noto Sans Regular']);
  expect(specs.every(({ spec }) => spec.id.startsWith('kshvi-live-'))).toBe(true);
  const sources = Object.fromEntries([...new Set(specs.map(({ spec }) => (spec as { source: string }).source))]
    .map(id => [id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }]));
  expect(validateStyleMin({ version: 8, glyphs: '/g/{fontstack}/{range}.pbf', sources, layers: specs.map(s => s.spec) } as never)).toEqual([]);
});
it('читаемость на телевизоре: подписи не мельче 16 пк, линии не тоньше 3 пк', () => {
  for (const { spec } of liveLayerSpecs(['Noto Sans Regular'])) {
    const text = (spec.layout as Record<string, unknown> | undefined)?.['text-size'];
    if (typeof text === 'number') expect(text).toBeGreaterThanOrEqual(LIVE_TEXT_PX);
    if (spec.type === 'line') { const w = (spec.paint as Record<string, unknown>)['line-width']; if (typeof w === 'number') expect(w).toBeGreaterThanOrEqual(LIVE_MIN_LINE_PX); }
  }
});
it('handle: та же ссылка данных не вызывает setData; видимость перекладывает только изменённое', () => {
  const canvas = new FakeMap(); const handle = installLiveLayers(canvas as never, null);
  const fc = { type: 'FeatureCollection', features: [] } as const;
  handle.setData('units', fc); handle.setData('units', fc);
  expect(canvas.sourceOf('kshvi-live-units').setData).toHaveBeenCalledTimes(1);
  handle.setVisibility(new Set(['OWN_FORCES']));
  const calls = canvas.setLayoutProperty.mock.calls.length; handle.setVisibility(new Set(['OWN_FORCES']));
  expect(canvas.setLayoutProperty.mock.calls.length).toBe(calls);
});
it('raise поднимает живые слои над слоями, добавленными движком позже', () => {
  const canvas = new FakeMap(); const handle = installLiveLayers(canvas as never, null);
  canvas.addLayer({ id: 'kshvi-initial-lines', type: 'line', source: 'x' });
  handle.raise();
  expect(canvas.layerIds().at(-1)!.startsWith('kshvi-live-')).toBe(true);
  const moves = canvas.moveLayer.mock.calls.length; handle.raise();
  expect(canvas.moveLayer.mock.calls.length).toBe(moves);
});
it('пульс кольца в пределах 18…26 пк, период 1600 мс', () => {
  expect([pulseRadius(0), pulseRadius(400), pulseRadius(1200)].map(Math.round)).toEqual([22, 26, 18]);
  expect(pulseRadius(1600)).toBeCloseTo(pulseRadius(0), 6);
});
it('погода: дождь по сценарию даёт растр, вне интервала — пусто, поле выбирается', () => {
  expect(buildWeatherRasters(rainyScenarioWeather, bounds, '2030-01-01T10:00:00Z', 'precipitation').length).toBeGreaterThan(0);
  expect(buildWeatherRasters(rainyScenarioWeather, bounds, '2031-01-01T10:00:00Z', 'precipitation')).toEqual([]);
  expect(weatherFrameKey('2030-01-01T10:29:59Z')).toBe(weatherFrameKey('2030-01-01T10:00:00Z'));
  expect(weatherFrameKey('2030-01-01T10:30:00Z')).toBe(weatherFrameKey('2030-01-01T10:00:00Z') + 1);
});
it('снимок: грузится один раз на серию проекций; чужой хеш манифеста — ошибка; нет среды — сообщение', async () => {
  const client = fakeClient({ snapshot });
  const { result, rerender } = renderHook(({ env }) => useEnvironmentSnapshot(client, env), { initialProps: { env: environment } });
  await waitFor(() => expect(result.current.status).toBe('ready'));
  rerender({ env: { ...environment } });
  expect(client.getEnvironmentSnapshot).toHaveBeenCalledTimes(1);
  expect(renderHook(() => useEnvironmentSnapshot(client, undefined)).result.current)
    .toEqual({ status: 'missing', message: 'Карта сеанса недоступна: в операции нет зафиксированной среды' });
  const wrong = renderHook(() => useEnvironmentSnapshot(client, { ...environment, manifestSha256: 'f'.repeat(64) }));
  await waitFor(() => expect(wrong.result.current).toEqual({ status: 'error', message: 'Снимок среды не совпадает с зафиксированным в сценарии' }));
});
it('устойчивая ссылка: пока ключ прежний, объект не меняется', () => {
  const { result, rerender } = renderHook(({ v, k }) => useStableByKey(v, k), { initialProps: { v: { a: 1 }, k: 'k' } });
  const first = result.current; rerender({ v: { a: 1 }, k: 'k' });
  expect(result.current).toBe(first);
  rerender({ v: { a: 2 }, k: 'k2' }); expect(result.current).not.toBe(first);
});
```

Фикстуры `style`, `bounds`, `environment`, `snapshot`, `rainyScenarioWeather` — в начале файла; сценарную погоду взять из существующих тестов (`rg -n "WeatherScenario" packages/kshvi/tests apps/editor/tests | head`) и привести к интервалу 2030-01-01.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-map-engine.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** по описанию выше. Правка `InitialMapCanvas.tsx` — только перечисленное: свойство `onReady` в `latest`, вызов после первого `updateWeather()`, хранение возвращённой очистки и вызов в очистке эффекта, три экспорта, проброс свойств в `InitialMapCanvas`. Образ знака силы в живом слое — `liveSymbolImageId`; образы загружает экран вызовом `ensureSymbolImages` (задача 8).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-map-engine.test.tsx apps/editor/tests/kshvi-initial-map-canvas.test.ts apps/editor/tests/kshvi-preparation-environment.test.tsx && npm run typecheck 2>&1 | tail -3`
Expected: PASS (прежние тесты движка не сломаны).

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/preparation/InitialMapCanvas.tsx apps/editor/src/modern/kshvi/command/map apps/editor/tests/helpers/fake-maplibre.ts apps/editor/tests/kshvi-command-map-engine.test.tsx
git commit -m "КШВИ: хук готовности карты, живые слои, снимок среды и погода для экрана 2"
```

---

### Task 8: Экран 2: сборка, шина, указание, панель слоёв

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/screens/OperationMapScreen.tsx`
- Create: `apps/editor/src/modern/kshvi/command/screens/operation-map.css`
- Create: `apps/editor/src/modern/kshvi/command/map/LayerPanel.tsx`
- Create: `apps/editor/src/modern/kshvi/command/map/MapLegend.tsx`
- Create: `apps/editor/src/modern/kshvi/command/map/PickOverlay.tsx`
- Modify: место монтирования экрана 2 в окне (часть 08, «Входы»)
- Test: `apps/editor/tests/kshvi-command-screen-map.test.tsx`

**Interfaces:**
- Consumes: всё из задач 3–7; `CommandBus`, `CommandBusMsg` (часть 08, задача 6); `KshviClient`.
- Produces:

```ts
export function OperationMapScreen(props: Readonly<{ projection: SideProjection | null; client: KshviClient; bus: CommandBus }>): JSX.Element;
// LayerPanel: role="group" aria-label="Слои карты"; переключатели role="checkbox"; радиогруппа поля погоды; кнопка «Весь лист»
export function LayerPanel(props: Readonly<{ visibility: LayerVisibility; onToggle(id: OperationLayerId): void;
  weatherField: MapWeatherField; onWeatherField(field: MapWeatherField): void; onFitSheet(): void }>): JSX.Element;
export function MapLegend(): JSX.Element;
export function PickOverlay(props: Readonly<{ state: PickState | null; area: StaffAreaId | null; ghostRef: React.RefObject<HTMLDivElement | null> }>): JSX.Element | null;
```

Поведение экрана:
- Состав кадра: карта на весь экран; сверху слева полоса состояния (оперативное время в часовом поясе снимка «ДД.ММ ЧЧ:ММ», «темп N мин за минуту» из `clock.tempo`, плашка «Ночь» при `isNight`, плашка «Область: …» цветом области после `focusArea`); справа — панель слоёв; снизу слева — легенда и масштабная линейка; все панели непрозрачнее 0,85, текст не мельче 18 пк. Пока снимок не готов — сообщение из `SnapshotState` (`role="status"`/`role="alert"`), без карты.
- Один раз на готовую карту (`onReady`): отключить вращение (`dragRotate.disable()`, `touchZoomRotate.disableRotation()`), добавить `ScaleControl` (метры/километры), установить живые слои, загрузить образы знаков (`ensureSymbolImages(canvas, полныйЛист)`), запомнить `fitSheet`; лист для движка — `stripLiveForceMarkers(sheet)` через `useStableByKey(…, environment.manifestSha256)`, чтобы он не пересчитывался на такте.
- На каждом такте (изменился `clock.tick`): пересобрать и отдать `contacts`, `routes`, `zones`, `strikes`, `orders`, `objectives` (`setData`), перенацелить `MotionBook`/`AreaBook` на новые положения и кольца, вызвать `raise()`; растры погоды пересчитываются только при смене `weatherFrameKey`, выбранного поля или видимости слоя `WEATHER` (скрыт — пустой массив).
- В цикле кадров (`createFrameLoop`, 30 к/с): `sampleBook`/`sampleAreas` → `units` и `movingAreas`; `pulseRadius`; предпросмотр указания (если идёт) — `pick`. Разметка собирается из актуальной проекции через `ref`, а не замыканием, поэтому цикл не перезапускается на такте. Цикл останавливается при размонтировании и скрытии окна.
- Выбор: клик по единице (вне указания) — `setSelected` и `bus.send({ type: 'selectUnit', unitId })`; входящий `selectUnit` — только `setSelected`, без движения камеры.
- Указание: входящий `pickOnMap` заменяет текущее; пока идёт указание, клики по силам и двойное увеличение отключены (`doubleClickZoom.disable()`), курсор карты — перекрестие, «призрак» (элемент рядом с курсором цвета области, двигается прямой записью `transform`, без состояния React); баннер `PickOverlay` с `pickHint`; клик → `addPickPoint`; `POINT` завершается сразу; Enter, двойной клик и правая кнопка — `finishPick`; Backspace — `removeLastPoint`; Esc — `pickCancelled`. Завершение отправляет `{ type: 'picked', requestId, geometry }` и снимает режим.
- Входящие `focusArea` (цвет призрака, плашка), `openDraft` (усиление выбранного черновика на слое приказов), `highlightIndicators` — игнорируется.
- Клавиатура: `Home` — весь лист; `Alt+L` — фокус на панель слоёв (`event.code === 'KeyL'`); внутри панели Tab, пробел, стрелки штатно.
- Очистка при размонтировании: отписка от шины и клавиш, остановка цикла, `dispose()` слоёв.

- [ ] **Step 1: Write the failing tests** в `kshvi-command-screen-map.test.tsx`: `vi.mock('../src/modern/kshvi/preparation/InitialMapCanvas', …)` — заглушка записывает ссылки на `map` и `weatherRasters`, считает монтирования и в эффекте вызывает `onReady(fakeCanvas, tools)`; `fakeCanvas` — `FakeMap`; `vi.mock('maplibre-gl', …)` для импорта в `onReady`; шина — пара `memoryCommandBus()` (две связанные стороны, как `memoryBus` выставки, определяется в начале файла).

```ts
it('сто проекций подряд не пересоздают карту, не меняют лист и не растут по слоям', async () => {
  const view = renderScreen(denseProjection());
  await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
  const layersBefore = fakeCanvas().layerIds().length, sourcesBefore = fakeCanvas().sourceIds().length;
  for (let tick = 1; tick <= 100; tick += 1) view.rerender(screenFor(denseProjection({ clock: { ...FIXTURE_CLOCK, tick } })));
  expect(canvasStub.mounts).toBe(1);
  expect(FakeMap.instances).toHaveLength(1);
  expect(fakeCanvas().setStyle).not.toHaveBeenCalled();
  expect(new Set(canvasStub.mapRefs).size).toBe(1);                 // лист — одна и та же ссылка
  expect([fakeCanvas().layerIds().length, fakeCanvas().sourceIds().length]).toEqual([layersBefore, sourcesBefore]);
  expect(fakeCanvas().sourceOf('kshvi-live-contacts').setData.mock.calls.length).toBeLessThanOrEqual(101);
});
it('медленные слои обновляются раз в такт, а положения сил — в цикле кадров', async () => {
  const frames = installFakeRaf(); renderScreen(denseProjection());
  await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
  const zones = fakeCanvas().sourceOf('kshvi-live-zones').setData, units = fakeCanvas().sourceOf('kshvi-live-units').setData;
  const [z0, u0] = [zones.mock.calls.length, units.mock.calls.length];
  frames.run(1000, 1000 / 60);
  expect(zones.mock.calls.length).toBe(z0);
  expect(units.mock.calls.length - u0).toBeGreaterThanOrEqual(28);
});
it('слой отключается панелью с клавиатуры и не трогает остальные', async () => {
  renderScreen(denseProjection());
  fireEvent.keyDown(window, { code: 'KeyL', altKey: true });
  const sky = screen.getByRole('checkbox', { name: 'Плотность неба' });
  expect(document.activeElement).toBe(within(screen.getByRole('group', { name: 'Слои карты' })).getAllByRole('checkbox')[0]);
  fireEvent.click(sky);
  expect(sky.getAttribute('aria-checked')).toBe('false');
  expect(fakeCanvas().layoutOf('kshvi-live-sky-fill')).toBe('none');
  expect(fakeCanvas().layoutOf('kshvi-live-ew-fill')).toBe('visible');
});
it('Home возвращает целый лист одним действием', async () => {
  renderScreen(denseProjection()); await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
  fireEvent.keyDown(window, { key: 'Home' });
  expect(canvasStub.fitSheet).toHaveBeenCalledTimes(1);
});
it('указание района: pickOnMap → три клика → Enter → picked с тем же requestId и теми же координатами', async () => {
  const { room, map } = renderScreenWithBus(denseProjection());
  const received: CommandBusMsg[] = []; room.on(msg => received.push(msg));
  room.send({ type: 'focusArea', area: 'FIRES' });
  room.send({ type: 'pickOnMap', requestId: 'req-7', kind: 'AREA' });
  expect(await screen.findByText(/Огонь: отметьте район/)).toBeTruthy();
  for (const [lng, lat] of [[30.5, 50.5], [31.5, 50.5], [31, 51.5]]) map.fire('click', { lngLat: { lng, lat }, point: { x: 1, y: 1 } });
  fireEvent.keyDown(window, { key: 'Enter' });
  expect(received).toEqual([{ type: 'picked', requestId: 'req-7', geometry: { kind: 'AREA', coordinates: [[30.5, 50.5], [31.5, 50.5], [31, 51.5]] } }]);
  expect(screen.queryByTestId('operation-map-pick-banner')).toBeNull();
});
it('точка завершается кликом; призрак окрашен цветом области', async () => {
  const { room, map } = renderScreenWithBus(denseProjection());
  const received: CommandBusMsg[] = []; room.on(msg => received.push(msg));
  room.send({ type: 'focusArea', area: 'LOGISTICS' }); room.send({ type: 'pickOnMap', requestId: 'p1', kind: 'POINT' });
  expect((await screen.findByTestId('operation-map-ghost')).style.borderColor).toBe(hexToRgb(AREA_COLORS.LOGISTICS));
  map.fire('click', { lngLat: { lng: 31, lat: 51 }, point: { x: 1, y: 1 } });
  expect(received).toEqual([{ type: 'picked', requestId: 'p1', geometry: { kind: 'POINT', coordinates: [[31, 51]] } }]);
});
it('Esc отправляет отказ; второй запрос заменяет первый без ответа на него', async () => {
  const { room, map } = renderScreenWithBus(denseProjection());
  const received: CommandBusMsg[] = []; room.on(msg => received.push(msg));
  room.send({ type: 'pickOnMap', requestId: 'a', kind: 'ROUTE' });
  room.send({ type: 'pickOnMap', requestId: 'b', kind: 'POINT' });
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(received).toEqual([{ type: 'pickCancelled', requestId: 'b' }]);
});
it('клик по силе во время указания не меняет выбор, вне указания — выбирает и сообщает шине', async () => {
  const { room, map } = renderScreenWithBus(denseProjection());
  const received: CommandBusMsg[] = []; room.on(msg => received.push(msg));
  map.featuresAt = [{ layer: { id: 'kshvi-live-units' }, properties: { id: 'u1' } }];
  map.fire('click', { lngLat: { lng: 31, lat: 51 }, point: { x: 1, y: 1 } });
  expect(received).toEqual([{ type: 'selectUnit', unitId: 'u1' }]);
  room.send({ type: 'pickOnMap', requestId: 'c', kind: 'ROUTE' }); received.length = 0;
  map.fire('click', { lngLat: { lng: 31, lat: 51 }, point: { x: 1, y: 1 } });
  expect(received).toEqual([]);
});
it('входящий selectUnit выделяет единицу без движения камеры', async () => {
  const { room, map } = renderScreenWithBus(denseProjection());
  room.send({ type: 'selectUnit', unitId: 'u2' });
  await waitFor(() => expect(map.filterOf('kshvi-live-selected')).toEqual(['==', ['get', 'id'], 'u2']));
  expect(map.flyTo ?? map.jumpTo ?? map.easeTo).toBeUndefined();
});
it('без среды и с ошибкой снимка показывается сообщение, карта не создаётся', async () => {
  renderScreen(denseProjection({ environment: null }));
  expect(await screen.findByText('Карта сеанса недоступна: в операции нет зафиксированной среды')).toBeTruthy();
  expect(canvasStub.mounts).toBe(0);
});
it('пустые силы и контакты: экран с легендой, без падения', async () => {
  renderScreen(denseProjection({ ownUnits: [], contacts: [], decisions: [], objectives: [] }));
  await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
  expect(screen.getByText(/Легенда/)).toBeTruthy();
});
it('размонтирование: шина и клавиши отписаны, цикл остановлен, слои сняты', async () => {
  const frames = installFakeRaf(); const { view, room, map } = renderScreenWithBus(denseProjection());
  await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
  const received: CommandBusMsg[] = []; room.on(msg => received.push(msg));
  view.unmount();
  expect(frames.pending()).toBe(0);
  room.send({ type: 'pickOnMap', requestId: 'x', kind: 'POINT' });
  map.fire('click', { lngLat: { lng: 31, lat: 51 }, point: { x: 1, y: 1 } });
  expect(received).toEqual([]);                                      // экран больше не слушает шину и карту
  expect(map.layerIds().filter(id => id.startsWith('kshvi-live-'))).toEqual([]);
});
it('исходные знаки перерисованы один раз: образы грузятся при первой готовности', async () => {
  renderScreen(denseProjection()); await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
  expect(ensureSymbolImagesSpy).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-screen-map.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** три компонента, экран и стили. Состояние указания и выбора — в `useReducer`/`useRef`, мышь для «призрака» — слушатель `mousemove` на контейнере с прямой записью `style.transform`. Обработчики карты (`click`, `dblclick`, `contextmenu`, `mousemove`) вешаются один раз в `onReady` и читают актуальное состояние из `ref`. Правка CSS: корень `.kshvi-opmap` на всю высоту окна, панели 18 пк (20 пк от 1900 пк ширины), контраст не ниже 4,5:1.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run apps/editor/tests/kshvi-command-screen-map.test.tsx && npm run typecheck 2>&1 | tail -3`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command apps/editor/tests/kshvi-command-screen-map.test.tsx
git commit -m "КШВИ: экран 2 — живая карта, указание на карте, панель слоёв"
```

- [ ] **Step 6: Подключить экран в окно (часть 08)**

Найти место монтирования: `rg -n "OperationMapScreen|kshviCommandScreen" apps/editor/src`. Заменить заглушку на `<OperationMapScreen projection={projection} client={client} bus={bus} />`, где `projection` — из `useSideProjection`, `bus` — шина окна; проверить `npx vitest run apps/editor/tests/kshvi-command-room*.test.tsx` (если файла нет — тест окна из части 08) и `npm run typecheck 2>&1 | tail -3`.

- [ ] **Step 7: Commit**

```bash
git add apps/editor/src/modern/kshvi/command
git commit -m "КШВИ: окно экрана 2 показывает живую карту"
```

---

### Task 9: Снимок экрана, проверка на телевизоре и описание системы

**Files:**
- Create: `apps/editor/tests/fixtures/kshvi-command-screen2.html`, `apps/editor/tests/fixtures/kshvi-command-screen2.tsx`
- Create: `apps/editor/tests/kshvi-command-screen2.spec.ts`
- Create: `docs/img/kshvi-command-screen2.jpg` (генерируется тестом)
- Modify: `docs/system.md`, `docs/system.pdf`, `docs/system.docx`

**Interfaces:**
- Consumes: `OperationMapScreen`, `denseProjection`, `memoryCommandBus` (задачи 3, 8); образец запуска `apps/editor/tests/kshvi-projector-accessibility.spec.ts` (сервер Vite на отдельном порту, `colorScheme: 'dark'`, перехват внешних запросов).
- Produces: страница-стенд (экран с поддельным клиентом: `getEnvironmentSnapshot` возвращает снимок учебной области, `getEnvironmentSnapshotStyle` — стиль без тайлов: фон и несколько областей суши из GeoJSON; `getCommandSheet` — лист с рубежами, границами, пунктами; хук `window.__advance(ticks)` двигает такт проекции); тест Playwright; снимок.

- [ ] **Step 1: Write the failing Playwright test** `kshvi-command-screen2.spec.ts`

```ts
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
test('экран 2: слои, движение, старение и указание на карте без внешних запросов', async ({ page }) => {
  const external: string[] = [];
  await page.route('**/*', route => { const url = route.request().url();
    if (!url.startsWith(base) && !/^(data|blob):/.test(url)) external.push(url); return route.continue(); });
  await page.goto(`${base}/tests/fixtures/kshvi-command-screen2.html`);
  await expect(page.getByTestId('operation-map-ready')).toBeVisible();
  // движение: за три такта положение колонны меняется плавно, а не только на тактах
  const first = await page.evaluate(() => window.__unitScreenPosition('column-1'));
  await page.evaluate(() => window.__advance(1)); await page.waitForTimeout(500);
  const mid = await page.evaluate(() => window.__unitScreenPosition('column-1'));
  await page.waitForTimeout(700);
  const end = await page.evaluate(() => window.__unitScreenPosition('column-1'));
  expect(mid.x).not.toBe(first.x); expect(end.x).not.toBe(mid.x);
  // слои с клавиатуры
  await page.keyboard.press('Alt+KeyL');
  await page.keyboard.press('Space');
  await expect(page.getByRole('checkbox').first()).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Space');
  // указание района с экрана-конструктора
  await page.evaluate(() => window.__bus.send({ type: 'focusArea', area: 'FIRES' }));
  await page.evaluate(() => window.__bus.send({ type: 'pickOnMap', requestId: 'shot', kind: 'AREA' }));
  await expect(page.getByTestId('operation-map-pick-banner')).toContainText('Огонь');
  await page.screenshot({ path: resolve('docs/img/kshvi-command-screen2.jpg'), type: 'jpeg', quality: 88, fullPage: false });
  await page.keyboard.press('Escape');
  // телевизор 1920×1080: размеры текста, нет прокрутки, панели не перекрываются
  await page.setViewportSize({ width: 1920, height: 1080 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const px = await page.getByRole('group', { name: 'Слои карты' }).evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  expect(px).toBeGreaterThanOrEqual(18);
  const [panel, legend] = await Promise.all([page.getByRole('group', { name: 'Слои карты' }).boundingBox(), page.getByTestId('operation-map-legend').boundingBox()]);
  expect(rectsOverlap(panel!, legend!)).toBe(false);
  expect(external).toEqual([]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx playwright test apps/editor/tests/kshvi-command-screen2.spec.ts` (браузер — `CHROMIUM_PATH=…` по AGENTS.md; WebGL — программный)
Expected: FAIL (страницы-стенда нет).

- [ ] **Step 3: Implement** стенд (страница + `window.__advance`, `window.__bus`, `window.__unitScreenPosition(id)` через `canvas.project`; `data-testid="operation-map-ready"` ставится экраном после установки слоёв и первого такта) и `data-testid="operation-map-legend"` на легенде; довести стили, если проверка размеров или перекрытия панелей упала.

- [ ] **Step 4: Run test to verify it passes; посмотреть снимок**

Run: `npx playwright test apps/editor/tests/kshvi-command-screen2.spec.ts`
Expected: PASS; открыть `docs/img/kshvi-command-screen2.jpg` и убедиться, что видны сила, контакты разного возраста, зоны, приказ пунктиром, баннер указания.

- [ ] **Step 5: Обновить описание системы**

В `docs/system.md` рядом с разделом о проведении КШВИ (`rg -n "Командная комната|## 2\.|Проведение" docs/system.md | head`) добавить подраздел «Экран 2: живая карта»: что на карте (слои из таблицы `OPERATION_LAYERS`, исходный лист, погода из снимка сценария), как идёт движение (интерполяция между тактами, 30 к/с, снижение до 15 и 10 к/с), как стареют сведения (прозрачность от 15 до 360 минут до 25 %, подпись «N мин назад», неподтверждённое — пунктиром), как показываются старый и новый приказ, как указывается геометрия из конструктора, какие клавиши (`Alt+L`, `Home`, `Enter`, `Backspace`, `Esc`), как карта получает данные (снимок среды и лист стороны). Вставить снимок `![Экран 2 командной комнаты](img/kshvi-command-screen2.jpg)` с подписью курсивом, описывающей только то, что видно (на снимке учебная подложка без тайлов местности — так и написать). Часть II не затрагивается — `kb:seed` не нужен; модель и разделы 6–7 части I не меняются — `model:index` не нужен. В тексте нет дат и упоминаний ассистента.

- [ ] **Step 6: Собрать PDF и Word, проверить всё**

Run: `npm run docs:system` (с `CHROMIUM_PATH=…`), затем `npm run typecheck 2>&1 | tail -3` и `npm test 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: сборка без ошибок; typecheck чистый; тесты без `FAIL`.

- [ ] **Step 7: Commit**

```bash
git add apps/editor/tests/fixtures/kshvi-command-screen2.html apps/editor/tests/fixtures/kshvi-command-screen2.tsx apps/editor/tests/kshvi-command-screen2.spec.ts docs/img/kshvi-command-screen2.jpg docs/system.md docs/system.pdf docs/system.docx
git commit -m "КШВИ: экран 2 — снимок, проверка на телевизоре, описание системы"
```

---

## Проверки части

- Review Focus 1 — задача 8 (сто проекций, один `new Map`, ноль `setStyle`, одна ссылка листа, постоянное число слоёв), задача 7 (`onReady` не пересоздаёт карту), задача 4 (цикл кадров останавливается).
- Review Focus 2 — задача 5 (признак `isFalse` не читается и не влияет), задача 4 (единица без связи не двигается), задача 1 (лист стороны без чужого и служебного).
- Review Focus 3 — задача 6 (автомат, кольцо района, вне рамки, повтор точки), задача 8 (полный круг по шине, отказ, замена запроса, клик по силе).
- Review Focus 4 — задача 3 (минимальный договор, битые кольца), задача 7 (чужой хеш, нет среды), задача 8 (пустые списки, сообщение без карты).
- Review Focus 5 — задача 8 (размонтирование), задача 4 (возврат из скрытого окна ставит силы на место).

## Выход для соседних частей

- Часть 11 принимает от экрана 2 сообщения `picked` и новое `pickCancelled { requestId }` (добавлено в `CommandBusMsg` задачей 6) и берёт цвета областей из `command/map/area-colors.ts`.
- Часть 05 обязана отдавать данные слоёв по таблице «Входы» (или сообщить имена, которые поправят в `readMapLayerData`) и не включать в проекцию стороны зоны, неизвестные стороне.
- Часть 02 обязана не раскрывать в проекции актуальное положение своих единиц без связи, если сценарий считает его неизвестным; экран дополнительно не двигает такие единицы.
