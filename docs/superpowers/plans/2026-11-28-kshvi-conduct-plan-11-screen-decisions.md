# Часть 11. Экран 3: решения и конструктор — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** экран 3 командной комнаты показывает секции решений по срочности со сроком и необратимым моментом, даёт каждой области панель, а командующему — свою, и собирает решение конструктором без единого текстового поля: тип, силы, цель на карте экрана 2, срок, ресурс, риск, живой прогноз и исполнимость, сравнение до трёх вариантов, передача командующему отметками, принятие, правка, отклонение и возврат с границами, столкновения; одно серверное событие в ту же секунду обновляет секции, подсвечивает затронутое и даёт звуковой сигнал.

**Architecture:** вся логика — чистые модули `command/screens/decisions/model/` (срочность, состояние конструктора, границы, права, столкновения, варианты, разность проекций), проверяемые vitest без DOM; ввод-вывод — три маленьких порта (сохранение черновика командой `assemble` с задержкой, указание на карте и подсветка показателей по шине `def_ops.command`); компоненты — тонкая оболочка над ними. Источник истины — сервер: черновик хранится как `DRAFT`-решение, прогноз и исполнимость приходят в проекции стороны, клиент лишь сужает то, что разрешает сервер. Одна клавиатура и мышь: только нативные органы управления, сочетания `Alt+…` через `event.code`.

**Tech Stack:** TypeScript, React, Vitest + Testing Library (happy-dom), Playwright; `@def-ops/kshvi/command` (части 01–04), шина и проекция комнаты (часть 08).

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 5а.2–5а.7, 8.3, 7.4, 17; этапы 84–86е и 87 раздела 21).

**Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md` (раздел «Общие интерфейсы» — `DecisionSection`, `AssembledDecision`, `DecisionCommand`, `AreaBounds`, `CommandBus`, `ACTION_TYPES` — дословно).

## Входы от частей 01–08, которых нет в общем договоре

Части 01–08 считаются смерженными. Перед задачей 1 исполнитель находит имена одной командой и, если имя другое, меняет только адаптер `decisions-adapter.ts` (задача 12), не трогая остальной план:

- модуль решений части 04 и общая функция «сколько ресурса есть» (`resourcePool`) и «выход за границы» (`OUT_OF_BOUNDS`): `rg -n "NO_RESOURCE|OUT_OF_BOUNDS|export function applyDecisionCommand|forecast:" packages/kshvi/src/command/decisions`. Если части 04 экспортируют чистые функции расчёта пула ресурса и нарушения границ — задачи 3 и 4 берут их, а не копируют формулы;
- шина и подписка на проекцию (часть 08): `rg -n "export function (commandBus|useSideProjection)|export type CommandBus" apps/editor/src/modern/kshvi/command`; если `DecisionsScreen.tsx` уже есть как заглушка части 08 — задача 12 заменяет её;
- кто сейчас за пультом и какие области закреплены за офицером (распределение при входе в комнату, этап 10г): `rg -n "ownAreas|areaAssignment|staffAreas" apps/editor/src/modern/kshvi packages/kshvi/src/command services/kshvi/src`;
- общие клавиши комнаты `Alt+1…Alt+8`, `Alt+0`, `Alt+F1…F3`: `rg -n "Alt\+|altKey" apps/editor/src/modern/kshvi/command`. Если часть 08 перехватывает их выше экрана и шлёт `focusArea` по шине, экран только подписывается (задача 12).

## Global Constraints

- Приложение смотрят командой `npm run desktop:app` из корня репозитория. Отдельный `npm run dev` для просмотра комнаты не используется.
- Конструктор решения не содержит пустых текстовых полей: тип действия, силы, цель на карте, срок, ресурс, прогноз, исполнимость; органы ввода — кнопки-фишки, флажки, переключатели, ползунки, счётчики «− / +», выпадающие списки с фиксированными пунктами (спецификация 5а.5, 8.3, 20 п. 6б; общий план).
- Оборудование: три телевизора не меньше 1920×1080, одна клавиатура и мышь, сенсора нет; шрифты и цели рассчитаны на расстояние стола — высота кнопок, флажков и ползунков не меньше 48 px, шрифт текста не меньше 20 px (разделы 5а.2, 8, 17).
- Каждая цифра имеет единицу измерения; «неизвестно» не заменяется нулём: прогноз `null`, запас `null`, МПС `null` показываются словом «неизвестно» (раздел 2, общий план).
- Сервер — источник истины; клиент не объявляет решение принятым до подтверждения проекцией; прогноз, исполнимость, столкновения читаются из проекции (раздел 16).
- Язык интерфейса — русский; на экране нет английских подписей состояний (раздел 2).
- Основания передачи командующему — только отметки из `EscalationReason`: «срок истекает», «столкновение с другой областью», «выход за границы», «высокий риск потерь», «угроза стыку» (5а.5).
- Недособранное решение области живёт на сервере как `DRAFT`; передача мыши и переподключение окна ничего не теряют (5а.2, этап 86ж).
- Одно событие меняет три окна в одну секунду: экран 3 не имеет своей очереди «сначала новость, потом цифра» — только проекция (7.4, этап 87). Звук можно выключить (раздел 17): экран играет сигналы через порт, выключатель — в звуковом модуле части 13.
- Новое правило модели (коэффициенты риска и срока) — строка `packages/sim/data/rules/norms.json` с учебным допущением (AGENTS.md).
- Проверки во время работы — `npx vitest run <файл>`; перед коммитом задачи — `npm run typecheck 2>&1 | tail -3`; полный `npm test 2>&1 | grep -E "Test Files|Tests |FAIL"` — один раз в задаче 13. Коммиты на русском.

## Review Focus

- Ни на одном шаге конструктора, в меню передачи и отклонения, в редакторе границ нет `textarea`, `contenteditable` и `input` типов кроме `range`, `checkbox`, `radio` — тест сканирует отрисованные органы ввода (задачи 9, 11, 12).
- Офицер не может принять решение вне границ: кнопка «Принять» не отрисована, сочетание `Alt+A` ничего не отправляет, остаётся «Передать командующему» с отмеченным «Выходом за границы»; в чужой области — только просмотр (задачи 4, 11, 12).
- Конструктор проходится только мышью и клавиатурой: все органы нативные и достижимы по `Tab`, указание на карте имеет запасной выбор из списка на этом же экране (задачи 9, 12, 13).
- Неизвестное не становится нулём: прогноз `null`, запас хода `null`, МПС `null` — слово «неизвестно», полоса не рисуется (задачи 3, 10).
- Секция погасла или срок истёк, пока решение собиралось: черновик сохранён, «Принять» и «Передать» недоступны, сообщение названо по-русски (задачи 4, 12).
- Сервер отклонил или не принял сохранение черновика, либо ответы пришли не по порядку: локальное состояние не теряется, виден статус «Не сохранено — повторить», старый ответ не затирает новый (задача 6).

Каждая строка закреплена тестом в указанной задаче.

---

## Структура файлов

Корень: `apps/editor/src/modern/kshvi/command/` (часть 08).

- `audio-port.ts` — минимальный порт звука для части 13.
- `screens/DecisionsScreen.tsx` — экран 3: сборка, горячие клавиши, подписка на проекцию и шину.
- `screens/decisions/model/` — чистые модули: `labels.ts`, `section-model.ts`, `availability.ts`, `constructor-state.ts`, `bounds-check.ts`, `decision-actions.ts`, `conflicts.ts`, `variants.ts`, `geometry-options.ts`, `projection-diff.ts`, `shortcuts.ts`.
- `screens/decisions/ports/` — `draft-saver.ts`, `map-picker.ts`, `highlighter.ts`.
- `screens/decisions/` — компоненты: `controls.tsx`, `AreaStrip.tsx`, `SectionList.tsx`, `SectionDetail.tsx`, `Constructor.tsx`, `steps/*.tsx`, `ForecastPanel.tsx`, `CompareTray.tsx`, `CommanderPanel.tsx`, `ProposalQueue.tsx`, `ProposeMenu.tsx`, `RejectMenu.tsx`, `BoundsEditor.tsx`, `ConflictList.tsx`, `useDecisionsScreen.ts`, `decisions-adapter.ts`, `fixtures.ts` (общие образцы для тестов и предпросмотра), `decisions.css`, `preview.html`, `preview.tsx`.
- Тесты: `apps/editor/tests/kshvi-command-decisions-*.test.ts(x)`, `apps/editor/tests/kshvi-command-screen3.spec.ts`.

---

### Task 1: Опции решения, причина отклонения и их действие на прогноз (пакет и сервер)

Конструктору нужны два параметра, которых нет в общем договоре: срок исполнения («Когда») и уровень риска («Чем рискуем»), а отклонению — причина из фиксированного меню. Всё добавляется необязательными полями, существующие вызовы не ломаются. Если часть 04 уже содержит эти поля — задача сводится к проверке тестами.

**Files:**
- Modify: файл типов решений части 04 (`packages/kshvi/src/command/decisions/types.ts` или аналог из «Входов»): `options?: DecisionOptions` в `AssembledDecision` и в черновике `assemble`; `reason?: RejectReason` в `DecisionCommand` `reject`
- Create: `packages/kshvi/src/command/decisions/decision-options.ts`
- Modify: сборку прогноза в `applyDecisionCommand` для `assemble` — вызвать `applyDecisionOptions`; запись `reason` в `payload` факта `decision.rejected`
- Modify: `packages/sim/data/rules/norms.json` — строка `kshvi-decision-risk` в `modernEnvironment`
- Modify: проверку тела `DecisionCommand` в `services/kshvi/src/command/command-routes.ts`
- Test: `packages/kshvi/tests/command-decision-options.test.ts`, `services/kshvi/tests/command-decision-options-http.test.ts`

**Interfaces:**
- Consumes: `DecisionForecast`, `AssembledDecision`, `DecisionCommand`, `applyDecisionCommand` (часть 04)
- Produces (`decision-options.ts`, реэкспорт из `@def-ops/kshvi/command`):

```ts
export type RiskLevel = 'CAUTIOUS' | 'NORMAL' | 'BOLD';
export type DecisionOptions = Readonly<{ durationMinutes: number | null; riskLevel: RiskLevel }>;
export type RejectReason = 'OUT_OF_INTENT' | 'CONFLICT' | 'TOO_RISKY' | 'TOO_LATE' | 'SUPERSEDED';
export const DEFAULT_DECISION_OPTIONS: DecisionOptions;                    // { durationMinutes: null, riskLevel: 'NORMAL' }
export const DECISION_RISK_COEFFICIENTS: Readonly<Record<RiskLevel, Readonly<{ success: number; losses: number; duration: number }>>>;
// CAUTIOUS { 0.9, 0.7, 1.3 }, NORMAL { 1, 1, 1 }, BOLD { 1.1, 1.4, 0.8 } — учебное допущение DECISION-RISK-V1
export function applyDecisionOptions(base: DecisionForecast, options: DecisionOptions | undefined): DecisionForecast;
```

`applyDecisionOptions`: `effectiveBase = round(base.durationMinutes × k.duration)`; `successProbability = min(0.99, base × k.success)`; `lossesPersonnel = round(base × k.losses)`; при `durationMinutes === null` срок = `effectiveBase`, иначе срок = заданный и вероятность дополнительно × `clamp(задан / effectiveBase, 0.5, 1)` (спешка вредит, затяжка не помогает); `resourceSpent`, `affected*` не меняются.

- [ ] **Step 1: Write the failing tests**

```ts
const base = { successProbability: 0.8, lossesPersonnel: 100, resourceSpent: 10, durationMinutes: 60, affectedIndicatorIds: ['i1'], affectedSectionIds: ['s1'] };
it('без опций прогноз не меняется', () => expect(applyDecisionOptions(base, undefined)).toEqual(base));
it('«Рискованно»: вероятность 0,88, потери 140 чел., срок 48 мин', () => {
  expect(applyDecisionOptions(base, { durationMinutes: null, riskLevel: 'BOLD' })).toMatchObject({ successProbability: 0.88, lossesPersonnel: 140, durationMinutes: 48 });
});
it('«Осторожно» со сроком вдвое короче нормы: вероятность 0,36, срок 39 мин', () => {
  expect(applyDecisionOptions(base, { durationMinutes: 39, riskLevel: 'CAUTIOUS' })).toMatchObject({ successProbability: 0.36, durationMinutes: 39, lossesPersonnel: 70 });
});
it('вероятность не выше 0,99', () => expect(applyDecisionOptions({ ...base, successProbability: 0.95 }, { durationMinutes: null, riskLevel: 'BOLD' }).successProbability).toBe(0.99));
it('отклонение с причиной: причина в факте decision.rejected', () => { /* applyDecisionCommand reject + reason 'CONFLICT' → journal.at(-1).payload.reason === 'CONFLICT' */ });
it('коэффициенты — строка norms.json с теми же числами', () => { /* row.id 'kshvi-decision-risk', kind 'assumption', parameters toEqual DECISION_RISK_COEFFICIENTS */ });
```

HTTP-тест: `POST …/command/decisions` с `riskLevel: 'RECKLESS'` → 400 с русским сообщением; со `reason: 'CONFLICT'` и `riskLevel: 'BOLD'` → 200.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-decision-options.test.ts services/kshvi/tests/command-decision-options-http.test.ts`
Expected: FAIL — `applyDecisionOptions` не экспортирован.

- [ ] **Step 3: Implement** типы, `decision-options.ts`, вызов в сборке прогноза, поле причины в факте, проверку тела, строку norms.json (`kind: "assumption"`, `source: "Учебное допущение DECISION-RISK-V1"`, `parameters` = таблица коэффициентов).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-decision-options.test.ts services/kshvi/tests/command-decision-options-http.test.ts && npx vitest run packages/kshvi/tests/command-*.test.ts 2>&1 | grep -E "Test Files|Tests |FAIL"` и `npm run sim:norms -- --doc docs/norms-check.md 2>&1 | tail -3`
Expected: PASS; отчёт нормативов без ошибок.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi packages/sim/data/rules/norms.json services/kshvi docs/norms-check.md
git commit -m "КШВИ: опции решения (срок, риск) и причина отклонения, влияние на прогноз"
```

---

### Task 2: Модель секций: срочность, обратный отсчёт, сводка области

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/model/labels.ts`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/model/section-model.ts`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/fixtures.ts`
- Test: `apps/editor/tests/kshvi-command-decisions-sections.test.ts`

**Interfaces:**
- Consumes: `DecisionSection`, `AssembledDecision`, `OperationClock`, `StaffAreaId`, `STAFF_AREAS`, `STAFF_AREA_LABELS`, `EscalationReason`, `RejectReason`, `RiskLevel` (части 01, 02, 04, задача 1)
- Produces (`labels.ts`; все подписи русские, ключи — перечисления договора):
  - `ESCALATION_REASON_LABELS`: DEADLINE «Срок истекает», CONFLICT «Столкновение с другой областью», OUT_OF_BOUNDS «Выход за границы», HIGH_LOSSES «Высокий риск потерь», JUNCTION_THREAT «Угроза стыку»
  - `REJECT_REASON_LABELS`: OUT_OF_INTENT «Не соответствует замыслу», CONFLICT «Столкновение с другим решением», TOO_RISKY «Слишком большой риск», TOO_LATE «Опоздало», SUPERSEDED «Заменено другим вариантом»
  - `DECISION_STATUS_LABELS`: DRAFT «Собирается», PROPOSED «Ждёт командующего», ACCEPTED «Принято», REJECTED «Отклонено», SENT «Отправлено», DELIVERED «Доведено», EXECUTING «Исполняется», DONE «Исполнено», NOT_DELIVERED «Не доведено: нет связи», FAILED «Сорвано»
  - `SECTION_STATUS_LABELS`: OPEN «Открыта», DECIDED «Решена», DEAD «Погасла»
  - `FEASIBILITY_LABELS` по `FeasibilityIssue['code']`: NO_UNITS «Не выбраны силы», UNIT_BUSY «Силы заняты другим решением», NO_RESOURCE «Не хватает ресурса», NO_COMMS «Нет связи», OUT_OF_BOUNDS «Вне границ области», TOO_LATE «Не успевает до срока»
  - `RESOURCE_UNIT_LABELS` по `NonNullable<ActionType['resource']>`: MISSILES «ракет», SORTIES «вылетов», DRONES «беспилотников», SUPPLY_TONS «т», AMMO_SALVOS «залпов»; `RESOURCE_TITLES`: «Ракетный запас», «Вылеты», «Беспилотники», «Подвоз», «Боеприпасы»
  - `RISK_LEVEL_LABELS`: CAUTIOUS «Осторожно», NORMAL «Обычно», BOLD «Рискованно»
  - `CONFLICT_KIND_LABELS`: UNIT «Одни и те же силы», RESOURCE «Один ресурс», SKY «Одно небо», ROAD «Одна дорога»
  - `AREA_KEYS: Readonly<Record<StaffAreaId, string>>` — `Alt+1…Alt+8` в порядке `STAFF_AREAS`; `COMMANDER_KEY = 'Alt+0'`
- Produces (`section-model.ts`):

```ts
export const URGENT_MINUTES = 15;
export type CountdownLevel = 'NONE' | 'NORMAL' | 'URGENT' | 'EXPIRED';
export type Countdown = Readonly<{ deadlineMs: number | null; irreversibleMs: number | null; level: CountdownLevel; beforeCheckpoint: boolean }>;
export function sectionCountdown(section: DecisionSection, clock: OperationClock): Countdown;
export function formatCountdown(ms: number | null): string;     // 'срока нет' | 'истёк' | 'менее минуты' | 'через 12 мин' | 'через 1 ч 05 мин'
export function sortSections(sections: readonly DecisionSection[], clock: OperationClock): readonly DecisionSection[];
export function formatSituationFact(fact: DecisionSection['situation'][number]): string;   // 'Запас хода: 120 км'; null → 'Запас хода: неизвестно'
export type AreaSummary = Readonly<{ area: StaffAreaId; open: number; nextDeadlineMs: number | null; hasDraft: boolean; waitingForCommander: number }>;
export function areaSummary(area: StaffAreaId, sections: readonly DecisionSection[], decisions: readonly AssembledDecision[], clock: OperationClock): AreaSummary;
```

Правила: `deadlineMs = deadlineAt − clock.now`; `level` — `EXPIRED` при `deadlineMs ≤ 0`, `URGENT` при `deadlineMs ≤ URGENT_MINUTES·60 000` либо `deadlineAt < clock.nextCheckpointAt` (`beforeCheckpoint = true`: срок короче контрольной точки), иначе `NORMAL`, `NONE` без срока. Порядок: `OPEN` по `urgency` убыв., затем по сроку возр., затем по `id`; потом `DECIDED`; `DEAD` в конце. `areaSummary`: `open` — секции области в `OPEN`; `hasDraft` — есть решение области в `DRAFT`; `waitingForCommander` — решения области в `PROPOSED`.

`fixtures.ts` (общий для тестов и предпросмотра): `fixtureClock(now?)`, `fixtureUnit(over)`, `fixtureSection(over)`, `fixtureDecision(over)`, `fixtureProjection(over): SideProjection` — стороной `blue`, с секциями по трём областям, пятью единицами, границами `FIRES`, показателями; действия берутся из настоящего `ACTION_TYPES`.

- [ ] **Step 1: Write the failing tests**

```ts
it('секции по срочности: открытая с большей urgency выше; решённая ниже; погасшая последняя', () => {
  const clock = fixtureClock('2030-01-01T06:00:00Z');
  const sorted = sortSections([dead, decided, openLow, openHigh], clock).map(s => s.id);
  expect(sorted).toEqual(['open-high', 'open-low', 'decided', 'dead']);
});
it('срок короче контрольной точки — URGENT и beforeCheckpoint', () => {
  // clock.nextCheckpointAt = 06:30, deadlineAt = 06:20 → level 'URGENT', beforeCheckpoint true, deadlineMs 20 мин
});
it('срок через 40 мин при точке через 10 мин: NORMAL; без срока: NONE; прошедший: EXPIRED', () => {});
it.each([[null, 'срока нет'], [0, 'истёк'], [30_000, 'менее минуты'], [12 * 60_000, 'через 12 мин'], [65 * 60_000, 'через 1 ч 05 мин']])('formatCountdown(%s) = %s', ...);
it('обстановка: единица и неизвестное', () => {
  expect(formatSituationFact({ label: 'Запас хода', value: 120, unit: 'км' })).toBe('Запас хода: 120 км');
  expect(formatSituationFact({ label: 'Запас хода', value: null, unit: 'км' })).toBe('Запас хода: неизвестно');
});
it('сводка области: открытые, ближайший срок, черновик, ждущие командующего', () => {});
it('AREA_KEYS: Alt+1 — первая область STAFF_AREAS, Alt+8 — последняя', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-sections.test.ts`
Expected: FAIL — нет модуля `section-model`.

- [ ] **Step 3: Implement `labels.ts`, `section-model.ts`, `fixtures.ts`** по Interfaces.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-sections.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/screens/decisions apps/editor/tests/kshvi-command-decisions-sections.test.ts
git commit -m "КШВИ: модель секций экрана 3 — срочность, срок, необратимый момент, сводка области"
```

---

### Task 3: Модель конструктора: состояние, силы, границы

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/model/availability.ts`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/model/constructor-state.ts`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/model/bounds-check.ts`
- Test: `apps/editor/tests/kshvi-command-decisions-constructor.test.ts`

**Interfaces:**
- Consumes: `ActionType`, `DecisionGeometry`, `AssembledDecision`, `AreaBounds`, `CommandUnit`, `OperationClock`, `DecisionCommand`, `RiskLevel`, `DecisionOptions`, `StaffAreaId` (части 01–04, задача 1); `fixtures.ts` (задача 2)
- Produces (`availability.ts`):

```ts
export const AREA_SERVICES: Readonly<Record<StaffAreaId, readonly CommandUnit['service'][]>>;
// DIRECTIONS: GROUND, SPECIAL; INTELLIGENCE: SPECIAL, DRONES; FIRES: MISSILE, ARTILLERY; AIR_AND_AIR_DEFENSE: AIR, AIR_DEFENSE;
// DRONES_AND_EW: DRONES, EW; LOGISTICS: LOGISTICS; COMMUNICATIONS: SIGNALS; ENGINEERING_AND_PROTECTION: ENGINEERS, PROTECTION
export function unitsForArea(units: readonly CommandUnit[], area: StaffAreaId): readonly CommandUnit[];
export type UnitAvailability = Readonly<{ unitId: string; strengthShare: number | null; morale: number | null; comms: CommsState; busy: boolean }>;
export function unitAvailability(unit: CommandUnit, ownDraftId: string | null): UnitAvailability;
// strengthShare = strength/authorized (null при authorized 0); morale = unit.morale (null — неизвестно); busy = activeDecisionId !== null && !== ownDraftId
```

- Produces (`constructor-state.ts`):

```ts
export type ConstructorStep = 'ACTION' | 'FORCES' | 'TARGET' | 'TIMING' | 'RESOURCE' | 'REVIEW';
export type ConstructorState = Readonly<{
  draftId: string; sectionId: string; area: StaffAreaId; step: ConstructorStep;
  actionTypeId: string | null; unitIds: readonly string[]; geometry: DecisionGeometry | null;
  startAt: string; durationMinutes: number | null; resourceAmount: number | null; riskLevel: RiskLevel;
  origin: 'NEW' | 'SERVER_DRAFT' | 'COPY'; copiedFromId: string | null; picking: boolean;
}>;
export type ConstructorAction =
  | { type: 'chooseAction'; actionType: ActionType } | { type: 'toggleUnit'; unitId: string } | { type: 'setUnits'; unitIds: readonly string[] }
  | { type: 'setGeometry'; geometry: DecisionGeometry | null } | { type: 'setStart'; startAt: string } | { type: 'setDuration'; minutes: number | null }
  | { type: 'setResource'; amount: number | null } | { type: 'setRisk'; level: RiskLevel }
  | { type: 'goto'; step: ConstructorStep } | { type: 'next' } | { type: 'back' } | { type: 'picking'; value: boolean };
export function initialConstructor(input: { draftId: string; section: DecisionSection; clock: OperationClock }): ConstructorState;   // startAt = clock.now, riskLevel 'NORMAL', step 'ACTION'
export function constructorReducer(state: ConstructorState, action: ConstructorAction, actionTypes: readonly ActionType[]): ConstructorState;
export function stepsFor(actionType: ActionType | null): readonly ConstructorStep[];   // ACTION; FORCES если needsUnits; TARGET если target !== null; TIMING; RESOURCE если resource !== null; REVIEW
export function stepComplete(step: ConstructorStep, state: ConstructorState, actionType: ActionType | null): boolean;
export function isReadyToSubmit(state: ConstructorState, actionType: ActionType | null): boolean;
export function stateFromDecision(decision: AssembledDecision, section: DecisionSection, clock: OperationClock, origin: 'SERVER_DRAFT' | 'COPY', newDraftId?: string): ConstructorState;
export function clampStart(startAt: string, clock: OperationClock): string;     // не раньше clock.now
export function toAssembleCommand(state: ConstructorState, ctx: { sideId: string; actor: { userId: string; role: 'COMMANDER' | 'STAFF_OFFICER' }; clock: OperationClock }): Extract<DecisionCommand, { type: 'assemble' }> | null;   // null, пока не выбран тип
```

Правила: `chooseAction` — сбрасывает `geometry`, если вид цели другой; `resourceAmount`, если другой ресурс; `unitIds = []`, если `needsUnits = false`; шаг — следующий по `stepsFor`. `stepComplete`: ACTION — тип выбран; FORCES — выбрана хотя бы одна сила; TARGET — `geometry` вида `actionType.target`; TIMING — всегда; RESOURCE — `resourceAmount > 0`; REVIEW — все прежние. `toAssembleCommand`: `id = draftId`, `assembledBy = { userId, role: actor.role, area: state.area }` (для командующего `area: null`), `escalationReasons: []`, `startAt = clampStart(...)`, `options = { durationMinutes, riskLevel }`. `ctx.actor` здесь — структурный тип `{ userId: string; role: 'COMMANDER' | 'STAFF_OFFICER' }`: `ScreenActor` из задачи 4 ему удовлетворяет, и задача 3 от задачи 4 не зависит.

- Produces (`bounds-check.ts`):

```ts
export type BoundsIssue = Readonly<{ code: 'NO_BOUNDS' | 'ACTION_NOT_ALLOWED' | 'UNIT_SHARE' | 'RESOURCE_SHARE' | 'HORIZON'; text: string }>;
export function unitShare(unitIds: readonly string[], areaUnits: readonly CommandUnit[]): number;   // сумма strength выбранных / сумма strength всех сил области; 0 при пустой области
export function boundsIssues(input: Readonly<{
  bounds: AreaBounds | null; actionType: ActionType | null; unitIds: readonly string[]; areaUnits: readonly CommandUnit[];
  resourceAmount: number | null; resourcePool: number | null; startAt: string; durationMinutes: number | null; clock: OperationClock;
}>): readonly BoundsIssue[];
export function resourceCeiling(pool: number | null, bounds: AreaBounds | null, isCommander: boolean): number | null;   // null — пул неизвестен; офицеру min(pool, maxResourceShare·pool) — «граница», вплоть до пула — «за границей»
```

`boundsIssues`: `bounds === null` → `NO_BOUNDS` («Командующий не задал границы области»); тип не в `allowedActionTypeIds` → `ACTION_NOT_ALLOWED`; `unitShare > maxUnitShare` → `UNIT_SHARE`; `resourceAmount > maxResourceShare × pool` (при известном пуле) → `RESOURCE_SHARE`; `(startAt − now) + (durationMinutes ?? 0) > maxHorizonMinutes` → `HORIZON`. Пул ресурса — функция части 04 (см. «Входы»); при неизвестном пуле нарушение по ресурсу не выдаётся, но и слайдер без верхней границы не рисуется (задача 9).

- [ ] **Step 1: Write the failing tests**

```ts
it('выбор типа без цели сбрасывает геометрию, смена ресурса — количество', () => {});
it('шаги: тип без цели и ресурса — ACTION, FORCES, TIMING, REVIEW; удар по узлу — с TARGET и RESOURCE', () => {
  expect(stepsFor(typeWithoutTargetOrResource)).toEqual(['ACTION', 'FORCES', 'TIMING', 'REVIEW']);
  expect(stepsFor(strikeAtPoint)).toEqual(['ACTION', 'FORCES', 'TARGET', 'TIMING', 'RESOURCE', 'REVIEW']);
});
it('isReadyToSubmit: удар готов только с силами, точкой и ресурсом > 0', () => {});
it('toAssembleCommand: null без типа; с типом — id черновика, assembledBy области, опции, startAt не раньше «сейчас»', () => {
  expect(toAssembleCommand({ ...state, actionTypeId: null }, ctx)).toBeNull();
  const cmd = toAssembleCommand({ ...ready, startAt: '2030-01-01T05:00:00Z' }, ctx)!;
  expect(cmd.draft.id).toBe(ready.draftId);
  expect(cmd.draft.startAt).toBe(ctx.clock.now);
  expect(cmd.draft.options).toEqual({ durationMinutes: null, riskLevel: 'NORMAL' });
});
it('stateFromDecision: DRAFT с сервера восстанавливает тип, силы, цель, срок, риск; COPY получает новый id и origin COPY', () => {});
it('доступность: запас неизвестен — null, занятость по activeDecisionId, свой черновик не считается занятостью', () => {
  expect(unitAvailability(fixtureUnit({ morale: null, personnel: { strength: 1500, authorized: 3000, killed: 0, wounded: 0 } }), null)).toMatchObject({ morale: null, strengthShare: 0.5 });
});
it('границы: доля сил 60 % при maxUnitShare 0,5 — UNIT_SHARE; тип вне allowed — ACTION_NOT_ALLOWED; без границ — NO_BOUNDS; горизонт 7 ч при 6 ч — HORIZON', () => {});
it('resourceCeiling: у командующего пул целиком, у офицера — доля; пул неизвестен — null', () => {});
it('unitsForArea отбирает только виды войск области', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-constructor.test.ts`
Expected: FAIL — нет модуля `constructor-state`.

- [ ] **Step 3: Implement the three modules** по Interfaces; редьюсер чистый, без `Date.now()` — время только из `clock`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-constructor.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/screens/decisions/model apps/editor/tests/kshvi-command-decisions-constructor.test.ts
git commit -m "КШВИ: модель конструктора решений — шаги, силы, границы офицера"
```

---

### Task 4: Права и действия: принять, передать, отклонить, вернуть

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/model/decision-actions.ts`
- Test: `apps/editor/tests/kshvi-command-decisions-actions.test.ts`

**Interfaces:**
- Consumes: `labels.ts`, `section-model.ts` (задача 2); `BoundsIssue` (задача 3); `DecisionCommand`, `AreaBounds`, `ACTION_TYPES` (часть 04)
- Produces:

```ts
export type ScreenActor = Readonly<{ userId: string; role: 'COMMANDER' | 'STAFF_OFFICER'; ownAreas: readonly StaffAreaId[] }>;
export function canEditArea(actor: ScreenActor, area: StaffAreaId): boolean;      // командующий — любую; офицер — только из ownAreas
export type AcceptVerdict = Readonly<{ canAccept: boolean; mustPropose: boolean; readOnly: boolean; blockers: readonly string[]; warnings: readonly string[] }>;
export function acceptVerdict(input: Readonly<{ actor: ScreenActor; decision: AssembledDecision; section: DecisionSection; boundsIssues: readonly BoundsIssue[] }>): AcceptVerdict;
export function forcedReasons(decision: AssembledDecision, boundsIssues: readonly BoundsIssue[]): readonly EscalationReason[];   // OUT_OF_BOUNDS, CONFLICT
export function suggestedReasons(input: Readonly<{ decision: AssembledDecision; section: DecisionSection; clock: OperationClock; boundsIssues: readonly BoundsIssue[]; selectedStrength: number }>): readonly EscalationReason[];
export const HIGH_LOSSES_SHARE = 0.05;
export function proposeCommand(decisionId: string, reasons: readonly EscalationReason[]): DecisionCommand;      // бросает при пустых основаниях
export function rejectCommand(decisionId: string, reason: RejectReason): DecisionCommand;
export function returnCommand(decisionId: string, bounds: AreaBounds): DecisionCommand;
export function acceptVariantCommands(chosen: AssembledDecision, siblings: readonly AssembledDecision[]): readonly DecisionCommand[];   // accept chosen; reject PROPOSED сестёр секции причиной SUPERSEDED
export function resolveConflictCommands(keep: AssembledDecision, drop: AssembledDecision): readonly DecisionCommand[];   // accept keep (если не принято), reject drop причиной CONFLICT
export function copyForEditCommand(decision: AssembledDecision, newId: string, actor: ScreenActor, now: string): Extract<DecisionCommand, { type: 'assemble' }>;   // правка командующим — копия под новым id, assembledBy командующего, исходный вариант остаётся рядом
```

`acceptVerdict`: 
- чужая область для офицера → `readOnly = true`, `canAccept = false`, `mustPropose = false`;
- `section.status !== 'OPEN'` → блокирующее «Секция погасла» / «Секция уже решена»;
- `decision.forecast === null` → блокирующее «Прогноз ещё не получен»;
- в `feasibility` коды `NO_UNITS`, `NO_RESOURCE`, `TOO_LATE` блокируют всех; `UNIT_BUSY`, `NO_COMMS` — предупреждение (командующий может принять, офицер — только передать);
- офицер: `status` должен быть `DRAFT`; если `forcedReasons` не пуст или `section.decider === 'COMMANDER'` или есть предупреждения — `mustPropose = true`, `canAccept = false`;
- командующий: `status` `DRAFT` или `PROPOSED`; `OUT_OF_BOUNDS` игнорируется.
`suggestedReasons` = `forcedReasons` ∪ `DEADLINE` (счёт `URGENT`) ∪ `HIGH_LOSSES` (`forecast.lossesPersonnel / selectedStrength ≥ HIGH_LOSSES_SHARE`); `JUNCTION_THREAT` — только вручную.

- [ ] **Step 1: Write the failing tests**

```ts
it('офицер в границах, прогноз есть, силы свободны — может принять', () => {
  expect(acceptVerdict({ actor: officer('FIRES'), decision: draft, section: open, boundsIssues: [] })).toMatchObject({ canAccept: true, mustPropose: false });
});
it('офицер вне границ — принять нельзя, обязательно передать, основание «Выход за границы»', () => {
  const verdict = acceptVerdict({ actor: officer('FIRES'), decision: draft, section: open, boundsIssues: [{ code: 'UNIT_SHARE', text: 'x' }] });
  expect(verdict).toMatchObject({ canAccept: false, mustPropose: true });
  expect(forcedReasons(draft, [{ code: 'UNIT_SHARE', text: 'x' }])).toEqual(['OUT_OF_BOUNDS']);
});
it('столкновение с чужой областью — только передача; секция уровня командующего — только передача', () => {});
it('чужая область: readOnly, ни принять, ни передать', () => {
  expect(acceptVerdict({ actor: officer('LOGISTICS'), decision: fireDraft, section: fireSection, boundsIssues: [] })).toMatchObject({ readOnly: true, canAccept: false, mustPropose: false });
});
it('погасшая секция и прогноз null блокируют обоих, причина названа по-русски', () => {
  expect(acceptVerdict({ ..., section: { ...open, status: 'DEAD' } }).blockers).toContain('Секция погасла');
  expect(acceptVerdict({ ..., decision: { ...draft, forecast: null } }).blockers).toContain('Прогноз ещё не получен');
});
it('командующий принимает PROPOSED вне границ; NO_RESOURCE блокирует и его', () => {});
it('suggestedReasons: срочный срок → DEADLINE; потери 6 % → HIGH_LOSSES; столкновение → CONFLICT', () => {});
it('proposeCommand без оснований бросает; с основаниями — команда propose', () => {});
it('acceptVariantCommands: принять выбранный, отклонить PROPOSED-сестёр с SUPERSEDED, DRAFT не трогать', () => {
  expect(acceptVariantCommands(chosen, [a, b, draftSibling])).toEqual([
    { type: 'accept', decisionId: chosen.id }, { type: 'reject', decisionId: a.id, reason: 'SUPERSEDED' }, { type: 'reject', decisionId: b.id, reason: 'SUPERSEDED' }]);
});
it('copyForEditCommand: новый id, assembledBy командующего, исходный вариант не меняется', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-actions.test.ts`
Expected: FAIL — нет модуля `decision-actions`.

- [ ] **Step 3: Implement `decision-actions.ts`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-actions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/screens/decisions/model/decision-actions.ts apps/editor/tests/kshvi-command-decisions-actions.test.ts
git commit -m "КШВИ: права и действия решений — принять в границах, передать с отметками, отклонить, вернуть"
```

---

### Task 5: Столкновения, сравнение вариантов, типовые варианты, запасной выбор цели

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/model/conflicts.ts`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/model/variants.ts`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/model/geometry-options.ts`
- Test: `apps/editor/tests/kshvi-command-decisions-variants.test.ts`

**Interfaces:**
- Consumes: `AssembledDecision`, `ActionType`, `DecisionGeometry`, `SideProjection`, `COMMAND_INDICATORS`, `CommandIndicator` (части 01, 02, 04); `ConstructorState`, `initialConstructor`, `unitAvailability`, `unitsForArea`, `resourceCeiling` (задача 3)
- Produces (`conflicts.ts`):

```ts
export type ConflictKind = 'UNIT' | 'RESOURCE' | 'SKY' | 'ROAD';
export type ConflictPair = Readonly<{ id: string; a: AssembledDecision; b: AssembledDecision; kinds: readonly ConflictKind[]; sharedUnitIds: readonly string[] }>;
export function conflictKinds(a: AssembledDecision, b: AssembledDecision, actionTypes: readonly ActionType[]): readonly ConflictKind[];
export function conflictPairs(decisions: readonly AssembledDecision[], actionTypes: readonly ActionType[]): readonly ConflictPair[];
```

`conflictKinds`: `UNIT` — пересечение `unitIds`; `RESOURCE` — оба типа с одним `resource !== null`; `SKY` — области обоих типов из `{AIR_AND_AIR_DEFENSE, DRONES_AND_EW}` и описанные прямоугольники геометрий пересекаются; `ROAD` — обе геометрии `ROUTE`/`LINE` и расстояние между ближайшими вершинами ≤ 2 км. Причины — объяснение; факт столкновения даёт сервер (`conflictsWith`). `conflictPairs` — по `conflictsWith`, пара без порядка один раз (`id = меньший id + '|' + больший`), только пока оба решения живы (не `REJECTED`, `DONE`, `FAILED`, `NOT_DELIVERED`); `kinds` может быть пустым — экран тогда пишет «Столкновение зафиксировано сервером».

- Produces (`variants.ts`):

```ts
export const MAX_COMPARE = 3;
export function variantsOfSection(section: DecisionSection, decisions: readonly AssembledDecision[]): readonly AssembledDecision[];   // не REJECTED
export function toggleCompare(selected: readonly string[], decisionId: string): readonly string[];   // добавляет до MAX_COMPARE, четвёртый игнорирует, повтор снимает
export type VariantColumn = Readonly<{ decisionId: string; title: string; status: AssembledDecision['status']; forecast: DecisionForecast | null;
  indicators: readonly Readonly<{ indicatorId: string; title: string; unit: string }>[]; sectionTitles: readonly string[]; feasibility: AssembledDecision['feasibility']; conflicts: number }>;
export function compareColumns(ids: readonly string[], decisions: readonly AssembledDecision[], actionTypes: readonly ActionType[], sections: readonly DecisionSection[]): readonly VariantColumn[];
export type TypicalVariant = Readonly<{ label: string; state: ConstructorState }>;
export function typicalVariants(input: Readonly<{ section: DecisionSection; actionTypes: readonly ActionType[]; areaUnits: readonly CommandUnit[]; clock: OperationClock; newDraftId: () => string }>): readonly TypicalVariant[];
```

`typicalVariants`: до трёх первых типов области по порядку каталога; силы — половина свободных (не `busy`, связь не `LOST`) по убыванию `strengthShare`, не меньше одной, если `needsUnits`; ресурс — четверть известного пула (если пул неизвестен — `null`, шаг ресурса остаётся незавершённым); срок — сейчас; риск `NORMAL`; цель не выбирается (шаг `TARGET` откроет указание на карте). Подпись — название типа действия.

- Produces (`geometry-options.ts`):

```ts
export type GeometryOption = Readonly<{ id: string; label: string; geometry: DecisionGeometry }>;
export function geometryOptions(kind: DecisionGeometry['kind'], projection: Pick<SideProjection, 'contacts' | 'ownUnits' | 'clock'>): readonly GeometryOption[];
```

`POINT` — донесённые противники («Противник: <имя>, сведения N мин назад») и свои силы; `ROUTE` — маршруты своих сил с непустым `route`; `AREA` — квадрат 10×10 км вокруг точки; `LINE` — отрезок 10 км с запада на восток через точку. Подписи с единицами, без английского.

- [ ] **Step 1: Write the failing tests**

```ts
it('столкновение: общие силы и общий ресурс названы; пара без порядка один раз; отклонённое не считается', () => {
  const pairs = conflictPairs([a, b, rejectedC], ACTION_TYPES);
  expect(pairs).toHaveLength(1);
  expect(pairs[0]).toMatchObject({ kinds: ['UNIT', 'RESOURCE'], sharedUnitIds: ['u1'] });
});
it('небо: авиация и беспилотники с пересекающимися районами — SKY; дорога: два маршрута в 1 км — ROAD, в 5 км — нет', () => {});
it('сервер указал столкновение, а причин не нашли — пара остаётся с пустым kinds', () => {});
it('сравнение: четвёртый вариант не добавляется, повторный выбор снимает', () => {
  expect(toggleCompare(['a', 'b', 'c'], 'd')).toEqual(['a', 'b', 'c']);
  expect(toggleCompare(['a', 'b'], 'a')).toEqual(['b']);
});
it('колонка сравнения: показатели с названием и единицей, forecast null остаётся null, не 0', () => {
  const [col] = compareColumns(['d1'], [{ ...draft, forecast: null }], ACTION_TYPES, sections);
  expect(col!.forecast).toBeNull();
});
it('типовые варианты: ≤ 3, из типов области, силы без занятых и без потерянной связи; готовность — только у типа без цели и ресурса', () => {});
it('запасной выбор цели: POINT из донесений и своих сил; AREA — квадрат 10 км; ROUTE — только силы с маршрутом; пусто — пустой список', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-variants.test.ts`
Expected: FAIL — нет модуля `conflicts`.

- [ ] **Step 3: Implement the three modules.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-variants.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/screens/decisions/model apps/editor/tests/kshvi-command-decisions-variants.test.ts
git commit -m "КШВИ: столкновения решений, сравнение вариантов, типовые варианты, запасной выбор цели"
```

---

### Task 6: Порты: сохранение черновика, указание на карте, подсветка показателей, клиент

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/ports/draft-saver.ts`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/ports/map-picker.ts`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/ports/highlighter.ts`
- Test: `apps/editor/tests/kshvi-command-decisions-ports.test.ts`

**Interfaces:**
- Consumes: `DecisionCommand`, `DecisionGeometry` (часть 04); `CommandBus`, `CommandBusMsg` (часть 08); `StaffAreaId`
- Produces:

```ts
// kshvi-api.ts
// kshvi-api.ts: метод `commandDecision(exerciseId, sessionId, command)` уже добавлен частью 08 — здесь только потребляется

// draft-saver.ts
export interface DecisionsPort { send(command: DecisionCommand): Promise<void> }
export type SaveState = 'IDLE' | 'PENDING' | 'SAVED' | 'FAILED';
export type AssembleCommand = Extract<DecisionCommand, { type: 'assemble' }>;
export function createDraftSaver(port: DecisionsPort, options: Readonly<{
  delayMs?: number;                                   // 400
  onState(sectionId: string, state: SaveState, error: string | null): void;
}>): Readonly<{
  schedule(sectionId: string, command: AssembleCommand): void;     // последняя команда секции заменяет ожидающую
  flush(sectionId: string): Promise<boolean>;                      // отправить сейчас; true — сервер принял
  retry(sectionId: string): Promise<boolean>;                      // повторить последнюю неудачную
  dispose(): void;
}>;

// map-picker.ts
export function createMapPicker(bus: CommandBus, newRequestId?: () => string): Readonly<{
  request(area: StaffAreaId, kind: DecisionGeometry['kind']): Promise<DecisionGeometry | null>;
  cancel(): void;                                                  // запрос завершается null
  dispose(): void;
}>;

// highlighter.ts
export function createHighlighter(bus: CommandBus): Readonly<{ set(ids: readonly string[]): void; clear(): void }>;   // одинаковый набор повторно не шлёт
```

Правила: `draft-saver` — задержка с «последний выигрывает» по секции; порядковый номер отправки: ответ не последней отправки состояние не меняет; при отказе порта — `FAILED` с `error.message`, команда остаётся для `retry`; `flush` отменяет ожидание и ждёт завершения текущей отправки. `map-picker` — `request` шлёт `focusArea { area }`, затем `pickOnMap { requestId, kind }`; новый запрос завершает прежний значением `null`; `picked` с чужим `requestId` игнорируется. Ошибка `KshviHttpError` читается как есть (сообщение сервера на русском).

- [ ] **Step 1: Write the failing tests** (`vi.useFakeTimers()`)

```ts
it('три правки за 100 мс — одна отправка с последней командой через 400 мс; статусы PENDING → SAVED', async () => {});
it('сервер отказал: FAILED с сообщением, команда не потеряна, retry отправляет её же и ставит SAVED', async () => {});
it('медленный ответ старой отправки не затирает состояние новой', async () => {
  // первая отправка зависает, вторая проходит; затем первая отказывает → итоговое состояние SAVED
});
it('flush отправляет немедленно и возвращает true только после ответа сервера', async () => {});
it('указание на карте: focusArea затем pickOnMap; picked с тем же requestId завершает запрос геометрией', async () => {
  expect(sent).toEqual([{ type: 'focusArea', area: 'FIRES' }, { type: 'pickOnMap', requestId: 'r1', kind: 'POINT' }]);
});
it('второй запрос завершает первый null; picked от первого запроса игнорируется; cancel даёт null', async () => {});
it('подсветка: одинаковый набор не шлётся повторно, clear шлёт пустой список', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-ports.test.ts`
Expected: FAIL — нет модуля `draft-saver`.

- [ ] **Step 3: Implement the three ports** (отправка — через `commandDecision` части 08).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-ports.test.ts apps/editor/tests/kshvi-client-routing.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/screens/decisions/ports apps/editor/src/modern/kshvi/kshvi-api.ts apps/editor/tests/kshvi-command-decisions-ports.test.ts
git commit -m "КШВИ: порты экрана 3 — сохранение черновика, указание на карте, подсветка показателей"
```

---

### Task 7: Одновременность: разность проекций, сигналы, «новое»

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/audio-port.ts`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/model/projection-diff.ts`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/useProjectionChanges.ts`
- Test: `apps/editor/tests/kshvi-command-decisions-simultaneity.test.tsx`

**Interfaces:**
- Consumes: `SideProjection`, `DecisionSection`, `AssembledDecision` (части 02, 04); `sectionCountdown` (задача 2); `ScreenActor` (задача 4)
- Produces (`audio-port.ts` — договор для звукового модуля части 13):

```ts
export type CommandCue = 'SECTION_NEW' | 'DEADLINE_SOON' | 'PROPOSAL_ARRIVED' | 'CONFLICT_FOUND' | 'DECISION_FAILED';
export interface CommandAudioPort { play(cue: CommandCue): void }
export const silentAudio: CommandAudioPort;                    // ничего не играет
export const CommandAudioContext: React.Context<CommandAudioPort>;   // по умолчанию silentAudio
```

- Produces (`projection-diff.ts`):

```ts
export type ProjectionChangeKind = 'SECTION_NEW' | 'SECTION_DEAD' | 'SECTION_URGENT' | 'SECTION_SITUATION' | 'DECISION_NEW' | 'DECISION_STATUS' | 'CONFLICT_NEW';
export type ProjectionChange = Readonly<{ kind: ProjectionChangeKind; sectionId: string; decisionId: string | null }>;
export function diffProjection(prev: SideProjection | null, next: SideProjection): readonly ProjectionChange[];   // prev null, другой sessionId/sideId — пусто
export function cuesFor(changes: readonly ProjectionChange[], actor: ScreenActor, next: SideProjection): readonly CommandCue[];   // без повторов
```

Правила: `SECTION_NEW` — id секции `OPEN` не было; `SECTION_DEAD` — стала `DEAD`; `SECTION_URGENT` — счёт перешёл в `URGENT` или `EXPIRED`; `SECTION_SITUATION` — изменилась `situation`; `DECISION_NEW` — новое решение секции; `DECISION_STATUS` — сменился статус; `CONFLICT_NEW` — в `conflictsWith` появилась новая пара. Сигналы: `SECTION_NEW` → `SECTION_NEW`; `SECTION_URGENT` → `DEADLINE_SOON`; решение стало `PROPOSED` — `PROPOSAL_ARRIVED` только командующему; `CONFLICT_NEW` → `CONFLICT_FOUND`; статус `FAILED` или `NOT_DELIVERED` → `DECISION_FAILED`.
- Produces (`useProjectionChanges.ts`): `function useProjectionChanges(projection: SideProjection | null, actor: ScreenActor, options?: { ttlMs?: number }): Readonly<{ flashSectionIds: ReadonlySet<string> }>` — `ttlMs = 4000`; первая проекция и повторная доставка с тем же или меньшим `clock.tick` ничего не вспыхивает и не играет; сигналы играются один раз на проекцию через `CommandAudioContext`.

- [ ] **Step 1: Write the failing tests**

```ts
it('первая проекция (подключение окна) не даёт «нового» и звука', () => {
  const { result } = renderHook(() => useProjectionChanges(fixtureProjection(), commander, {}), { wrapper });
  expect(result.current.flashSectionIds.size).toBe(0); expect(play).not.toHaveBeenCalled();
});
it('одно серверное событие: новая секция вспыхивает и играет SECTION_NEW в том же рендере', () => {
  rerender({ projection: withNewSection });
  expect([...result.current.flashSectionIds]).toEqual(['s-new']); expect(play).toHaveBeenCalledExactlyOnceWith('SECTION_NEW');
});
it('повторная доставка той же проекции не повторяет вспышку и звук', () => {});
it('вспышка гаснет через 4 с (fake timers)', () => {});
it('предложение офицера: командующий слышит PROPOSAL_ARRIVED, офицер — нет', () => {});
it('секция погасла — SECTION_DEAD вспыхивает без звука; решение сорвано — DECISION_FAILED', () => {});
it('срок перешёл в URGENT — DEADLINE_SOON один раз, не на каждый шаг часов', () => {});
it('смена sideId проекции не считается разностью', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-simultaneity.test.tsx`
Expected: FAIL — нет модуля `projection-diff`.

- [ ] **Step 3: Implement `audio-port.ts`, `projection-diff.ts`, `useProjectionChanges.ts`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-simultaneity.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/audio-port.ts apps/editor/src/modern/kshvi/command/screens/decisions apps/editor/tests/kshvi-command-decisions-simultaneity.test.tsx
git commit -m "КШВИ: одновременность на экране 3 — разность проекций, «новое», порт звука"
```

---

### Task 8: Панели: полоса областей, список секций, карточка секции

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/controls.tsx`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/AreaStrip.tsx`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/SectionList.tsx`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/SectionDetail.tsx`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/decisions.css`
- Test: `apps/editor/tests/kshvi-command-decisions-panels.test.tsx`

**Interfaces:**
- Consumes: модели задач 2–5; `fixtures.ts`
- Produces (`controls.tsx` — только нативные органы, высота и шрифт по Global Constraints):

```ts
export function Chips<T extends string>(props: { label: string; value: T | null; options: readonly Readonly<{ id: T; label: string; hint?: string; disabled?: boolean }>[]; onChange(id: T): void; disabled?: boolean }): JSX.Element;      // <button aria-pressed>
export function RangeField(props: { label: string; value: number; min: number; max: number; step: number; unit: string; valueText?(v: number): string; marks?: readonly Readonly<{ at: number; label: string; tone: 'checkpoint' | 'deadline' | 'irreversible' | 'bound' }>[]; onChange(v: number): void; disabled?: boolean }): JSX.Element;   // <input type="range"> с aria-valuetext и подписью «значение + единица»
export function Stepper(props: { label: string; value: number; min: number; max: number; unit: string; onChange(v: number): void; disabled?: boolean }): JSX.Element;   // кнопки «−» и «+», <output>; не <input>
export function Bar(props: { label: string; value: number | null; unit: string }): JSX.Element;   // null → слово «неизвестно», полоса не рисуется
export function Badge(props: { tone: 'new' | 'urgent' | 'dead' | 'info'; children: React.ReactNode }): JSX.Element;
```

- `AreaStrip(props: { summaries: readonly AreaSummary[]; commanderWaiting: number; active: StaffAreaId | 'COMMANDER'; ownAreas: readonly StaffAreaId[]; role: ScreenActor['role']; onSelect(target: StaffAreaId | 'COMMANDER'): void }): JSX.Element` — девять карточек (8 областей + «Командующий»), каждая видна всегда: подпись, клавиша (`aria-keyshortcuts="Alt+3"`), число открытых секций, ближайший срок (`formatCountdown`), метка «черновик», число ждущих командующего; своя область отмечена «Ваша область»; активная — `aria-current="true"`.
- `SectionList(props: { sections: readonly DecisionSection[]; clock: OperationClock; selectedId: string | null; flashIds: ReadonlySet<string>; onSelect(id: string): void }): JSX.Element` — список уже отсортированных секций (`sortSections`): название, область, статус (`SECTION_STATUS_LABELS`), срок и необратимый момент («необратимо через N мин»), метка «Срок короче контрольной точки», `DEAD` — серый и `aria-disabled`, `data-flash="new"` у вспыхнувших. Кнопка секции — единый нативный `<button>`.
- `SectionDetail(props: { section: DecisionSection; decisions: readonly AssembledDecision[]; actionTypes: readonly ActionType[]; clock: OperationClock; readOnly: boolean; notice: string | null; onOpenConstructor(): void; onTypical(i: number): void; typical: readonly TypicalVariant[]; … })` — сводка обстановки (`formatSituationFact`), действующее решение, срок и необратимый момент, варианты секции со статусами (`DECISION_STATUS_LABELS`) и доведением, кнопка «Собрать решение» (нет при `readOnly`; вместо неё «Только просмотр: область ведёт другой офицер»), типовые варианты кнопками «В один шаг: <название>». У `DEAD`-секции конструктор недоступен: «Секция погасла: решать уже нечего».

- [ ] **Step 1: Write the failing tests**

```tsx
it('полоса: девять карточек, Alt+1…Alt+8 и Alt+0 в aria-keyshortcuts, активная — aria-current, своя область помечена', () => {});
it('список: порядок по срочности, DEAD серый и aria-disabled, у срока короче точки метка', () => {
  expect(screen.getAllByRole('button').map(b => b.getAttribute('data-section'))).toEqual(['open-high', 'open-low', 'decided', 'dead']);
  expect(screen.getByTestId('section-dead').getAttribute('aria-disabled')).toBe('true');
});
it('необратимый момент и срок показаны с единицами: «срок через 12 мин», «необратимо через 4 мин»', () => {});
it('вспыхнувшая секция имеет data-flash="new"', () => {});
it('обстановка: неизвестное — «неизвестно», единицы на месте', () => {});
it('чужая область: нет кнопки «Собрать решение», есть пояснение «Только просмотр…»', () => {
  expect(screen.queryByRole('button', { name: 'Собрать решение' })).toBeNull();
});
it('Bar(null) пишет «неизвестно» и не рисует полосу; Stepper не содержит input; RangeField — input type=range', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-panels.test.tsx`
Expected: FAIL — нет модуля `AreaStrip`.

- [ ] **Step 3: Implement the components and `decisions.css`.** Корневой класс `.kshvi-command-decisions`, все селекторы с префиксом `.kshvi-dec-` или внутри корня; палитра и кольцо фокуса как в `conduct.css` (`#0d1c21`, `#182b31`, `#385157`, фокус `#f4c87d`); кнопки и поля `min-height: 48px`, текст `font-size: 20px`; `@media (prefers-reduced-motion: reduce)` — вспышка рамкой без анимации.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-panels.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/screens/decisions apps/editor/tests/kshvi-command-decisions-panels.test.tsx
git commit -m "КШВИ: панели областей, список секций по срочности и карточка секции на экране 3"
```

---

### Task 9: Конструктор решения: шаги

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/Constructor.tsx`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/steps/ActionStep.tsx`, `ForcesStep.tsx`, `TargetStep.tsx`, `TimingStep.tsx`, `ResourceStep.tsx`, `ReviewStep.tsx`
- Test: `apps/editor/tests/kshvi-command-decisions-constructor-ui.test.tsx`

**Interfaces:**
- Consumes: `constructorReducer`, `stepsFor`, `stepComplete`, `unitAvailability`, `resourceCeiling`, `boundsIssues`, `geometryOptions`, `createMapPicker`, `Chips`, `RangeField`, `Stepper`, `Bar` (задачи 3, 5, 6, 8)
- Produces:

```ts
export type ConstructorProps = Readonly<{
  state: ConstructorState; dispatch(action: ConstructorAction): void;
  section: DecisionSection; actionTypes: readonly ActionType[];                  // типы области секции
  areaUnits: readonly CommandUnit[]; resourcePool(resource: NonNullable<ActionType['resource']>): number | null;
  projection: Pick<SideProjection, 'contacts' | 'ownUnits' | 'clock'>;
  bounds: AreaBounds | null; actor: ScreenActor;
  picker: ReturnType<typeof createMapPicker>;
  saveState: SaveState; saveError: string | null; onRetrySave(): void;
  onClose(): void;
}>;
export function Constructor(props: ConstructorProps): JSX.Element;
```

Состав шагов (всё без текстовых полей; верхняя строка — «хлебные крошки» шагов `stepsFor` кнопками, текущий `aria-current="step"`, недоступные ещё шаги не блокируются: клавиатурой можно перейти на любой):
- **«Что»** — `Chips` типов действия области из `ACTION_TYPES`; на фишке пометка «необратимо» для `irreversible` и вид цели («цель: точка» и т. д.).
- **«Кем»** — флажки сил области (`areaUnits`) с полосами `Bar`: «В строю, %», «МПС, %», связь словом, запасы «ГСМ: N км / неизвестно», «Боеприпасы: N залпов / неизвестно», бейдж «занято другим решением»; кнопка «Выбрать всех свободных».
- **«Куда»** — кнопка «Указать на карте (экран 2)» → `picker.request(area, kind)`, пока ждём — состояние «Ожидание указания на экране 2…» и тут же список запасного выбора `geometryOptions` (выбор из списка отменяет ожидание); показан выбранный объект и «Сбросить».
- **«Когда»** — `RangeField` начала (шаг 5 мин, от «сейчас» до `maxHorizonMinutes` границы или 6 ч) с метками контрольной точки, срока секции, необратимого момента; `RangeField` срока исполнения 5…720 мин; `aria-valuetext` вида «10:35, через 25 мин»; предупреждение «Начало после необратимого момента» при `startAt ≥ irreversibleAt`.
- **«Сколько»** — `Stepper` или `RangeField` количества ресурса `actionType.resource` с единицей из `RESOURCE_UNIT_LABELS`; верхняя метка — граница офицера; пул неизвестен — «Запас неизвестен» и органа ввода нет.
- **«Чем рискуем»** — `<select>` из трёх `RISK_LEVEL_LABELS` (шаг «Итог»), рядом сводка `boundsIssues` («За границей: доля сил 60 % при 50 %»).
Кнопки «Назад», «Далее», «Закрыть конструктор» (черновик остаётся); статус сохранения: «Сохраняется…», «Сохранено», «Не сохранено — повторить» (кнопка). Если секция `DEAD` или счёт `EXPIRED` — над шагами «Секция погасла: черновик сохранён, принять и передать нельзя».

- [ ] **Step 1: Write the failing tests**

```tsx
it('нет свободного текста: все органы ввода на всех шагах — range, checkbox или button/select', () => {
  for (const step of stepsFor(strikeType)) {
    renderAt(step);
    const bad = [...container.querySelectorAll('input, textarea, [contenteditable]')].filter(el =>
      el.tagName === 'TEXTAREA' || el.hasAttribute('contenteditable') || !['range', 'checkbox', 'radio'].includes((el as HTMLInputElement).type));
    expect(bad).toEqual([]);
  }
});
it('выбор типа действия фишкой отправляет chooseAction и переходит к «Кем»', () => {});
it('силы: полосы «В строю» и «МПС»; МПС null — «неизвестно», без полосы; занятая сила помечена', () => {
  expect(screen.getByText('МПС: неизвестно')).toBeTruthy();
});
it('«Куда»: кнопка запрашивает карту, во время ожидания виден запасной список; выбор из списка отменяет ожидание и ставит геометрию', async () => {});
it('«Когда»: метки контрольной точки, срока и необратимого момента; aria-valuetext с временем и «через N мин»', () => {});
it('«Сколько»: подпись с единицей («ракет»), метка границы офицера; пул неизвестен — «Запас неизвестен», нет ползунка', () => {});
it('за границей: сводка нарушений видна офицеру и не видна командующему', () => {});
it('секция погасла: сообщение и сохранённый черновик, шаги остаются доступными для просмотра', () => {});
it('сбой сохранения: «Не сохранено — повторить», нажатие вызывает onRetrySave, выбор силы не потерян', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-constructor-ui.test.tsx`
Expected: FAIL — нет модуля `Constructor`.

- [ ] **Step 3: Implement `Constructor.tsx` and the six steps.** Состояние держит родитель (`useDecisionsScreen`, задача 12): конструктор — управляемый компонент.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-constructor-ui.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/screens/decisions apps/editor/tests/kshvi-command-decisions-constructor-ui.test.tsx
git commit -m "КШВИ: конструктор решения без текстовых полей — тип, силы, карта, срок, ресурс, риск"
```

---

### Task 10: Живой прогноз и сравнение вариантов

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/ForecastPanel.tsx`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/CompareTray.tsx`
- Test: `apps/editor/tests/kshvi-command-decisions-forecast.test.tsx`

**Interfaces:**
- Consumes: `compareColumns`, `toggleCompare`, `MAX_COMPARE`, `VariantColumn` (задача 5); `createHighlighter` (задача 6); `FEASIBILITY_LABELS`, `RESOURCE_UNIT_LABELS`, `DECISION_STATUS_LABELS` (задача 2); `SaveState` (задача 6)
- Produces:

```ts
export function ForecastPanel(props: { decision: AssembledDecision | null; actionType: ActionType | null; indicatorTitles: Readonly<Record<string, string>>; sectionTitles: Readonly<Record<string, string>>;
  saveState: SaveState; onHighlight(ids: readonly string[]): void }): JSX.Element;
export function CompareTray(props: { columns: readonly VariantColumn[]; selected: readonly string[]; candidates: readonly AssembledDecision[]; titles: Readonly<Record<string, string>>;
  onToggle(decisionId: string): void; onHighlight(ids: readonly string[]): void; onOpen(decisionId: string): void }): JSX.Element;
```

`ForecastPanel`: «Прогноз» — вероятность успеха («72 %»), потери («120 чел.»), расход (`resourceSpent` + единица ресурса), время («45 мин»), затронутые показатели и секции списком (названия); «Исполнимость» — каждая проблема `feasibility` строкой с `FEASIBILITY_LABELS[code]` и текстом сервера, «Препятствий нет» только когда решение пришло с сервера с пустым списком и `forecast !== null`; `decision === null` или `forecast === null` — «Прогноз ещё не получен» (не нули); пока `saveState` `PENDING` — «Прогноз пересчитывается…» и прежние цифры серым; `FAILED` — «Прогноз устарел: изменения не сохранены». При показе прогноза вызывает `onHighlight(forecast.affectedIndicatorIds)`, при размонтировании — `onHighlight([])`.
`CompareTray`: до трёх колонок рядом (`MAX_COMPARE`), в колонке — название варианта, статус, вероятность, потери, расход, время, показатели («Влияние на показатели» с единицей), затронутые секции, число столкновений, препятствия; список кандидатов флажками «В сравнение» (четвёртый отключён с подсказкой «Сравнение — до трёх вариантов»); при наведении и фокусе на колонке — `onHighlight` её показателей; «Открыть вариант» → `onOpen`.

- [ ] **Step 1: Write the failing tests**

```tsx
it('прогноз с единицами: «72 %», «120 чел.», «45 мин», расход с единицей ресурса', () => {});
it('forecast null — «Прогноз ещё не получен», ни одной цифры 0', () => {
  expect(screen.getByText('Прогноз ещё не получен')).toBeTruthy(); expect(container.textContent).not.toMatch(/\b0\s*(%|чел|мин)/);
});
it('исполнимость: каждая проблема с русской подписью; «Препятствий нет» только при пустом списке и известном прогнозе', () => {});
it('пересчёт: цифры серые и подпись «пересчитывается»; FAILED — «Прогноз устарел…»', () => {});
it('подсветка: при показе прогноза уходят id показателей, при снятии — пустой список', () => {});
it('сравнение: четвёртый флажок отключён; колонки рядом; фокус на колонке подсвечивает её показатели', () => {});
it('колонка с forecast null показывает «неизвестно», не 0', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-forecast.test.tsx`
Expected: FAIL — нет модуля `ForecastPanel`.

- [ ] **Step 3: Implement `ForecastPanel.tsx` and `CompareTray.tsx`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-forecast.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/screens/decisions apps/editor/tests/kshvi-command-decisions-forecast.test.tsx
git commit -m "КШВИ: живой прогноз с исполнимостью и сравнение до трёх вариантов с подсветкой показателей"
```

---

### Task 11: Панель командующего и меню решений

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/ProposeMenu.tsx`, `RejectMenu.tsx`, `BoundsEditor.tsx`, `ConflictList.tsx`, `ProposalQueue.tsx`, `CommanderPanel.tsx`
- Modify: `apps/editor/src/modern/kshvi/command/screens/decisions/model/decision-actions.ts` — `validateBounds`, `defaultBounds`
- Test: `apps/editor/tests/kshvi-command-decisions-commander.test.tsx`

**Interfaces:**
- Consumes: `ESCALATION_REASON_LABELS`, `REJECT_REASON_LABELS`, `acceptVerdict`, `proposeCommand`, `rejectCommand`, `returnCommand`, `resolveConflictCommands`, `copyForEditCommand`, `conflictPairs`, `CONFLICT_KIND_LABELS`, `RangeField`, `Chips` (задачи 2, 4, 5, 8)
- Produces (модель):

```ts
export function validateBounds(bounds: AreaBounds, actionTypes: readonly ActionType[]): readonly string[];   // 'Выберите хотя бы одно действие', 'Доля сил — от 5 до 100 %', 'Доля ресурса — от 5 до 100 %', 'Горизонт — от 15 до 720 мин'
export function defaultBounds(sideId: string, area: StaffAreaId, actionTypes: readonly ActionType[]): AreaBounds;   // 0,5; 0,5; все типы области; 360
```

- Produces (компоненты):

```ts
export function ProposeMenu(props: { suggested: readonly EscalationReason[]; forced: readonly EscalationReason[]; onSubmit(reasons: readonly EscalationReason[]): void; onCancel(): void }): JSX.Element;
// пять флажков EscalationReason; forced — отмечены и disabled; «Передать командующему» отключена, пока нет ни одной отметки
export function RejectMenu(props: { onSubmit(reason: RejectReason): void; onCancel(): void }): JSX.Element;   // радиокнопки REJECT_REASON_LABELS; «Отклонить» отключена, пока не выбрана
export function BoundsEditor(props: { initial: AreaBounds; actionTypes: readonly ActionType[]; submitLabel: string; onSubmit(bounds: AreaBounds): void; onCancel(): void }): JSX.Element;
// RangeField «Доля сил» 5…100 %, «Доля ресурса» 5…100 %, «Горизонт» 15…720 мин, флажки типов действий области; ошибки validateBounds над кнопкой
export function ConflictList(props: { pairs: readonly ConflictPair[]; actor: ScreenActor; titles: Readonly<Record<string, string>>; onCommands(commands: readonly DecisionCommand[]): void; onPropose(decisionId: string): void }): JSX.Element;
// пара рядом: оба прогноза, причины (CONFLICT_KIND_LABELS или «Столкновение зафиксировано сервером»);
// командующий: «Оставить это, отклонить то» ×2 → resolveConflictCommands; офицер своей области: «Снять мой вариант» (reject CONFLICT) и «Передать командующему» (onPropose)
export function ProposalQueue(props: { proposals: readonly AssembledDecision[]; sections: readonly DecisionSection[]; … ; onAccept(id: string): void; onEdit(id: string): void; onReject(id: string): void; onReturn(id: string): void }): JSX.Element;
// очередь PROPOSED по срочности секции; в строке — область, основания-отметки, прогноз коротко, препятствия, столкновения; кнопки «Принять», «Изменить», «Отклонить», «Вернуть с границами»
export function CommanderPanel(props: CommanderPanelProps): JSX.Element;
// блоки: «Ждут командующего», «Решения уровня операции» (секции decider 'COMMANDER' в OPEN), «Столкновения», «Границы областей» (таблица по STAFF_AREAS: доля сил, доля ресурса, горизонт, число разрешённых действий, кнопка «Изменить границы» → BoundsEditor → setBounds)
```

Принятие в очереди — через `acceptVariantCommands` (принять и отклонить сестёр с `SUPERSEDED`), «Изменить» — `copyForEditCommand` и переход конструктора на копию, «Вернуть с границами» — `BoundsEditor` с границами области решения → `returnCommand`.

- [ ] **Step 1: Write the failing tests**

```tsx
it('меню передачи: пять отметок без текста; без отметки кнопка отключена; обязательные основания отмечены и не снимаются', () => {
  render(<ProposeMenu suggested={['OUT_OF_BOUNDS']} forced={['OUT_OF_BOUNDS']} … />);
  expect((screen.getByRole('checkbox', { name: 'Выход за границы' }) as HTMLInputElement).disabled).toBe(true);
  expect(screen.getAllByRole('checkbox')).toHaveLength(5);
});
it('меню отклонения: пять причин радиокнопками, без отметки «Отклонить» отключена; нет текстовых полей', () => {});
it('редактор границ: ползунки с единицами, флажки действий области, пустой выбор действий — ошибка и отключённая кнопка', () => {});
it('очередь: решения PROPOSED по срочности секции, основания видны русскими отметками', () => {});
it('«Принять» в очереди отправляет accept выбранного и reject сестёр с SUPERSEDED', () => {});
it('«Изменить» создаёт копию под новым id, исходное предложение остаётся в очереди', () => {});
it('«Вернуть с границами» отправляет return с изменёнными границами области решения', () => {});
it('столкновения: причины русскими словами; командующий разрешает парой команд; офицер видит «Снять мой вариант» и «Передать», но не «Оставить это…»', () => {});
it('в панели командующего, меню и редакторе границ нет текстовых полей', () => { /* скан input/textarea/contenteditable как в задаче 9 */ });
it('валидация границ и границы по умолчанию', () => {
  expect(validateBounds({ ...b, allowedActionTypeIds: [] }, types)).toContain('Выберите хотя бы одно действие');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-commander.test.tsx`
Expected: FAIL — нет модуля `ProposeMenu`.

- [ ] **Step 3: Implement the menus, queue, conflict list, bounds editor, commander panel, `validateBounds`, `defaultBounds`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-commander.test.tsx apps/editor/tests/kshvi-command-decisions-actions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/screens/decisions apps/editor/tests/kshvi-command-decisions-commander.test.tsx
git commit -m "КШВИ: панель командующего — очередь предложений, отклонение, возврат с границами, столкновения"
```

---

### Task 12: Экран 3 целиком: сборка, клавиши, чтение проекции

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/model/shortcuts.ts`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/useDecisionsScreen.ts`
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/decisions-adapter.ts`
- Create or Modify: `apps/editor/src/modern/kshvi/command/screens/DecisionsScreen.tsx` (заглушку части 08 заменить)
- Test: `apps/editor/tests/kshvi-command-decisions-screen.test.tsx`

**Interfaces:**
- Consumes: всё из задач 2–11; `CommandBus`, `useSideProjection`, `commandBus` (часть 08); `CommandAudioContext` (задача 7)
- Produces (`shortcuts.ts`):

```ts
export type ShortcutId = 'area:1' | 'area:2' | 'area:3' | 'area:4' | 'area:5' | 'area:6' | 'area:7' | 'area:8' | 'commander'
  | 'nextSection' | 'prevSection' | 'openConstructor' | 'accept' | 'reject' | 'propose' | 'edit' | 'closeConstructor';
export function resolveShortcut(event: Pick<KeyboardEvent, 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>): ShortcutId | null;
// по event.code, не по символу: Alt+Digit1…Digit8 → area:N, Alt+Digit0 → commander, Alt+ArrowDown/ArrowUp → next/prev, Alt+Enter → openConstructor,
// Alt+KeyA → accept, Alt+KeyR → reject, Alt+KeyP → propose, Alt+KeyE → edit, Escape (без модификаторов) → closeConstructor; прочее — null
```

- Produces (`decisions-adapter.ts`): `type DecisionsScreenDeps = Readonly<{ projection: SideProjection | null; actor: ScreenActor; bus: CommandBus; port: DecisionsPort; audio: CommandAudioPort; newDraftId(): string; connection: 'LIVE' | 'RECONNECTING' }>` и `function useDecisionsScreenDeps(props: { sessionId: string; sideId: string }): DecisionsScreenDeps` — единственное место, знающее имена частей 02, 08 и 13 (по «Входам»).
- Produces (`DecisionsScreen.tsx`): `export function DecisionsScreen(props: { sessionId: string; sideId: string }): JSX.Element` (подключает `useDecisionsScreenDeps` и `<DecisionsScreenView deps={…} />`) и `export function DecisionsScreenView(props: { deps: DecisionsScreenDeps }): JSX.Element` — чистая от окружения часть для тестов и предпросмотра.
- Produces (`useDecisionsScreen.ts`): `function useDecisionsScreen(deps: DecisionsScreenDeps)` — состояние экрана: активная панель, выбранная секция, состояния конструкторов по `sectionId` (редьюсер, не теряются при смене панели), набор сравнения, меню, статусы сохранения (`createDraftSaver`), `picker`, `highlighter`, `flashSectionIds` (задача 7); команды экрана идут через `deps.port.send` после `flush` черновика.

Поведение:
- Раскладка: шапка (оперативное время, ближайший срок, «Ждут командующего: N», «Столкновений: N», признак «Нет связи с сервером: показано состояние на HH:MM» при `RECONNECTING`), `AreaStrip`, слева `SectionList` (все секции стены по срочности; выбор секции переключает панель на её область), справа рабочая зона: `SectionDetail` + `Constructor` + `ForecastPanel` + `CompareTray` для области либо `CommanderPanel`.
- Права: `role === 'STAFF_OFFICER'` — рабочая зона чужой области только для чтения; `COMMANDER` — собирает решение в любой секции (`assembledBy.area = null`) и видит все панели.
- Клавиши: окно слушает `keydown`; `resolveShortcut` → действие; смена панели шлёт `focusArea` по шине (приём `focusArea` с шины меняет панель без обратной отправки); `openDraft { decisionId }` с шины открывает область и конструктор над этим `DRAFT`; `accept` выполняется только при `acceptVerdict.canAccept`, `propose` открывает меню, `reject` — меню причин, `edit` — копию командующему; всё прочее — отказ без отправки. На кнопках `aria-keyshortcuts` и видимая подпись клавиши.
- Черновик с сервера: для секции, где нет локального состояния, а в проекции есть `DRAFT` не от агента, на карточке секции — «Недособрано: <тип>» и «Продолжить»; открытие гидрирует `stateFromDecision(…, 'SERVER_DRAFT')`.
- Типовой вариант в один шаг: состояние из `typicalVariants` + немедленная отправка `assemble`; шаг конструктора — первый незавершённый.
- Любое изменение состояния конструктора → `saver.schedule(sectionId, toAssembleCommand(…))`; `propose`/`accept` сначала `await saver.flush`, при `false` — команда не уходит, показывается «Не сохранено — повторить».
- Ошибка отправки команды — полоса над рабочей зоной с сообщением сервера, состояние конструктора и меню не теряются.

- [ ] **Step 1: Write the failing tests**

```tsx
it('resolveShortcut: Alt+Digit3 → area:3, Alt+Digit0 → commander, Alt+KeyA → accept; без Alt и с Ctrl — null; по code, а не по символу', () => {
  expect(resolveShortcut({ code: 'KeyA', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false })).toBe('accept');
  expect(resolveShortcut({ code: 'KeyA', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false })).toBeNull();
});
it('Alt+3 переключает панель на третью область и шлёт focusArea; focusArea с шины переключает без ответной отправки', () => {});
it('openDraft с шины открывает область и конструктор над этим черновиком', () => {});
it('офицер FIRES: Alt+A на решении вне границ ничего не отправляет, кнопки «Принять» нет, есть «Передать командующему» с отмеченным «Выход за границы»', () => {
  fireEvent.keyDown(window, { code: 'KeyA', altKey: true });
  expect(port.send).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /^Принять/ })).toBeNull();
});
it('офицер в чужой области: рабочая зона только для чтения, ни одной команды отправить нельзя', () => {});
it('командующий: Alt+A принимает предложение, отправляется accept и reject сестёр', () => {});
it('сборка от начала до передачи без мыши по карте: тип → силы → цель из запасного списка → срок → ресурс → передача', async () => {
  // только click на нативных кнопках, change на range/checkbox/select; в конце port.send получил assemble (с id черновика) и propose с reasons
  expect(port.send).toHaveBeenLastCalledWith({ type: 'propose', decisionId: draftId, reasons: ['OUT_OF_BOUNDS'] });
});
it('смена панели не теряет недособранное: вернувшись в область, шаг и выбор сил прежние', () => {});
it('перезагрузка окна: DRAFT с сервера предлагает «Продолжить» и восстанавливает тип, силы, цель, срок', () => {});
it('нет текстовых полей на всём экране в обеих ролях: input только range/checkbox/radio, нет textarea и contenteditable', () => {});
it('все органы управления нативные и достижимы по Tab: нет role="button"/"slider" на нересурсных тегах и tabindex="-1" на кнопках, флажках, ползунках, select', () => {});
it('секция погасла при открытом конструкторе: «Секция погасла: черновик сохранён», принять и передать недоступны, Alt+A и Alt+P ничего не отправляют', () => {});
it('отказ сервера на accept: полоса с сообщением сервера, конструктор и меню на месте', async () => {});
it('RECONNECTING: подпись о последнем состоянии, команды не отправляются', () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-screen.test.tsx`
Expected: FAIL — нет модуля `shortcuts` / `DecisionsScreenView`.

- [ ] **Step 3: Implement `shortcuts.ts`, `useDecisionsScreen.ts`, `decisions-adapter.ts`, `DecisionsScreen.tsx`** и подключить экран в `CommandRoom` части 08 вместо заглушки (если она была).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-decisions-screen.test.tsx apps/editor/tests/kshvi-command-decisions-*.test.ts*`
Expected: PASS все файлы `kshvi-command-decisions-*`.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command apps/editor/tests/kshvi-command-decisions-screen.test.tsx
git commit -m "КШВИ: экран 3 в сборе — панели областей и командующего, клавиши, черновик с сервера, одновременность"
```

---

### Task 13: Сквозная проверка в браузере, снимок, описание системы

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/screens/decisions/preview.html`, `preview.tsx` (экран на `fixtures.ts`, шина в памяти, порт-заглушка, звук `silentAudio`)
- Create: `apps/editor/tests/kshvi-command-screen3.spec.ts`
- Create: `docs/img/kshvi-command-screen3.jpg`
- Modify: `docs/system.md`, `docs/system.pdf`, `docs/system.docx`

- [ ] **Step 1: Write the Playwright spec** (`playwright/test`, адрес предпросмотра `…/src/modern/kshvi/command/screens/decisions/preview.html`, как в `kshvi-workspaces.spec.ts`)

```ts
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
test('конструктор проходится только клавиатурой: Tab, Space, стрелки ползунков, Enter', async ({ page }) => { /* тип → силы → цель из списка → срок → ресурс → «Передать командующему» */ });
test('на 1920×1080 все кнопки, флажки и ползунки не ниже 48 px, текст не мельче 20 px', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const small = await page.$$eval('.kshvi-command-decisions :is(button, select, input)', els => els.filter(e => e.getBoundingClientRect().height < 48).length);
  expect(small).toBe(0);
});
test('снимок для описания системы', async ({ page }) => {   // пишет файл только при KSHVI_DOCS_SHOTS=1
  await page.screenshot({ path: resolve('docs/img/kshvi-command-screen3.jpg'), type: 'jpeg', quality: 88 });
});
```

В снимке: полоса областей, список секций по срочности с отсчётом и необратимым моментом, открытый конструктор на шаге «Когда» с прогнозом и сравнением двух вариантов, помеченное «Новое» событие.

- [ ] **Step 2: Run the spec to verify it fails**

Run: `npx playwright test apps/editor/tests/kshvi-command-screen3.spec.ts 2>&1 | tail -5`
Expected: FAIL — страница предпросмотра не найдена.

- [ ] **Step 3: Implement `preview.html` and `preview.tsx`; run the spec**

Run: `KSHVI_DOCS_SHOTS=1 npx playwright test apps/editor/tests/kshvi-command-screen3.spec.ts 2>&1 | tail -5`
Expected: PASS; создан `docs/img/kshvi-command-screen3.jpg` (1440×900). Просмотреть снимок один раз: подписи читаются, ничего не обрезано.

- [ ] **Step 4: Обновить `docs/system.md`** (без дат): в разделе проведения КШВИ — экран 3: секции по срочности, панели областей и панель командующего, конструктор без текста (шаги и органы ввода), указание на карте экрана 2 и запасной выбор, живой прогноз и исполнимость, сравнение до трёх вариантов, передача командующему отметками, принятие, правка копией, отклонение причиной, возврат с границами, столкновения, правила офицера и границ, черновик на сервере и передача мыши, клавиши `Alt+1…8`, `Alt+0`, `Alt+A/R/P/E`, `Alt+↑/↓`, одновременность и звуковые сигналы; опции решения «срок» и «риск» с учебным допущением `DECISION-RISK-V1`. Снимок вставить с подписью курсивом, описывающей видимое: полосу областей, список, конструктор на шаге «Когда», прогноз, сравнение, метку «Новое».

- [ ] **Step 5: Собрать описание и проверить всё**

Run: `npm run docs:system 2>&1 | tail -3`
Expected: строки `PDF:` и `Word:` с `docs/system.pdf` и `docs/system.docx`.

Run: `npm run typecheck 2>&1 | tail -3 && npm test 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: typecheck без ошибок; `Test Files` и `Tests` без `failed`.

- [ ] **Step 6: Commit**

```bash
git add apps/editor/src/modern/kshvi/command/screens/decisions apps/editor/tests/kshvi-command-screen3.spec.ts docs/img/kshvi-command-screen3.jpg docs/system.md docs/system.pdf docs/system.docx
git commit -m "КШВИ: экран 3 — сквозная проверка клавиатурой, снимок и описание системы"
```
