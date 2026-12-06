# Часть 08. «Замысел» и потенциал в проведении — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** в проведении на экране 1 — лист «Замысел» (наш замысел, замысел противника, сопоставление и оценка, обновляемая по ходу боя) и плитка боевого потенциала на «Сводке» с развёрткой поверх экрана.

**Architecture:** оценка — чистые правила в модели (`packages/kshvi/src/command/planning/intent-assessment.ts`) по живой операции: принятый план стороны (`state.strikePlan`), решение обороны противника (`state.agents[enemy].mainEffort`), потенциалы и полоса удара. Сервис отдаёт её маршрутом `GET …/planning/intent`; потенциал для плитки — `GET …/command/potential` (для любого командного сеанса). Экран 1 опрашивает маршруты раз в 10 с (и при смене модельного часа). Развёртка — компонент `strike/PotentialBreakdown.tsx` (часть 07).

**Spec:** `docs/superpowers/specs/2026-12-05-kshvi-strike-planning-design.md` — «Проведение после выбора», «Боевой потенциал», решение «Замысел противника показывается полностью, с пометкой „по данным модели“». **Макет потенциала:** `.superpowers/sdd/2026-12-05-kshvi-strike-planning-07-screens/mockups/potential.html` (плитка «Сводки» и развёртка).

## Global Constraints
- Тексты оценки — по правилам из фактов модели, без внешних языковых моделей; русский; модельное время, без дат.
- Замысел противника — с пометкой «по данным модели» (истина допустима только здесь); потенциал противника на плитке — оценка разведки стороны (диапазон, достоверность), как на этапе нанесения.
- Боевой потенциал своей стороны на плитке совпадает с `sidePotential` (та же развёртка по стороне, что в планировании).
- Лист «Замысел» есть только у сеанса с принятым планом стороны; иначе листа нет.
- Проверки — только тесты задачи; снимки — часть 09.

## Review Focus
- Оценка не противоречит колонкам расчёта и самой обстановке (направление усилий, угадал/не угадал, соотношение на направлении).
- Опрос не нагружает сервер на показе (одна выборка на 10 с, без опроса на паузе чаще раза в 10 с), не течёт при смене вкладок.
- Плитка и развёртка не ломают существующую «Сводку» (раскладка, высота плиток, `StageScaler`).

---

### Task 1: Правила оценки замысла (модель)
**Files:** Create `packages/kshvi/src/command/planning/intent-assessment.ts` (+ экспорт в `index.ts`); Test `packages/kshvi/tests/command-planning-intent.test.ts`.
```ts
type IntentNote = Readonly<{ tone: 'good' | 'warn' | 'bad'; text: string }>;
type IntentAssessment = Readonly<{
  at: string;
  ours: { arrowLabel: string; phase: StrikePlan['phase']; dayLineTaken: boolean; remainingKm: number | null;
          strike: string[]; echelon: string[]; reserve: string[]; fires: string[] } ;
  theirs: { directionName: string | null; reasons: string[]; reserveCommitted: number; decidedAt: string | null } | null;
  ratio: { now: number | null; needed: number };
  notes: IntentNote[];
}>;
export function assessIntent(state: OperationState, sideId: string): IntentAssessment | null; // null — нет принятого плана стороны
```
Правила (каждое — одна фраза, только при наличии данных):
- угадал ли противник: направление основных усилий против направления, которое пересекает стрелка (как `enemy.guessed` в `variant-result.ts` — переиспользовать функцию, не копировать): «Противник ждёт удара на ‹X›, удар идёт на ‹Y›» (good) / «Противник угадал направление: основные усилия на ‹Y›» (bad);
- соотношение на направлении сейчас против нужного для прорыва (норматив прорыва — взять из нормативов модели, если есть; иначе допущение 3:1 строкой в `norms.json`): «Соотношение на направлении 1,8:1 при нужных 3:1 — нужен второй эшелон или огонь» (warn) / достаточно (good);
- огневая подготовка: подавленные до атаки позиции (по фазе плана и подавлению в полосе);
- резерв противника: введён ли и куда; если идёт к полосе — оценка времени выхода к рубежу задачи дня по скорости марша: «Резерв противника выйдет к рубежу через ~4 ч — к этому времени нужен второй эшелон» (warn);
- темп: остаток до рубежа и время до конца суток против текущего темпа: «Рубеж будет взят к 16:30» / «При нынешнем темпе рубеж до конца суток не взять» (bad).
- [ ] Тесты на каждое правило (угадал/не угадал, соотношение ниже/выше, резерв идёт/не введён, темп успевает/не успевает) и `null` без плана. Норматив-допущение — строка в `packages/sim/data/rules/norms.json` (`modernEnvironment`) + тест нормативов. Commit — «Планирование удара: правила оценки замысла».

### Task 2: Маршруты замысла и потенциала (сервер)
**Files:** `services/kshvi/src/command/planning/planning-service.ts` (`intent(org, sessionId)`), `planning-routes.ts` (`GET …/planning/intent`, права и сторона — как у `GET …/planning`); `services/kshvi/src/command/command-routes.ts` (`GET …/command/potential?side=` — `projection:read`, сторона участника: свой потенциал `sidePotentialBreakdown` + оценка противника `estimateEnemy` + соотношение на направлении принятого плана, если он есть); клиент `apps/editor/src/modern/kshvi/kshvi-api.ts` (`planningIntent`, `commandPotential`); тесты `services/kshvi/tests/command-planning-routes.test.ts`, `command-routes.test.ts` (найти существующий файл маршрутов проведения), клиентский тест рядом с `kshvi-planning-api.test.ts`.
- [ ] Тесты: замысел — 404 без плана, ответ с планом; потенциал — своя сторона и оценка противника, чужая сторона — 403. Commit — «Планирование удара: маршруты замысла и потенциала».

### Task 3: Лист «Замысел» на экране 1
**Files:** `apps/editor/src/modern/kshvi/command/indicators/PageTabs.tsx` (`PageId` + `'INTENT'` «Замысел» — только если у сеанса есть замысел), где строятся листы (`Dashboard.tsx` / `IndicatorOverview.tsx` / `SituationPages.tsx` — найти, кто рендерит `SITUATION`/`TASKS`), Create `command/indicators/IntentPage.tsx`; тест `apps/editor/tests/kshvi-command-intent.test.tsx`.
- Три блока: «Наш замысел» (стрелка «Вар. N», фаза, задача дня и остаток, ударная группировка / второй эшелон / резерв / огонь), «Замысел противника — по данным модели» (направление усилий, причины, резерв), «Сопоставление и оценка» (заметки с отметкой тона — значок и слово, не только цвет; время модели последнего пересчёта). Соотношение на направлении — строкой с нужным.
- Опрос `planningIntent` раз в 10 с, остановка при уходе с листа и размонтировании.
- [ ] Commit — «Планирование удара: лист «Замысел» в проведении».

### Task 4: Плитка потенциала на «Сводке» и развёртка; описание
**Files:** `command/indicators/` (плитка в «Сводке» по образцу `IndicatorTile.tsx`/`ChartCard.tsx`), Create `command/indicators/PotentialTile.tsx`, развёртка поверх экрана (диалог `shared/AccessibleCommandDialog.tsx` + `strike/PotentialBreakdown.tsx`); тест `apps/editor/tests/kshvi-command-potential.test.tsx`; `docs/system.md` — лист «Замысел» и плитка потенциала в разделе командной комнаты (без снимков — часть 09), `npm run docs:system`, `kb:seed`, `model:index` + их тесты.
- Плитка (макет `potential.html`): полосы своей стороны и противника (оценка — диапазон), соотношение на направлении, если есть план; нажатие — развёртка своей стороны (переключатель группы — вся сторона / ударная / второй эшелон, если есть план) и оценка противника по классам.
- [ ] Commit — «Планирование удара: плитка потенциала на «Сводке» и описание».
