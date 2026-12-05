# Часть 03. Думающая оборона — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** компьютерный командир обороняющейся стороны по своим сведениям оценивает угрозу по направлениям, выбирает направление сосредоточения основных усилий, выдвигает туда резерв и переносит огонь, пересматривает решение по ходу суток и записывает причины; часть под непосильным давлением отходит и теряет позицию. Попутно чинятся два найденных дефекта, без которых это не работает: программа выбора позиции командира отказывает на дробной технике, а огневой приказ стреляет только в первую вершину района.

**Architecture:** исправления — в адаптере движка (`services/kshvi/src/command/agents/engine-adapter.ts`), в приказах огня современного боя (`packages/kshvi/src/command/modern-war/orders.ts`, `fires.ts`) и в сборке решений командира (`agents/agent-tools.ts`). Новое — `packages/kshvi/src/command/agents/main-effort.ts` (чистые функции оценки угрозы и выбора основных усилий по проекции стороны и оценке противника из `buildSideBeliefState`), действия обороны в цикле командира (`agent-cycle.ts`), роли сторон `OperationState.sideRoles`, отход под давлением в модуле обороны (`defense/`).

**Tech Stack:** TypeScript, Vitest; Rust-движок позиции не меняется.

**Spec:** `docs/superpowers/specs/2026-12-05-kshvi-strike-planning-design.md` (раздел «Оборона, которая выбирает основные усилия», анти-цель «оборона подглядывает»). **Общий план:** `docs/superpowers/plans/2026-12-05-kshvi-strike-planning-roadmap.md`. **Расследование огня:** `.superpowers/sdd/2026-12-05-kshvi-strike-planning-02-defense/fire-investigation.md` (в рабочей копии; цифры и цепочка причин).

## Global Constraints

- Оборона решает только по `projectSide(state, sideId)` и `buildSideBeliefState` (оценка противника); `Contact.unitId` и истинное состояние противника в решениях не используются.
- Новые числа — в `COMMAND_AGENTS.mainEffort` (`agents/coefficients.ts`, строка норм `kshvi-agents-main-effort` через `AGENT_NORM_ROWS`) и `DEFENSE.withdrawal` (строка `kshvi-defense-withdrawal`); формат строк — как у соседних, «калибровка не выполнена».
- Повтор журнала: новые решения командира идут через существующий путь (`planAgentCycle` → `applyAgentPlan` → факт `agent.intent`); новых бросков `rng` нет, кроме тех, что уже делает путь решений.
- Язык — русский; причины решений — короткие фразы для экрана («Угроза на направлении «Север» выше в 1,6 раза: скопление до 3 батальонов в 8 км»).
- Проверки — только тесты задачи; набор предсуществующих падений (журнал части 01) не растёт; проверяющий тесты не перезапускает.

## Review Focus

- Оборона не «подглядывает»: при той же проекции стороны смена истинного положения противника вне её сведений не меняет решения — тест в задаче 4.
- Нет «дрожания»: при почти равной угрозе основные усилия не перескакивают каждый цикл (гистерезис) — тест в задаче 4.
- Резерв не снимается с направления, где сам ведёт бой, и не уходит за лист — тесты в задаче 5.
- Часть без связи (`comms: 'LOST'`) не получает приказ резерва — в причинах это видно — тест в задаче 5.
- Отход не зацикливается: отошедшая часть не отходит повторно, пока не накопит давление заново — тест в задаче 6.

---

### Task 1: Программа выбора позиции командира снова отвечает

**Files:**
- Modify: `services/kshvi/src/command/agents/engine-adapter.ts:~76-94` (`buildEngineProjection`, `ownForces`)
- Modify: `services/kshvi/src/app.ts` (`createProductionCommandSessionLifecycle` — `onError` раннера пишет одну строку в `console.warn` с id сеанса и текстом ошибки, не чаще раза в минуту на сеанс)
- Test: `services/kshvi/tests/command-agents-engine-adapter.test.ts`

**Interfaces — Produces:** в `ownForces` `operationalEquipment = Math.round(ready)`, `totalEquipment = Math.round(total)`; части без техники (`total === 0`) в `ownForces` не передаются (движок требует оба числа; иначе отвечает «мало данных»). Если после фильтра `ownForces` пуст — передаётся как есть (движок ответит безопасной позой, как и раньше).

- [ ] **Step 1: Write the failing tests** — (а) часть с `ready: 250.874` даёт `operationalEquipment: 251` (целое); (б) часть без техники в `ownForces` отсутствует; (в) в `ownForces` нет `null`.
- [ ] **Step 2: Run** `npx vitest run services/kshvi/tests/command-agents-engine-adapter.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** тот же файл и `services/kshvi/tests/command-agents-runner.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** — «Командиры КШВИ: движок позиции получает целую технику и не спотыкается о части без техники».

---

### Task 2: Огневой приказ стреляет по центру района стрелком с боезапасом

**Files:**
- Modify: `packages/kshvi/src/command/modern-war/orders.ts:~42-51` (`orderFromDecision`)
- Modify: `packages/kshvi/src/command/modern-war/fires.ts:~116-171` (`executeArtilleryFireOrder`, выбор стрелка)
- Modify: `packages/kshvi/src/command/agents/agent-tools.ts` (`assembleAgentCommand`: геометрия для огня)
- Modify: `packages/kshvi/src/command/agents/coefficients.ts` (`COMMAND_AGENTS.fireAreaKm: 1` — сторона квадрата района огня командира; строка норм секции, куда ключ попадёт, обновляется)
- Test: `packages/kshvi/tests/command-modern-war-fires.test.ts`, `packages/kshvi/tests/command-agents-tools.test.ts`

**Interfaces — Produces:**
- Для приказа вида `ARTILLERY_FIRE` с геометрией `AREA` точка приказа — центроид вершин района (`centroidOf(coordinates)`); для остальных видов поведение прежнее.
- Стрелок — первая по порядку `unitIds` часть `ARTILLERY` с `strength > 0`, `stocks.ammoSalvos > 0` и расстоянием до точки не больше дальности (`artilleryReachKm` / `mlrsReachKm`); нет такой — приказ, как и раньше, не стреляет.
- `assembleAgentCommand` для слотов `ARTILLERY_FIRE` и `EW_SUPPRESS` строит `AREA` — квадрат со стороной `COMMAND_AGENTS.fireAreaKm` с центром в точке цели (вершины по часовой, первая — северо-западная).

- [ ] **Step 1: Write the failing tests** — (а) район 5 км с центром на части противника — залп есть (`ARTILLERY_FIRE` в событиях, пул −1); (б) первая артиллерия в `unitIds` без боезапаса, вторая с боезапасом — стреляет вторая; (в) стрелок дальше дальности — пропускается; (г) решение командира `ARTILLERY_FIRE` собирается с `geometry.kind === 'AREA'` и принимается (`ACCEPTED`).
- [ ] **Step 2: Run** `npx vitest run packages/kshvi/tests/command-modern-war-fires.test.ts packages/kshvi/tests/command-agents-tools.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** те же файлы и `packages/kshvi/tests/command-modern-war-mines.test.ts packages/kshvi/tests/command-modern-war-ew.test.ts packages/kshvi/tests/command-agents-cycle.test.ts packages/kshvi/tests/command-agents-coefficients.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** — «Огонь в проведении: по центру района, стрелком с боезапасом; командиры собирают район».

---

### Task 3: Роли сторон и обороняющаяся сторона

**Files:**
- Modify: `packages/kshvi/src/command/operation/types.ts` (`sideRoles?: Readonly<Record<string, 'ATTACK' | 'DEFEND'>>`)
- Create: `packages/kshvi/src/command/agents/roles.ts`
- Modify: `packages/kshvi/src/command/agents/agent-cycle.ts:~179-271` (блок «боевые задачи листа» не выполняется для обороняющейся стороны)
- Test: `packages/kshvi/tests/command-agents-roles.test.ts`

**Interfaces — Produces:**
- `isDefendingSide(state: OperationState, sideId: string): boolean` — `state.sideRoles?.[sideId] === 'DEFEND'`; без `sideRoles` — у стороны нет действующих маркеров `TASK` (`validFrom <= clock.now`) на исходной карте.
- Часть 06 выставляет `sideRoles` при планировании (выбранная сторона — `ATTACK`, другая — `DEFEND`).

- [ ] **Step 1: Write the failing tests** — `sideRoles` важнее маркеров; без ролей — по маркерам; сторона с ролью `DEFEND` и маркерами `TASK` не получает приказов «боевые задачи листа».
- [ ] **Step 2–4:** Run (FAIL) → Implement → Run новый файл и `command-agents-cycle.test.ts` (PASS).
- [ ] **Step 5: Commit** — «Командиры КШВИ: роли сторон, обороняющаяся сторона не наступает по листу».

---

### Task 4: Оценка угрозы и выбор основных усилий

**Files:**
- Create: `packages/kshvi/src/command/agents/main-effort.ts`
- Modify: `packages/kshvi/src/command/agents/coefficients.ts` (секция `mainEffort`, `AGENT_NORM_ROWS`), `packages/sim/data/rules/norms.json` (строка `kshvi-agents-main-effort`)
- Modify: `packages/kshvi/src/command/agents/types.ts` (`AgentSideMemory.mainEffort?: MainEffortDecision`)
- Modify: `docs/superpowers/plans/2026-12-05-kshvi-strike-planning-roadmap.md` (блок части 03 — по типам ниже)
- Test: `packages/kshvi/tests/command-agents-main-effort.test.ts`

**Interfaces — Produces:**
```ts
mainEffort: { threatRadiusKm: 20, minConfidence: 0.3, contactMaxAgeMinutes: 120, hysteresis: 1.3,
  approachWeight: 0.5, fireWeight: 0.3, reserveShare: 0.34, maxReserveUnits: 3, reserveRearKm: 4,
  firesPerCycle: 2 }
type DirectionThreat = Readonly<{ directionId: string; sectorCenter: LonLat; threat: number; enemyPotential: number;
  approachKm: number; ownSuppressed: number; reasons: readonly string[] }>;
type MainEffortDecision = Readonly<{ sideId: string; directionId: string | null; sectorCenter: LonLat;
  threatByDirection: Readonly<Record<string, number>>; reserveUnitIds: readonly string[]; at: string; reasons: readonly string[] }>;
function assessThreats(state: OperationState, sideId: string): readonly DirectionThreat[];
function chooseMainEffort(threats: readonly DirectionThreat[], previous: MainEffortDecision | null, at: string, sideId: string): MainEffortDecision;
```
- Сектор направления — свои наземные/специальные части с этим `directionId` и `strength > 0`; `sectorCenter` — их центроид.
- Противник — части-заместители из `buildSideBeliefState(state, sideId)` (оценка численности и техники по своим сведениям), контакты с `confidence ≥ minConfidence` и возрастом `≤ contactMaxAgeMinutes`.
- `enemyPotential` — сумма `unitPotential` заместителей в `threatRadiusKm` от `sectorCenter`, каждый × уверенность контакта.
- `approachKm` — насколько за время с прошлого цикла сократилось среднее расстояние этих заместителей до сектора (из памяти; первая оценка — 0).
- `ownSuppressed` — доля своих частей сектора с подавлением ≥ `DEFENSE.indicators.suppressedThreshold`.
- `threat = enemyPotential × (1 + approachWeight × clamp(approachKm / 5, 0, 1) + fireWeight × ownSuppressed)`.
- `chooseMainEffort`: направление с наибольшей угрозой; прежнее сохраняется, пока новое не больше прежнего в `hysteresis` раз; без угрозы — `directionId: null`. Причины — 1–3 фразы (что увидели, во сколько раз угроза выше, сохранено ли прежнее решение).

- [ ] **Step 1: Write the failing tests**
```ts
it('угроза выше там, где по сведениям больше сил противника ближе к сектору', () => {});
it('сближение противника за цикл повышает угрозу направления', () => {});
it('подавленные свои части повышают угрозу направления', () => {});
it('гистерезис: новое направление лишь на 20 % опаснее — основные усилия не перескакивают; на 40 % — перескакивают', () => {});
it('не подглядывает: перемещение части противника, которой нет в сведениях стороны, не меняет оценку', () => {});
it('без контактов — directionId null и причина «противник не обнаружен»', () => {});
```
Фикстура: `agentOperation`, `withContacts` (`tests/helpers/command-agents-fixture.ts`).
- [ ] **Step 2–4:** Run (FAIL) → Implement (коэффициенты, строка норм, тип памяти, общий план) → Run новый файл, `command-agents-coefficients.test.ts`, `packages/sim/tests/norms.test.ts` (PASS).
- [ ] **Step 5: Commit** — «Командиры КШВИ: оценка угрозы по направлениям и выбор основных усилий».

---

### Task 5: Действия обороны: резерв и огонь на направление основных усилий

**Files:**
- Modify: `packages/kshvi/src/command/agents/agent-cycle.ts` (для обороняющейся стороны: `assessThreats` → `chooseMainEffort` → решения резерва и огня; `memoryAfter.mainEffort`)
- Modify: `docs/system.md` (раздел о командире компьютера в проведении: оценка угрозы, основные усилия, резерв, перенос огня, гистерезис — с числами), затем `npm run kb:seed`, `npm run model:index`, `docs:system`
- Test: `packages/kshvi/tests/command-agents-defense.test.ts`

**Interfaces — Produces:** в каждом цикле обороняющейся стороны независимо от позиции движка (как «боевые задачи листа», `cost: 0`):
- **Резерв:** кандидаты — свои части `GROUND`/`SPECIAL` с `strength > 0`, связью не `LOST`, без противника в `COMMAND_AGENTS.targets.riskRadiusKm` по сведениям, не на направлении основных усилий, не занятые активным решением; берутся по убыванию `unitPotential`, не больше `min(maxReserveUnits, ceil(reserveShare × число кандидатов))`; решение `commit-strategic-reserve` (секция по `openSectionForArea`), геометрия `AREA` — квадрат 2 км с центром в `reserveRearKm` за `sectorCenter` (от центроида угрозы); не выдаётся, если точка вне листа (`insideSheet`) или те же части уже идут туда.
- **Огонь:** до `firesPerCycle` решений `artillery-fire-area` по центрам скоплений противника в `threatRadiusKm` сектора основных усилий (кластеры контактов, как в `classifyTargets`), стрелки — свои `ARTILLERY` с боезапасом в досягаемости.
- `slot` новых решений — `'ATTACK'` для резерва нельзя: добавить слоты `'RESERVE'` (`AGENT_TOOLS`: `service: 'GROUND'`, `cost: 'PROBE'`, `defaultActionTypeId: 'commit-strategic-reserve'`) и `'DEFENSIVE_FIRE'` (`service: 'ARTILLERY'`, `cost: 'PROBE'`, `defaultActionTypeId: 'artillery-fire-area'`) в `AgentToolSlot`; в `TOOLS_BY_TARGET` их не добавлять; причины — из `MainEffortDecision.reasons` плюс «Резерв <имена> выдвигается на направление «…»», «Огонь по скоплению в … км от переднего края».
- Решение основных усилий попадает в `memoryAfter.mainEffort` и в полезную нагрузку факта `agent.intent` (так оно переживает повтор журнала — проверить, что применитель факта `agent.intent` переносит память; если нет — добавить).

- [ ] **Step 1: Write the failing tests** — (а) угроза на направлении A: резерв с направления B получает `commit-strategic-reserve` в сектор A; (б) часть в бою не берётся в резерв; (в) часть без связи не берётся, причина упомянута; (г) огонь по скоплению в секторе A стрелком с боезапасом; (д) точка резерва за листом — решения нет; (е) повтор журнала после цикла даёт ту же память `mainEffort`.
- [ ] **Step 2–4:** Run (FAIL) → Implement (код, описание, генераторы) → Run новый файл, `command-agents-cycle.test.ts`, `command-agents-intent.test.ts`, `command-agents-e2e.test.ts`, тесты базы знаний на seed/выжимку (PASS; набор предсуществующих падений не растёт).
- [ ] **Step 5: Commit** — «Командиры КШВИ: оборона сосредотачивает усилия — резерв и огонь».

---

### Task 6: Отход под давлением

**Files:**
- Modify: `packages/kshvi/src/command/defense/coefficients.ts` (`withdrawal: { ratio: 2.5, minutes: 60, withdrawKm: 4 }`, строка норм `kshvi-defense-withdrawal`), `packages/kshvi/src/command/defense/types.ts` (`DefenseState.pressure?: Readonly<Record<string, number>>` — минуты под давлением)
- Modify: `packages/kshvi/src/command/operation/systems/combat.ts` (после расчёта сил: для занимающих позицию — `enemyPower / power ≥ ratio` → `pressure += dtMinutes`, иначе `pressure = 0`; запись в `state.defense`)
- Modify: `packages/kshvi/src/command/defense/system.ts` (часть с `pressure ≥ minutes`: освобождает позицию, получает `route` к точке в `withdrawKm` от своего положения в сторону, противоположную центроиду противников в досягаемости, давление обнуляется; событие отхода — по тому же механизму событий, что `emitPhenomenon`, вид `WITHDRAWAL`, без цикла импортов)
- Modify: `docs/system.md` (абзац «Бой:» — отход под давлением с числами), генераторы описания
- Test: `packages/kshvi/tests/command-defense-withdrawal.test.ts`

- [ ] **Step 1: Write the failing tests** — (а) обороняющаяся при соотношении 3:1 в течение 60 мин отходит на 4 км от противника, позиция свободна; (б) при 2:1 не отходит; (в) после отхода и захвата противником позиция `lost`; (г) отошедшая часть не отходит повторно сразу (давление обнулено, новая позиция с нуля); (д) событие `WITHDRAWAL` в журнале; (е) повтор журнала сходится на этом сценарии (сравнить состояние частей после `replayOperation`).
- [ ] **Step 2–4:** Run (FAIL) → Implement → Run новый файл, `command-defense-*.test.ts`, `command-combat.test.ts`, тесты базы знаний (PASS; предсуществующие падения те же).
- [ ] **Step 5: Commit** — «Оборона: отход под давлением и потеря позиции».

---

### Task 7: Проверка части

- [ ] **Step 1:** `npm run typecheck 2>&1 | tail -3`.
- [ ] **Step 2:** Замер суток «Белгорода» с командирами (`.tmp-measure.ts`; база 33,6 с). Вывести: время; число явлений `ARTILLERY_FIRE`, `AIR_RAID`, `DRONE_STRIKE`, `WITHDRAWAL`; число циклов с позицией движка не HOLD/CONTINUE_ORDER; решения основных усилий обеих сторон по времени (направление, угроза). Рост времени больше 15 % — профилировать и ускорить `assessThreats` (оценка противника один раз на цикл). После — `rm -rf .tmp-measure`.
