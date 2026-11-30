# Часть 12. Разбор — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** после `COMPLETED` команда и руководитель получают профессиональный разбор проведения: ход по контрольным точкам, план против факта с причинами, открытое скрытое, точки перелома, прогноз против исхода по каждому решению, цену доведения, цепочку МПС, нагрузку областей и людей, обе стороны рядом; разбор строится только из истины и журнала, ложится в архив, воспроизводится по журналу и показывается на трёх экранах комнаты и в местах руководителя.

**Architecture:** чистая функция `buildCommandDebrief(state, initial?)` в `packages/kshvi/src/command/debrief/` собирает `CommandDebrief` из итогового состояния, журнала и кадров, которые `replayOperation` восстанавливает по контрольным точкам; ГСЧ, часы и модель не вызываются. Сервис `CommandDebriefService` строит и хранит разбор один раз, отдаёт его по `GET …/command/debrief` только после `COMPLETED`, а участникам комнаты — только после того, как роль с `TRUTH_READ` открыла разбор (тот же порядок, что у общего разбора: «служебная роль и `TRUTH_READ`»). Архив получает необязательные компоненты `command.operation` и `command.debrief`, экспозиция — программу из контрольных точек, редактор — `DebriefView` для трёх экранов и панель руководителя.

**Tech Stack:** TypeScript, React, Vitest, Playwright, Node HTTP-сервис `services/kshvi`, PostgreSQL.

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 14, 5а.7, 6, 9, 12, 13, 16, 19; этапы 88–96 раздела 21).

**Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md` (раздел «Общие интерфейсы» — имена дословно; `buildCommandDebrief(state: OperationState): CommandDebrief` сохранена, добавлен необязательный второй параметр).

## Входы от частей 01–11, которых нет в общем договоре

Части 01–11 считаются смерженными. Перед задачей 1 исполнитель находит имена одной командой и, если имя другое, меняет только адаптер `packages/kshvi/src/command/debrief/fact-payloads.ts` (все чтения `payload` разбора — только там):

- факты `checkpoint` (`payload.index: number`, `payload.brokenObjectiveIds: string[]`), `event` (`payload.eventId`, `kind`, `title`, `affectedIndicatorIds`, `affectedUnitIds`), `report` (`payload.eventId`), `section.opened|closed` (`payload.sectionId`), `agent.intent` (`payload.summary`, `reasons`, `targetUnitIds`), `decision.*` (`payload.decisionId`, `payload.actor: { userId; role; area }`): `rg -n "type: '(checkpoint|event|report|section\.opened|section\.closed|agent\.intent)'" packages/kshvi/src/command`;
- факт `morale.changed` и поля `AssembledDecision.moraleApplied`, `failure` — по плану части 06; подписи `MORALE_CAUSE_LABELS`, функция `distanceKm` — из `packages/kshvi/src/command/morale/`;
- `ExerciseSession.commandMode` (часть 01), `CommandSessionService` и способ получить итоговое состояние операции и запечатанный черновик сеанса: `rg -n "class CommandSessionService|export function createOperation" services/kshvi/src/command packages/kshvi/src/command`;
- `OperationMapScreen` (часть 10), `CommandRoom.tsx`, `command-bus.ts` (часть 08), `kshvi-api.ts` — точки подключения интерфейса: `rg -n "kshviCommandScreen|export function OperationMapScreen|CommandBusMsg" apps/editor/src`;
- фикстуры частей 01 и 06, которые переиспользуются: `referenceCommandScenario`, `emptyPreparationDraft`, `tests/helpers/command-morale-fixture.ts` (`testUnit`, `testDecision`, `moraleOperation`, `withFacts`).

## Global Constraints

- Приложение смотрят командой `npm run desktop:app` из корня репозитория. Отдельный `npm run dev` для просмотра комнаты не используется.
- Разбор строится только из истины и журнала; новых случайностей нет, языковая модель и часы не вызываются; повтор даёт те же байты (раздел 16, 18, Global Constraints общего плана).
- Скрытое открывается только после `COMPLETED`: функция отказывает на `RUNNING`, маршрут отвечает `409` (раздел 3.3, 6).
- Итоговой оценки, «очков», победителя и рейтинга в разборе нет (разделы 14.2, 19); решения собираются в карточки, а не оцениваются.
- Каждая цифра с единицей; «неизвестно» — `null`, а не ноль (разделы 2, 8.1, 11); причина без записи в журнале называется «не названа», а не выдумывается.
- Допущения модели видны в разборе (раздел 16): пороги разбора — учебное допущение `DEBRIEF-V1`, строка `packages/sim/data/rules/norms.json` (массив `modernEnvironment`, `kind: "assumption"`, `id` `kshvi-debrief-rules`).
- Язык интерфейса и сообщений — русский, без английских подписей состояний; три окна не меньше 1920×1080; на показ выносится целый бой (разделы 2, 17).
- Проверки: во время работы — `npx vitest run <файл>`; перед коммитом каждой задачи — `npm run typecheck 2>&1 | tail -3`; полный `npm test 2>&1 | grep -E "Test Files|Tests |FAIL"` — один раз в задаче 12. Коммиты на русском.

## Review Focus

- Разбор до `COMPLETED` не отдаёт скрытого никому — ни руководителю с `TRUTH_READ`, ни участнику: функция бросает ошибку, маршрут `409` без тела разбора — тесты в задачах 1 и 7.
- Чужая организация, роль без полномочий командного пункта, сторона, которой нет в операции: `403` до проверки состояния, поэтому о завершении боя они не узнают; участник стороны B до `COMPLETED` получает тот же `409`, что и сторона A — тест в задаче 7.
- Участник комнаты получает истину только после открытия разбора ролью с `TRUTH_READ`; открыть сам не может — тест в задаче 7.
- Повторное построение и построение по заново собранному из журнала состоянию дают одинаковый результат, журнал и ГСЧ не меняются, в коде разбора нет `Math.random`, `Date.now`, `createRng` — тесты в задаче 6.
- Операция без решений, без плановых показателей или без контрольных точек, а также построение без исходного состояния дают разбор с пустыми разделами и пометкой ограничения, а не падение и не нули; показатель «неизвестно» остаётся `null` — тесты в задачах 3 и 6.

---

## Структура файлов

`packages/kshvi/src/command/debrief/`: `types.ts` (тип `CommandDebrief` и разделы, подписи), `rules.ts` (`DEBRIEF_RULES`), `fact-payloads.ts` (чтение `payload`), `frames.ts` (кадры по журналу, сверка журнала), `timeline.ts`, `plan-fact.ts`, `attribution.ts`, `turning-points.ts`, `revealed.ts`, `decisions-review.ts`, `delivery.ts`, `morale-chain.ts`, `workload.ts`, `two-teams.ts`, `frame-projection.ts` (кадр для карты), `archive-components.ts`, `build.ts`, `index.ts`.
`services/kshvi/src/command/`: `command-debrief-service.ts`, `command-debrief-repository.ts` (память и PostgreSQL), `command-debrief-routes.ts`; миграция `services/kshvi/src/store/migrations/013-command-debriefs.sql` (011 — часть 01, 012 — часть 02).
`apps/editor/src/modern/kshvi/command/debrief/`: `DebriefView.tsx`, `DebriefTimeline.tsx`, `DebriefMapScrubber.tsx`, `DebriefDecisions.tsx`, `DebriefFacilitator.tsx`, `DebriefGate.tsx`, `debrief-client.ts`, `useOperationReplay.ts`, `debrief.css`.
Тесты: `packages/kshvi/tests/command-debrief-*.test.ts`, `services/kshvi/tests/command-debrief-*.test.ts`, `apps/editor/tests/kshvi-command-debrief.test.tsx` и `.spec.ts`.

---

### Task 1: Тип `CommandDebrief`, правила, фикстура завершённого боя, отказ до `COMPLETED`

**Files:**
- Create: `packages/kshvi/src/command/debrief/types.ts`, `rules.ts`, `fact-payloads.ts`, `build.ts`, `index.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт `./debrief`)
- Modify: `packages/sim/data/rules/norms.json` (строка `kshvi-debrief-rules` в `modernEnvironment`)
- Create: `packages/kshvi/tests/helpers/command-debrief-fixture.ts`
- Test: `packages/kshvi/tests/command-debrief-gate.test.ts`

**Interfaces:**
- Consumes: `OperationState`, `OperationFact`, `AssembledDecision`, `DecisionForecast`, `EscalationReason`, `StaffAreaId`, `CommandMode`, `LonLat`, `createOperation`, `advanceOperation`, `applyDecisionCommand`, `referenceCommandScenario`, `ACTION_TYPES`
- Produces (`types.ts`):

```ts
export type DebriefMeasure = number | null;                 // null — неизвестно, не ноль
export type CheckpointRef = Readonly<{ index: number; at: string; seq: number }>;

export type CheckpointEntry = Readonly<{
  kind: 'CHECKPOINT' | 'END'; index: number | null; at: string; seq: number;   // END — хвост после последней точки
  newReports: number; contradictions: number; brokenObjectiveIds: readonly string[];
  enemyKnown: DebriefMeasure; enemyTotal: DebriefMeasure;                     // единицы чужих сторон: известные стороне / всего
  assembled: number; accepted: number; rejected: number; delivered: number; executed: number; failed: number;   // в интервале (прошлая точка, эта]
  carriedOver: readonly Readonly<{ sectionId: string; area: StaffAreaId; decisionId: string | null }>[];       // секция без нового решения: войска продолжили прежнее
}>;

export type DebriefCause = Readonly<{
  kind: 'EVENT' | 'DECISION_FAILED' | 'DECISION_LATE' | 'NOT_DELIVERED' | 'MORALE' | 'UNEXPLAINED';
  seq: number | null; at: string; text: string; refId: string | null;        // text — по-русски
}>;
export type PlanFactRow = Readonly<{
  indicatorId: string; title: string; unit: string; at: string;
  planned: number; actual: DebriefMeasure; deviation: DebriefMeasure; broken: boolean | null;   // null — факт неизвестен
  causes: readonly DebriefCause[];
}>;
export type ObjectiveDebriefOutcome = Readonly<{
  objectiveId: string; title: string; deadlineAt: string;
  status: 'MET' | 'BROKEN'; brokenAtIndex: number | null; causes: readonly DebriefCause[];
}>;
export type TurningPoint = Readonly<{
  checkpointIndex: number | null; at: string; indicatorId: string; title: string; unit: string;
  before: number; after: number; delta: number; normalizedDelta: number;    // |Δ| / размах показателя за бой, 0..1
  causes: readonly DebriefCause[]; decisionIds: readonly string[]; settlesObjectiveIds: readonly string[];
}>;

export type TruthKnowledgeRow = Readonly<{
  unitId: string; name: string; truePosition: LonLat; knownPosition: LonLat | null;
  ageMinutes: DebriefMeasure; errorKm: DebriefMeasure; confidence: DebriefMeasure; status: 'KNOWN' | 'FALSE' | 'UNKNOWN';
}>;
export type TruthKnowledgeFrame = Readonly<{ checkpointIndex: number | null; at: string; seq: number; rows: readonly TruthKnowledgeRow[] }>;
export type RevealedForSide = Readonly<{
  agentIntents: readonly Readonly<{ seq: number; at: string; sideId: string; summary: string; reasons: readonly string[]; targetUnitIds: readonly string[] }>[];
  opposingDecisions: readonly Readonly<{ decisionId: string; sideId: string; actionTypeId: string; startAt: string; status: AssembledDecision['status']; unitIds: readonly string[] }>[];
  falseContacts: readonly Readonly<{ contactId: string; unitId: string; observedAt: string; confidence: number; source: string; actedOnDecisionIds: readonly string[] }>[];
  falseReports: readonly Readonly<{ reportId: string; at: string; receivedAt: string; kind: string; contradictedByReportId: string | null }>[];
  truthVsKnowledge: readonly TruthKnowledgeFrame[];
  unseenEvents: readonly Readonly<{ eventId: string; kind: string; title: string; at: string; status: 'NOT_REPORTED' | 'NOT_REACHED' }>[];
}>;

export type DecisionReview = Readonly<{
  decisionId: string; sectionId: string; actionTypeId: string; area: StaffAreaId | null; unitIds: readonly string[]; startAt: string;
  status: AssembledDecision['status']; assembledBy: AssembledDecision['assembledBy'];
  decidedBy: string | null; decidedByRole: 'COMMANDER' | 'STAFF_OFFICER' | 'AGENT' | null;
  escalated: boolean; escalationReasons: readonly EscalationReason[];
  commanderChoice: 'NOT_ESCALATED' | 'ACCEPTED_PROPOSED' | 'CHOSE_OTHER_VARIANT' | 'REJECTED' | 'NOT_DECIDED';
  variantsCompared: readonly string[];                       // id других решений той же секции
  forecast: DecisionForecast | null;
  actual: Readonly<{ successful: boolean; lossesPersonnel: number; resourceSpent: number; durationMinutes: number }> | null;
  forecastVsActual: Readonly<{ lossesDelta: DebriefMeasure; resourceDelta: DebriefMeasure; durationDeltaMinutes: DebriefMeasure }>;   // факт − прогноз
  delivery: Readonly<{ acceptedAt: string | null; deliveredAt: string | null; delayMinutes: DebriefMeasure; lateAgainstDeadlineMinutes: DebriefMeasure; notDelivered: boolean }>;
  failure: string | null; concurrentOpposingDecisionIds: readonly string[];
}>;
export type DeliveryItem = Readonly<{
  decisionId: string; delayMinutes: DebriefMeasure; notDelivered: boolean; lateAgainstDeadlineMinutes: DebriefMeasure;
  affectedIndicatorIds: readonly string[];
  brokenWhileInTransit: readonly Readonly<{ indicatorId: string; at: string }>[];   // строки плана, сорванные, пока приказ шёл
}>;
export type DeliveryCost = Readonly<{ items: readonly DeliveryItem[]; delayedCount: number; notDeliveredCount: number; lateCount: number }>;

export type MoraleLink = Readonly<{ seq: number; at: string; unitId: string; unitName: string; from: number; to: number;
  causes: readonly Readonly<{ cause: string; label: string; delta: number; ref: string | null }>[] }>;
export type MoraleChain = Readonly<{
  links: readonly MoraleLink[];
  delayedDecisions: readonly Readonly<{ decisionId: string; delayMinutes: number; worstBand: string | null }>[];
  refusals: readonly Readonly<{ decisionId: string; at: string; unitIds: readonly string[]; text: string }>[];
  unknownUnitIds: readonly string[]; assumptionIds: readonly string[];
}>;
export type AreaLoad = Readonly<{
  area: StaffAreaId; sectionsOpened: number; decisionsAssembled: number; decisionsAccepted: number; escalatedToCommander: number;
  busyMinutes: number; idleMinutes: number; idleShare: number; longestIdleMinutes: number;
  idleWindows: readonly Readonly<{ from: string; to: string }>[]; lateDecisions: number; unresolvedConflicts: number;
}>;
export type PersonLoad = Readonly<{ userId: string; role: 'COMMANDER' | 'STAFF_OFFICER' | 'AGENT'; areas: readonly StaffAreaId[]; assembled: number; accepted: number; rejected: number }>;

export type SideDebrief = Readonly<{
  sideId: string; controlledBy: 'TEAM' | 'AGENTS';
  timeline: readonly CheckpointEntry[];
  planFact: Readonly<{ rows: readonly PlanFactRow[]; objectives: readonly ObjectiveDebriefOutcome[] }>;
  turningPoints: readonly TurningPoint[]; revealed: RevealedForSide;
  decisions: readonly DecisionReview[]; delivery: DeliveryCost; morale: MoraleChain;
  areas: readonly AreaLoad[]; people: readonly PersonLoad[];
}>;
export type KnowledgeGapRow = Readonly<{ checkpointIndex: number | null; at: string; sideId: string; enemyTotal: number;
  enemyKnown: number; falseShare: DebriefMeasure; meanErrorKm: DebriefMeasure }>;
export type TwoTeamDebrief = Readonly<{ knowledgeGap: readonly KnowledgeGapRow[] }>;

export type CommandDebrief = Readonly<{
  schemaVersion: 1; sessionId: string; mode: CommandMode; startAt: string; endAt: string; builtFromSeq: number;
  checkpoints: readonly CheckpointRef[];
  sides: readonly SideDebrief[];                 // порядок — как в scenario.sides; обе стороны рядом в режиме двух команд
  twoTeams: TwoTeamDebrief | null;
  assumptionIds: readonly string[]; limitations: readonly string[];
}>;
export class DebriefNotCompletedError extends Error { readonly code = 'DEBRIEF_NOT_COMPLETED'; }
export const DECISION_STATUS_LABELS: Readonly<Record<AssembledDecision['status'], string>>;
// DRAFT 'Черновик', PROPOSED 'Передано командующему', ACCEPTED 'Принято', REJECTED 'Отклонено', SENT 'Отправлено',
// DELIVERED 'Доведено', EXECUTING 'Исполняется', DONE 'Исполнено', NOT_DELIVERED 'Не доведено', FAILED 'Сорвано'
export const CAUSE_KIND_LABELS: Readonly<Record<DebriefCause['kind'], string>>;
// 'Событие', 'Сорванное решение', 'Опоздавшее решение', 'Не доведено', 'Состояние личного состава', 'Причина не названа'
export const COMMANDER_CHOICE_LABELS: Readonly<Record<DecisionReview['commanderChoice'], string>>;
// 'Без передачи командующему', 'Принято как предложено', 'Выбран другой вариант', 'Отклонено', 'Решение не принято'
export const REVEALED_STATUS_LABELS: Readonly<Record<TruthKnowledgeRow['status'] | 'NOT_REPORTED' | 'NOT_REACHED', string>>;
// KNOWN 'Известно', FALSE 'Ложное сведение', UNKNOWN 'Неизвестно', NOT_REPORTED 'Не дошло до стороны', NOT_REACHED 'Не наступило до конца боя'
```

- Produces (`rules.ts`): `DEBRIEF_RULES = { assumptionId: 'DEBRIEF-V1', planTolerance: 0.1, turningPointsPerSide: 5, causesPerItem: 5, moraleLinkMinDelta: 5, falseContactActRadiusKm: 10, moraleAffectedGroups: ['Темп и план', 'Личный состав', 'Морально-психологическое состояние'] } as const`; `function isPlanBroken(planned: number, actual: number | null): boolean | null` — `null` при неизвестном факте, иначе `|actual − planned| > |planned| × planTolerance`.
- Produces (`build.ts`): `function buildCommandDebrief(state: OperationState, initial?: OperationState): CommandDebrief` — бросает `DebriefNotCompletedError` («Разбор открывается только после завершения операции») при `status !== 'COMPLETED'`; без `initial` кадры пусты, поля, которым нужны кадры, `null`/пусты, в `limitations` — «Нет исходного состояния: положения и показатели по контрольным точкам неизвестны». Разделы подключаются задачами 2–6; в этой задаче они пустые массивы/объекты нужной формы.
- Produces (`fact-payloads.ts`): единственное место чтения `payload` фактов (функции `checkpointIndexOf(fact)`, `brokenObjectivesOf(fact)`, `decisionIdOf(fact)`, `eventInfoOf(fact)`, `intentOf(fact)`, `actorOf(fact)`); остальные файлы разбора `payload` напрямую не читают.
- Produces (фикстура): `const DEBRIEF_SEED`, `function completedOperation(mode?: CommandMode): Readonly<{ initial: OperationState; final: OperationState }>` (по умолчанию `TEAM_VS_COMPUTER`, результат кэшируется по режиму), `function deepFreeze<T>(value: T): T`, `function endFrame(state: OperationState): OperationFrame` (для точечных тестов задач 3–6).

Фикстура: `createOperation({ sessionId: 's-debrief', mode, draft: { ...emptyPreparationDraft(AT), command: referenceCommandScenario(AT) }, seed: DEBRIEF_SEED })`; затем цикл по контрольным точкам (`advanceOperation` до `clock.nextCheckpointAt`); на первых двух точках офицер собирает и принимает решения областей `STAFF_AREAS[0..2]` первой стороны (типы из `ACTION_TYPES` нужной области, силы стороны — как в тестах конструктора части 04: `rg -l "type: 'assemble'" packages/kshvi/tests`), на второй точке одно решение уходит командующему (`propose` → `accept`), одно отклоняется (`reject`); в `TEAM_VS_TEAM` то же делает вторая сторона; затем `advanceOperation` до `clock.endAt`.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-debrief-gate.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { DEBRIEF_RULES, DebriefNotCompletedError, buildCommandDebrief, isPlanBroken } from '../src/command';
import { completedOperation } from './helpers/command-debrief-fixture';

describe('фикстура завершённого боя', () => {
  it('бой завершён, журнал содержит все виды фактов разбора, повтор даёт то же состояние', () => {
    const { final } = completedOperation();
    expect(final.status).toBe('COMPLETED');
    const types = new Set(final.journal.map(fact => fact.type));
    for (const type of ['checkpoint', 'event', 'report', 'decision.assembled', 'decision.accepted', 'decision.delivered',
      'decision.executed', 'morale.changed', 'agent.intent']) expect(types).toContain(type);
    expect(Object.values(final.knowledge).flat().some(contact => contact.isFalse)).toBe(true);
    expect(JSON.stringify(completedOperation().final)).toBe(JSON.stringify(final));
  });
});

describe('отказ до завершения', () => {
  it('запущенная операция: ошибка с русским текстом, ничего не построено', () => {
    const { initial } = completedOperation();
    expect(initial.status).toBe('RUNNING');
    expect(() => buildCommandDebrief(initial)).toThrow(DebriefNotCompletedError);
    expect(() => buildCommandDebrief(initial)).toThrow('Разбор открывается только после завершения операции');
  });
  it('шапка разбора; без исходного состояния — пометка ограничения', () => {
    const { initial, final } = completedOperation();
    const full = buildCommandDebrief(final, initial);
    expect(full).toMatchObject({ schemaVersion: 1, sessionId: 's-debrief', mode: 'TEAM_VS_COMPUTER',
      startAt: final.clock.startAt, endAt: final.clock.endAt, builtFromSeq: final.journal.at(-1)!.seq, limitations: [] });
    expect(full.sides.map(side => side.sideId)).toEqual(final.scenario.sides.map(side => side.sideId));
    expect(buildCommandDebrief(final).limitations).toEqual([expect.stringContaining('Нет исходного состояния')]);
  });
});

it('правила разбора — строка norms.json с теми же числами', () => {
  const row = (norms.modernEnvironment as Array<Record<string, unknown>>).find(item => item.id === 'kshvi-debrief-rules');
  expect(row).toMatchObject({ kind: 'assumption', parameters: DEBRIEF_RULES });
  expect(String(row!.title)).toContain('учебное допущение');
});

it('срыв строки плана: допуск 10 % плановой величины, неизвестное — null', () => {
  expect([isPlanBroken(100, 95), isPlanBroken(100, 85), isPlanBroken(100, null), isPlanBroken(0, 0), isPlanBroken(0, 1)])
    .toEqual([false, true, null, false, true]);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-debrief-gate.test.ts`
Expected: FAIL — `buildCommandDebrief` не экспортирован. Если после реализации фикстуры утверждения о видах фактов или ложном сведении не выполняются, подобрать `DEBRIEF_SEED` (не больше пяти попыток) и зафиксировать найденное значение в фикстуре.

- [ ] **Step 3: Implement** типы, подписи, `DEBRIEF_RULES`, `isPlanBroken`, `fact-payloads.ts`, каркас `buildCommandDebrief`, строку `kshvi-debrief-rules` в norms.json (`module: "packages/kshvi/src/command/debrief/rules.ts"`, `title` с «учебное допущение», `source: "Учебное допущение DEBRIEF-V1"`, `limitations: "Только аналитика разбора проведения КШВИ; на ход модели не влияет"`), фикстуру.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-debrief-gate.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-debrief-gate.test.ts packages/kshvi/tests/helpers/command-debrief-fixture.ts packages/sim/data/rules/norms.json
git commit -m "КШВИ: тип разбора проведения, правила разбора, отказ до завершения боя"
```

---

### Task 2: Кадры по журналу и ход по контрольным точкам (этап 88)

**Files:**
- Create: `packages/kshvi/src/command/debrief/frames.ts`, `timeline.ts`
- Modify: `packages/kshvi/src/command/debrief/build.ts` (кадры и `timeline` каждой стороны)
- Test: `packages/kshvi/tests/command-debrief-timeline.test.ts`

**Interfaces:**
- Consumes: `replayOperation`, `computeIndicators`, `OperationFact`, фикстура (задача 1)
- Produces (`frames.ts`):
  - `type OperationFrame = Readonly<{ kind: 'START' | 'CHECKPOINT' | 'END'; index: number | null; at: string; seq: number; state: OperationState }>`
  - `function operationFrames(initial: OperationState, final: OperationState): readonly OperationFrame[]` — `START` = `initial` (`seq` 0), по кадру на каждый факт `checkpoint` (`replayOperation(initial, journal до его seq)`), `END` = итоговое состояние; порядок по `seq`
  - `function verifyJournalReplay(initial: OperationState, final: OperationState): boolean` — `replayOperation(initial, final.journal)` совпадает с `final` по каноническому JSON
  - `function stateAtTime(initial: OperationState, final: OperationState, at: string): OperationState` — `replayOperation` по фактам с `at ≤ at`, результат кэшируется по `at` в пределах пары `(initial, final)`
- Produces (`timeline.ts`): `function buildTimeline(frames: readonly OperationFrame[], final: OperationState, sideId: string): readonly CheckpointEntry[]` — по записи на каждый кадр `CHECKPOINT` и всегда одна `END` (хвост после последней точки, возможно пустой); счётчики решений — из фактов `decision.*` стороны в интервале; `newReports` — факты `report` стороны; `contradictions` — донесения стороны с `contradictsReportId`, у которых `receivedAt` в интервале; `brokenObjectiveIds` — из факта точки, только цели стороны; `enemyTotal` — единицы других сторон в кадре, `enemyKnown` — из них те, на кого в `knowledge[sideId]` кадра есть неложный контакт; `carriedOver` — секции стороны кадра в `OPEN|DECIDED`, по которым в интервале нет `decision.assembled|accepted`.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { buildCommandDebrief, operationFrames, verifyJournalReplay } from '../src/command';
import { completedOperation } from './helpers/command-debrief-fixture';

const { initial, final } = completedOperation();
const checkpoints = final.journal.filter(fact => fact.type === 'checkpoint');

it('журнал воспроизводит итоговое состояние; потеря факта это выдаёт', () => {
  expect(verifyJournalReplay(initial, final)).toBe(true);
  expect(verifyJournalReplay(initial, { ...final, journal: final.journal.filter(fact => fact.type !== 'decision.accepted') })).toBe(false);
});

it('кадры: начало, по кадру на точку, конец — по возрастанию seq', () => {
  const frames = operationFrames(initial, final);
  expect(frames[0]).toMatchObject({ kind: 'START', index: null, seq: 0 });
  expect(frames.filter(frame => frame.kind === 'CHECKPOINT').map(frame => frame.seq)).toEqual(checkpoints.map(fact => fact.seq));
  expect(frames.at(-1)).toMatchObject({ kind: 'END', seq: final.journal.at(-1)!.seq });
  expect(frames.every((frame, i) => i === 0 || frame.seq >= frames[i - 1]!.seq)).toBe(true);
  expect(frames[1]!.state.clock.now).toBe(checkpoints[0]!.at);
});

describe('ход по контрольным точкам', () => {
  const debrief = buildCommandDebrief(final, initial);
  const side = debrief.sides[0]!;
  it('по записи на каждую точку и хвост; счётчики решений сходятся с журналом', () => {
    expect(side.timeline.filter(entry => entry.kind === 'CHECKPOINT')).toHaveLength(checkpoints.length);
    const total = (key: 'assembled' | 'accepted' | 'rejected' | 'delivered' | 'executed' | 'failed') =>
      side.timeline.reduce((sum, entry) => sum + entry[key], 0);
    const count = (type: string) => final.journal.filter(fact => fact.type === type && fact.sideId === side.sideId).length;
    expect([total('assembled'), total('accepted'), total('rejected'), total('delivered')])
      .toEqual([count('decision.assembled'), count('decision.accepted'), count('decision.rejected'), count('decision.delivered')]);
  });
  it('известных сил противника не больше, чем всего; без исходного состояния — null, не ноль', () => {
    for (const entry of side.timeline) expect(entry.enemyKnown!).toBeLessThanOrEqual(entry.enemyTotal!);
    expect(buildCommandDebrief(final).sides[0]!.timeline.every(entry => entry.enemyKnown === null && entry.enemyTotal === null)).toBe(true);
  });
  it('«осталось старому приказу»: в интервале по такой секции нет нового решения', () => {
    const sectionOf = (id: unknown) => final.decisions[String(id)]?.sectionId;
    let previous = 0;
    for (const entry of side.timeline) {
      const touched = final.journal.filter(fact => fact.seq > previous && fact.seq <= entry.seq && fact.sideId === side.sideId
        && (fact.type === 'decision.assembled' || fact.type === 'decision.accepted')).map(fact => sectionOf(fact.payload.decisionId));
      for (const kept of entry.carriedOver) expect(touched).not.toContain(kept.sectionId);
      previous = entry.seq;
    }
    expect(side.timeline.some(entry => entry.carriedOver.length > 0)).toBe(true);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-debrief-timeline.test.ts`
Expected: FAIL — `operationFrames` не экспортирован.

- [ ] **Step 3: Implement `frames.ts`, `timeline.ts`, подключить в `build.ts`.** Кадры считаются по срезам от `initial` (число срезов — число контрольных точек); если `replayOperation(промежуточное, срез)` даёт то же, исполнитель вправе считать инкрементально, но тест `verifyJournalReplay` остаётся.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-debrief-timeline.test.ts packages/kshvi/tests/command-debrief-gate.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/debrief packages/kshvi/tests/command-debrief-timeline.test.ts
git commit -m "КШВИ: разбор — кадры по журналу и ход по контрольным точкам"
```

---

### Task 3: План против факта с причинами и точки перелома (этапы 89, 91)

**Files:**
- Create: `packages/kshvi/src/command/debrief/attribution.ts`, `plan-fact.ts`, `turning-points.ts`
- Modify: `packages/kshvi/src/command/debrief/build.ts`
- Test: `packages/kshvi/tests/command-debrief-plan-fact.test.ts`

**Interfaces:**
- Consumes: `OperationFrame`, `stateAtTime` (задача 2); `computeIndicators`, `COMMAND_INDICATORS`; `DEBRIEF_RULES`, `isPlanBroken`; факты `event`, `decision.failed|delivered`, `morale.changed`
- Produces:
  - `function attributeCauses(final: OperationState, sideId: string, indicatorId: string, fromSeq: number, toSeq: number): readonly DebriefCause[]` — факты окна `(fromSeq, toSeq]` стороны (`fact.sideId === sideId`, либо `null` и сторона в `payload.sideIds`), не больше `causesPerItem`, по возрастанию `seq`: `event` с `affectedIndicatorIds ∋ indicatorId` → `EVENT` (текст «Событие: {title}»); `decision.failed` решения, чей `forecast.affectedIndicatorIds ∋ indicatorId` → `DECISION_FAILED`, а при `cause === 'MORALE_REFUSAL'` → `MORALE` («Отказ от задачи: {text}»); `decision.delivered` после срока секции для такого решения → `DECISION_LATE`; решение в статусе `NOT_DELIVERED` с таким показателем в прогнозе → `NOT_DELIVERED`; `morale.changed` с падением не меньше `moraleLinkMinDelta` у единицы стороны, если группа показателя из `moraleAffectedGroups` → `MORALE`; нет ни одной причины → одна `UNEXPLAINED` с текстом «Причина в журнале не названа»
  - `function buildPlanFact(initial: OperationState, final: OperationState, frames: readonly OperationFrame[], sideId: string): SideDebrief['planFact']` — по строке на каждый `scenario.plannedIndicators` стороны: факт — `computeIndicators(stateAtTime(initial, final, planned.at), sideId)`, окно причин — от прошлой плановой точки того же показателя (или начала) до этой; цели — из `scenario.objectives` стороны: `status` по последнему факту `checkpoint`, `brokenAtIndex` — первая точка, после которой цель не выходила из срыва
  - `function rankTurningCandidates<T extends Readonly<{ normalizedDelta: number; checkpointIndex: number | null; indicatorId: string }>>(candidates: readonly T[]): readonly T[]` — по убыванию `normalizedDelta`, при равенстве по возрастанию `checkpointIndex`, затем `indicatorId`
  - `function buildTurningPoints(frames: readonly OperationFrame[], final: OperationState, sideId: string, objectives: SideDebrief['planFact']['objectives']): readonly TurningPoint[]` — по соседним кадрам изменения каждого показателя с известным значением в обоих кадрах; `normalizedDelta = |Δ| / (max − min показателя по всем кадрам)` (показатели с нулевым размахом пропускаются); первые `turningPointsPerSide`; `causes` — `attributeCauses` по окну между кадрами, `decisionIds` — решения из причин, `settlesObjectiveIds` — цели, у которых `brokenAtIndex` равен индексу этой точки

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { COMMAND_INDICATORS, attributeCauses, buildCommandDebrief, computeIndicators, rankTurningCandidates, replayOperation } from '../src/command';
import { completedOperation } from './helpers/command-debrief-fixture';
import { moraleOperation, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';

const pace = COMMAND_INDICATORS.find(item => item.group === 'Темп и план')!.id;
const forecast = (ids: string[]) => ({ successProbability: .7, lossesPersonnel: 100, resourceSpent: 10, durationMinutes: 120, affectedIndicatorIds: ids, affectedSectionIds: [] });
const micro = () => {
  const base = withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]), [
    { at: '2030-01-01T07:00:00Z', type: 'event', sideId: 'red', payload: { eventId: 'e1', kind: 'GRID_COLLAPSE', title: 'Обрушение энергосистемы', affectedIndicatorIds: [pace] } },
    { at: '2030-01-01T08:00:00Z', type: 'decision.failed', sideId: 'red', payload: { decisionId: 'd1', cause: 'MORALE_REFUSAL', text: 'МПС 12 % ниже порога 15 %' } },
    { at: '2030-01-01T09:00:00Z', type: 'event', sideId: 'blue', payload: { eventId: 'e2', affectedIndicatorIds: [pace] } },
  ]);
  return { ...base, decisions: { d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], forecast: forecast([pace]) }) } };
};

describe('причины', () => {
  it('событие и отказ по МПС называются по-русски; чужое и вне окна не берётся', () => {
    const state = micro();
    const [first, last] = [state.journal.find(fact => fact.type === 'event')!.seq, state.journal.at(-1)!.seq];
    const causes = attributeCauses(state, 'red', pace, first - 1, last);
    expect(causes.map(cause => cause.kind)).toEqual(['EVENT', 'MORALE']);
    expect(causes[0]!.text).toContain('Обрушение энергосистемы');
    expect(causes[1]!.text).toContain('МПС 12 %');
    expect(attributeCauses(state, 'red', pace, first, last).map(cause => cause.kind)).toEqual(['MORALE']);
  });
  it('нет причин в журнале — «не названа», а не выдумка', () => {
    const state = micro();
    expect(attributeCauses(state, 'red', 'unknown-indicator', 0, state.journal.at(-1)!.seq)).toEqual([expect.objectContaining({ kind: 'UNEXPLAINED', text: 'Причина в журнале не названа', refId: null })]);
  });
});

describe('план против факта', () => {
  const { initial, final } = completedOperation();
  const side = buildCommandDebrief(final, initial).sides[0]!;
  const planned = final.scenario.plannedIndicators.filter(item => item.sideId === side.sideId);
  it('строка на каждую плановую точку; факт равен расчёту в тот момент; срыв и отклонение согласованы', () => {
    expect(side.planFact.rows).toHaveLength(planned.length);
    for (const row of side.planFact.rows) {
      const state = replayOperation(initial, final.journal.filter(fact => fact.at <= row.at));
      const actual = computeIndicators(state, side.sideId).find(item => item.indicatorId === row.indicatorId)!.value;
      expect(row.actual).toBe(actual);
      if (actual === null) expect([row.deviation, row.broken]).toEqual([null, null]);
      else expect(row.deviation).toBeCloseTo(actual - row.planned, 6);
      expect(row.unit).not.toBe('');
      if (row.broken) expect(row.causes.length).toBeGreaterThan(0);
    }
  });
  it('цели: статус по последней точке', () => {
    const last = final.journal.filter(fact => fact.type === 'checkpoint').at(-1)!;
    for (const goal of side.planFact.objectives) expect(goal.status === 'BROKEN').toBe((last.payload.brokenObjectiveIds as string[]).includes(goal.objectiveId));
  });
});

describe('точки перелома', () => {
  it('порядок при равенстве — по точке, затем по показателю', () => {
    const rows = [{ normalizedDelta: .5, checkpointIndex: 2, indicatorId: 'b' }, { normalizedDelta: .9, checkpointIndex: 5, indicatorId: 'z' },
      { normalizedDelta: .5, checkpointIndex: 2, indicatorId: 'a' }, { normalizedDelta: .5, checkpointIndex: 1, indicatorId: 'q' }];
    expect(rankTurningCandidates(rows).map(row => row.indicatorId)).toEqual(['z', 'q', 'a', 'b']);
  });
  it('не больше пяти, по убыванию, у каждой есть причины и известные значения до и после', () => {
    const { initial, final } = completedOperation();
    const points = buildCommandDebrief(final, initial).sides[0]!.turningPoints;
    expect(points.length).toBeGreaterThan(0);
    expect(points.length).toBeLessThanOrEqual(5);
    expect(points.map(point => point.normalizedDelta)).toEqual([...points.map(point => point.normalizedDelta)].sort((a, b) => b - a));
    for (const point of points) {
      expect(point.causes.length).toBeGreaterThan(0);
      expect(Number.isFinite(point.before) && Number.isFinite(point.after)).toBe(true);
      expect(point.normalizedDelta).toBeLessThanOrEqual(1);
    }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-debrief-plan-fact.test.ts`
Expected: FAIL — `attributeCauses` не экспортирована.

- [ ] **Step 3: Implement `attribution.ts`, `plan-fact.ts`, `turning-points.ts`, подключить в `build.ts`** (`planFact`, `turningPoints` стороны; без `initial` — `rows: []`, `objectives` по последнему факту точки, `turningPoints: []`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-debrief-plan-fact.test.ts packages/kshvi/tests/command-debrief-timeline.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/debrief packages/kshvi/tests/command-debrief-plan-fact.test.ts
git commit -m "КШВИ: разбор — план против факта с причинами и точки перелома"
```

---

### Task 4: Открытие скрытого (этап 90)

**Files:**
- Create: `packages/kshvi/src/command/debrief/revealed.ts`
- Modify: `packages/kshvi/src/command/debrief/build.ts`
- Test: `packages/kshvi/tests/command-debrief-revealed.test.ts`

**Interfaces:**
- Consumes: `OperationFrame`, `endFrame` (фикстура), `distanceKm` (часть 06), `DEBRIEF_RULES.falseContactActRadiusKm`
- Produces: `function buildRevealed(frames: readonly OperationFrame[], final: OperationState, sideId: string): RevealedForSide`:
  - `agentIntents` — факты `agent.intent` с `fact.sideId !== sideId`; `opposingDecisions` — все решения других сторон, кроме `DRAFT`, по `decisionId`
  - `falseContacts` — `final.knowledge[sideId]` с `isFalse`; `actedOnDecisionIds` — решения этой стороны с фактом `decision.assembled` после `observedAt` контакта и геометрией (любая точка) в пределах `falseContactActRadiusKm` от `position`; `falseReports` — `final.reports[sideId]` с `isFalse`, `contradictedByReportId` — донесение с `contradictsReportId` на него
  - `truthVsKnowledge` — по записи на каждый кадр `CHECKPOINT` и `END`: строка на каждую единицу других сторон; последний контакт на неё с `observedAt ≤ кадра`: неложный → `KNOWN`, ложный → `FALSE`, нет → `UNKNOWN` (поля известного — `null`); `ageMinutes = кадр − observedAt`, `errorKm = distanceKm(truePosition, knownPosition)`; свои единицы в строках не появляются
  - `unseenEvents` — события `final.events` с `sideIds ∋ sideId`: нет факта `report` стороны с таким `eventId` и событие произошло (есть факт `event`) → `NOT_REPORTED`; события нет в журнале (`at` позже конца боя) → `NOT_REACHED`; замеченные не перечисляются

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { buildCommandDebrief, buildRevealed, distanceKm } from '../src/command';
import { completedOperation, endFrame } from './helpers/command-debrief-fixture';
import { moraleOperation, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';

const AT = '2030-01-01T06:00:00Z';
const hourBefore = '2030-01-01T05:00:00Z';
const contact = (over: object) => ({ id: 'c1', observerSideId: 'red', unitId: 'b1', position: [30.2, 50] as const, observedAt: hourBefore,
  confidence: .6, source: 'RECON' as const, isFalse: false, ...over });
const world = (contacts: object[], facts: object[] = [], extra: object = {}) => {
  const base = withFacts(moraleOperation([testUnit({ id: 'r1', sideId: 'red' }),
    testUnit({ id: 'b1', sideId: 'blue', position: [30.1, 50] }), testUnit({ id: 'b2', sideId: 'blue', position: [31, 50] })]), facts as never);
  return { ...base, clock: { ...base.clock, now: AT }, knowledge: { red: contacts, blue: [] }, ...extra } as never;
};

describe('истина против сведений стороны', () => {
  it('известное, ложное и неизвестное; свои единицы в строках не появляются', () => {
    const state = world([contact({}), contact({ id: 'c2', unitId: 'b2', isFalse: true })]);
    const rows = buildRevealed([endFrame(state)], state, 'red').truthVsKnowledge[0]!.rows;
    expect(rows.map(row => row.unitId).sort()).toEqual(['b1', 'b2']);
    expect(rows.find(row => row.unitId === 'b1')).toMatchObject({ status: 'KNOWN', ageMinutes: 60, confidence: .6 });
    expect(rows.find(row => row.unitId === 'b1')!.errorKm).toBeCloseTo(distanceKm([30.1, 50], [30.2, 50]), 6);
    expect(rows.find(row => row.unitId === 'b2')).toMatchObject({ status: 'FALSE' });
    const none = buildRevealed([endFrame(world([]))], world([]), 'red').truthVsKnowledge[0]!.rows;
    expect(none.every(row => row.status === 'UNKNOWN' && row.knownPosition === null && row.errorKm === null && row.ageMinutes === null)).toBe(true);
  });
});

describe('ложные сведения и события', () => {
  const decision = (at: readonly [number, number]) => testDecision({ id: 'd1', sideId: 'red', unitIds: ['r1'],
    geometry: { kind: 'POINT', coordinates: [at] } });
  it('решение рядом с ложным контактом после его появления — по устаревшему сведению', () => {
    const facts = [{ at: AT, type: 'decision.assembled', sideId: 'red', payload: { decisionId: 'd1' } }];
    const near = world([contact({ isFalse: true })], facts, { decisions: { d1: decision([30.21, 50]) } });
    const far = world([contact({ isFalse: true })], facts, { decisions: { d1: decision([35, 55]) } });
    expect(buildRevealed([endFrame(near)], near, 'red').falseContacts[0]!.actedOnDecisionIds).toEqual(['d1']);
    expect(buildRevealed([endFrame(far)], far, 'red').falseContacts[0]!.actedOnDecisionIds).toEqual([]);
  });
  it('события: не дошло до стороны и не наступило; замеченное не перечисляется', () => {
    const events = [{ id: 'e1', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { title: 'Плотина' } },
      { id: 'e2', kind: 'GRID_COLLAPSE', at: AT, sideIds: ['red'], payload: { title: 'Энергосистема' } },
      { id: 'e3', kind: 'SABOTAGE', at: '2031-01-01T00:00:00Z', sideIds: ['red'], payload: { title: 'Диверсия' } }];
    const facts = [{ at: AT, type: 'event', sideId: null, payload: { eventId: 'e1', sideIds: ['red'] } },
      { at: AT, type: 'event', sideId: null, payload: { eventId: 'e2', sideIds: ['red'] } },
      { at: AT, type: 'report', sideId: 'red', payload: { eventId: 'e2' } }];
    const state = world([], facts, { events });
    expect(buildRevealed([endFrame(state)], state, 'red').unseenEvents.map(item => [item.eventId, item.status]))
      .toEqual([['e1', 'NOT_REPORTED'], ['e3', 'NOT_REACHED']]);
  });
  it('замысел агентов виден только противоположной стороне', () => {
    const state = world([], [{ at: AT, type: 'agent.intent', sideId: 'blue', payload: { summary: 'Удар в стык', reasons: ['Слабая связь'], targetUnitIds: ['r1'] } }]);
    expect(buildRevealed([endFrame(state)], state, 'red').agentIntents).toEqual([expect.objectContaining({ sideId: 'blue', summary: 'Удар в стык', reasons: ['Слабая связь'] })]);
    expect(buildRevealed([endFrame(state)], state, 'blue').agentIntents).toEqual([]);
  });
});

it('на эталонном бое: замысел агентов раскрыт команде, строки истины на каждой точке', () => {
  const { initial, final } = completedOperation();
  const team = buildCommandDebrief(final, initial).sides.find(side => side.controlledBy === 'TEAM')!;
  expect(team.revealed.agentIntents.length).toBeGreaterThan(0);
  expect(team.revealed.truthVsKnowledge).toHaveLength(final.journal.filter(fact => fact.type === 'checkpoint').length + 1);
  expect(team.revealed.falseContacts.length).toBeGreaterThan(0);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-debrief-revealed.test.ts`
Expected: FAIL — `buildRevealed` не экспортирована.

- [ ] **Step 3: Implement `buildRevealed`, подключить в `build.ts`** (`controlledBy` стороны — `AGENTS`, если в журнале есть её факты `agent.intent` или решения с `assembledBy.role === 'AGENT'`, иначе `TEAM`; без кадров `truthVsKnowledge: []`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-debrief-revealed.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/debrief packages/kshvi/tests/command-debrief-revealed.test.ts
git commit -m "КШВИ: разбор — открытие скрытого: замысел, ложные сведения, истина против знаний"
```

---

### Task 5: Прогноз против исхода, кто собирал и принимал, цена доведения (этапы 92, 93)

**Files:**
- Modify: система `decision-execution` (часть 04) — запись `actual` в факты исполнения и `baselineCasualties` в факт доведения
- Create: `packages/kshvi/src/command/debrief/decisions-review.ts`, `delivery.ts`
- Modify: `packages/kshvi/src/command/debrief/build.ts`
- Test: `packages/kshvi/tests/command-debrief-decisions.test.ts`

**Interfaces:**
- Consumes: `PlanFactRow` (задача 3), `AssembledDecision.failure` и `moraleApplied` (часть 06), `decisionIdOf`, `actorOf` (`fact-payloads.ts`)
- Produces:
  - факты решений: `decision.delivered` получает `payload.baselineCasualties: number` (убитые и раненые единиц решения на момент доведения); `decision.executed` и `decision.failed` получают `payload.actual: { successful: boolean; lossesPersonnel: number; resourceSpent: number; durationMinutes: number }` (`lossesPersonnel` — прирост убитых и раненых единиц решения с момента доведения; `durationMinutes` — от доведения; поле добавляется, остальные поля payload не меняются; тесты частей 04 и 06, сверяющие `payload` целиком, дополняются полем: `rg -n "type: 'decision\.(executed|failed|delivered)'" packages/kshvi/tests`)
  - `function buildDecisionReviews(frames: readonly OperationFrame[], final: OperationState, sideId: string): readonly DecisionReview[]` — решения стороны, по которым есть факт `decision.assembled`; `decidedBy` — `acceptedBy`; `decidedByRole` — из `actor` факта принятия; `escalated` — есть факт `decision.proposed`; `commanderChoice` — для переданных: принято это решение → `ACCEPTED_PROPOSED`, отклонено → `REJECTED`, принято другое решение той же секции → `CHOSE_OTHER_VARIANT`, иначе `NOT_DECIDED`; не переданные → `NOT_ESCALATED`; `variantsCompared` — другие `decisionIds` секции; `forecastVsActual` — факт минус прогноз, `null` без `actual`; `delivery` — `acceptedAt` из факта принятия, `deliveredAt` из доведения, `delayMinutes = deliveredAt − acceptedAt`, `lateAgainstDeadlineMinutes` — сколько доведение позже `deadlineAt` секции (иначе `0`; без срока `null`), `notDelivered` — статус `NOT_DELIVERED`; `failure` — `failure.text` решения; `concurrentOpposingDecisionIds` — решения других сторон, чьи интервалы «доведено → исполнено/сорвано/конец боя» пересекаются с интервалом этого
  - `function buildDeliveryCost(reviews: readonly DecisionReview[], final: OperationState, planFactRows: readonly PlanFactRow[]): DeliveryCost` — позиции для решений с задержкой, опозданием или статусом `NOT_DELIVERED`; `affectedIndicatorIds` — из прогноза; `brokenWhileInTransit` — строки плана с `broken === true` по этим показателям, чьё `at` в интервале `[acceptedAt, deliveredAt ?? конец боя]`; счётчики `delayedCount` (задержка > 0), `notDeliveredCount`, `lateCount`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { buildCommandDebrief, buildDecisionReviews, buildDeliveryCost } from '../src/command';
import { completedOperation, endFrame } from './helpers/command-debrief-fixture';
import { moraleOperation, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';

const t = (minutes: number) => new Date(Date.parse('2030-01-01T06:00:00Z') + minutes * 60_000).toISOString();
const forecast = { successProbability: .7, lossesPersonnel: 100, resourceSpent: 10, durationMinutes: 120, affectedIndicatorIds: ['i1'], affectedSectionIds: [] };
const actor = (role: string) => ({ userId: `u-${role}`, role, area: null });
const world = (decision: object, facts: object[], section: object = {}) => {
  const base = withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]), facts as never);
  return { ...base, decisions: { d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], sectionId: 's1', forecast, ...decision } as never) },
    sections: { red: [{ id: 's1', sideId: 'red', area: 'FIRES', decisionIds: ['d1'], deadlineAt: t(60), status: 'DECIDED', decider: 'OFFICER', ...section }] } } as never;
};

it('исход исполненного решения записан в журнал числами', () => {
  const { final } = completedOperation();
  const done = final.journal.filter(fact => fact.type === 'decision.executed');
  expect(done.length).toBeGreaterThan(0);
  for (const fact of done) expect(fact.payload.actual).toEqual({ successful: expect.any(Boolean), lossesPersonnel: expect.any(Number),
    resourceSpent: expect.any(Number), durationMinutes: expect.any(Number) });
});

describe('прогноз против исхода', () => {
  const facts = [
    { at: t(0), type: 'decision.assembled', sideId: 'red', payload: { decisionId: 'd1', actor: actor('STAFF_OFFICER') } },
    { at: t(5), type: 'decision.accepted', sideId: 'red', payload: { decisionId: 'd1', actor: actor('STAFF_OFFICER') } },
    { at: t(95), type: 'decision.delivered', sideId: 'red', payload: { decisionId: 'd1', baselineCasualties: 0 } },
    { at: t(245), type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd1', actual: { successful: true, lossesPersonnel: 160, resourceSpent: 10, durationMinutes: 150 } } },
  ];
  it('отклонения — факт минус прогноз; доведение позже срока секции', () => {
    const state = world({ status: 'DONE', acceptedBy: 'u-STAFF_OFFICER' }, facts);
    const review = buildDecisionReviews([endFrame(state)], state, 'red')[0]!;
    expect(review.forecastVsActual).toEqual({ lossesDelta: 60, resourceDelta: 0, durationDeltaMinutes: 30 });
    expect(review.delivery).toMatchObject({ acceptedAt: t(5), deliveredAt: t(95), delayMinutes: 90, lateAgainstDeadlineMinutes: 35, notDelivered: false });
    expect(review).toMatchObject({ decidedBy: 'u-STAFF_OFFICER', decidedByRole: 'STAFF_OFFICER', commanderChoice: 'NOT_ESCALATED', escalated: false });
  });
  it('нет исхода — неизвестно, не ноль', () => {
    const state = world({ status: 'EXECUTING' }, facts.slice(0, 3));
    const review = buildDecisionReviews([endFrame(state)], state, 'red')[0]!;
    expect(review.actual).toBeNull();
    expect(review.forecastVsActual).toEqual({ lossesDelta: null, resourceDelta: null, durationDeltaMinutes: null });
  });
});

describe('передача командующему', () => {
  const base = [{ at: t(0), type: 'decision.assembled', sideId: 'red', payload: { decisionId: 'd1', actor: actor('STAFF_OFFICER') } },
    { at: t(1), type: 'decision.proposed', sideId: 'red', payload: { decisionId: 'd1' } }];
  it('принято как предложено / отклонено / выбран другой вариант / не принято', () => {
    const choice = (decision: object, extra: object[] = [], section: object = {}) => {
      const state = world(decision, [...base, ...extra], section);
      return buildDecisionReviews([endFrame(state)], state, 'red')[0]!.commanderChoice;
    };
    expect(choice({ status: 'ACCEPTED', acceptedBy: 'u-commander', escalationReasons: ['DEADLINE'] },
      [{ at: t(2), type: 'decision.accepted', sideId: 'red', payload: { decisionId: 'd1', actor: actor('COMMANDER') } }])).toBe('ACCEPTED_PROPOSED');
    expect(choice({ status: 'REJECTED' }, [{ at: t(2), type: 'decision.rejected', sideId: 'red', payload: { decisionId: 'd1' } }])).toBe('REJECTED');
    expect(choice({ status: 'PROPOSED' }, [], { decisionIds: ['d1', 'd2'] })).toBe('NOT_DECIDED');
  });
});

describe('цена доведения', () => {
  it('задержка, недоведённое и сорванное, пока приказ шёл', () => {
    const state = world({ status: 'NOT_DELIVERED' }, [
      { at: t(0), type: 'decision.assembled', sideId: 'red', payload: { decisionId: 'd1', actor: actor('STAFF_OFFICER') } },
      { at: t(10), type: 'decision.accepted', sideId: 'red', payload: { decisionId: 'd1', actor: actor('STAFF_OFFICER') } }]);
    const reviews = buildDecisionReviews([endFrame(state)], state, 'red');
    const rows = [{ indicatorId: 'i1', title: 'Темп', unit: '%', at: t(30), planned: 100, actual: 50, deviation: -50, broken: true, causes: [] }];
    const cost = buildDeliveryCost(reviews, state, rows);
    expect(cost).toMatchObject({ notDeliveredCount: 1, delayedCount: 0 });
    expect(cost.items[0]).toMatchObject({ decisionId: 'd1', notDelivered: true, delayMinutes: null,
      brokenWhileInTransit: [{ indicatorId: 'i1', at: t(30) }] });
  });
});

it('на эталонном бое: у каждого решения указаны кто собрал и кто принял', () => {
  const { initial, final } = completedOperation();
  for (const side of buildCommandDebrief(final, initial).sides) for (const review of side.decisions) {
    expect(review.assembledBy).toEqual(final.decisions[review.decisionId]!.assembledBy);
    expect(review.decidedBy).toBe(final.decisions[review.decisionId]!.acceptedBy);
    expect(review.variantsCompared).not.toContain(review.decisionId);
  }
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-debrief-decisions.test.ts`
Expected: FAIL — в фактах исполнения нет `actual`.

- [ ] **Step 3: Implement** запись `actual` и `baselineCasualties` в `decision-execution`, `decisions-review.ts`, `delivery.ts`, подключение в `build.ts` (`decisions`, `delivery` стороны; `buildDeliveryCost` получает строки плана стороны). Дополнить сверяющие `payload` тесты частей 04 и 06.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-debrief-decisions.test.ts packages/kshvi/tests/command-*.test.ts`
Expected: PASS (включая тесты частей 02–07 после дополнения ожиданий).

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests
git commit -m "КШВИ: разбор — прогноз против исхода, кто собирал и принимал, цена доведения"
```

---

### Task 6: Цепочка МПС, нагрузка, две команды рядом, сборка и детерминизм (этапы 94, 95)

**Files:**
- Create: `packages/kshvi/src/command/debrief/morale-chain.ts`, `workload.ts`, `two-teams.ts`
- Modify: `packages/kshvi/src/command/debrief/build.ts` (полная сборка, `assumptionIds`, `twoTeams`)
- Test: `packages/kshvi/tests/command-debrief-compose.test.ts`

**Interfaces:**
- Consumes: `MORALE_CAUSE_LABELS`, `UnitMoraleTrack.initialAssumptionId` (часть 06); `DecisionReview`, `TruthKnowledgeFrame`, факты `section.opened|closed`
- Produces:
  - `function buildMoraleChain(final: OperationState, sideId: string): MoraleChain` — `links`: факты `morale.changed` стороны с `|to − from| ≥ moraleLinkMinDelta` или сменой диапазона (`morale-band` части 06: `moraleBand(from) !== moraleBand(to)`), `unitName` из `final.units`; `delayedDecisions` — решения стороны с `moraleApplied.delayMinutes > 0`; `refusals` — факты `decision.failed` с `cause === 'MORALE_REFUSAL'`; `unknownUnitIds` — единицы стороны с `morale === null` в конце; `assumptionIds` — различные `initialAssumptionId` треков стороны и `MPS-COMMAND-V1`, по алфавиту
  - `function buildAreaLoads(final: OperationState, sideId: string): readonly AreaLoad[]` — по записи на каждую область из `scenario.staffAreas`; секция «открыта» от факта `section.opened` (либо от `clock.startAt`, если секция была с начала) до `section.closed` (либо до `clock.endAt`); `busy` — объединение интервалов открытых секций области, `idle` — дополнение до длины боя, `idleWindows` — интервалы простоя не короче 1 минуты; `lateDecisions` — решения области с доведением позже срока секции; `unresolvedConflicts` — пары решений с `conflictsWith`, обе не отклонены и обе дошли до `EXECUTING|DONE|FAILED`, считаются один раз; область без секций — `idleShare = 1`
  - `function buildPersonLoads(final: OperationState, sideId: string): readonly PersonLoad[]` — по `userId` из `assembledBy` и `acceptedBy` решений стороны
  - `function buildTwoTeams(sides: readonly SideDebrief[], mode: CommandMode): TwoTeamDebrief | null` — `null` вне `TEAM_VS_TEAM`; иначе по строке на каждую сторону и каждый кадр истины: `enemyTotal`, `enemyKnown` (не `UNKNOWN`), `falseShare` — доля `FALSE` среди известных, `meanErrorKm` — среднее по `KNOWN`; без известных — `null`
  - `buildCommandDebrief` собирает все разделы; `assumptionIds` — объединение `DEBRIEF-V1` и допущений МПС сторон

- [ ] **Step 1: Write the failing tests**

```ts
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { buildAreaLoads, buildCommandDebrief, buildMoraleChain, buildPersonLoads, buildTwoTeams } from '../src/command';
import { completedOperation, deepFreeze } from './helpers/command-debrief-fixture';
import { moraleOperation, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';

const S = Date.parse('2030-01-01T06:00:00Z');
const t = (minutes: number) => new Date(S + minutes * 60_000).toISOString();
const timed = (state: object, end: number, areas: string[]) => ({ ...state, clock: { ...(state as never as { clock: object }).clock, startAt: t(0), endAt: t(end) },
  scenario: { ...(state as never as { scenario: object }).scenario, staffAreas: areas } }) as never;

describe('цепочка МПС', () => {
  it('заметные перемены с причинами по-русски, отказ, задержанное, неизвестное', () => {
    const base = withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red', name: '1-я бригада' }), testUnit({ id: 'b2', sideId: 'red', morale: null })]), [
      { at: t(10), type: 'morale.changed', sideId: 'red', payload: { unitId: 'b1', from: 70, to: 40, causes: [{ cause: 'LOSSES', delta: -30, ref: null }] } },
      { at: t(11), type: 'morale.changed', sideId: 'red', payload: { unitId: 'b1', from: 40, to: 39, causes: [{ cause: 'FATIGUE', delta: -1, ref: null }] } },
      { at: t(20), type: 'decision.failed', sideId: 'red', payload: { decisionId: 'd1', cause: 'MORALE_REFUSAL', unitIds: ['b1'], text: 'МПС 12 % ниже порога 15 %' } }]);
    const chain = buildMoraleChain({ ...base, decisions: { d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], moraleApplied: { worstBand: 'LOW', delayMinutes: 90 } } as never) } } as never, 'red');
    expect(chain.links).toHaveLength(1);
    expect(chain.links[0]).toMatchObject({ unitName: '1-я бригада', from: 70, to: 40, causes: [{ label: 'Потери', delta: -30 }] });
    expect(chain.refusals).toEqual([{ decisionId: 'd1', at: t(20), unitIds: ['b1'], text: 'МПС 12 % ниже порога 15 %' }]);
    expect(chain.delayedDecisions).toEqual([{ decisionId: 'd1', delayMinutes: 90, worstBand: 'LOW' }]);
    expect(chain.unknownUnitIds).toEqual(['b2']);
    expect(chain.assumptionIds).toContain('MPS-COMMAND-V1');
  });
});

describe('нагрузка областей и людей', () => {
  it('простой — время без открытых секций; область без секций простаивает целиком', () => {
    const state = timed(withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]), [
      { at: t(60), type: 'section.opened', sideId: 'red', payload: { sectionId: 's1' } },
      { at: t(120), type: 'section.closed', sideId: 'red', payload: { sectionId: 's1' } }]), 240, ['FIRES', 'LOGISTICS']);
    const loads = buildAreaLoads({ ...state, sections: { red: [{ id: 's1', sideId: 'red', area: 'FIRES', decisionIds: [], status: 'DEAD' }] } } as never, 'red');
    expect(loads.find(item => item.area === 'FIRES')).toMatchObject({ busyMinutes: 60, idleMinutes: 180, longestIdleMinutes: 120, sectionsOpened: 1,
      idleWindows: [{ from: t(0), to: t(60) }, { from: t(120), to: t(240) }] });
    expect(loads.find(item => item.area === 'LOGISTICS')).toMatchObject({ idleShare: 1, sectionsOpened: 0 });
  });
  it('люди: собрал, принял, отклонил', () => {
    const state = moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]);
    const decisions = { d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], status: 'DONE', acceptedBy: 'cmd', assembledBy: { userId: 'off', role: 'STAFF_OFFICER', area: 'FIRES' } }),
      d2: testDecision({ id: 'd2', sideId: 'red', unitIds: ['b1'], status: 'REJECTED', assembledBy: { userId: 'off', role: 'STAFF_OFFICER', area: 'FIRES' } }) };
    expect(buildPersonLoads({ ...state, decisions } as never, 'red').find(person => person.userId === 'off'))
      .toMatchObject({ role: 'STAFF_OFFICER', areas: ['FIRES'], assembled: 2, accepted: 0, rejected: 1 });
  });
});

describe('сборка', () => {
  const { initial, final } = completedOperation();
  it('детерминизм: те же байты, вход не меняется, журнал и ГСЧ не тронуты, случайность и часы не вызываются', () => {
    const random = vi.spyOn(Math, 'random');
    const now = vi.spyOn(Date, 'now');
    const frozenFinal = deepFreeze(structuredClone(final));
    const frozenInitial = deepFreeze(structuredClone(initial));
    const first = JSON.stringify(buildCommandDebrief(frozenFinal, frozenInitial));
    expect(JSON.stringify(buildCommandDebrief(frozenFinal, frozenInitial))).toBe(first);
    expect(JSON.stringify(buildCommandDebrief(structuredClone(final), structuredClone(initial)))).toBe(first);
    expect(frozenFinal.rng).toEqual(final.rng);
    expect(frozenFinal.journal).toHaveLength(final.journal.length);
    expect(random).not.toHaveBeenCalled();
    expect(now).not.toHaveBeenCalled();
    random.mockRestore(); now.mockRestore();
  });
  it('в исходниках разбора нет случайности, часов, сети и языковой модели', () => {
    const dir = new URL('../src/command/debrief/', import.meta.url);
    for (const file of readdirSync(dir).filter(name => name.endsWith('.ts')))
      expect(readFileSync(new URL(file, dir), 'utf8'), file).not.toMatch(/Math\.random|Date\.now|new Date\(\)|createRng|fetch\(|lm-studio|Anthropic|openai/i);
  });
  it('нет оценки, очков и победителя', () => {
    expect(JSON.stringify(buildCommandDebrief(final, initial))).not.toMatch(/"(score|winner|rating|grade|points|verdict)"/i);
  });
  it('пустая операция: без решений, плана и исходного состояния — пустые разделы, не падение', () => {
    const bare = { ...final, journal: final.journal.filter(fact => !fact.type.startsWith('decision.')), decisions: {}, sections: {},
      scenario: { ...final.scenario, plannedIndicators: [] } };
    const debrief = buildCommandDebrief(bare);
    for (const side of debrief.sides) {
      expect(side.decisions).toEqual([]);
      expect(side.planFact.rows).toEqual([]);
      expect(side.turningPoints).toEqual([]);
    }
    expect(debrief.limitations.length).toBeGreaterThan(0);
  });
  it('против компьютера — одна команда и агенты; двух команд рядом нет', () => {
    const debrief = buildCommandDebrief(final, initial);
    expect(debrief.sides.map(side => side.controlledBy).sort()).toEqual(['AGENTS', 'TEAM']);
    expect(debrief.twoTeams).toBeNull();
  });
  it('две команды: обе стороны рядом, строки знаний только о чужих силах', () => {
    const duel = completedOperation('TEAM_VS_TEAM');
    const debrief = buildCommandDebrief(duel.final, duel.initial);
    expect(debrief.sides.map(side => side.controlledBy)).toEqual(['TEAM', 'TEAM']);
    for (const side of debrief.sides) for (const frame of side.revealed.truthVsKnowledge) for (const row of frame.rows)
      expect(duel.final.units[row.unitId]!.sideId).not.toBe(side.sideId);
    const [a, b] = debrief.sides;
    expect(a!.revealed.opposingDecisions.map(item => item.decisionId)).toEqual(
      b!.decisions.map(item => item.decisionId).filter(id => duel.final.decisions[id]!.status !== 'DRAFT').sort());
    expect(debrief.twoTeams!.knowledgeGap.filter(row => row.sideId === a!.sideId)).toHaveLength(a!.revealed.truthVsKnowledge.length);
    expect(buildTwoTeams(debrief.sides, 'TEAM_VS_COMPUTER')).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-debrief-compose.test.ts`
Expected: FAIL — `buildMoraleChain` не экспортирована.

- [ ] **Step 3: Implement `morale-chain.ts`, `workload.ts`, `two-teams.ts`, полную сборку в `build.ts`.** Все списки сортируются явно (по `seq`, `at`, `id`), чтобы вывод не зависел от порядка обхода объектов.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-debrief-compose.test.ts packages/kshvi/tests/command-debrief-gate.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/debrief packages/kshvi/tests/command-debrief-compose.test.ts
git commit -m "КШВИ: разбор — цепочка МПС, нагрузка областей и людей, две команды рядом, детерминизм"
```

---

### Task 7: Сервис, маршруты и доступ к разбору (этап 96, первая часть)

**Files:**
- Create: `services/kshvi/src/command/command-debrief-service.ts`, `command-debrief-repository.ts`, `command-debrief-routes.ts`
- Create: `services/kshvi/src/store/migrations/013-command-debriefs.sql`; Modify: регистрация миграции рядом с `012-command-operations.sql` (`rg -n "012-command-operations" services/kshvi/src`)
- Modify: `services/kshvi/src/app.ts` (регистрация маршрутов рядом с `registerArchiveRoutes`)
- Test: `services/kshvi/tests/command-debrief-routes.test.ts`

**Interfaces:**
- Consumes: `buildCommandDebrief`, `verifyJournalReplay`, `hasTruthAccess` (`store/exercise-projection.ts`), `SessionManager`, `routeParticipant`/`assertCsrf`, `ExerciseStore.getSession`
- Produces:
  - `type CommandOperationSource = Readonly<{ final(organizationId: string, sessionId: string): Promise<OperationState | null>; initial(organizationId: string, sessionId: string): Promise<OperationState | null> }>` — `initial` = `createOperation({ sessionId, mode, draft: <запечатанный черновик сеанса>, seed: final.rng.seed })`; адаптер над `CommandSessionService` лежит в `command-debrief-service.ts`
  - `type DebriefAudience = 'TRUTH' | 'PARTICIPANT'`
  - `function debriefAudience(actor: Pick<ParticipantContext, 'organizationId' | 'activeRole' | 'sideId' | 'authorities'>, state: OperationState): DebriefAudience | null` — `TRUTH`, если `hasTruthAccess`; `PARTICIPANT`, если есть `command:decide` или `command:area` и `actor.sideId` входит в `state.scenario.sides`; иначе `null`
  - `interface CommandDebriefRepository { find(organizationId, sessionId): Promise<StoredDebrief | null>; save(organizationId, sessionId, debrief: CommandDebrief, journalSeq: number): Promise<StoredDebrief>; markOpened(organizationId, sessionId, userId: string, at: string): Promise<StoredDebrief> }`, `type StoredDebrief = Readonly<{ debrief: CommandDebrief; journalSeq: number; builtAt: string; openedAt: string | null; openedBy: string | null }>`; `InMemoryCommandDebriefRepository`, `PgCommandDebriefRepository` (таблица `command_debriefs (organization_id, session_id, debrief jsonb, journal_seq integer, built_at timestamptz, opened_at timestamptz null, opened_by text null, primary key (organization_id, session_id))`)
  - `class CommandDebriefService { constructor(deps: { source: CommandOperationSource; repository: CommandDebriefRepository; store: ExerciseStore; now: () => Date }); get(actor, exerciseId, sessionId): Promise<CommandDebriefResponse>; operation(actor, exerciseId, sessionId): Promise<DebriefOperationPayload>; open(actor, exerciseId, sessionId): Promise<{ openedAt: string }>; ensure(organizationId, exerciseId, sessionId): Promise<StoredDebrief> }`
  - `type CommandDebriefResponse = Readonly<{ audience: DebriefAudience; openedAt: string | null; debrief: CommandDebrief }>`; `type DebriefOperationPayload = Readonly<{ initial: OperationState; facts: readonly OperationFact[] }>`
  - маршруты `registerCommandDebriefRoutes(router, { sessions, debrief })`: `GET /kshvi/exercises/:id/sessions/:sessionId/command/debrief`, `GET …/command/debrief/operation` (данные для воспроизведения, те же условия), `POST …/command/debrief/open` (CSRF, только `TRUTH`)
  - аутентификация — `sessions.authenticate(routeToken(ctx))` без требования действия (у командующего и офицера нет `exercise:read`); доступ определяет только `debriefAudience`; `open` дополнительно требует `TRUTH` и CSRF (`assertCsrf`)
  - порядок проверок в `get`/`operation`: сеанс найден в организации актора (иначе `404`) → `debriefAudience` (иначе `403`, не раскрывая состояние боя) → `status !== 'COMPLETED'` → `409 session_not_completed` («Разбор открывается только после завершения боя») → для `PARTICIPANT` без `openedAt` → `409 debrief_not_opened` («Руководитель ещё не открыл разбор комнате») → `ensure` (журнал не воспроизводит итог → `409 journal_mismatch`) → `200`. `ensure` идемпотентен: сохранённый разбор с тем же `journalSeq` возвращается без перестроения.

- [ ] **Step 1: Write the failing tests** — по образцу `services/kshvi/tests/exposition-routes.test.ts` (`createService`, `SessionManager` с `InMemorySessionStore`, учётные записи через `createAccount`, вызовы `fetch`); источник — заглушка над `completedOperation()` из фикстуры части 12, состояние `RUNNING` для проверки отказа

```ts
// учётные записи (organizationId 'org1', кроме foreign):
//  director   DIRECTOR,       authorities ['TRUTH_READ', 'exercise:read']
//  cmdRed     COMMANDER,      sideId = первая сторона сценария,  authorities ['command:decide']
//  officerBlue STAFF_OFFICER, sideId = вторая сторона,           authorities ['command:area']
//  stranger   STAFF_OFFICER,  sideId 'green' (нет в операции),   authorities ['command:area']
//  trainee    TRAINEE,        sideId = первая сторона,           authorities ['exercise:read']
//  foreign    DIRECTOR в 'org2' с TRUTH_READ
const get = (login, path = '') => fetch(`${baseUrl}/kshvi/exercises/ex1/sessions/s-debrief/command/debrief${path}`, { headers: { authorization: `Bearer ${login.token}` } });

it('идёт бой: 409 всем, кто имеет право; тело без разбора', async () => {
  source.set('RUNNING');
  for (const login of [director, cmdRed, officerBlue]) {
    const response = await get(login);
    expect(response.status).toBe(409);
    expect(await response.text()).not.toMatch(/agentIntents|truthVsKnowledge|"sides"/);
  }
});
it('нет права или чужая организация: 403/404 и в бою, и после — о завершении не узнать', async () => {
  for (const state of ['RUNNING', 'COMPLETED'] as const) {
    source.set(state);
    for (const login of [stranger, trainee]) expect((await get(login)).status).toBe(403);
    expect([403, 404]).toContain((await get(foreign)).status);
  }
});
it('после завершения: руководитель получает разбор; участник — только после открытия', async () => {
  source.set('COMPLETED');
  const asDirector = await get(director);
  expect(asDirector.status).toBe(200);
  expect(await asDirector.json()).toMatchObject({ audience: 'TRUTH', openedAt: null, debrief: { sessionId: 's-debrief', schemaVersion: 1 } });
  for (const login of [cmdRed, officerBlue]) expect((await get(login)).status).toBe(409);       // debrief_not_opened
  expect((await open(cmdRed)).status).toBe(403);                                                  // участник сам не открывает
  expect((await open(director)).status).toBe(200);
  const asCommander = await get(cmdRed);
  expect(asCommander.status).toBe(200);
  expect((await asCommander.json()).debrief).toEqual((await (await get(director)).json()).debrief);
  expect((await get(officerBlue, '/operation')).status).toBe(200);
});
it('открытие требует CSRF и завершённого боя', async () => {
  source.set('RUNNING');
  expect((await open(director)).status).toBe(409);
  source.set('COMPLETED');
  expect((await open(director, { csrf: false })).status).toBe(403);
});
it('разбор строится один раз; расхождение журнала — 409 без разбора', async () => {
  source.set('COMPLETED');
  await get(director); await get(director);
  expect(source.builds()).toBe(1);
  source.set('COMPLETED', { corruptJournal: true });
  repository.clear();
  const response = await get(director);
  expect(response.status).toBe(409);
  expect(await response.text()).toContain('journal_mismatch');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-debrief-routes.test.ts`
Expected: FAIL — `registerCommandDebriefRoutes` не найден.

- [ ] **Step 3: Implement** репозиторий (память и PostgreSQL по образцу `PgExerciseEvidenceService`), миграцию, сервис, маршруты через `routeHandler`/`routeParticipant`, регистрацию в `app.ts`. Пг-тест — по образцу `services/kshvi/tests/archive-jobs-pg.test.ts` (пропускается без PostgreSQL).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-debrief-routes.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src services/kshvi/tests/command-debrief-routes.test.ts
git commit -m "КШВИ: сервис и маршрут разбора проведения, открытие участникам ролью с доступом к истине"
```

---

### Task 8: Хранение в архив и воспроизведение по журналу (этап 96, вторая часть)

**Files:**
- Modify: `packages/kshvi/src/archive/archive-components.ts` (необязательные `command.operation` → `command/operation.json`, `command.debrief` → `command/debrief.json`)
- Modify: `packages/kshvi/src/archive/component-schema.ts` (правила двух компонентов)
- Modify: `services/kshvi/src/archive/integrity-check.ts` (сверка `command.operation`)
- Create: `packages/kshvi/src/command/debrief/archive-components.ts`
- Modify: `services/kshvi/src/runtime/official-session-service.ts` (`createArchive`: компоненты и карта путей)
- Test: `services/kshvi/tests/command-debrief-archive.test.ts`

**Interfaces:**
- Consumes: `CommandDebriefService.ensure` и `CommandOperationSource` (задача 7), `replayOperation`, `sha256Canonical` (`packages/kshvi/src/archive/file-digest.ts`), `exportArchive`
- Produces:
  - `function commandArchiveComponents(initial: OperationState, final: OperationState, debrief: CommandDebrief): Readonly<Record<'command.operation' | 'command.debrief', Readonly<{ data: string }>>>` — `{ schemaVersion: 1, payload: { initial, facts: final.journal, finalStateSha256: sha256Canonical(final) } }` и `{ schemaVersion: 1, payload: { debrief } }`
  - правила схемы: `command.operation` — `payload.initial: object`, `payload.facts: array`, `payload.finalStateSha256: string`, непустые `payload.initial`, `payload.facts`; `command.debrief` — `payload.debrief: object`, `payload.debrief.sessionId: string`, `payload.debrief.sides: array`, непустой `payload.debrief.sides`
  - `verifyArchive` для `command.operation`: `replayOperation(initial, facts)` даёт состояние с `sha256Canonical` = `finalStateSha256`, иначе ошибка «command.operation: журнал не воспроизводит итоговое состояние» (архив `REJECTED`)
  - `CommandDebriefService.archiveComponents(organizationId: string, exerciseId: string, sessionId: string): Promise<ReturnType<typeof commandArchiveComponents>>` — `ensure` плюс `source.initial|final`
  - `OfficialSessionService` получает необязательный `commandDebrief?: Pick<CommandDebriefService, 'archiveComponents'>` через `options`; для сеанса с `commandMode` `createArchive` добавляет оба компонента и их пути в карту `paths`; для остальных сеансов архив не меняется

- [ ] **Step 1: Write the failing tests**

```ts
it('архив команды: оба компонента в манифесте, проверка проходит, пакет содержит файлы', async () => {
  const { service, archive } = await completedCommandArchive();          // сеанс с commandMode, COMPLETED, источник — completedOperation()
  const ids = archive.manifest.components.map(component => component.id);
  expect(ids).toEqual(expect.arrayContaining(['command.operation', 'command.debrief']));
  expect(verifyArchive(bundleOf(archive)).mode).not.toBe('REJECTED');
  expect(Object.keys(service.archivePackage(actor, archive.archiveId).files)).toEqual(expect.arrayContaining(['command/operation.json', 'command/debrief.json']));
});
it('воспроизведение из архива совпадает с итоговым состоянием и с сохранённым разбором', async () => {
  const { bundle, initial, final } = await completedCommandArchive();
  const operation = JSON.parse(text(bundle.files['command/operation.json'])).payload;
  expect(sha256Canonical(replayOperation(operation.initial, operation.facts))).toBe(operation.finalStateSha256);
  const stored = JSON.parse(text(bundle.files['command/debrief.json'])).payload.debrief;
  expect(JSON.stringify(buildCommandDebrief(final, initial))).toBe(JSON.stringify(stored));
});
it('подмена факта в журнале архива — архив отклонён', async () => {
  const { bundle } = await completedCommandArchive({ tamper: facts => facts.filter(fact => fact.type !== 'decision.accepted') });
  expect(verifyArchive(bundle)).toMatchObject({ mode: 'REJECTED', errors: [expect.stringContaining('журнал не воспроизводит итоговое состояние')] });
});
it('сеанс без commandMode: архив прежний; запущенный сеанс по-прежнему 409', async () => {
  expect((await plainArchive()).manifest.components.map(component => component.id)).not.toContain('command.debrief');
  await expect(createArchiveOf('RUNNING')).rejects.toMatchObject({ status: 409 });
});
it('экспортная политика без компонента команды не выдаёт истину и пишет пропуск', async () => {
  const bundle = exportArchive({ ...exportInput(await completedCommandArchive()), policyAdapter: policyWithout(['command.operation', 'command.debrief']) });
  expect(bundle.manifest.components.map(component => component.id)).not.toContain('command.debrief');
  expect(bundle.manifest.omissions).toContainEqual(expect.objectContaining({ componentId: 'command.debrief' }));
});
```

(`completedCommandArchive`, `plainArchive`, `policyWithout` — локальные помощники теста по образцу `services/kshvi/tests/archive-roundtrip.test.ts` и `tests/helpers/archive-policy.ts`.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-debrief-archive.test.ts`
Expected: FAIL — компонентов в манифесте нет.

- [ ] **Step 3: Implement** компоненты, схемы, сверку в `verifyArchive`, `commandArchiveComponents`, подключение в `createArchive`. Автономный просмотрщик (`offline-viewer-builder.ts`, `apps/archive-viewer`) неизвестные необязательные компоненты не трогает; воспроизведение операции — в редакторе (задача 10) из того же компонента.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-debrief-archive.test.ts services/kshvi/tests/archive-roundtrip.test.ts services/kshvi/tests/archive-offline.test.ts packages/kshvi/tests/archive-manifest.test.ts`
Expected: PASS (прежние тесты архива без изменений).

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src services/kshvi/src services/kshvi/tests/command-debrief-archive.test.ts
git commit -m "КШВИ: разбор и журнал операции в архиве, сверка воспроизведения"
```

---

### Task 9: Показ из разбора (этап 96, третья часть)

**Files:**
- Create: `services/kshvi/src/exposition/command-debrief-program.ts`
- Modify: `services/kshvi/src/runtime/official-session-service.ts` (`exposition()`: программа из разбора, если в архиве есть `command.debrief`)
- Test: `services/kshvi/tests/command-debrief-exposition.test.ts`

**Interfaces:**
- Consumes: `CommandDebrief`, `createExpositionProgram` (`packages/kshvi/src/exposition/exposition-program.ts`), `ExpositionRecord`
- Produces: `function commandDebriefProgram(debrief: CommandDebrief, archiveId: string, title: string): Parameters<typeof createExpositionProgram>[0]` — глава на каждую запись `timeline` стороны (заголовок «Контрольная точка N» / «После последней точки»), кадры — точки перелома и срывы плана (`title` — показатель с единицей, `caption` — первая причина); `atMs = round((at − startAt) / tempo)`, где `tempo` — оперативных минут за минуту реального времени, поэтому разница `Date.parse` делится на `tempo`; `planFact` — строки плана: `plan` = «план {значение} {единица}», `fact` = «факт {значение} {единица}» либо «факт неизвестен»; слои — `['weather', 'terrain', 'logistics', 'modern-symbols']`; политика аудитории — публичны только заголовки глав, причины и замысел агентов не публичны. `exposition(actor, archiveId)` для архива команды берёт программу отсюда, для остальных — как раньше.

- [ ] **Step 1: Write the failing tests**

```ts
it('программа из разбора: глава на запись хода, кадры монотонны, строки плана с единицами', () => {
  const { initial, final } = completedOperation();
  const debrief = buildCommandDebrief(final, initial);
  const input = commandDebriefProgram(debrief, 'archive-s', 'Показ: бой');
  const program = createExpositionProgram(input);                        // не бросает
  expect(program.chapters).toHaveLength(debrief.sides[0]!.timeline.length);
  expect(program.frames.map(frame => frame.atMs)).toEqual([...program.frames.map(frame => frame.atMs)].sort((a, b) => a - b));
  expect(program.chapters.every(chapter => chapter.endMs > chapter.startMs)).toBe(true);
  expect(program.planFact.every(item => item.plan.startsWith('план ') && (item.fact === 'факт неизвестен' || /^факт \d/.test(item.fact)))).toBe(true);
});
it('замысел агентов и причины не попадают в публичную проекцию аудитории', async () => {
  const record = await expositionOf(completedCommandArchiveId);
  expect(JSON.stringify(record.projection)).not.toMatch(/agentIntents|Замысел|truthVsKnowledge/);
});
it('архив без команды: показ прежний', async () => {
  expect((await expositionOf(plainArchiveId)).session.program.chapters[0]!.title).toBe('Официальный журнал');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-debrief-exposition.test.ts`
Expected: FAIL — `commandDebriefProgram` не найден.

- [ ] **Step 3: Implement `commandDebriefProgram` и ветку в `exposition()`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-debrief-exposition.test.ts services/kshvi/tests/exposition-privacy.test.ts services/kshvi/tests/exposition-routes.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src services/kshvi/tests/command-debrief-exposition.test.ts
git commit -m "КШВИ: показ из разбора проведения по контрольным точкам"
```

---

### Task 10: `DebriefView` на трёх экранах комнаты (этапы 88–95 в интерфейсе)

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/debrief/DebriefView.tsx`, `DebriefTimeline.tsx`, `DebriefMapScrubber.tsx`, `DebriefDecisions.tsx`, `DebriefGate.tsx`, `debrief-client.ts`, `useOperationReplay.ts`, `debrief.css`
- Create: `packages/kshvi/src/command/debrief/frame-projection.ts`
- Modify: `apps/editor/src/modern/kshvi/command/CommandRoom.tsx` и вход экранов (`kshviCommandScreen`) — при `status === 'COMPLETED'` каждое окно показывает `DebriefGate`
- Modify: `apps/editor/src/modern/kshvi/command/command-bus.ts` — сообщение `{ type: 'debriefCursor'; seq: number }`
- Test: `apps/editor/tests/kshvi-command-debrief.test.tsx`

**Interfaces:**
- Consumes: `CommandDebrief`, `DECISION_STATUS_LABELS`, `CAUSE_KIND_LABELS`, `COMMANDER_CHOICE_LABELS`, `REVEALED_STATUS_LABELS`, `STAFF_AREA_LABELS`, `projectSide`, `replayOperation`, `OperationMapScreen` (часть 10), `commandBus`
- Produces:
  - `function debriefFrameProjection(state: OperationState, sideId: string, mode: 'KNOWLEDGE' | 'TRUTH'): SideProjection` — `KNOWLEDGE` = `projectSide(state, sideId)` (что сторона знала в тот момент); `TRUTH` = та же проекция, но `ownUnits` — все единицы всех сторон, `contacts: []`
  - `debrief-client.ts`: `getCommandDebrief(exerciseId, sessionId): Promise<CommandDebriefResponse>`, `getDebriefOperation(...)`, `openCommandDebrief(...)` — по образцу `exposition-client.ts` (сессионные куки, CSRF для `POST`)
  - `useOperationReplay(payload: DebriefOperationPayload | null): Readonly<{ stateAt(seq: number): OperationState | null; maxSeq: number }>` — `replayOperation(initial, facts до seq)` с кэшем последних восьми срезов
  - `type DebriefScreen = 1 | 2 | 3 | 'facilitator'`; `function DebriefView(props: { response: CommandDebriefResponse; operation: DebriefOperationPayload | null; screen: DebriefScreen; sideId: string; onSideChange?(sideId: string): void }): JSX.Element`
    - экран 1: «Ход операции по контрольным точкам» (`DebriefTimeline`: запись на точку с числами решений, сведениями о силах противника «известно N из M ед.», секциями «осталось прежнему приказу») и «План и факт» (строки с единицей, отклонение, пометка «срыв», причины; неизвестное — слово «неизвестно», не 0), точки перелома
    - экран 2: `DebriefMapScrubber` — карта (`OperationMapScreen` с `debriefFrameProjection`), движок «Позиция по журналу операции» (`aria-label`), переключатель «Истина» / «Что знала сторона», строки «Истина против знаний» выбранной точки; сообщение `debriefCursor` синхронизирует точку между окнами
    - экран 3: `DebriefDecisions` — решения по областям (заголовки из `STAFF_AREA_LABELS`) и по людям: кто собрал, кто принял, выбор командующего, прогноз против исхода, доведение; нагрузка и простой областей
    - `facilitator`: все разделы подряд, обе стороны рядом (при `twoTeams` — две колонки и таблица разрыва знаний), раскрытое скрытое
  - `DebriefGate`: загружает разбор; `409 debrief_not_opened` → «Руководитель откроет разбор для комнаты»; `409 session_not_completed` → «Бой ещё идёт»; на успехе — `DebriefView` с `screen` окна

- [ ] **Step 1: Write the failing tests** (`// @vitest-environment happy-dom`). Общие данные теста: `{ initial, final } = completedOperation()`; `debrief = buildCommandDebrief(final, initial)`; `response = { audience: 'PARTICIPANT', openedAt: '2030-01-02T00:00:00Z', debrief }`; `operation = { initial, facts: final.journal }`; `teamDebrief` — сторона с `controlledBy === 'TEAM'`, `teamSide` — её `sideId`; `checkpointSeq` — `seq` первого факта `checkpoint`; `duelResponse`/`duelSides` — то же из `completedOperation('TEAM_VS_TEAM')`; `areasWithDecisions` — различные `area` решений `teamDebrief`; `frameState` — `operationFrames(initial, final)[1].state`; `mockDebrief(status, code)` — подмена `fetch` клиента разбора.

```tsx
it('экран 1: ход по точкам и план против факта; единицы есть, «неизвестно» не ноль', () => {
  render(<DebriefView response={response} operation={null} screen={1} sideId={teamSide} />);
  expect(screen.getByRole('heading', { name: 'Ход операции по контрольным точкам' })).toBeTruthy();
  expect(screen.getAllByTestId('debrief-checkpoint')).toHaveLength(teamDebrief.timeline.length);
  const rows = screen.getAllByTestId('debrief-plan-row');
  expect(rows).toHaveLength(teamDebrief.planFact.rows.length);
  rows.forEach((row, i) => {
    const source = teamDebrief.planFact.rows[i]!;
    expect(row.textContent).toContain(source.unit);
    if (source.actual === null) expect(within(row).getByText('неизвестно')).toBeTruthy();
    if (source.broken) expect(within(row).getByText('срыв')).toBeTruthy();
  });
});
it('экран 2: переключатель «Истина» / «Что знала сторона» меняет режим кадра; движок по журналу', () => {
  render(<DebriefView response={response} operation={operation} screen={2} sideId={teamSide} />);
  expect(screen.getByTestId('debrief-map').getAttribute('data-mode')).toBe('KNOWLEDGE');
  fireEvent.click(screen.getByRole('button', { name: 'Истина' }));
  expect(screen.getByTestId('debrief-map').getAttribute('data-mode')).toBe('TRUTH');
  fireEvent.change(screen.getByLabelText('Позиция по журналу операции'), { target: { value: String(checkpointSeq) } });
  expect(screen.getByTestId('debrief-map').getAttribute('data-seq')).toBe(String(checkpointSeq));
  expect(screen.getAllByTestId('debrief-truth-row').length).toBeGreaterThan(0);
});
it('экран 3: решения по областям и людям; без английских состояний', () => {
  const { container } = render(<DebriefView response={response} operation={null} screen={3} sideId={teamSide} />);
  for (const area of areasWithDecisions) expect(screen.getByRole('heading', { name: STAFF_AREA_LABELS[area] })).toBeTruthy();
  expect(screen.getAllByTestId('debrief-person').length).toBeGreaterThan(0);
  expect(container.textContent).not.toMatch(/\b(COMPLETED|ACCEPTED|EXECUTING|NOT_DELIVERED|DONE|FAILED|DELIVERED|PROPOSED|SENT)\b/);
});
it('руководитель: две команды рядом с таблицей разрыва знаний', () => {
  render(<DebriefView response={duelResponse} operation={null} screen="facilitator" sideId={duelSides[0]} />);
  expect(screen.getAllByTestId('debrief-side-column')).toHaveLength(2);
  expect(screen.getByRole('table', { name: 'Разрыв знаний сторон' })).toBeTruthy();
});
it('ворота: разбор не открыт — русское сообщение, разбора на экране нет', async () => {
  mockDebrief(409, 'debrief_not_opened');
  render(<DebriefGate exerciseId="ex1" sessionId="s-debrief" screen={1} sideId={teamSide} />);
  expect(await screen.findByText('Руководитель откроет разбор для комнаты')).toBeTruthy();
  expect(screen.queryByTestId('debrief-checkpoint')).toBeNull();
});
it('кадр для карты: сведения стороны без истины, истина со всеми силами', () => {
  const knowledge = debriefFrameProjection(frameState, teamSide, 'KNOWLEDGE');
  const truth = debriefFrameProjection(frameState, teamSide, 'TRUTH');
  expect(knowledge.ownUnits.every(unit => unit.sideId === teamSide)).toBe(true);
  expect(truth.ownUnits.length).toBe(Object.keys(frameState.units).length);
  expect(JSON.stringify(knowledge)).not.toContain('"isFalse"');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-debrief.test.tsx`
Expected: FAIL — `DebriefView` не найден.

- [ ] **Step 3: Implement** `frame-projection.ts`, клиент, `useOperationReplay`, четыре компонента, ворота, подключение в комнату и сообщение шины. Тёмная тема и размеры шрифтов комнаты — классы части 08; цвета срыва и «срок истекает» — семантика раздела 17.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-*.test.tsx`
Expected: PASS (тесты комнаты части 08 — без правок ожиданий, кроме добавленного сообщения шины).

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/command packages/kshvi/src/command/debrief apps/editor/tests/kshvi-command-debrief.test.tsx
git commit -m "КШВИ: разбор на трёх экранах комнаты — ход, карта с истиной и знаниями, решения"
```

---

### Task 11: Разбор у руководителя: вкладки «Разбор» и «Показ»

**Files:**
- Create: `apps/editor/src/modern/kshvi/command/debrief/DebriefFacilitator.tsx`
- Modify: `apps/editor/src/modern/kshvi/KshviView.tsx` (вкладка `review`: сеанс с `commandMode` показывает `DebriefFacilitator` вместо прежнего общего разбора)
- Modify: `apps/editor/src/modern/kshvi/kshvi-api.ts` (методы клиента разбора проведения)
- Test: `apps/editor/tests/kshvi-command-debrief.test.tsx` (добавляются случаи)

**Interfaces:**
- Consumes: `DebriefView`, `debrief-client.ts` (задача 10), `can('TRUTH_READ')` из `KshviView`
- Produces: `function DebriefFacilitator(props: { exerciseId: string; sessionId: string; canReadTruth: boolean }): JSX.Element` — загрузка разбора и данных воспроизведения; `DebriefView screen="facilitator"`; кнопка «Открыть разбор комнате» (только при `canReadTruth` и пока `openedAt === null`; после — «Разбор открыт комнате: {время}»); сеанс ещё идёт — «Бой ещё идёт: разбор откроется после завершения»; во вкладке «Показ» архив команды открывается уже существующим `PresenterWorkspace` с программой из задачи 9, отдельного экрана не добавляется.

- [ ] **Step 1: Write the failing tests**

```tsx
it('вкладка «Разбор»: руководитель видит разбор и открывает его комнате; участнику кнопки нет', async () => {
  mockDebrief(200, { audience: 'TRUTH', openedAt: null });
  render(<DebriefFacilitator exerciseId="ex1" sessionId="s-debrief" canReadTruth />);
  fireEvent.click(await screen.findByRole('button', { name: 'Открыть разбор комнате' }));
  expect(openRequest).toHaveBeenCalledWith('POST', '/kshvi/exercises/ex1/sessions/s-debrief/command/debrief/open');
  expect(await screen.findByText(/Разбор открыт комнате/)).toBeTruthy();
  cleanup();
  render(<DebriefFacilitator exerciseId="ex1" sessionId="s-debrief" canReadTruth={false} />);
  expect(screen.queryByRole('button', { name: 'Открыть разбор комнате' })).toBeNull();
});
it('бой идёт: сообщение вместо разбора', async () => {
  mockDebrief(409, 'session_not_completed');
  render(<DebriefFacilitator exerciseId="ex1" sessionId="s-debrief" canReadTruth />);
  expect(await screen.findByText('Бой ещё идёт: разбор откроется после завершения')).toBeTruthy();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-debrief.test.tsx`
Expected: FAIL — `DebriefFacilitator` не найден.

- [ ] **Step 3: Implement `DebriefFacilitator`, методы клиента, ветку во вкладке `review`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-debrief.test.tsx apps/editor/tests/kshvi-review-regressions.test.tsx apps/editor/tests/kshvi-full-navigation.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi apps/editor/tests/kshvi-command-debrief.test.tsx
git commit -m "КШВИ: разбор проведения у руководителя, открытие разбора комнате"
```

---

### Task 12: Описание системы, снимок экрана, выжимка модели, полная проверка

**Files:**
- Create: `apps/editor/tests/kshvi-command-debrief.spec.ts` (Playwright: окно 1440×900, снимок `docs/img/kshvi-command-debrief.jpg`, `type: 'jpeg', quality: 88`; по образцу `apps/editor/tests/kshvi-full-navigation.spec.ts`: `mockApi`, вход в «Разбор» сеанса с `commandMode`, `DebriefView screen="facilitator"` в режиме двух команд)
- Modify: `docs/system.md`, `docs/system.pdf`, `docs/system.docx`, `docs/img/kshvi-command-debrief.jpg`, `docs/norms-check.md`, `packages/knowledge/data/model-index.json`

Модель боя и часть II описания не меняются, поэтому `npm run kb:seed` не нужен; норматив `kshvi-debrief-rules` добавлен, поэтому отчёт нормативов и выжимка модели пересобираются.

- [ ] **Step 1: Update `docs/system.md`** — подраздел «Разбор проведения» рядом с описанием проведения командного пункта (найти `rg -n "Проведение" docs/system.md`): когда открывается (только после завершения боя; участникам комнаты — после открытия разбора ролью с доступом к истине); состав (ход по контрольным точкам с тем, что осталось прежнему приказу; план против факта с причинами срывов; открытое скрытое — замысел агентов или решения второй команды, ложные сведения и донесения, истинное положение сил против знаний стороны на каждой точке, события, не дошедшие до стороны; точки перелома; прогноз варианта против исхода по каждому решению, кто собрал, кто принял, совпало ли с рекомендацией офицера; цена доведения; цепочка МПС; нагрузка и простой областей и людей; две команды рядом); чего нет (оценки, очков, победителя); как строится (из истины и журнала, повтор даёт то же, модель не вызывается; пороги разбора — учебное допущение `DEBRIEF-V1`); где лежит (архив: компоненты журнала операции и разбора, проверка воспроизведения; показ по контрольным точкам; три экрана комнаты и панель руководителя). Снимок и подпись курсивом — после просмотра снимка, подпись описывает только то, что на нём видно. Без дат, без упоминаний ассистента.

- [ ] **Step 2: Переснять снимок**

Run: `npx playwright test apps/editor/tests/kshvi-command-debrief.spec.ts 2>&1 | tail -5`
Expected: тест пройден, файл `docs/img/kshvi-command-debrief.jpg` создан (1440×900). Открыть снимок один раз и сверить подпись.

- [ ] **Step 3: Отчёт нормативов и выжимка модели**

Run: `npm run sim:norms -- --doc docs/norms-check.md 2>&1 | tail -3 && npm run model:index 2>&1 | tail -3`
Expected: без ошибок; `git diff --stat` показывает `docs/norms-check.md` (и `packages/knowledge/data/model-index.json`, если выжимка изменилась).

- [ ] **Step 4: Собрать PDF и Word**

Run: `CHROMIUM_PATH=<путь к браузеру Playwright> npm run docs:system 2>&1 | tail -3`
Expected: строки `PDF:` и `Word:` с путями `docs/system.pdf` и `docs/system.docx`.

- [ ] **Step 5: Полная проверка**

Run: `npm run typecheck 2>&1 | tail -3 && npm test 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: typecheck без ошибок; `Test Files` и `Tests` без `failed`.

- [ ] **Step 6: Commit**

```bash
git add docs/system.md docs/system.pdf docs/system.docx docs/img/kshvi-command-debrief.jpg docs/norms-check.md packages/knowledge/data/model-index.json apps/editor/tests/kshvi-command-debrief.spec.ts
git commit -m "КШВИ: описание разбора проведения, снимок экрана, отчёт нормативов и выжимка модели"
```

---

## Проверка плана по спецификации

| Требование | Задача |
|---|---|
| 14.1 ход по контрольным точкам (88) | 2 |
| 14.1 план против факта, причины срывов (89) | 3 |
| 14.1 скрытое: замысел, ложное, истина против знаний, события (90) | 4 |
| 14.1 точки перелома (91) | 3 |
| 14.1, 5а.7 прогноз против исхода, кто собрал и принял, совпало ли с рекомендацией (92) | 5 |
| 14.1 доведение и его цена (93) | 5 |
| 14.1 МПС, 5а.7 простой областей (94) | 6 |
| 14.1, 13 две команды рядом (95) | 6, 10 |
| 14.3 архив, реплей, экспозиция (96) | 7, 8, 9 |
| 3.3, 6 открытие скрытого только после боя | 1, 7 |
| 14.2, 19 без оценки и победителя | 6 |
| 16, 18 воспроизводимость, без модели | 6, 8 |
| 5а.2, 8 три экрана; руководитель | 10, 11 |
| `AGENTS.md`: описание, снимок, PDF/Word, нормативы, выжимка | 12 |
