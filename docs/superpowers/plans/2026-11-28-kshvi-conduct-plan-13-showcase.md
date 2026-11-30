# Часть 13. Доведение до показа — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** целый бой по разделу 20 спецификации проходит в обоих режимах на эталонном сценарии с реальной местностью из каталога атласов, на трёх окнах держит бюджеты производительности восемь часов показа, говорит одним языком с едиными единицами, знаками, цветом и звуком; описание системы, снимки, база знаний и выжимка модели обновлены; временный пульт удалён.

**Architecture:** чистый подбор атласа и расстановка знаков эталона вдоль реки (`packages/kshvi/src/command/showcase/`), чтение каталога и сборка учения в сервисе (`services/kshvi/src/command/showcase/`) и командой `npm run command:showcase`; шлифовка в редакторе (`apps/editor/src/modern/kshvi/command/`): словарь единиц, палитра с проверкой для дальтоников, звук `CommandAudio` на WebAudio; измерение — скрипт `scripts/command-soak.mjs` с бюджетами в `scripts/lib/command-soak-stats.mjs`; приёмка — два Playwright-сценария, где каждый пункт раздела 20 — отдельный тест `П20.<номер>`, а полноту сверяет vitest-тест по тексту спецификации.

**Tech Stack:** TypeScript, React, MapLibre, WebAudio, Vitest, Playwright, Node-скрипты, `@mapbox/vector-tile` (уже в дереве зависимостей картографии).

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 15а, 16, 17, 20; этапы 97–101 раздела 21).

**Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md` (раздел «Общие интерфейсы» — имена дословно). Части 01–12 считаются смерженными. Этап 101 («Показ») — действие людей по памятке из задачи 15, кода не требует.

## Входы от частей 01–12, которых нет в общем договоре

Перед задачей 1 исполнитель одной командой находит каждое имя и, если оно другое, меняет только указанное место, не трогая остальной план:

- звуковой порт части 11: `rg -n "AudioPort|audio-port|useCommandAudio" apps/editor/src/modern/kshvi/command` — ожидаемый вид `type CommandAudioPort = Readonly<{ cue(kind: CommandCueKind): void }>`; задача 8 подставляет реализацию и меняет только импорт порта;
- корень каждого из трёх окон и адреса окон: `rg -n "kshviCommandScreen" apps/editor/src` — окна 2 и 3 открываются `?kshviCommandScreen=2|3&session=…` (договор части 08); атрибуты-крючки для тестов добавляет задача 11;
- вид разбора и его панели: `rg -n "buildCommandDebrief|DebriefView|CommandDebrief" apps/editor/src packages/kshvi/src/command/debrief` — селекторы разбора лежат в одном файле тестов `command-selectors.ts` (задача 11);
- сборка сил эталона в тестах частей 02 и 06: `rg -n "export function (testUnit|moraleOperation|createOperation)" packages/kshvi` — задача 4 берёт форму `ScenarioForce` оттуда;
- вход разработки и маршруты подготовки: `rg -n "createExercise|saveRevision|seal" apps/editor/src/modern/kshvi/kshvi-api.ts` и `scripts/kshvi-workspace-screens.mjs` (UI-вход `local-leader`/`local-kshvi`);
- часы сервиса: `services/kshvi/src/command/command-clock.ts` (договор части 03) — задача 9 добавляет шаг по темпу.

## Global Constraints

- Приложение смотрят и принимают командой `npm run desktop:app` из корня репозитория. Отдельный `npm run dev` и `npm start` для просмотра показа не используются. Автоматические сценарии Playwright могут ходить на адрес редактора, который поднимает это окно.
- Язык интерфейса, сообщений и коммитов — русский; английских подписей состояний на экранах нет (спецификация, разделы 2, 17, 20.15).
- Каждая цифра на экранах — с единицей измерения; «неизвестно» не заменяется нулём (разделы 2, 8.1, 11).
- Показ — только целый бой по разделу 20; на минимуме показа: не меньше 40 показателей, не меньше 24 графиков, не меньше пяти видов графиков (разделы 8.1, 20).
- Оборудование: три экрана не меньше 1920×1080, одна клавиатура и мышь на всю комнату; закрытый контур без внешней сети (разделы 5а.2, 8, 18).
- Эталон (раздел 15а): реальная местность из каталога атласов «Карты и погоды» с рекой, переправами, плотиной выше по течению и атомной станцией в районе возможной зоны; стороны условные `blue` и `red`; реальные части и реальный противник не изображаются; оба режима; три и более направления; `tempo = 24` оперативных минуты за минуту, трое суток, контрольная точка каждые `300` оперативных минут (10–15 минут реального времени).
- Бюджеты производительности (этап 98): размер сообщения шага (SSE `projection`) `< 200 KB` (204 800 байт); рост кучи JavaScript `< 50 MB/час` на окно; 95-й процентиль времени кадра `< 33 ms`.
- Звук: короткие сигналы на критические события, синтез в браузере, файлов нет, звук выключается (раздел 17).
- Цвет: единая семантика на трёх экранах — свои, противник, неподтверждённое, срыв плана, срок истекает; различима при дейтеранопии, протанопии и тританопии; цвет — не единственный носитель смысла (раздел 17).
- В описании системы нет дат и упоминаний ассистента и служебных названий веток (AGENTS.md).
- Проверки во время работы — `npx vitest run <файл>`; перед коммитом каждой задачи — `npm run typecheck 2>&1 | tail -3`; полный `npm test` — в задаче 16 (AGENTS.md). Коммиты на русском.

## Review Focus

- Soak: бюджеты выполнены на всех трёх окнах за 8 часов показа, а обрыв и возврат одного окна посреди боя не ломает ни замер, ни синхронность — проверка и сценарий обрыва в задачах 9–10.
- Таблица приёмки полна и 1:1 с разделом 20: каждому пункту (в том числе 6а и 6б) соответствует тест `П20.<номер>`, лишних и пропущенных нет — тест в задаче 11.
- Осиротевшего временного кода нет: ни `ConductSessionMap`, ни `sessionConductProjection`, ни модулей прежних рабочих мест, на которые ничего не ссылается — тест в задаче 5.
- В каталоге нет подходящего атласа (или рельефа, или реки): эталон не собирается на выдуманной местности и не падает молча, а называет по-русски, чего не хватает — тесты в задачах 1, 3 и 4.
- Звук: браузер не разрешил воспроизведение до жеста, звук выключен в одном окне, три окна открыты — ничего не падает, сигнал не утраивается, состояние «звук ждёт нажатия» видно — тесты в задаче 8.

---

### Task 1: Выбор реального атласа из каталога

**Files:**
- Create: `packages/kshvi/src/command/showcase/atlas-selection.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт `./showcase/*`)
- Test: `packages/kshvi/tests/command-showcase-atlas.test.ts`

**Interfaces:**
- Consumes: `AtlasMeta`, `Bounds`, `atlasCoversBounds` из `packages/kshvi/src/environment/provider.ts` (в каталоге это ответ `GET /cartography/atlas`; сервис КШВИ отдаёт его через `CartographyEnvironmentProvider.listAtlases()`)
- Produces:
  - `const SHOWCASE_ATLAS_REQUIREMENTS = { minSideKm: 120, maxSideKm: 700, minMaxzoom: 9, waterLayers: ['waterway', 'water'], roadLayer: 'transportation', preferredSideKm: 300 } as const`
  - `type ShowcaseAtlasChoice = Readonly<{ vector: AtlasMeta; terrain: AtlasMeta; landcover: AtlasMeta | null; sideKm: readonly [number, number]; score: number }>`
  - `type ShowcaseAtlasRanking = Readonly<{ ranked: readonly ShowcaseAtlasChoice[]; reason: string | null }>` — `reason` задан, только когда `ranked` пуст
  - `function atlasSideKm(bounds: Bounds): readonly [number, number]` — `[восток–запад, юг–север]` в километрах, долгота умножается на косинус средней широты
  - `function rankShowcaseAtlases(atlases: readonly AtlasMeta[], pinnedVectorId?: string | null): ShowcaseAtlasRanking`

Правила выбора. Кандидат — набор `kind === 'vector'` с `maxzoom ≥ 9`, слоями `transportation` и (`waterway` или `water`), обе стороны рамки в `[120, 700]` км. Рельеф — набор `kind === 'terrain'`, чья рамка накрывает рамку кандидата (`atlasCoversBounds`). Покров — необязательный растр, чья рамка накрывает кандидата и у которого `name`/`source` совпадают с `/worldcover|покров/i` (как `purpose` в `EnvironmentSelectionEditor`). Счёт: `+3` за слой `waterway`, `+2` за покров, `− |ln(minSide / 300)|`; порядок — по убыванию счёта, при равенстве по `vector.id`. Явно заданный `pinnedVectorId` не заменяется другим набором: не найден или не подходит — пустой список и причина.

Причины (точный текст):
- нет векторных наборов — `В каталоге атласов нет векторного набора. Подготовьте район в разделе «Карта и погода»`;
- векторные есть, но ни один не годится по слоям или размеру — `Нет векторного набора с реками, дорогами и стороной от 120 до 700 км`;
- лучший по размеру и слоям без рельефа — `Для набора «{имя}» нет покрывающего рельефа`;
- задан `pinnedVectorId`, набора нет — `Набор «{id}» не найден в каталоге`; набор не годится — причина по тем же правилам для него одного.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-showcase-atlas.test.ts`

Фикстуры `vector(id, bounds, layers?)`, `terrain(id, bounds)`, `cover(id, bounds)` собирают `AtlasMeta` с нужными `kind`, `layers: [{id:'transportation'},{id:'waterway'}]`, `maxzoom: 12`. Тесты:

```ts
it('пустой каталог — причина по-русски', () => {
  expect(rankShowcaseAtlases([])).toEqual({ ranked: [], reason: 'В каталоге атласов нет векторного набора. Подготовьте район в разделе «Карта и погода»' });
});
it('малый район не подходит', () => {
  expect(rankShowcaseAtlases([vector('a', [30, 50, 31, 50.5]), terrain('t', [0, 0, 60, 60])]).reason)
    .toBe('Нет векторного набора с реками, дорогами и стороной от 120 до 700 км');
});
it('без покрывающего рельефа — называет набор', () => {
  const r = rankShowcaseAtlases([{ ...vector('a', [30, 50, 33, 52]), name: 'Днепр' }, terrain('t', [0, 0, 10, 10])]);
  expect(r.reason).toBe('Для набора «Днепр» нет покрывающего рельефа');
});
it('подходящий набор: рельеф и покров найдены', () => {
  const r = rankShowcaseAtlases([vector('a', [30, 50, 33, 52]), terrain('t', [29, 49, 34, 53]), cover('c', [29, 49, 34, 53])]);
  expect(r.ranked[0]).toMatchObject({ vector: { id: 'a' }, terrain: { id: 't' }, landcover: { id: 'c' } });
});
it('предпочитает сторону около 300 км и разрывает ничью по идентификатору', () => { /* два набора 300 и 650 км → первый; два равных → 'a' раньше 'b' */ });
it('заданный набор не заменяется другим', () => {
  const catalog = [vector('a', [30, 50, 33, 52]), vector('b', [30, 50, 31, 50.5]), terrain('t', [0, 0, 60, 60])];
  expect(rankShowcaseAtlases(catalog, 'b').ranked).toEqual([]);
  expect(rankShowcaseAtlases(catalog, 'zzz').reason).toBe('Набор «zzz» не найден в каталоге');
});
it('atlasSideKm: градус широты ≈ 111 км, долготы сжата косинусом', () => {
  const [ew, ns] = atlasSideKm([30, 50, 32, 51]);
  expect(ns).toBeCloseTo(111.2, 0); expect(ew).toBeCloseTo(2 * 111.32 * Math.cos(50.5 * Math.PI / 180), 0);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-showcase-atlas.test.ts`
Expected: FAIL — `rankShowcaseAtlases is not a function`.

- [ ] **Step 3: Implement `rankShowcaseAtlases` and `atlasSideKm` in `atlas-selection.ts`** по правилам выше; функции чистые, без ввода-вывода.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-showcase-atlas.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/showcase packages/kshvi/src/command/index.ts packages/kshvi/tests/command-showcase-atlas.test.ts
git commit -m "КШВИ: автоматический выбор атласа для эталона показа"
```

---

### Task 2: Расстановка знаков эталона вдоль реальной реки

**Files:**
- Create: `packages/kshvi/src/command/showcase/reference-layout.ts`
- Modify: `packages/kshvi/src/command/showcase/index.ts` (создать при необходимости и подключить в `command/index.ts`)
- Test: `packages/kshvi/tests/command-showcase-layout.test.ts`

**Interfaces:**
- Consumes: `REFERENCE_MARKER_IDS` (часть 01), `LonLat` (часть 02), `Bounds` (`environment/provider.ts`), `atlasSideKm` (задача 1)
- Produces:
  - `type RiverAxis = Readonly<{ coordinates: readonly LonLat[]; lengthKm: number }>`
  - `const REFERENCE_CROSSING_MARKER_IDS = ['ref-crossing-1', 'ref-crossing-2', 'ref-crossing-3'] as const`
  - `type ReferenceLayout = Readonly<{ points: Readonly<Record<'ref-dam' | 'ref-npp' | 'ref-sky-north' | 'ref-sky-south' | typeof REFERENCE_CROSSING_MARKER_IDS[number], LonLat>>; lines: Readonly<Record<'ref-line-north' | 'ref-line-south', readonly LonLat[]>>; river: RiverAxis; bounds: Bounds }>`
  - `function orientRiverUpstream(river: RiverAxis, elevationAt: (point: LonLat) => number | null): RiverAxis` — река начинается у истока (высшая точка из двух концов); высота хотя бы одного конца неизвестна — порядок не меняется (неизвестное остаётся неизвестным)
  - `function placeReferenceMarkers(river: RiverAxis, bounds: Bounds, elevationAt: (point: LonLat) => number | null): Readonly<{ ok: true; layout: ReferenceLayout } | { ok: false; reason: string }>`

Правила расстановки (расстояния — вдоль оси реки от истока): плотина — на 15 % длины, не ближе 20 км к концам, если река длиннее 80 км; три переправы — на 30, 50, 75 %; станция — на 55 % длины, в 8 км от реки на том берегу, где высота ниже (район, который затопит прорыв плотины); районы неба — на 40 % длины, по 25 км от реки на каждый берег; название «север»/«юг» получает тот берег, чья точка севернее; рубежи `ref-line-north`/`ref-line-south` — ломаные из пяти вершин параллельно оси реки в 40 км от неё на соответствующем берегу. Причины отказа: `Река короче 40 км: на ней не разместить плотину, переправы и станцию`; `Знаки эталона выходят за рамку набора карты`.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-showcase-layout.test.ts`

Фикстура — ломаная «река» длиной около 150 км с запада на восток, высота `elevationAt = ([lon]) => 200 - 10 * lon` (исток на западе выше), рамка с запасом 1° вокруг.

```ts
it('плотина выше по течению и в первой пятой реки', () => {
  const r = placeReferenceMarkers(orientRiverUpstream(river, elevationAt), bounds, elevationAt);
  if (!r.ok) throw new Error(r.reason);
  const { points } = r.layout;
  expect(elevationAt(points['ref-dam'])).toBeGreaterThan(elevationAt(points['ref-npp'])!);
  expect(distanceAlongKm(river, points['ref-dam']) / river.lengthKm).toBeLessThan(0.2);
});
it('станция в 6–10 км от реки и в 30+ км от плотины ниже по течению', () => { /* distanceToRiverKm(npp) ∈ [6,10]; haversine(dam, npp) ≥ 30 */ });
it('«север» действительно севернее «юга»; все знаки и вершины рубежей внутри рамки', () => { /* points['ref-sky-north'][1] > points['ref-sky-south'][1]; all inside bounds */ });
it('река с обратным порядком разворачивается; без высот порядок сохраняется', () => { /* reversed river → [0] — тот конец, где выше; elevationAt = () => null → без изменений */ });
it('короткая река и выход за рамку дают русские причины', () => { /* 30 км → 'Река короче 40 км: …'; узкая рамка → 'Знаки эталона выходят за рамку набора карты' */ });
it('расстановка детерминирована', () => { /* два вызова → toEqual */ });
```

Вспомогательные `distanceAlongKm`, `distanceToRiverKm`, `haversineKm` — в самом тесте.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-showcase-layout.test.ts`
Expected: FAIL — `placeReferenceMarkers is not a function`.

- [ ] **Step 3: Implement `orientRiverUpstream` and `placeReferenceMarkers` in `reference-layout.ts`**

Геометрия: сферическое приближение (гаверсинус, точка на расстоянии и азимуте); берег точки — знак векторного произведения направления участка реки и вектора к точке.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-showcase-layout.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-showcase-layout.test.ts
git commit -m "КШВИ: расстановка знаков эталона вдоль реки"
```

---

### Task 3: Река и высоты из реального каталога

**Files:**
- Create: `services/kshvi/src/command/showcase/terrain.ts`
- Create: `services/kshvi/src/command/showcase/http-cartography.ts`
- Test: `services/kshvi/tests/command-showcase-terrain.test.ts`

**Interfaces:**
- Consumes: `rankShowcaseAtlases`, `placeReferenceMarkers`, `orientRiverUpstream`, `RiverAxis`, `ReferenceLayout` (задачи 1–2)
- Produces:
  - `type ShowcaseCartography = Readonly<{ listAtlases(): Promise<readonly AtlasMeta[]>; tile(atlasId: string, z: number, x: number, y: number): Promise<Uint8Array | null>; elevations(atlasId: string, points: readonly LonLat[]): Promise<readonly (number | null)[]> }>`
  - `type ShowcaseTerrain = Readonly<{ choice: ShowcaseAtlasChoice; layout: ReferenceLayout }>`
  - `class ShowcaseTerrainError extends Error` — сообщение начинается с `Эталонный сценарий нельзя собрать: `
  - `function extractRiverAxis(tiles: ReadonlyMap<string, Uint8Array>, bounds: Bounds, zoom: number): RiverAxis | null`
  - `function loadShowcaseTerrain(cartography: ShowcaseCartography, options?: Readonly<{ pinnedAtlasId?: string | null }>): Promise<ShowcaseTerrain>` — перебирает `ranked` по порядку; для каждого набора читает плитки слоя `waterway` на масштабе, при котором рамка занимает не больше 36 плиток (не ниже `minzoom` и не выше `maxzoom` набора), складывает отрезки с `class = river` (если их нет — любые именованные) в цепочки по совпадению концов в пределах 150 м, берёт самую длинную (не короче 40 км), ориентирует по высотам семи точек вдоль оси (запрос `elevations`), расставляет знаки; первый набор с `ok` возвращается; если не подошёл ни один — `ShowcaseTerrainError` с причиной ранжирования или последней причиной отказа реки или расстановки (`В наборе «{имя}» не найдена река длиннее 40 км`)
  - `function httpShowcaseCartography(baseUrl: string, tenant: string, fetchImpl?: typeof fetch): ShowcaseCartography` — `GET {baseUrl}/atlas`, `GET {baseUrl}/atlas/{id}/tiles/{z}/{x}/{y}` (тело `gzip` распаковывается, если начинается с `1f 8b`; 404 — `null`), `POST {baseUrl}/atlas/{id}/elevations` с `{ points }` по 626 точек за запрос

- [ ] **Step 1: Write the failing tests** в `services/kshvi/tests/command-showcase-terrain.test.ts`

Фикстура: `fakeCartography()` строит векторные плитки слоя `waterway` из GeoJSON-линии реки (`GeoJSONVT` + `fromGeojsonVt` из `@maplibre/vt-pbf`, как `services/cartography/src/atlas.ts`), каталог из векторного, рельефного и покровного набора, функция высот `200 − 10·lon`.

```ts
it('находит реку в плитках и ставит плотину выше по течению', async () => {
  const terrain = await loadShowcaseTerrain(fakeCartography());
  expect(terrain.choice.vector.id).toBe('vec');
  expect(terrain.layout.river.lengthKm).toBeGreaterThan(40);
  expect(elevationAt(terrain.layout.points['ref-dam'])).toBeGreaterThan(elevationAt(terrain.layout.points['ref-npp'])!);
});
it('пустой каталог — ShowcaseTerrainError с причиной по-русски', async () => {
  await expect(loadShowcaseTerrain(fakeCartography({ atlases: [] }))).rejects.toThrow(
    'Эталонный сценарий нельзя собрать: В каталоге атласов нет векторного набора. Подготовьте район в разделе «Карта и погода»');
});
it('набор без реки отклоняется, следующий по рангу подходит', async () => { /* первый — waterway пуст; второй — с рекой → вернулся второй */ });
it('все наборы без реки — причина называет набор', async () => {
  await expect(loadShowcaseTerrain(fakeCartography({ rivers: false }))).rejects.toThrow('В наборе «Тестовый район» не найдена река длиннее 40 км');
});
it('заданный KSHVI_SHOWCASE_ATLAS не заменяется другим набором', async () => {
  await expect(loadShowcaseTerrain(fakeCartography(), { pinnedAtlasId: 'нет' })).rejects.toThrow('Набор «нет» не найден в каталоге');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-showcase-terrain.test.ts`
Expected: FAIL — `Cannot find module '../src/command/showcase/terrain'`.

- [ ] **Step 3: Implement `extractRiverAxis`, `loadShowcaseTerrain`, `ShowcaseTerrainError` in `terrain.ts`** (декодирование — `VectorTile` из `@mapbox/vector-tile`, `feature.toGeoJSON(x, y, z)`), и `httpShowcaseCartography` в `http-cartography.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-showcase-terrain.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src/command/showcase services/kshvi/tests/command-showcase-terrain.test.ts
git commit -m "КШВИ: чтение реки и высот из каталога атласов для эталона"
```

---

### Task 4: Полный эталонный сценарий на местности и команда сборки

**Files:**
- Create: `packages/kshvi/src/command/showcase/force-table.ts`
- Create: `packages/kshvi/src/command/showcase/showcase-draft.ts`
- Create: `services/kshvi/src/command/showcase/showcase-builder.ts`
- Create: `scripts/command-showcase.ts`
- Modify: `package.json` (скрипт `"command:showcase": "tsx scripts/command-showcase.ts"`)
- Test: `packages/kshvi/tests/command-showcase-draft.test.ts`, `services/kshvi/tests/command-showcase-builder.test.ts`

**Interfaces:**
- Consumes: `referenceCommandScenario`, `commandScenarioReadiness`, `REFERENCE_MARKER_IDS` (часть 01); `createOperation`, `projectSide` (часть 02); `ShowcaseTerrain`, `ShowcaseTerrainError`, `loadShowcaseTerrain`, `ShowcaseCartography` (задача 3); форма `ScenarioForce` по `packages/kshvi/src/forces/force.ts`
- Produces:
  - `type ShowcaseVariant = 'SHOW' | 'E2E' | 'SOAK'`
  - `type ShowcaseTerrainInput = Readonly<{ choice: Pick<ShowcaseAtlasChoice, 'vector' | 'terrain' | 'landcover'>; layout: ReferenceLayout }>` — `ShowcaseTerrain` подходит без приведения
  - `function showcaseCommandScenario(startAt: string, layout: ReferenceLayout, variant: ShowcaseVariant, soakSpeed?: number): CommandScenario` — `referenceCommandScenario(startAt)` плюс правки варианта: `SHOW` — без правок (`tempo 24`); `E2E` — `tempo 240`, событие `DAM_BREACH` с `probability: 1` и окном в первой трети операции, остальное как в `SHOW`; `SOAK` — `tempo = 24 × soakSpeed` (по умолчанию `soakSpeed = 10`), `endAt = startAt + 9 суток`, `completion = { onObjectiveOutcome: false, combatIneffectivePercent: null }`
  - `function buildShowcaseDraft(input: Readonly<{ startAt: string; terrain: ShowcaseTerrainInput; variant: ShowcaseVariant; environment: Readonly<{ snapshotId: string; manifestSha256: string }>; soakSpeed?: number }>): PreparationDraft` — `environmentSnapshotId`, `initialMap` (рамка — рамка векторного набора, знаки `REFERENCE_MARKER_IDS`, `REFERENCE_CROSSING_MARKER_IDS`, рубежи, знаки сил, заголовок операции), `sides`, `forces`, `equipment`, `logistics`, `command`
  - `const SHOWCASE_FORCE_TABLE: readonly ShowcaseForceRow[]` — строки `{ id; sideId; parentId; echelon; service; name; anchor: 'left-bank' | 'right-bank' | 'dam' | 'npp' | 'crossing-1' | 'crossing-2' | 'crossing-3'; offsetKm: readonly [number, number] }`; состав: у каждой стороны не меньше 20 сил и не меньше 10 видов войск из `CommandUnit['service']`; у синих три направления, у красных два; уровни армия → корпус → дивизия → бригада → полк; названия условные
  - `type ShowcaseExerciseApi = Readonly<{ createExercise(title: string): Promise<{ id: string }>; requestSnapshot(selection: EnvironmentSelection): Promise<{ snapshotId: string; manifestSha256: string }>; savePreparation(exerciseId: string, draft: PreparationDraft): Promise<void>; seal(exerciseId: string): Promise<{ revision: number }> }>`
  - `function buildShowcaseExercise(deps: Readonly<{ api: ShowcaseExerciseApi; cartography: ShowcaseCartography }>, options: Readonly<{ variant: ShowcaseVariant; startAt: string; title?: string; pinnedAtlasId?: string | null; soakSpeed?: number }>): Promise<Readonly<{ exerciseId: string; revision: number; atlas: Readonly<{ id: string; name: string }>; variant: ShowcaseVariant }>>` — сначала `loadShowcaseTerrain`; при `ShowcaseTerrainError` ничего не создаётся
  - команда `npm run command:showcase -- [--variant show|e2e|soak] [--atlas <id>] [--check]`: `--check` печатает выбранный атлас или причину и ничего не создаёт; успех — строка JSON результата в stdout и файл `outputs/command-showcase/last.json`; ошибка — русское сообщение в stderr, код выхода `2`. Атлас по умолчанию — из `KSHVI_SHOWCASE_ATLAS`

Погода сценария — `showcaseWeatherScenario(startAt)` внутри `buildShowcaseExercise`: сценарная погода из `@def-ops/core` с ночью, туманом и осадками в окне операции; значения исполнитель берёт из существующих пресетов раздела «Карта и погода».

- [ ] **Step 1: Write the failing tests**

`packages/kshvi/tests/command-showcase-draft.test.ts` (рамка и слой — фикстура из задачи 2, вынести в `tests/helpers/showcase-terrain-fixture.ts`):

```ts
it('черновик валиден и готов к проведению', () => {
  const draft = buildShowcaseDraft({ startAt: at, terrain, variant: 'SHOW', environment });
  expect(() => validatePreparationDraft(draft)).not.toThrow();
  expect(commandScenarioReadiness(draft)).toEqual({ ready: true, issues: [] });
  expect(draft.command!.modes).toEqual(['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM']);
});
it('силы: не меньше 20 на сторону, не меньше 10 видов войск, все внутри рамки', () => { /* по SHOWCASE_FORCE_TABLE и draft.forces */ });
it('операция создаётся и стороны не видят силы друг друга', () => {
  const state = createOperation({ sessionId: 's', mode: 'TEAM_VS_TEAM', draft, seed: 'show' });
  const own = new Set(projectSide(state, 'blue').ownUnits.map(unit => unit.id));
  expect(projectSide(state, 'red').ownUnits.some(unit => own.has(unit.id))).toBe(false);
});
it('варианты: SHOW tempo 24; E2E tempo 240 и прорыв плотины с вероятностью 1; SOAK tempo 240 при скорости 10, девять суток, без условий окончания', () => { /* три сценария */ });
it('синие и красные силы по разные берега реки', () => { /* расстояние между центроидами ≥ 20 км */ });
```

`services/kshvi/tests/command-showcase-builder.test.ts` (в памяти: `InMemoryExerciseStore` с `ShowcaseExerciseApi` поверх него по образцу `helpers/full-seal.ts`):

```ts
it('собирает и запечатывает учение на реальном атласе каталога', async () => {
  const result = await buildShowcaseExercise({ api, cartography: fakeCartography() }, { variant: 'SHOW', startAt: at });
  expect(result).toMatchObject({ revision: 1, atlas: { id: 'vec' }, variant: 'SHOW' });
});
it('нет подходящего атласа — ничего не создано, причина по-русски', async () => {
  await expect(buildShowcaseExercise({ api, cartography: fakeCartography({ atlases: [] }) }, { variant: 'SHOW', startAt: at }))
    .rejects.toThrow('Эталонный сценарий нельзя собрать: В каталоге атласов нет векторного набора. Подготовьте район в разделе «Карта и погода»');
  expect(created).toHaveLength(0);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-showcase-draft.test.ts services/kshvi/tests/command-showcase-builder.test.ts`
Expected: FAIL — `buildShowcaseDraft is not a function`.

- [ ] **Step 3: Implement `SHOWCASE_FORCE_TABLE`, `showcaseCommandScenario`, `buildShowcaseDraft`** — позиции сил: якорь из `layout` плюс смещение `offsetKm`, внутри рамки; форма `ScenarioForce` — по тестовой сборке частей 02 и 06 (см. «Входы»).

- [ ] **Step 4: Implement `buildShowcaseExercise`, HTTP-реализацию `ShowcaseExerciseApi` и CLI `scripts/command-showcase.ts`**

HTTP-реализация повторяет вызовы редактора из `kshvi-api.ts` с cookie входа `local-leader`; атлас каталога читается через `httpShowcaseCartography` (адрес картографии — `CARTOGRAPHY_URL`, по умолчанию `http://localhost:8104/cartography`, tenant — `default`).

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-showcase-draft.test.ts services/kshvi/tests/command-showcase-builder.test.ts`
Expected: PASS.

- [ ] **Step 6: Verify on the real catalog**

Run: `npm run command:showcase -- --check`
Expected: строка с именем и идентификатором выбранного атласа; если каталог пуст — русская причина и код `2` (это и есть ожидаемая неготовность, её устраняет оператор подготовкой района).

- [ ] **Step 7: Commit**

```bash
git add packages/kshvi/src/command/showcase packages/kshvi/tests services/kshvi/src/command/showcase services/kshvi/tests scripts/command-showcase.ts package.json
git commit -m "КШВИ: полный эталонный сценарий показа на местности из каталога атласов"
```

---

### Task 5: Удаление временного пульта и осиротевшего кода

**Files:**
- Delete (после проверки теста): `apps/editor/src/modern/kshvi/conduct/ConductSessionMap.tsx`, `apps/editor/src/modern/kshvi/conduct/shared/sessionConductProjection.ts`, `apps/editor/tests/kshvi-session-conduct-projection.test.ts`
- Delete: каждый модуль под `apps/editor/src/modern/kshvi/conduct/` и `apps/editor/src/modern/kshvi/command/`, на который тест найдёт ноль ссылок, и его собственные тесты
- Modify: `apps/editor/src/modern/kshvi/conduct/ConductWorkspace.tsx` (убрать импорты и ветку `ConductSessionMap`/`conductProjectionFromSession`, если файл ещё существует), `apps/editor/src/modern/kshvi/conduct/conduct.css` (стили удалённых модулей)
- Test: `apps/editor/tests/kshvi-command-no-orphans.test.ts`

**Interfaces:**
- Produces: тест-страж `kshvi-command-no-orphans.test.ts`, который остаётся в наборе навсегда.

Временный пульт — остаток раннего промежуточного шага: рабочее место руководителя показывало карту фиксации по проекции официального сеанса (`ConductSessionMap`, `conductProjectionFromSession`). Часть 08 заменила рабочие места командной комнатой; здесь удаляется всё, что осталось без потребителя.

- [ ] **Step 1: Write the failing test** в `apps/editor/tests/kshvi-command-no-orphans.test.ts`

```ts
const roots = ['apps/editor/src/modern/kshvi/conduct', 'apps/editor/src/modern/kshvi/command'];
const entries = new Set(['preview.tsx']);           // входы страниц предпросмотра, на них ссылается html
const removed = ['ConductSessionMap', 'sessionConductProjection', 'conductProjectionFromSession'];

it('ни один модуль проведения не остался без потребителя', () => {
  const orphans = sourceFiles(roots).filter(file => !entries.has(basename(file)) && !isIndex(file)
    && !importedByAnother(file, allEditorSources()));
  expect(orphans).toEqual([]);
});
it('имена временного пульта нигде не встречаются в исходниках и тестах', () => {
  for (const name of removed) expect(grepEditor(name), name).toEqual([]);
});
it('каждый CSS-файл проведения подключён', () => { /* css под roots, на который нет import */ });
```

`sourceFiles`, `importedByAnother` (по относительному импорту без расширения и по `@`-путям), `grepEditor` — локальные функции теста на `node:fs`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run apps/editor/tests/kshvi-command-no-orphans.test.ts`
Expected: FAIL — в списке `ConductSessionMap.tsx`, `sessionConductProjection.ts` (и модули прежних рабочих мест, если часть 08 их оставила).

- [ ] **Step 3: Delete every file from the failure list with its dedicated tests; strip the imports and CSS** — удалять только то, что назвал тест; модуль, у которого есть потребитель, не трогать.

- [ ] **Step 4: Decide the server half**

Run: `rg -n "domainsFromSealed|domains\.Map|domains\['Map'\]" apps services packages --glob '!node_modules' --glob '!**/tests/**'`
Правило: серверное заполнение домена `Map` из `sealedArtifact` (`domainsFromSealed` в `services/kshvi/src/runtime/official-session-service.ts`) остаётся, если у домена есть потребитель вне удалённого пульта (реплей, экспозиция, часть 12); нет потребителя — удалить функцию и `services/kshvi/tests/official-session-map-projection.test.ts`. Решение записать в сообщении коммита.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-no-orphans.test.ts services/kshvi/tests/official-session-service.test.ts && npm run typecheck 2>&1 | tail -3`
Expected: PASS, typecheck без ошибок.

- [ ] **Step 6: Commit**

```bash
git add -A apps/editor services/kshvi
git commit -m "КШВИ: удалён временный пульт проведения и осиротевший код"
```

---

### Task 6: Единый язык и единицы измерения

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/language.ts`
- Create: `apps/editor/src/modern/kshvi/command/Quantity.tsx`
- Create: `apps/editor/tests/helpers/language-scan.ts`
- Modify: компоненты экранов `apps/editor/src/modern/kshvi/command/**`, в которых тест найдёт нарушения (словари подписей рядом с типами)
- Test: `apps/editor/tests/kshvi-command-language.test.ts`, `apps/editor/tests/kshvi-command-language.test.tsx`

**Interfaces:**
- Consumes: `COMMAND_INDICATORS` (часть 01); экраны `IndicatorsScreen`, `OperationMapScreen`, `DecisionsScreen` (части 09–11); `buildShowcaseDraft`, `createOperation`, `advanceOperation`, `projectSide` (задача 4 и часть 02)
- Produces:
  - `const QUANTITY_UNITS: ReadonlySet<string>` — все единицы каталога показателей плюс единицы экранов (`'чел.'`, `'ед.'`, `'%'`, `'км'`, `'км/ч'`, `'т'`, `'мин'`, `'ч'`, `'залп'`, `'рейс'`, `'обнаружений'`)
  - `function formatQuantity(value: number | null, unit: string): string` — `null` → `неизвестно`; число по правилам `ru-RU` (разряды неразрывным пробелом, запятая как десятичный знак), единица через неразрывный пробел; неизвестная единица — исключение
  - `function Quantity(props: { value: number | null; unit: string }): JSX.Element` — `<span data-quantity={value === null ? 'unknown' : 'known'} data-unit={unit}>`
  - `function findLatinTokens(text: string): readonly string[]` (в `language-scan.ts`) — слова из латиницы длиной от трёх букв и токены `[A-Z][A-Z_]{2,}`, кроме `UTC`
  - `const FORBIDDEN_WORDS` (в `language-scan.ts`) — `победитель`, `очки`, `игрок`, `выиграл`, `проиграл` как целые слова без учёта регистра (в «точка» слова «очки» нет)

- [ ] **Step 1: Write the failing tests**

`kshvi-command-language.test.ts`:

```ts
it('все единицы каталога показателей известны форматтеру', () => {
  for (const item of COMMAND_INDICATORS) expect(QUANTITY_UNITS.has(item.unit), item.id).toBe(true);
});
it('неизвестное не превращается в ноль', () => {
  expect(formatQuantity(null, '%')).toBe('неизвестно');
  expect(formatQuantity(0, 'ед.')).toMatch(/^0\u00a0ед\.$/);
  expect(formatQuantity(12345.5, 'км')).toBe('12\u00a0345,5\u00a0км');
});
it('findLatinTokens ловит коды состояний и слова', () => {
  expect(findLatinTokens('Связь CONNECTED, статус draft')).toEqual(['CONNECTED', 'draft']);
  expect(findLatinTokens('Связь установлена, 12 км, UTC+3')).toEqual([]);
});
it('запрещённые слова: «точка» не срабатывает', () => { /* 'контрольная точка' → []; 'победитель' → ['победитель'] */ });
```

`kshvi-command-language.test.tsx` — отрисовать три экрана в jsdom на проекции эталона (`advanceOperation` на 600 оперативных минут, обе стороны) и собрать `textContent`, `aria-label`, `title`, `placeholder` каждого узла, кроме подписей авторства карты (`.maplibregl-ctrl-attrib`):

```ts
it.each(['indicators', 'map', 'decisions'] as const)('экран %s: нет латиницы и запрещённых слов', screen => {
  const text = visibleStrings(renderScreen(screen, projection));
  expect(findLatinTokens(text)).toEqual([]);
  expect(findForbiddenWords(text)).toEqual([]);
});
it('каждое число на экранах — через Quantity: у каждого [data-quantity] есть data-unit, «неизвестно» — словом', () => {
  for (const node of container.querySelectorAll('[data-quantity]')) {
    expect(node.getAttribute('data-unit')?.length).toBeGreaterThan(0);
    if (node.getAttribute('data-quantity') === 'unknown') expect(node.textContent).toBe('неизвестно');
  }
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-language.test.ts apps/editor/tests/kshvi-command-language.test.tsx`
Expected: FAIL — `Cannot find module '../src/modern/kshvi/command/language'`, затем (после шага 3) список конкретных строк с кодами состояний.

- [ ] **Step 3: Implement `language.ts`, `Quantity.tsx`, `language-scan.ts`**; если часть 09 уже ввела форматтер величин, заменить его реэкспортом из `language.ts` (один форматтер на систему).

- [ ] **Step 4: Fix every hit from the failing render test in its owning component**

Каждое попадание — подстановка подписи из словаря (создать словарь рядом с типом, если его нет: статусы решения, секции, связи, срочность, источник донесения, режим, уровень дерзости) и замена голого числа на `<Quantity>`. Новых английских слов не добавлять.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-language.test.ts apps/editor/tests/kshvi-command-language.test.tsx`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/editor
git commit -m "КШВИ: единый русский язык и единицы измерения на трёх экранах"
```

---

### Task 7: Знаки и цвет, различимые при дальтонизме

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/palette.ts`
- Create: `apps/editor/src/modern/kshvi/command/command-tokens.css`
- Modify: все `*.css` и `*.ts(x)` под `apps/editor/src/modern/kshvi/command/` с литералами цвета (заменить на токены и `semanticColor`)
- Test: `apps/editor/tests/kshvi-command-palette.test.ts`

**Interfaces:**
- Produces:
  - `type CommandSemanticId = 'OWN' | 'ENEMY' | 'UNCONFIRMED' | 'PLAN_BROKEN' | 'DEADLINE'`
  - `const COMMAND_SEMANTICS: Readonly<Record<CommandSemanticId, Readonly<{ label: string; color: string; glyph: string; dash: 'solid' | 'dashed' | 'dotted' }>>>` — подписи «Свои», «Противник», «Неподтверждённое», «Срыв плана», «Срок истекает»; глифы попарно различны (`■`, `◆`, `?`-в-пунктире, `▲`, `◔`); начальные цвета — палитра Окабэ–Ито на фоне `#0e141b`, исполнитель подбирает оттенки, пока проходят проверки ниже
  - `const COMMAND_BACKGROUND = '#0e141b'`
  - `function semanticColor(id: CommandSemanticId): string`
  - `function contrastRatio(foreground: string, background: string): number` — по формуле WCAG 2.x
  - `type ColorVision = 'protanopia' | 'deuteranopia' | 'tritanopia'`
  - `function simulateColorBlind(hex: string, vision: ColorVision): string` — матрицы Machado, Oliveira, Fernandes (2009), тяжесть 1,0, в линейном RGB
  - `function colorDistance(a: string, b: string): number` — CIE76 в Lab
  - `command-tokens.css` — единственное место литералов цвета: `--cmd-bg`, `--cmd-own`, `--cmd-enemy`, `--cmd-unconfirmed`, `--cmd-plan-broken`, `--cmd-deadline` и нейтральные тона; значения совпадают с `palette.ts` (тест сверяет)

- [ ] **Step 1: Write the failing tests** в `apps/editor/tests/kshvi-command-palette.test.ts`

```ts
const ids = Object.keys(COMMAND_SEMANTICS) as CommandSemanticId[];
const pairs = ids.flatMap((a, i) => ids.slice(i + 1).map(b => [a, b] as const));

it('контраст каждого цвета с фоном не ниже 4,5', () => {
  for (const id of ids) expect(contrastRatio(semanticColor(id), COMMAND_BACKGROUND), id).toBeGreaterThanOrEqual(4.5);
});
it.each(['protanopia', 'deuteranopia', 'tritanopia'] as const)('при %s любые два смысла различимы (ΔE ≥ 20)', vision => {
  for (const [a, b] of pairs) {
    const d = colorDistance(simulateColorBlind(semanticColor(a), vision), simulateColorBlind(semanticColor(b), vision));
    expect(d, `${a}/${b}`).toBeGreaterThanOrEqual(20);
  }
});
it('цвет — не единственный носитель: глифы различны, неподтверждённое — пунктир', () => {
  expect(new Set(ids.map(id => COMMAND_SEMANTICS[id].glyph)).size).toBe(ids.length);
  expect(COMMAND_SEMANTICS.UNCONFIRMED.dash).toBe('dashed');
});
it('токены CSS совпадают с палитрой', () => { /* --cmd-own … в command-tokens.css === semanticColor */ });
it('литералов цвета (#hex, rgb(, hsl() нет нигде под command/, кроме palette.ts и command-tokens.css', () => { /* сканирование */ });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-palette.test.ts`
Expected: FAIL — `Cannot find module '../src/modern/kshvi/command/palette'`.

- [ ] **Step 3: Implement `palette.ts` and `command-tokens.css`**; подобрать оттенки до прохождения контраста и ΔE.

- [ ] **Step 4: Replace colour literals** во всех файлах из последнего теста: CSS — на `var(--cmd-*)`, слои MapLibre и графики — на `semanticColor`/нейтральные константы из `palette.ts`; знак неподтверждённого на карте рисуется пунктиром и с «?», знак срыва — с «▲».

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-palette.test.ts apps/editor/tests/kshvi-command-language.test.tsx`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/editor
git commit -m "КШВИ: единая цветовая семантика, различимая при дальтонизме"
```

---

### Task 8: Звуковой модуль `CommandAudio`

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/audio/cues.ts`
- Create: `apps/editor/src/modern/kshvi/command/audio/command-audio.ts`
- Create: `apps/editor/src/modern/kshvi/command/audio/AudioToggle.tsx`
- Create: `apps/editor/src/modern/kshvi/command/audio/CommandAudioProvider.tsx`
- Modify: корень окна 1 и шапка каждого окна (часть 08) — провайдер и переключатель; импорт порта части 11 (см. «Входы»)
- Test: `apps/editor/tests/kshvi-command-audio.test.ts`, `apps/editor/tests/kshvi-command-audio.test.tsx`

**Interfaces:**
- Consumes: `SideProjection` (часть 02), `MAJOR_EVENT_KIND_LABELS` (часть 01), `CommandAudioPort` (часть 11)
- Produces:
  - `type CommandCueKind = 'NEW_EVENT' | 'DEADLINE_APPROACHING' | 'IRREVERSIBLE' | 'COMMS_LOST' | 'MAJOR_EVENT'`
  - `const COMMAND_CUE_LABELS: Record<CommandCueKind, string>` — «Новое событие», «Срок истекает», «Необратимо», «Связь потеряна», «Событие большого размера»
  - `const CUE_PRIORITY: readonly CommandCueKind[]` — от главного: `MAJOR_EVENT`, `IRREVERSIBLE`, `COMMS_LOST`, `DEADLINE_APPROACHING`, `NEW_EVENT`
  - `type CueSpec = Readonly<{ steps: readonly Readonly<{ freqHz: number; ms: number; type: OscillatorType; gain: number }>[]; gapMs: number }>`; `const CUE_SPECS: Record<CommandCueKind, CueSpec>` — частоты 300–2000 Гц, общая длительность каждого сигнала не больше 1200 мс, рисунки попарно различны
  - `type CommandCue = Readonly<{ kind: CommandCueKind; refId: string }>`
  - `function cuesFromProjectionDelta(prev: SideProjection | null, next: SideProjection): readonly CommandCue[]` — чистая функция по переходам: `prev === null` → пусто (окно, подключённое посреди боя, не воспроизводит накопленное); новый `OperationEvent` с видом из `MajorEventKind` → `MAJOR_EVENT`, любой другой новый → `NEW_EVENT`; секция `OPEN`, у которой `deadlineAt − clock.now` пересекло порог `clock.tempo` оперативных минут (минута реального времени) → `DEADLINE_APPROACHING`; то же для `irreversibleAt` с порогом `clock.tempo / 2` → `IRREVERSIBLE`; своя единица, у которой `comms` стал `LOST` из другого состояния → `COMMS_LOST`
  - `const COMMAND_AUDIO_MUTE_KEY = 'def_ops.command.audio.muted'`
  - `type CommandAudio = CommandAudioPort & Readonly<{ unlock(): Promise<void>; isMuted(): boolean; setMuted(muted: boolean): void; state(): 'LOCKED' | 'READY' | 'MUTED'; onState(listener: () => void): () => void; dispose(): void }>`
  - `function createCommandAudio(options?: Readonly<{ createContext?: () => AudioContextLike; storage?: Pick<Storage, 'getItem' | 'setItem'>; now?: () => number; minGapMs?: number }>): CommandAudio` — `minGapMs` по умолчанию `1500`; пока контекст не разблокирован жестом (`unlock()`), `cue` ничего не делает и не бросает исключений; выключение записывается в хранилище и обновляется по событию `storage` из других окон; сигнал внутри `minGapMs` после предыдущего отбрасывается, если он не выше по `CUE_PRIORITY`
  - `function useCommandCues(projection: SideProjection | null, audio: CommandAudioPort): void` — хук окна 1; звучит только окно 1 (`?kshviCommandScreen` отсутствует), чтобы сигнал не утраивался на трёх телевизорах
  - `AudioToggle` — кнопка `Выключить звук` / `Включить звук` (`aria-pressed`) и пометка `Звук ждёт нажатия`, пока состояние `LOCKED`; клавиша `Alt+M`; кнопка в шапке каждого окна; `unlock()` вызывается первым жестом входа в комнату

- [ ] **Step 1: Write the failing tests**

`kshvi-command-audio.test.ts` (поддельный `AudioContextLike` записывает осцилляторы и усилители; проекции — из `projectSide` на эталоне, затем правка полей `events`, `sections`, `ownUnits`):

```ts
it('первая проекция окна не звучит', () => expect(cuesFromProjectionDelta(null, projection)).toEqual([]));
it('большое событие — MAJOR_EVENT, обычное — NEW_EVENT', () => { /* два next с новым событием */ });
it('срок и необратимость — только при пересечении порога', () => { /* tempo 24: за 25 мин → нет; за 23 мин → DEADLINE_APPROACHING; повторно — нет */ });
it('потеря связи — по переходу в LOST, не по состоянию', () => { /* LOST→LOST → [] */ });
it('заблокированный контекст и выключенный звук молчат и не бросают', async () => {
  const fake = fakeContext(); const audio = createCommandAudio({ createContext: () => fake, storage: memoryStorage() });
  expect(() => audio.cue('MAJOR_EVENT')).not.toThrow(); expect(fake.oscillators).toHaveLength(0);
  await audio.unlock(); audio.setMuted(true); audio.cue('MAJOR_EVENT'); expect(fake.oscillators).toHaveLength(0);
});
it('второй сигнал внутри 1500 мс отбрасывается, более важный проходит', () => { /* NEW_EVENT, затем NEW_EVENT → 1; затем MAJOR_EVENT → 2 */ });
it('выключение переживает перезагрузку и доходит до другого окна', () => { /* общее хранилище + storage-событие */ });
it('нет файлов и сети: исходник не содержит fetch(, new Audio( и расширений .mp3 .wav .ogg', () => { /* чтение command-audio.ts, cues.ts */ });
it('рисунки сигналов различны, частоты 300–2000 Гц, длительность ≤ 1200 мс', () => { /* по CUE_SPECS */ });
```

`kshvi-command-audio.test.tsx`: `AudioToggle` в состоянии `LOCKED` показывает `Звук ждёт нажатия`; клик по кнопке переключает `aria-pressed`; `Alt+M` делает то же; в окне с `?kshviCommandScreen=2` `useCommandCues` не вызывает `audio.cue`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-audio.test.ts apps/editor/tests/kshvi-command-audio.test.tsx`
Expected: FAIL — `Cannot find module '../src/modern/kshvi/command/audio/cues'`.

- [ ] **Step 3: Implement `cues.ts` and `command-audio.ts`** — синтез на `OscillatorNode` и `GainNode` с короткой огибающей (атака 5 мс, спад до нуля), без загрузки данных.

- [ ] **Step 4: Implement `AudioToggle`, `CommandAudioProvider`, `useCommandCues`; connect to the room** — подставить реализацию в порт части 11 через провайдер.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-audio.test.ts apps/editor/tests/kshvi-command-audio.test.tsx apps/editor/tests/kshvi-command-language.test.tsx`
Expected: PASS (языковая проверка подтверждает, что подписи переключателя русские).

- [ ] **Step 6: Commit**

```bash
git add apps/editor
git commit -m "КШВИ: звуковые сигналы командного пункта с выключением"
```

---

### Task 9: Замер на трёх окнах: бюджеты и скрипт `command-soak`

**Files:**
- Create: `scripts/lib/command-soak-stats.mjs`, `scripts/lib/command-soak-stats.d.mts`
- Create: `scripts/command-soak.mjs`
- Create: `scripts/command-soak-load.ts`
- Modify: `services/kshvi/src/command/command-clock.ts` (шаг часов по темпу)
- Modify: `package.json` (`"command:soak": "node scripts/command-soak.mjs"`)
- Test: `packages/kshvi/tests/command-soak-stats.test.ts`, `services/kshvi/tests/command-clock-tick.test.ts`

**Interfaces:**
- Consumes: `buildShowcaseExercise` с вариантом `SOAK` (задача 4); три окна комнаты (часть 08); SSE `projection` (часть 02)
- Produces:
  - `const COMMAND_BUDGETS = { tickPayloadBytes: 204800, heapGrowthMbPerHour: 50, frameP95Ms: 33 } as const` (в `command-soak-stats.mjs`)
  - `function percentile(values: readonly number[], p: number): number`; `function linearSlope(points: readonly Readonly<{ x: number; y: number }>[]): number` (наклон по методу наименьших квадратов)
  - `function evaluateSoak(report: SoakReport): Readonly<{ ok: boolean; breaches: readonly string[] }>`; `SoakReport` = `{ windows: { screen: 1|2|3; payloadMaxBytes: number; heapSamples: {showHour: number; mb: number}[]; frameP95Ms: number | null; resyncMs: number | null }[] }`; нарушения — русские фразы вида `Окно 2: сообщение шага 214 КБ при бюджете 200 КБ`, `Окно 3: рост кучи 61 МБ/час при бюджете 50`, `Окно 1: 95-й процентиль кадра 41 мс при бюджете 33`
  - `tickMsFor(tempo: number, developmentAuth: boolean): number` в `command-clock.ts` — `1000` при `tempo ≤ 24` или без `KSHVI_DEVELOPMENT_AUTH=1`; иначе `24000 / tempo`. Шаг часов по оперативному времени не меняется: за один шаг проходит те же `0,4` оперативной минуты при `tempo = 24k` и шаге `1000/k` мс, поэтому нагрузка шага и расписание точек (каждые 750 шагов) такие же, как на показе

Определения замера. «Час показа» — 3600 шагов часов (`clock.tick`), независимо от скорости ускорения. Восемь часов показа — 28 800 шагов (в три раза больше показа в 3 часа). Куча — `performance.memory.usedJSHeapSize` после принудительной сборки мусора (`HeapProfiler.collectGarbage`), по образцу каждые 300 шагов, первые 1800 шагов (прогрев) не учитываются; рост — `linearSlope` по остальным отсчётам, в МБ на час показа, отдельно по каждому окну. Размер сообщения — длина UTF-8 тела каждого SSE-события `projection` до сжатия, максимум за весь замер (после прогрева), отдельно по окну. Кадр — интервалы `requestAnimationFrame`, 95-й процентиль по минутам и по всему замеру.

Сценарий замера двухфазный, сессии отдельные: **фаза А «кадры»** — вариант `SOAK` со скоростью 1 (`tempo 24`), 15 минут реального времени, судится бюджет кадра; **фаза Б «длительность»** — `SOAK` со скоростью 10 (`tempo 240`, шаг 100 мс), 8 часов показа ≈ 48 минут, судятся куча и размер сообщения (кадр фазы Б печатается как справка нагрузочного режима и не судится). Три окна — три страницы Chromium 1920×1080 в одном контексте (`--enable-precise-memory-info`, `--js-flags=--expose-gc`, программный GL `--use-gl=angle --use-angle=swiftshader`), замедление процессора `--cpu` по умолчанию `2` (машина стенда слабее); на странице до загрузки ставится обёртка `EventSource`, считающая размеры и сохраняющая `clock.tick` последнего сообщения. Нагрузку решениями создаёт дочерний `tsx scripts/command-soak-load.ts`: каждые 120 шагов собирает, предлагает и принимает решение в первой открытой секции со случайным (по зерну) типом области через `POST …/command/decisions`. Посреди фазы Б (на 4-м часе показа) окно 2 уходит в офлайн (`context.setOffline`) на 20 секунд; после возврата его `clock.tick` должен сравняться с остальными не позже чем через 5 секунд (`resyncMs`).

Скрипт: `node scripts/command-soak.mjs [--hours 8] [--speed 10] [--cpu 2] [--phase frames|duration|all] [--prepare]`; `--prepare` вызывает `buildShowcaseExercise` (вариант `SOAK`, скорость фазы); отчёт — `outputs/command-soak/report.json` (отсчёты, максимумы, `verdict`), в stdout — строки `ok: …` или `FAIL: …` по бюджетам; код выхода `1` при любом нарушении. Каталог `outputs/` не коммитится.

- [ ] **Step 1: Write the failing tests**

`packages/kshvi/tests/command-soak-stats.test.ts`:

```ts
import { COMMAND_BUDGETS, evaluateSoak, linearSlope, percentile } from '../../../scripts/lib/command-soak-stats.mjs';

it('бюджеты — ровно из спецификации', () => {
  expect(COMMAND_BUDGETS).toEqual({ tickPayloadBytes: 204800, heapGrowthMbPerHour: 50, frameP95Ms: 33 });
});
it('percentile и linearSlope', () => {
  expect(percentile([1, 2, 3, 4, 100], 95)).toBe(100); expect(percentile([10, 20, 30], 50)).toBe(20);
  expect(linearSlope([{ x: 0, y: 100 }, { x: 1, y: 112 }, { x: 2, y: 124 }])).toBeCloseTo(12, 6);
});
it('в бюджете — ok без нарушений', () => { expect(evaluateSoak(report({ payloadMaxBytes: 150_000, slope: 10, frame: 20 }))).toEqual({ ok: true, breaches: [] }); });
it('каждое превышение — своя русская фраза с номером окна', () => {
  const r = evaluateSoak(report({ payloadMaxBytes: 214 * 1024, slope: 61, frame: 41 }));
  expect(r.ok).toBe(false);
  expect(r.breaches).toEqual(expect.arrayContaining([
    expect.stringContaining('Окно 1: сообщение шага 214 КБ при бюджете 200 КБ'),
    expect.stringContaining('рост кучи 61 МБ/час при бюджете 50'),
    expect.stringContaining('95-й процентиль кадра 41 мс при бюджете 33')]));
});
it('возврат окна дольше 5 с — нарушение', () => { /* resyncMs: 7000 → 'Окно 2: возврат после обрыва 7 с при пределе 5 с' */ });
```

`services/kshvi/tests/command-clock-tick.test.ts`:

```ts
it('шаг часов: 1000 мс на показе, 100 мс при tempo 240 и включённой авторизации разработки', () => {
  expect(tickMsFor(24, true)).toBe(1000); expect(tickMsFor(240, true)).toBe(100);
  expect(tickMsFor(240, false)).toBe(1000);
});
it('за шаг проходит одно и то же оперативное время при tempo 24k и шаге 1000/k', () => { /* 24/1000 мс и 240/100 мс → 0,4 мин на шаг */ });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-soak-stats.test.ts services/kshvi/tests/command-clock-tick.test.ts`
Expected: FAIL — `Cannot find module '../../../scripts/lib/command-soak-stats.mjs'`.

- [ ] **Step 3: Implement `command-soak-stats.mjs` (+ `.d.mts`) and `tickMsFor` in `command-clock.ts`**, подключить `tickMsFor` в цикл шага часов.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-soak-stats.test.ts services/kshvi/tests/command-clock-tick.test.ts`
Expected: PASS.

- [ ] **Step 5: Implement `scripts/command-soak.mjs` and `scripts/command-soak-load.ts`** по определениям выше.

- [ ] **Step 6: Smoke-run the script**

Run: `KSHVI_DEVELOPMENT_AUTH=1 npm run dev:services` (в фоне, плюс `npm run dev -w @def-ops/editor`), затем `node scripts/command-soak.mjs --prepare --phase duration --hours 0.5 2>&1 | tail -8`
Expected: отчёт `outputs/command-soak/report.json` с тремя окнами, строки `ok:` или `FAIL:` по каждому бюджету, замер доходит до конца без исключений.

- [ ] **Step 7: Commit**

```bash
git add scripts/command-soak.mjs scripts/command-soak-load.ts scripts/lib services/kshvi/src/command/command-clock.ts services/kshvi/tests/command-clock-tick.test.ts packages/kshvi/tests/command-soak-stats.test.ts package.json
git commit -m "КШВИ: замер трёх окон на длинном бою и бюджеты производительности"
```

---

### Task 10: Полный замер и устранение превышений

**Files:**
- Modify (только по результату замера): `services/kshvi/src/command/command-routes.ts`, `apps/editor/src/modern/kshvi/command/useSideProjection.ts`, экран-владелец утечки или медленного кадра
- Create (только если сообщение шага превышено): `services/kshvi/src/command/projection-delta.ts`
- Test: `services/kshvi/tests/command-projection-delta.test.ts` (только при дельте), регрессионный тест на каждое исправление

**Interfaces:**
- Consumes: `command-soak.mjs`, `evaluateSoak` (задача 9); `SideProjection`, SSE-событие `projection` (часть 02)
- Produces (только при превышении размера сообщения, иначе задача не создаёт кода):
  - `type ProjectionDelta = Readonly<{ baseTick: number; tick: number; set: Readonly<Record<string, unknown>>; append: Readonly<Record<string, readonly unknown[]>>; removeIds: Readonly<Record<string, readonly string[]>> }>`
  - `function diffProjection(prev: SideProjection, next: SideProjection): ProjectionDelta` — списки `reports`, `events`, `sections`, `decisions` передаются добавлением и удалением по `id`, остальные поля — заменой изменившихся
  - `function applyProjectionDelta(prev: SideProjection, delta: ProjectionDelta): SideProjection` — при `delta.baseTick !== prev.clock.tick` бросает исключение, клиент отвечает переподключением за полной проекцией
  - SSE-события: `projection` (полная — при подключении, при `?lastTick` старше 5 шагов и каждые 750 шагов) и `projection-delta`; `useSideProjection` применяет дельту и при несовпадении `baseTick` переподключается

- [ ] **Step 1: Run the full measurement**

Run: `node scripts/command-soak.mjs --prepare --phase all 2>&1 | grep -E "^(ok|FAIL)"`
Expected: по три строки `ok:` на окно (сообщение, куча, кадр) и `ok: возврат окна …`; код выхода `0`. Длительность около часа; не прерывать.

- [ ] **Step 2: Branch on the verdict** — прочитать `outputs/command-soak/report.json`, поле `verdict.breaches`.

Все бюджеты выполнены — шаги 3–8 пропускаются, код не меняется; результат (максимум сообщения, наклон кучи, 95-й процентиль кадра по окнам) записывается в сообщение коммита задачи 11. Иначе исправляется только то, что названо, в таком порядке:

- **Сообщение шага больше 200 KB** — дельта-поток (`projection-delta.ts`, шаги 3–5). Дельта вводится только по этому нарушению.
- **Рост кучи больше 50 MB/час** — найти удерживаемое снимком кучи (`HeapProfiler.takeHeapSnapshot` в окне-нарушителе на 2-м и 6-м часах показа, сравнить по конструкторам), ограничить растущую коллекцию экрана-владельца окном последних отсчётов (ряды графиков, слои карты, журналы панелей) и закрепить регрессионным тестом с 50 000 шагами подряд в jsdom: длина коллекции не растёт после предела.
- **95-й процентиль кадра больше 33 ms** — профиль `Profiler`/трассировка кадра в окне-нарушителе, исправить самую долгую задачу (перерисовка графиков не чаще раза в шаг, обновление источника MapLibre только изменившихся слоёв, `React.memo` по `id`), регрессионный тест — счётчик отрисовок при шаге без изменений равен нулю.
- **Окно не вернулось за 5 с** — переподключение SSE с `lastTick`, возврат за одну полную проекцию.

- [ ] **Step 3: Write the failing test** (при дельте) в `services/kshvi/tests/command-projection-delta.test.ts`

```ts
it('применение разности даёт ровно следующую проекцию', () => {
  const [a, b] = twoProjectionsOneTickApart();           // проекции эталона после 3000 и 3001 шагов
  expect(applyProjectionDelta(a, diffProjection(a, b))).toEqual(b);
});
it('разность в разы меньше полной проекции при большом журнале', () => {
  expect(JSON.stringify(diffProjection(a, b)).length).toBeLessThan(JSON.stringify(b).length / 5);
});
it('не та база — исключение: клиент перезапрашивает полную проекцию', () => {
  expect(() => applyProjectionDelta(a, { ...diffProjection(a, b), baseTick: 1 })).toThrow('База разности не совпадает с проекцией');
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npx vitest run services/kshvi/tests/command-projection-delta.test.ts`
Expected: FAIL — `diffProjection is not a function`.

- [ ] **Step 5: Implement `diffProjection`, `applyProjectionDelta`; wire SSE and `useSideProjection`**, затем `npx vitest run services/kshvi/tests/command-projection-delta.test.ts apps/editor/tests/kshvi-command-room.test.tsx` — PASS.

- [ ] **Step 6: Re-run the measurement for the breached budget**

Run: `node scripts/command-soak.mjs --phase duration 2>&1 | grep -E "^(ok|FAIL)"`
Expected: все строки `ok:`.

- [ ] **Step 7: Commit**

```bash
git add -A services/kshvi apps/editor scripts
git commit -m "КШВИ: бюджеты производительности трёх окон выполнены на восьми часах показа"
```

(в сообщение — три измеренных числа на окно; если кода не менялось, пустой коммит не делается.)

---

### Task 11: Таблица приёмки 1:1, крючки окон и помощник сценариев

**Files:**
- Create: `apps/editor/tests/kshvi-command-acceptance-table.test.ts`
- Create: `apps/editor/tests/helpers/command-room-driver.ts`, `apps/editor/tests/helpers/command-selectors.ts`
- Modify: корень каждого из трёх окон комнаты (часть 08) — атрибуты `data-command-screen` (`1`, `2`, `3`), `data-command-tick`, `data-command-checkpoint`, `data-command-status`
- Test: `apps/editor/tests/kshvi-command-hooks.test.tsx`

**Interfaces:**
- Consumes: `buildShowcaseExercise` (задача 4), `SideProjection` (часть 02), экраны частей 08–11
- Produces:
  - `type RoomPages = Readonly<{ main: Page; screen2: Page; screen3: Page }>`
  - `function loginAsCommander(page: Page): Promise<void>`; `function openRoom(context: BrowserContext, options: Readonly<{ exerciseTitle: string; mode: CommandMode; side?: 'red' | 'blue' }>): Promise<RoomPages>` — выбор режима, вход, окна 2 и 3 через `context.waitForEvent('page')`, размер каждого 1920×1080
  - `function readClock(page: Page): Promise<Readonly<{ screen: 1 | 2 | 3; tick: number; checkpoint: number; status: string }>>` — из атрибутов корня
  - `function sideProjection(request: APIRequestContext, ref: Readonly<{ exerciseId: string; sessionId: string }>, side: string): Promise<SideProjection>`
  - `function assembleDecision(pages: RoomPages, spec: Readonly<{ area: StaffAreaId; actionTypeId: string; unitIds?: readonly string[]; pickOnMap?: LonLat; resourceShare?: number; startInMinutes?: number }>): Promise<string>` — возвращает `decisionId`; вводит клавиатурой и мышью, как человек: `Alt+N` области, список типа, силы, указание на карте окна 2, ползунок ресурса, шкала срока
  - `function visibleStrings(page: Page): Promise<string>` — текст, `aria-label`, `title`, `placeholder` всех узлов, кроме подписи авторства карты
  - `SELECTORS` в `command-selectors.ts` — единственное место, где тесты знают разметку частей 08–12 (показатели, графики, секции, панели областей, панель командующего, конструктор, прогноз, исполнимость, разбор)
  - `const ACCEPTANCE_SPEC_PATH`, формат идентификатора теста — `П20.<номер>: …` (например `П20.6а: …`)

- [ ] **Step 1: Write the failing tests**

`kshvi-command-acceptance-table.test.ts` — сверка по тексту спецификации:

```ts
const spec = readFileSync('docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md', 'utf8');
const section20 = spec.split('## 20. Приёмка для показа')[1]!.split('## 21.')[0]!;
const specIds = [...section20.matchAll(/^(\d+[а-я]?)\. /gmu)].map(match => match[1]!);
const testIds = ['kshvi-command-showcase.spec.ts', 'kshvi-command-two-teams.spec.ts']
  .flatMap(file => [...readFileSync(`apps/editor/tests/${file}`, 'utf8').matchAll(/test\('П20\.(\d+[а-я]?): /gu)].map(match => match[1]!));

it('в разделе 20 семнадцать пунктов, включая 6а и 6б', () => {
  expect(specIds).toEqual(['1', '2', '3', '4', '5', '6', '6а', '6б', '7', '8', '9', '10', '11', '12', '13', '14', '15']);
});
it('каждому пункту раздела 20 есть тест, лишних тестов нет', () => {
  expect([...new Set(testIds)].sort()).toEqual([...specIds].sort());
});
it('пункты 1, 12 и 14 покрыты в обоих режимах', () => {
  for (const id of ['1', '12', '14']) for (const file of [showcase, twoTeams]) expect(idsIn(file)).toContain(id);
});
```

`kshvi-command-hooks.test.tsx` — каждое окно (`?kshviCommandScreen=2|3` и главное) отрисовано на проекции эталона: корень имеет `data-command-screen`, `data-command-tick` равен `clock.tick` проекции, `data-command-checkpoint` равен `clock.checkpointIndex`, `data-command-status` — `RUNNING` или `COMPLETED`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-acceptance-table.test.ts apps/editor/tests/kshvi-command-hooks.test.tsx`
Expected: FAIL — нет файлов `kshvi-command-showcase.spec.ts`, нет атрибутов окон.

- [ ] **Step 3: Add the root attributes to the three windows**, написать `command-selectors.ts` и `command-room-driver.ts` (селекторы — по разметке частей 08–12, найденной `rg`; все остальные задачи этой части знают разметку только через `SELECTORS`).

- [ ] **Step 4: Run `kshvi-command-hooks.test.tsx` to verify it passes**

Run: `npx vitest run apps/editor/tests/kshvi-command-hooks.test.tsx`
Expected: PASS. Тест таблицы остаётся красным до задач 12 и 13 — это его назначение.

- [ ] **Step 5: Commit**

```bash
git add apps/editor
git commit -m "КШВИ: крючки окон, помощник сценариев приёмки и сверка таблицы с разделом 20"
```

---

### Task 12: Приёмка 1 — «Команда против компьютера» от входа до разбора

**Files:**
- Create: `apps/editor/tests/kshvi-command-showcase.spec.ts`

**Interfaces:**
- Consumes: помощник и селекторы (задача 11); `buildShowcaseExercise` вариант `E2E` (задача 4); `COMMAND_INDICATORS`, `ACTION_TYPES`, `STAFF_AREAS` (части 01, 04); `findLatinTokens`, `findForbiddenWords` (задача 6)
- Produces: сценарий `П20.*` для режима `TEAM_VS_COMPUTER`; запуск `KSHVI_BASE_URL=http://127.0.0.1:5173 npx playwright test apps/editor/tests/kshvi-command-showcase.spec.ts --reporter=line --workers=1`

Устройство: `test.describe.serial`, один бой на всю группу; `beforeAll` собирает учение командой `npm run command:showcase -- --variant e2e` (вариант `E2E`: `tempo 240`, шаг часов 100 мс, весь бой около 18 минут, точка каждые 75 секунд, прорыв плотины гарантирован), открывает комнату в режиме «Команда против компьютера». Таймаут группы — 30 минут. Стенд — `KSHVI_DEVELOPMENT_AUTH=1`, реальный каталог атласов (`KSHVI_SHOWCASE_ATLAS` фиксирует набор). После каждого теста `afterEach` вызывает `assertCleanScreens(pages)` — языковая проверка и непустота панелей на трёх окнах. Тесты идут в порядке боя; порядок и номера пунктов:

| Пункт 20 | Тест | Что утверждает |
|---|---|---|
| 1. Режим выбран до боя; во втором режиме две комнаты не видят друг друга | `П20.1: режим выбирается до боя` | до выбора режима экранов нет, кнопка «Войти в комнату» недоступна; после выбора `Команда против компьютера` — доступна; в ответе проекции нет поля режима чужой стороны |
| 2. Три экрана одновременно и синхронно | `П20.2: три окна показывают одну операцию` | три страницы 1920×1080; `readClock` по трём окнам различается не более чем на 1 шаг, через 5 с — тоже; после перезагрузки окна 3 его `tick` не меньше прежнего и сравнялся с остальными за 5 с (Review Focus общего плана) |
| 3. Первая секунда открыта на заготовленном сценарии своей стороны | `П20.3: первая секунда — своя сторона сценария` | при `tick ≤ 2`: `clock.now === scenario.time.startAt`; число своих сил на карте равно числу сил своей стороны в сценарии; в проекции нет чужих сил, `isFalse`, `agent.intent`, событий позже `clock.now`; показатели плана заполнены |
| 4. Экран 1: ≥ 40 показателей и 24 графиков пяти видов, план против факта, прогнозы | `П20.4: экран показателей полон` | `[data-indicator-id]` ≥ 40, все `id` из `COMMAND_INDICATORS`; графиков ≥ 24, различных видов ≥ 5; есть график с планом и фактом; есть полоса прогноза; у каждого числа единица, неизвестное — «неизвестно» |
| 5. Карта «Карты и погоды», насыщенный лист, непрерывное движение | `П20.5: карта — местность атласа, лист движется` | плитки из `/environment/snapshots/…/atlas/<id атласа эталона>/tiles/` вернули 200; видны север, масштаб, легенда; за 30 с положение хотя бы одной колонны на экране изменилось; за 3 с карта выдала не меньше 20 кадров; включение и выключение слоя «Небо» меняет отрисовку |
| 6. Экран 3: секции со сроками, вариантами, прогнозом, столкновениями, доведением | `П20.6: секции экрана решений` | секций ≥ 5, у каждой срок; секции упорядочены по срочности (срок не убывает вдоль списка); после сборки двух вариантов в одной секции видны оба с прогнозом; два решения на один ресурс — виден признак столкновения; статус доведения — одно из русских значений |
| 6а. Работает вся команда на трёх телевизорах с одной клавиатурой и мышью | `П20.6а: команда работает на одной мыши` | на окне 3 одновременно видны панели всех областей из `scenario.staffAreas` (8); `Alt+1…Alt+8` переводит фокус; недособранное решение области «Огневое поражение» (тип, силы) сохраняется после `Alt+3`, сборки в другой области и возврата, поля прежние, в проекции оба `DRAFT`; за пять контрольных точек в каждой области хотя бы в 4 из 5 замеров есть открытая секция или поток; панель командующего хотя бы раз показывает столкновение или пришедшее от офицера решение |
| 6б. Конструктор: тип, силы, карта, срок, ресурс, прогноз, исполнимость; текстовых полей нет | `П20.6б: решение собирается конструктором` | на трёх окнах нет `input[type=text]`, `textarea`, `[contenteditable]`; в конструкторе есть список типов, силы, указание на карте окна 2 (сообщения `pickOnMap` → `picked`), шкала срока, ползунок ресурса, блок прогноза с вероятностью в `%`, блок исполнимости; при нехватке ресурса исполнимость называет препятствие по-русски |
| 7. Контрольные точки приносят время, пачку нового и сломанный план | `П20.7: контрольная точка приносит всё сразу` | на переходе `checkpoint` n → n+1: `clock.now` вырос не меньше чем на 300 оперативных минут; новых донесений не меньше 5; хотя бы одно донесение противоречит предыдущему; панель точки называет хотя бы одну сорванную задачу или показатель; все три окна показывают новую точку в пределах 1 шага |
| 8. Поток событий между точками | `П20.8: поток идёт между точками` | между двумя точками приходят не меньше 10 новых событий и донесений с различными `at`, по SSE окна 1 |
| 9. Небо давит постоянно | `П20.9: небо давит весь бой` | в каждом из замеров по ходу боя в `sky` есть район плотности «высокая» или «насыщенная»; показатель плотности беспилотников известен и больше нуля; слой неба включён по умолчанию |
| 10. Событие большого размера переписывает лист, показатели и секции | `П20.10: прорыв плотины на всех экранах сразу` | в одном шаге часов: на карте появилась зона затопления (`terrain.zones`) и отметка нового; показатель «затопленные районы» стал больше нуля; появилась или изменилась секция области «Инженерное обеспечение и защита от последствий катастроф»; все три окна показали событие с разницей не больше 1 шага |
| 11. МПС видимо срывает план | `П20.11: МПС срывает план` | в сводке отклонений есть причина «Морально-психологическое состояние»; хотя бы у одной своей единицы диапазон «Сниженное» или «Критическое» виден на карте |
| 12. Противник создаёт напряжение | `П20.12: агенты дерзки` | по ходу боя в донесениях и событиях своей стороны не меньше 3 действий противника; после боя в разборе записано не меньше 3 замыслов агентов (`agent.intent`) |
| 13. Необратимое, недоведённое, решение по устаревшему сведению | `П20.13: необратимое, недоведённое и устаревшее` | решение необратимого типа принято, отмена отклонена русским сообщением; решение единице с `comms: 'LOST'` получило «Не доведено»; решение по цели из сведения старше 60 оперативных минут помечено «по устаревшему сведению» в разборе |
| 15. Нигде нет английских состояний, пустых панелей, схемы вместо карты | `П20.15: чистота экранов` | в 20 замерах по ходу боя: `findLatinTokens` и `findForbiddenWords` пусты на трёх окнах; каждая панель непуста; на холсте карты не меньше 200 различных цветов и ненулевой разброс — не плоская схема; на карте есть источник плиток атласа эталона |
| 14. Разбор открывает скрытое и разбирает решения | `П20.14: разбор после боя` | `GET …/command/debrief` до `COMPLETED` отвечает ошибкой, после — успешно; на трёх окнах конструктор исчезает, видны панели разбора; открыто скрытое: замыслы агентов, истинное положение, ложные донесения (≥ 1); точки перелома ≥ 1; по каждому решению указано, кто собрал и кто принял, прогноз против исхода; доведение с ценой; МПС; после перезагрузки разбор открывается из архива |

Порядок строк таблицы — порядок выполнения; пункт 14 выполняется последним, потому что бой кончается по условиям сценария.

- [ ] **Step 1: Write the spec skeleton** — группа, `beforeAll`, `afterEach(assertCleanScreens)`, семнадцать тестов `test('П20.N: …')`; каждый пишется целиком по строке таблицы, без пустых заготовок и `test.fixme`.

Образец одного теста:

```ts
test('П20.10: прорыв плотины на всех экранах сразу', async () => {
  const seen = await waitForEvent(fight, { kind: 'DAM_BREACH', timeoutMs: 15 * 60_000 });
  const { before, after } = seen.projections;                                  // проекции в шагах до и после события
  expect(after.terrain.zones.some(zone => zone.kind === 'FLOOD')).toBe(true);
  expect(indicator(after, 'terrain.flooded-areas')!.value).toBeGreaterThan(indicator(before, 'terrain.flooded-areas')!.value ?? 0);
  expect(changedSections(before, after).some(section => section.area === 'ENGINEERING_AND_PROTECTION')).toBe(true);
  const ticks = await Promise.all([fight.pages.main, fight.pages.screen2, fight.pages.screen3].map(page => tickWhenVisible(page, SELECTORS.event('DAM_BREACH'))));
  expect(Math.max(...ticks) - Math.min(...ticks)).toBeLessThanOrEqual(1);
});
```

- [ ] **Step 2: Run the spec against the stack to verify it passes**

Run: `KSHVI_DEVELOPMENT_AUTH=1 npm run dev:services` (фон), `npm run command:showcase -- --variant e2e`, затем `KSHVI_BASE_URL=http://127.0.0.1:5173 npx playwright test apps/editor/tests/kshvi-command-showcase.spec.ts --reporter=line --workers=1 2>&1 | tail -15`
Expected: `17 passed` (все семнадцать пунктов раздела 20 в режиме против компьютера). Любое падение — дыра по пункту 99: чинится в части-владельце экрана (сначала регрессионный vitest-тест, затем исправление), сценарий не ослабляется. Чтобы не ждать бой при отладке одного пункта: `--grep "П20.6"` на уже идущем бое (`KSHVI_REUSE_FIGHT=<exerciseId>` в `beforeAll`).

- [ ] **Step 3: Remove everything that looks like a no-decision situational centre or a training schema** (этап 99): по результатам теста `П20.6` и `П20.15` просмотреть снимками окон три экрана и убрать любой заполнитель, панель без выбора или прямоугольную схему; убранное фиксируется отдельным коммитом с перечнем в сообщении.

- [ ] **Step 4: Commit**

```bash
git add apps/editor/tests/kshvi-command-showcase.spec.ts
git commit -m "КШВИ: приёмка показа — команда против компьютера от входа до разбора"
```

---

### Task 13: Приёмка 2 — «Команда против команды» в двух окружениях браузера

**Files:**
- Create: `apps/editor/tests/kshvi-command-two-teams.spec.ts`

**Interfaces:**
- Consumes: те же, что в задаче 12; режим `TEAM_VS_TEAM`; два `BrowserContext` (отдельные хранилища и `BroadcastChannel` — две комнаты в двух сетях)
- Produces: тесты `П20.1`, `П20.12`, `П20.14` для режима двух команд; запуск `KSHVI_BASE_URL=http://127.0.0.1:5173 npx playwright test apps/editor/tests/kshvi-command-two-teams.spec.ts --reporter=line --workers=1`

Устройство: `test.describe.serial`, учение варианта `E2E`, режим `TEAM_VS_TEAM`; контекст `blue` входит стороной `blue`, контекст `red` — стороной `red`, оба открывают по три окна.

| Пункт 20 | Тест | Что утверждает |
|---|---|---|
| 1 (второй режим) | `П20.1: две комнаты не видят друг друга` | проекция `blue` не содержит ни одного идентификатора сил, решений и секций `red` и наоборот, нет `isFalse` и `agent.intent`; запрос `blue` проекции стороны `red` отклонён; сообщение шины `highlightIndicators` в комнате `blue` не меняет подсветку в комнате `red`; ни на одном из шести окон нет названия чужой комнаты или режима чужой стороны |
| 12 (живая команда) | `П20.12: решение живой команды приходит последствием с опозданием` | `blue` принимает решение об ударе по скоплению `red`; до расчётного момента доведения в проекции `red` нет ни события, ни контакта от этого удара; после — есть, с опозданием не меньше задержки доведения решения, без поля решения `blue`; в журнале стороны живой команды нет ни одного `agent.intent`; отключение окон `blue` (закрытие контекста) не останавливает бой `red`, силы `blue` продолжают последние решения |
| 14 (две команды рядом) | `П20.14: разбор обеих сторон рядом` | после `COMPLETED` обе комнаты открывают разбор; у `blue` и `red` разбор показывает обе стороны рядом: решения и скрытое чужой стороны открыты впервые; число решений каждой стороны совпадает с журналом; повторный запрос разбора возвращает тот же результат без новых случайностей (равенство тел) |

- [ ] **Step 1: Write the three tests** по таблице (каждый целиком, с утверждениями из строки).

- [ ] **Step 2: Run the spec to verify it passes; run the table test**

Run: `KSHVI_BASE_URL=http://127.0.0.1:5173 npx playwright test apps/editor/tests/kshvi-command-two-teams.spec.ts --reporter=line --workers=1 2>&1 | tail -8 && npx vitest run apps/editor/tests/kshvi-command-acceptance-table.test.ts`
Expected: `3 passed`; тест таблицы — PASS (17 пунктов раздела 20 покрыты 1:1, пункты 1, 12 и 14 — в обоих режимах).

- [ ] **Step 3: Commit**

```bash
git add apps/editor/tests/kshvi-command-two-teams.spec.ts
git commit -m "КШВИ: приёмка показа — команда против команды в двух комнатах"
```

---

### Task 14: Описание системы, снимки экранов, база знаний и выжимка модели

**Files:**
- Create: `scripts/command-screens.mjs`
- Create: `docs/img/command-mode-select.jpg`, `command-screen-indicators.jpg`, `command-screen-map.jpg`, `command-screen-decisions.jpg`, `command-commander-panel.jpg`, `command-constructor.jpg`, `command-variants-compare.jpg`, `command-major-event.jpg`, `command-debrief-timeline.jpg`, `command-debrief-hidden.jpg`, `command-debrief-decisions.jpg`, `command-two-teams-debrief.jpg`
- Modify: `docs/system.md` (новый раздел 2.2 вместо промежуточного абзаца и подписей прежнего пульта), `docs/system.pdf`, `docs/system.docx`, `packages/knowledge/data/seed.json`, `packages/knowledge/data/model-index.json`, `docs/norms-check.md` — только если соответствующие команды дали разницу
- Modify: `package.json` (`"command:screens": "node scripts/command-screens.mjs"`)
- Test: `packages/kshvi/tests/command-docs.test.ts`

**Interfaces:**
- Consumes: бой варианта `E2E` из задачи 12 и помощник задачи 11 (скрипт снимков повторяет вход и сборку решения тем же способом, на `.mjs` — отдельным кратким кодом по образцу `scripts/kshvi-workspace-screens.mjs`)
- Produces: раздел `### 2.2. Проведение КШВИ: командный пункт` в конце раздела 2 `docs/system.md` (перед `## 3.`)

Состав раздела 2.2 (один раздел, подразделы жирным шрифтом, без дат и служебных названий): назначение и отличие от переигровки; режимы и роли; три экрана и один стол (клавиши `Alt+1…Alt+8`, `Alt+0`, `Alt+F1…Alt+F3`, `Alt+M`); экран показателей (минимум 40 показателей, 24 графика пяти видов); карта на движке «Карты и погоды» и слои; экран решений, секции, конструктор; время и контрольные точки; современная война и события большого размера; МПС; агенты и две команды; единый язык, единицы, знаки, цвет (таблица пяти смыслов с глифами) и звук (таблица пяти сигналов); разбор; эталонный сценарий на реальной местности и порядок подбора атласа (требования из `SHOWCASE_ATLAS_REQUIREMENTS`, причины неготовности); бюджеты производительности и скрипт замера; таблица приёмки «пункт 20 → тест» (17 строк); памятка оператора показа (задача 15). Устаревшее убирается: абзац о рабочем месте руководителя с паузой и «служебной картой по снимку фиксации» (раздел 2, вкладка «Проведение»), подпись «Рабочее место руководителя КШВИ», подпись «Электронный посредник и перехват управления», если экран исчез; ссылки на номера разделов проверить.

- [ ] **Step 1: Write the failing test** в `packages/kshvi/tests/command-docs.test.ts`

```ts
const doc = readFileSync('docs/system.md', 'utf8');
const section = doc.split('### 2.2. Проведение КШВИ: командный пункт')[1]?.split('\n## 3.')[0] ?? '';
it('раздел 2.2 есть и не пуст', () => expect(section.length).toBeGreaterThan(4000));
it('в разделе нет дат и служебных названий', () => {
  expect(section).not.toMatch(/\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{2}\.\d{4}|ассистент|superpowers/i);
});
it('в разделе нет кодов состояний вместо русских подписей', () => expect(findLatinTokens(section.replace(/`[^`]*`/g, ''))).toEqual([]));
it('каждый снимок command-*.jpg из раздела существует и каждый такой файл подписан', () => {
  const referenced = [...section.matchAll(/img\/(command-[a-z-]+\.jpg)/g)].map(match => match[1]!);
  const onDisk = readdirSync('docs/img').filter(name => name.startsWith('command-'));
  expect(referenced.sort()).toEqual(onDisk.sort());
  for (const name of referenced) expect(section).toMatch(new RegExp(`img/${name}\\)\\s*\\n\\n\\*[^*]+\\*`));
});
it('промежуточный абзац прежнего пульта убран', () => {
  expect(doc).not.toContain('служебную карту по снимку фиксации');
  expect(doc).not.toContain('Рабочее место руководителя КШВИ');
});
it('таблица приёмки содержит все пункты раздела 20', () => {
  for (const id of ['1', '2', '3', '4', '5', '6', '6а', '6б', '7', '8', '9', '10', '11', '12', '13', '14', '15']) expect(section).toMatch(new RegExp(`\\| ${id} \\|`));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/kshvi/tests/command-docs.test.ts`
Expected: FAIL — раздела 2.2 нет.

- [ ] **Step 3: Write `scripts/command-screens.mjs`** — Playwright, окно 1440×900, JPEG качества 88, на стенде с боем варианта `E2E`; после выхода каждого кадра ждёт 200 мс; кадры: выбор режима; экран показателей; карта; экран решений с панелями областей; панель командующего; конструктор с прогнозом; сравнение вариантов; момент прорыва плотины (на карте, в показателях, в секциях); разбор — ход по точкам, открытое скрытое, решения; разбор двух команд рядом.

- [ ] **Step 4: Take the screenshots**

Run: `KSHVI_PREVIEW_URL=http://127.0.0.1:5173 node scripts/command-screens.mjs`
Expected: двенадцать строк `Снимок: docs/img/command-….jpg`. Просмотреть только эти двенадцать и только на сомнение в вёрстке (AGENTS.md).

- [ ] **Step 5: Write section 2.2 in `docs/system.md`**; подпись курсивом под каждым снимком описывает то, что на нём действительно видно; удалить устаревшие абзацы и снимки прежнего пульта, на которые больше нет ссылок (`rg -n "modern-kshvi-conduct|kshvi-conduct-empty|modern-kshvi-agent" docs/system.md`: файл удаляется из `docs/img/`, только если ссылок не осталось).

- [ ] **Step 6: Run the docs test, then the generators**

Run: `npx vitest run packages/kshvi/tests/command-docs.test.ts && CHROMIUM_PATH=… npm run docs:system 2>&1 | tail -3`
Expected: PASS; `docs/system.pdf` и `docs/system.docx` пересобраны.

- [ ] **Step 7: Refresh the knowledge base, model index, norms report**

Run: `npm run kb:seed 2>&1 | tail -2 && npm run model:index 2>&1 | tail -2 && npm run sim:norms -- --doc docs/norms-check.md 2>&1 | tail -3 && git status --short packages/knowledge docs/norms-check.md`
Expected: часть II описания и код модели в этой части не менялись — `seed.json` и `model-index.json` без разницы, `docs/norms-check.md` без разницы; разница в любом из них означает, что предыдущая часть пропустила обновление — зафиксировать её в этом коммите и назвать в сообщении. Новых правил модели эта часть не вводит; бюджеты производительности — не правила модели.

- [ ] **Step 8: Commit**

```bash
git add docs/system.md docs/system.pdf docs/system.docx docs/img scripts/command-screens.mjs package.json packages/kshvi/tests/command-docs.test.ts packages/knowledge docs/norms-check.md
git commit -m "КШВИ: описание проведения, снимки экранов и разбора, обновлены база знаний и выжимка модели"
```

---

### Task 15: Памятка оператора показа в описании системы

**Files:**
- Modify: `docs/system.md` (подраздел «Памятка оператора показа» внутри 2.2), `docs/system.pdf`, `docs/system.docx`
- Test: `packages/kshvi/tests/command-docs.test.ts` (дополнить)

**Interfaces:**
- Consumes: команды задач 4, 9, 14; сообщения неготовности из задач 1, 3, 4. Отдельного файла памятки не создаётся — AGENTS.md держит описание в одном `docs/system.md`.

Содержание памятки (нумерованные шаги, одна команда на шаг, ожидаемый результат в конце каждого):

1. Подготовка стенда: закрытый контур, три телевизора не меньше 1920×1080 в расширенном столе, одна клавиатура и мышь, браузер с разрешением звука; для двух команд — две комнаты в одной сети и один сервер.
2. Каталог атласов: в разделе «Карта и погода» подготовлен район с векторной картой (реки, дороги), рельефом и, желательно, покровом, стороны района от 120 до 700 км; проверка `npm run command:showcase -- --check` печатает набор или русскую причину неготовности (текст причин приведён в таблице памятки).
3. Сборка и запечатывание эталона: `npm run command:showcase -- --variant show`; результат — идентификатор учения.
4. Предпоказная проверка: полная приёмка (`npx playwright test apps/editor/tests/kshvi-command-showcase.spec.ts apps/editor/tests/kshvi-command-two-teams.spec.ts --reporter=line --workers=1`) и замер (`npm run command:soak`) на машине стенда; бюджеты: сообщение шага до 200 КБ, рост кучи до 50 МБ в час показа, 95-й процентиль кадра до 33 мс.
5. Вход: открыть учение из библиотеки, выбрать режим, при двух командах — сторону; нажать первым жестом любую кнопку комнаты (разблокирует звук); растащить окна 2 и 3 на второй и третий телевизоры.
6. Во время боя: пауза и скорость недоступны; техническая остановка — только ролью технической эксплуатации вне комнаты, в разборе отмечается как перерыв; отключившееся окно возвращается в текущий момент само после перезагрузки страницы; звук выключается кнопкой в шапке или `Alt+M`.
7. После боя: разбор открывается сам; сохранение в архив, реплей и экспозиция — из библиотеки.
8. Если пункт приёмки не прошёл: показ не проводится; чинится часть-владелец, этапы продолжаются со 102-го.

- [ ] **Step 1: Extend the failing test**

```ts
it('памятка оператора: шаги с командами и причинами неготовности', () => {
  const note = section.split('Памятка оператора показа')[1] ?? '';
  for (const command of ['npm run command:showcase -- --check', 'npm run command:showcase -- --variant show', 'npm run command:soak', 'kshvi-command-showcase.spec.ts', 'kshvi-command-two-teams.spec.ts'])
    expect(note).toContain(command);
  expect(note).toContain('В каталоге атласов нет векторного набора. Подготовьте район в разделе «Карта и погода»');
  expect(note).toContain('Для набора «');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/kshvi/tests/command-docs.test.ts`
Expected: FAIL — памятки нет.

- [ ] **Step 3: Write the runbook subsection in `docs/system.md`** по содержанию выше; в таблицу причин вынести дословно четыре причины задачи 1 и три причины задачи 3.

- [ ] **Step 4: Run test and rebuild documents**

Run: `npx vitest run packages/kshvi/tests/command-docs.test.ts && CHROMIUM_PATH=… npm run docs:system 2>&1 | tail -3`
Expected: PASS; PDF и Word пересобраны.

- [ ] **Step 5: Commit**

```bash
git add docs/system.md docs/system.pdf docs/system.docx packages/kshvi/tests/command-docs.test.ts
git commit -m "КШВИ: памятка оператора показа в описании системы"
```

---

### Task 16: Финальная проверка всей ветки

**Files:**
- Нет новых файлов; правки допускаются только для найденных дыр (каждая — своим коммитом с регрессионным тестом).

**Interfaces:**
- Consumes: всё из задач 1–15.

- [ ] **Step 1: Typecheck and the whole unit suite**

Run: `npm run typecheck 2>&1 | tail -3 && npm test 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: ошибок типов нет; `FAIL` нет; тесты таблицы приёмки, осиротевшего кода, языка, палитры, звука, документов и замера — в числе пройденных.

- [ ] **Step 2: Production build**

Run: `npm run build 2>&1 | tail -4`
Expected: сборка без ошибок.

- [ ] **Step 3: Existing browser regression (nothing earlier broke)**

Run: `KSHVI_BASE_URL=http://127.0.0.1:5173 npx playwright test apps/editor/tests/kshvi-library.spec.ts apps/editor/tests/kshvi-workspaces.spec.ts apps/editor/tests/kshvi-replay.spec.ts apps/editor/tests/kshvi-exposition.spec.ts apps/editor/tests/kshvi-full-navigation.spec.ts --reporter=line --workers=1 2>&1 | tail -4`
Expected: все прошли (команда — из `docs/release/kshvi/g5-functional-integration.json`); спецификации, которые часть 08 заменила комнатой, обновлены ею, здесь падать не должны.

- [ ] **Step 4: Full acceptance in both modes**

Run: `KSHVI_BASE_URL=http://127.0.0.1:5173 npx playwright test apps/editor/tests/kshvi-command-showcase.spec.ts apps/editor/tests/kshvi-command-two-teams.spec.ts --reporter=line --workers=1 2>&1 | tail -6`
Expected: `20 passed` (17 + 3), без повторов и пропусков.

- [ ] **Step 5: Full soak**

Run: `node scripts/command-soak.mjs --prepare --phase all 2>&1 | grep -E "^(ok|FAIL)"`
Expected: все строки `ok:`; код выхода `0`; три окна, 8 часов показа, бюджеты `< 200 KB`, `< 50 MB/час`, `< 33 ms`.

- [ ] **Step 6: Repository checklist from AGENTS.md**

Run: `git diff --stat main -- packages/voice scripts/voice-e2e.mjs | tail -1; npm run docs:system 2>&1 | tail -2; npm run kb:seed 2>&1 | tail -1; npm run model:index 2>&1 | tail -1; git status --short`
Expected: в голосовой части изменений нет (сквозная проверка голоса не затронута и не запускается); `docs/system.pdf`, `docs/system.docx`, `seed.json`, `model-index.json` не меняются при повторной сборке; рабочее дерево чистое (`outputs/` не коммитится).

- [ ] **Step 7: Commit only if Step 1–6 required fixes**

Если дыр не найдено — коммита нет, ветка готова к показу по памятке (этап 101 выполняют люди). Иначе каждая правка — отдельным коммитом `КШВИ: исправление по итогам финальной проверки — <что>` и повтор шагов 1–6 целиком.

---

## Самопроверка плана

- **Покрытие спецификации.** Раздел 15а (реальная местность, река, переправы, плотина, станция, обе стороны, оба режима, темп и точки) — задачи 1–4; раздел 16 (достоверность, воспроизводимость) — приёмка пунктов 3, 14 и повтор разбора в задаче 13; раздел 17 (язык, цвет, звук) — задачи 6–8; раздел 20 — таблицы задач 12–13 и сверка 1:1 в задаче 11; этап 97 — задачи 6–8; 98 — задачи 9–10; 99 — задачи 11–13; 100 — задачи 14–15; 101 — памятка задачи 15 и финал задачи 16.
- **Согласованность имён.** `ShowcaseTerrain` (задача 3) подходит под `ShowcaseTerrainInput` (задача 4); `ShowcaseVariant` с тремя значениями использован в задачах 4, 9, 12, 14; `COMMAND_BUDGETS` определён один раз (задача 9) и дословно повторяет бюджеты Global Constraints; идентификаторы тестов `П20.<номер>` совпадают с форматом проверки таблицы (задача 11).
- **Review Focus.** Пять строк закреплены тестами: замер и возврат окна — задачи 9–10; таблица 1:1 — 11; осиротевший код — 5; нет атласа — 1, 3, 4; звук — 8.
