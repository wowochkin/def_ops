# Часть 07. Экраны планирования — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** вкладка КШВИ «Планирование удара» на трёх экранах: выбор сценария и стороны → этап нанесения (раскладка C: слева наша сторона, в центре карта со стрелками, справа противник по оценке разведки) → расчёт с живыми экранами → этап результатов (раскладка B: слева колонки, в центре карта выбранного варианта, справа подробности и развёртка потенциала) → «Принять вариант и начать КШВИ» → проведение; в конце суток — обратно в планирование.

**Architecture:** экран 1 — содержимое вкладки в главном окне (`apps/editor/src/modern/kshvi/strike/`), он же единственный владелец состояния и вызовов API (часть 06: `planningStart/Get/SaveArrows/Compute/Accept`). Экраны 2 и 3 — окна механизма командной комнаты с новым режимом `mode: 'strike'` (`CommandWindowRef`, `command-windows.ts`, `main.tsx`); состояние приходит по шине `command-bus.ts` сообщениями `strike*`; действия окон (нарисована стрелка, выбран вариант) — сообщениями обратно в экран 1. Карта — `InitialMapCanvas` + свои слои по образцу `command/map/live-layers.ts`; рисование — `command/map/pick-session.ts`.

**Tech Stack:** React, TypeScript, MapLibre (через `InitialMapCanvas`), Vitest + @testing-library/react (`// @vitest-environment happy-dom`).

**Spec:** `docs/superpowers/specs/2026-12-05-kshvi-strike-planning-design.md` (раскладка, показатели, анти-цели). **Макеты (одобрены):** `.superpowers/sdd/2026-12-05-kshvi-strike-planning-07-screens/mockups/screens-layout.html` (этапы C и B), `…/mockups/potential.html` (потенциал и развёртка).

## Global Constraints
- Цвет — только сторона: все стрелки цветом своей стороны (`COMMAND_NEUTRAL.mapSideBlue/mapSideRed`, выбор через `isBlue`); варианты — номер в кружке у острия и подпись «Вар. N»; выбранный — сплошной жирный, остальные — тонкий пунктир.
- Заголовок карты нанесения: «Варианты направления главного удара — после расчёта выбирается один».
- Цифры противника на этапе нанесения — с пометкой «оценка разведки» (диапазон и достоверность); в колонках — из расчёта.
- Система не выбирает вариант: подсветка лучших значений и вывод одной фразой — да, выбор — оператор.
- Экраны не замерзают во время расчёта: ход каждого варианта виден (полоса времени модели у острия и в списке).
- Боевой потенциал — первая строка везде; развёртка — по нажатию.
- Тёмная тема и токены командной комнаты (`command-tokens.css`, `palette.ts`); русские тексты; без дат в интерфейсе, кроме модельного времени.
- Один монитор: экраны 2 и 3 — встроенными панелями (как `inline(2)/(3)` в `CommandRoom.tsx`).
- Проверки — только тесты задачи; снимки и описание — задача 8.

## Review Focus
- Анти-цели замысла (варианты не различаются цветом; стрелки читаются как варианты одного удара).
- Окна 2 и 3 после перезагрузки сами получают состояние (запрос `strikeHello` → ответ экрана 1).
- Двойной щелчок «Просчитать» / «Принять», закрытие окна посреди расчёта, ошибки 409/422 сервера — понятный текст, без зависания.
- Шина общая с командной комнатой — сообщения `strike*` не мешают проведению.

---

### Task 1: Данные для экранов на сервере
**Files:** `services/kshvi/src/command/planning/planning-service.ts` (`PlanningView`), `apps/editor/src/modern/kshvi/kshvi-api.ts` (типы), тест `services/kshvi/tests/command-planning-service.test.ts`.
Добавить в `PlanningView`:
- `own: { potential: number; byClass: Record<WeaponClass | 'personnel', number> }` — потенциал своей стороны (функции `potential/`).
- `dayTask: { line: LonLat[] | null; label: string | null }` — рубеж задачи дня стороны (как `dayTaskLine`; без стрелки — задача стороны с линией, если есть).
- `formations: Record<arrowId, { strike, echelon, reserve, fires: { id, name, position }[]; dayLine: LonLat[] | null }>` — `buildFormation` по каждой сохранённой стрелке без ошибок проверки (быстро, без расчёта).
- [ ] Тест: вид содержит потенциал, рубеж и построение по стрелке; стрелка с ошибкой проверки построения не имеет. Commit — «Планирование удара: данные экранов — свои силы, рубеж, построение».

### Task 2: Режим окон и шина планирования
**Files:** `command/room-types.ts` (`CommandWindowRef.mode?: 'command' | 'strike'`), `command/command-windows.ts` (параметр `kshviScreenMode=strike` в `commandWindowUrl`/`commandWindowRef`, Tauri `applyMainParams`), `src/main.tsx` (при `mode === 'strike'` монтировать `StrikeScreenWindow`), `command/command-bus.ts` (типы `strikeHello`, `strikeState`, `strikeDraw`, `strikeSelect`, `strikeBreakdown`); Create `strike/strike-sync.ts` — чистые функции состояния и привязка к шине; `strike/StrikeScreenWindow.tsx` (каркас: экран 2 / экран 3, «ожидание экрана 1»).
`strikeState` (экран 1 → все): `{ sessionId, sideId, stage: 'DRAW' | 'COMPUTING' | 'RESULTS', view, selectedArrowId, progress: Record<arrowId, VariantProgress>, notes: { arrowId, at, text }[] }`.
- [ ] Тесты (`apps/editor/tests/kshvi-strike-sync.test.ts`, `memoryCommandBus`): окно шлёт `strikeHello` — экран 1 отвечает текущим `strikeState`; URL с режимом разбирается и собирается; окно командной комнаты сообщения `strike*` игнорирует. Commit — «Планирование удара: режим окон и шина планирования».

### Task 3: Вкладка и экран 1 — нанесение
**Files:** `KshviView.tsx` (вкладка `strike` «Планирование удара» после «Проведения», только при `can('exercise:conduct')`), Create `strike/StrikePlanningTab.tsx`, `strike/StrikeDrawPanel.tsx`, `strike/strike.css`; тест `apps/editor/tests/kshvi-strike-tab.test.tsx`.
- Выбор сценария: запечатанные карточки с режимом `TEAM_VS_COMPUTER`; выбор стороны — `commandPlayableSides`; «Открыть планирование» → `planningStart` → состояние; незавершённое планирование этого сценария и стороны — тот же сеанс (сервер).
- Экран 1, нанесение: задача дня (рубеж), наши силы и боевой потенциал (нажатие — развёртка на экране 3, задача 7), список вариантов («Вар. N», кружок с номером, удалить, выбрать), ошибки проверки стрелок, «Просчитать» (2–4 стрелки без ошибок; во время расчёта — неактивна, ход по вариантам полосами).
- «Раскрыть экраны 2 и 3» (режим `strike`) и встроенные панели для одного монитора.
- Расчёт: `planningCompute` с событиями → `progress/notes` в `strikeState`; повторное нажатие невозможно; ошибка — текст.
- [ ] Тесты: выбор сценария и стороны вызывает `planningStart`; «Просчитать» неактивна при 1 стрелке и при ошибке; во время расчёта показан ход; по `done` — этап результатов. Commit — «Планирование удара: вкладка и экран нанесения».

### Task 4: Экран 2 — карта нанесения и карта варианта
**Files:** Create `strike/StrikeMapScreen.tsx`, `strike/strike-map-features.ts` (GeoJSON стрелок, бейджей, построения, полосы огня, зоны основных усилий, достигнутого рубежа); тесты `apps/editor/tests/kshvi-strike-map-features.test.ts` (чистые функции) и `kshvi-strike-map.test.tsx` (как `kshvi-command-map-engine.test.tsx`).
- Подложка и обстановка стороны — проекция стороны (`useSideProjection`, как `OperationMapScreen`).
- Нанесение: режим рисования (щелчки — точки, двойной щелчок — конец, `pick-session`), «Удалить»; готовая стрелка → `strikeDraw` в экран 1 → `planningSaveArrows`. Заголовок карты — по Global Constraints.
- Стрелки: цвет стороны; выбранная — сплошная жирная, остальные — тонкий пунктир; кружок с номером у острия и «Вар. N». Построение выбранной стрелки — условные знаки частей с обводкой по элементу (удар / второй эшелон / резерв / огонь) и рубеж задачи дня.
- Расчёт: у острия каждой стрелки полоса хода и модельное время.
- Результаты (выбранный вариант): стрелка, достигнутый рубеж (`achievedLine`), полоса огневого поражения штриховкой вдоль стрелки (± `PLANNING.fires.stripHalfWidthKm`), зона основных усилий обороны (`mainEffort.sectorCenter` + направление), подписи потенциалов ударной группировки и обороны на направлении. Щелчок по стрелке — `strikeSelect`.
- [ ] Commit — «Планирование удара: карта нанесения и карта варианта».

### Task 5: Экран 3 — противник по оценке разведки и ход расчёта
**Files:** Create `strike/StrikeEnemyPanel.tsx`; тест `apps/editor/tests/kshvi-strike-enemy.test.tsx`.
- Заголовок «Противник — оценка разведки»: потенциал диапазоном с достоверностью, по классам (`view.enemy.byClass` — добавить в вид, если задача 1 не вывела), число обнаруженных частей, заграждения и позиции обороны из проекции стороны, если есть.
- Во время расчёта — лента заметок хода по вариантам (`notes`).
- [ ] Commit — «Планирование удара: экран противника и ход расчёта».

### Task 6: Экран 1 — колонки сравнения
**Files:** Create `strike/StrikeColumns.tsx`; тест `apps/editor/tests/kshvi-strike-columns.test.tsx`.
- Над колонками — вывод одной фразой (`record.summary`). Колонка на вариант; строки по группам `VARIANT_ROWS` (подписи, единицы, подсказки); лучшее значение в строке подсвечено (`record.best`); отказавший вариант — колонка с причиной.
- Нажатие на колонку — выбор варианта (`strikeSelect`, перерисовка экранов 2 и 3); на строку потенциала — развёртка на экране 3 (`strikeBreakdown`).
- [ ] Commit — «Планирование удара: колонки сравнения».

### Task 7: Экран 3 — вариант подробно, развёртка, «Принять»
**Files:** Create `strike/StrikeVariantPanel.tsx`, `strike/PotentialBreakdown.tsx` (переиспользуется в части 08); тест `apps/editor/tests/kshvi-strike-variant.test.tsx`.
- Замысел варианта: ударная группировка, второй эшелон, резерв, огневая подготовка (из `view.formations`); оборона — куда и почему сосредоточилась (`mainEffort.reasons`), угадала ли; ход суток (`timeline`).
- Развёртка потенциала (макет `potential.html`): таблица по классам — в строю, коэффициент, вклад; поправки по шагам; итог и разница начала и конца суток; переключатели: сторона, начало/конец.
- «Принять вариант и начать КШВИ»: `planningAccept` → `writeRoomSide(sessionId, sideId)` → вкладка «Проведение» этого сеанса (как `completeCommandLaunch`), окна планирования закрываются, открываются окна командной комнаты.
- [ ] Commit — «Планирование удара: подробности варианта, развёртка потенциала, принятие».

### Task 8: Конец суток, снимки и описание
**Files:** `command/CommandRoom.tsx` (при паузе часов спросить `planningGet`; фаза `PLANNING` и `dayIndex > 1` → плашка «Сутки завершены — планирование следующих суток» с переходом на вкладку планирования этого сеанса); тест к комнате; `docs/system.md` (раздел интерфейса КШВИ: вкладка, два этапа, три экрана), снимки `docs/img/` (Playwright, 1440×900, JPEG): выбор сценария, нанесение (3 экрана), результаты (3 экрана), развёртка; `npm run docs:system`.
- [ ] Commit — «Планирование удара: возврат в планирование в конце суток, снимки и описание».
