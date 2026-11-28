# Часть 01. Сценарий проведения и роли — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** организаторы заполняют в подготовке сценарий проведения, сервер запускает сеанс в выбранном режиме только по готовому сценарию, в системе есть роли командующего и офицера штаба.

**Architecture:** новый необязательный раздел `command` в `PreparationDraft` с типами в `packages/kshvi/src/command/`; проверка готовности — чистая функция с русскими причинами; сервер проверяет режим при `createSession` и хранит его в сеансе; шаг подготовки «Проведение» собирает раздел только выбором из списков, переключателями, числами и датами.

**Tech Stack:** TypeScript, React, Vitest, PostgreSQL-миграции `services/kshvi/src/store/migrations`.

**Spec:** `docs/superpowers/specs/2026-11-28-kshvi-conduct-command-design.md` (разделы 3.5, 4, 5а.1, 7, 10.3, 12, 15, 15а; этапы 3–10, роли из 10а, данные эталона из 10б, области из 10г раздела 21).

**Общий план:** `docs/superpowers/plans/2026-11-28-kshvi-conduct-command-roadmap.md`.

## Global Constraints

- Интерфейс и сообщения — русские; причины неготовности — русские фразы без кодов.
- Старые черновики без поля `command` обязаны проходить `validatePreparationDraft` без изменений.
- «Неизвестно» не заменяется нулём; числа плана имеют единицу измерения из каталога показателей.
- Эталонный темп: `tempo = 24` оперативные минуты за минуту реального времени; контрольная точка — каждые `300` оперативных минут (раздел 15а: несколько суток за два–три часа, точка каждые 10–15 минут реального времени).
- Режимы: `TEAM_VS_COMPUTER` — «Команда против компьютера», `TEAM_VS_TEAM` — «Команда против команды».
- Уровни дерзости агентов: `CAUTIOUS` — «Осторожный», `BOLD` — «Дерзкий», `RECKLESS` — «Безрассудный».
- Проверки во время работы — `npx vitest run <файл>`; перед коммитом каждой задачи — `npm run typecheck 2>&1 | tail -3`.
- Коммиты на русском.

## Review Focus

- Черновик подготовки без поля `command` (все сохранённые до этой части) проходит проверку и сохраняется — тест в задаче 1.
- Сценарий `TEAM_VS_TEAM`, где играбельна только одна сторона, не готов, причина названа — тест в задаче 2.
- Событие большого размера ссылается на знак, которого нет на исходной карте: готовность сообщает причину, а не падает — тест в задаче 2.
- Запуск сеанса с режимом, которого нет в сценарии, отклоняется русским сообщением — тест в задаче 5.
- Запуск сеанса без режима (нынешний путь) продолжает работать — тест в задаче 5.

---

### Task 1: Раздел `command` в черновике подготовки и каталог показателей

**Files:**
- Create: `packages/kshvi/src/command/command-scenario.ts`
- Create: `packages/kshvi/src/command/indicator-catalog.ts`
- Create: `packages/kshvi/src/command/index.ts`
- Modify: `packages/kshvi/src/scenario/preparation-draft.ts:16-30` (тип), `:363-368` (схема `shape`), раздел проверок рядом с `const autonomy` (`:310`)
- Modify: `packages/kshvi/package.json` (экспорт `"./command": "./src/command/index.ts"`)
- Test: `packages/kshvi/tests/command-scenario.test.ts`

**Interfaces:**
- Produces:
  - `type CommandMode = 'TEAM_VS_COMPUTER' | 'TEAM_VS_TEAM'`; `const COMMAND_MODES: readonly CommandMode[]`; `const COMMAND_MODE_LABELS: Record<CommandMode, string>`
  - `type AgentBoldness = 'CAUTIOUS' | 'BOLD' | 'RECKLESS'`; `const AGENT_BOLDNESS_LABELS`
  - `type StaffAreaId = 'DIRECTIONS' | 'INTELLIGENCE' | 'FIRES' | 'AIR_AND_AIR_DEFENSE' | 'DRONES_AND_EW' | 'LOGISTICS' | 'COMMUNICATIONS' | 'ENGINEERING_AND_PROTECTION'`; `const STAFF_AREAS`, `const STAFF_AREA_LABELS`
  - `type MajorEventKind = 'DAM_BREACH' | 'NPP_ACCIDENT' | 'SABOTAGE' | 'CHEMICAL_PLANT' | 'GRID_COLLAPSE' | 'OTHER'`; `const MAJOR_EVENT_KIND_LABELS`
  - `type ModernAssetKind = 'RECON_DRONE' | 'STRIKE_DRONE' | 'LOITERING_MUNITION' | 'EW_SYSTEM' | 'AIR_DEFENSE' | 'MISSILE_LAUNCHER' | 'ARTILLERY' | 'MLRS' | 'AIRCRAFT' | 'SATELLITE_PASS' | 'REMOTE_MINING' | 'SPECIAL_FORCES'`; `const MODERN_ASSET_KIND_LABELS`
  - `type SkyDensity = 'LOW' | 'HIGH' | 'SATURATED'`
  - `type CommandScenario` (ниже)
  - `function defaultCommandScenario(draft: PreparationDraft): CommandScenario`
  - `function validateCommandScenario(value: unknown): CommandScenario` — та же проверка, что внутри `validatePreparationDraft` для поля `command`, с путём ошибок `command.*`; экспортируется из `preparation-draft.ts` и реэкспортируется из `packages/kshvi/src/command/index.ts`
  - `type CommandIndicator = Readonly<{ id: string; group: CommandIndicatorGroup; title: string; unit: string }>`; `const COMMAND_INDICATORS: readonly CommandIndicator[]` (не меньше 40); `type CommandIndicatorGroup` — 15 групп раздела 8.1
  - в `PreparationDraft` поле `command?: CommandScenario | null`

```ts
export type CommandScenario = Readonly<{
  schemaVersion: 1;
  modes: readonly CommandMode[];
  sides: readonly Readonly<{ sideId: string; playable: boolean; agentBoldness: AgentBoldness }>[];
  directions: readonly Readonly<{ id: string; name: string; sideId: string }>[];
  objectives: readonly Readonly<{ id: string; sideId: string; directionId: string; title: string; lineMarkerId: string | null; deadlineAt: string }>[];
  plannedIndicators: readonly Readonly<{ id: string; sideId: string; indicatorId: string; at: string; value: number }>[];
  time: Readonly<{ startAt: string; endAt: string; tempo: number; checkpointEveryOperationalMinutes: number; checkpointsOnMajorEvents: boolean }>;
  completion: Readonly<{ onObjectiveOutcome: boolean; combatIneffectivePercent: number | null }>;
  escalation: readonly Readonly<{ at: string; intensity: number }>[];
  majorEvents: readonly Readonly<{ id: string; kind: MajorEventKind; title: string; markerId: string | null; from: string; to: string; probability: number }>[];
  skyAreas: readonly Readonly<{ id: string; sideId: string; markerId: string | null; density: SkyDensity }>[];
  modernAssets: readonly Readonly<{ id: string; sideId: string; kind: ModernAssetKind; quantity: number }>[];
  staffAreas: readonly StaffAreaId[];
}>;
```

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-scenario.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { emptyPreparationDraft, validatePreparationDraft } from '../src/scenario/preparation-draft';
import { COMMAND_INDICATORS, defaultCommandScenario } from '../src/command';

const at = '2030-01-01T06:00:00Z';

describe('раздел проведения в подготовке', () => {
  it('черновик без поля command проходит проверку', () => {
    const legacy = emptyPreparationDraft(at);
    expect('command' in legacy).toBe(false);
    expect(() => validatePreparationDraft(legacy)).not.toThrow();
  });
  it('черновик с разделом по умолчанию проходит проверку', () => {
    const draft = emptyPreparationDraft(at);
    const command = defaultCommandScenario(draft);
    expect(validatePreparationDraft({ ...draft, command }).command).toEqual(command);
  });
  it('раздел по умолчанию: режим против компьютера, все области штаба, эталонный темп', () => {
    const command = defaultCommandScenario(emptyPreparationDraft(at));
    expect(command.modes).toEqual(['TEAM_VS_COMPUTER']);
    expect(command.staffAreas).toHaveLength(8);
    expect(command.time).toMatchObject({ startAt: at, endAt: '2030-01-04T06:00:00.000Z', tempo: 24, checkpointEveryOperationalMinutes: 300, checkpointsOnMajorEvents: true });
    expect(command.sides.map(side => side.sideId)).toEqual(['red', 'blue']);
  });
  it('неизвестное поле внутри раздела отклоняется', () => {
    const draft = emptyPreparationDraft(at);
    expect(() => validatePreparationDraft({ ...draft, command: { ...defaultCommandScenario(draft), extra: 1 } }))
      .toThrow('Неизвестное поле');
  });
  it('интенсивность наращивания вне 0..1 отклоняется', () => {
    const draft = emptyPreparationDraft(at);
    const command = { ...defaultCommandScenario(draft), escalation: [{ at, intensity: 1.5 }] };
    expect(() => validatePreparationDraft({ ...draft, command })).toThrow('command.escalation[0].intensity');
  });
  it('каталог показателей: не меньше 40, 15 групп, у каждого единица измерения', () => {
    expect(COMMAND_INDICATORS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(COMMAND_INDICATORS.map(item => item.group)).size).toBe(15);
    expect(COMMAND_INDICATORS.every(item => item.unit.trim().length > 0)).toBe(true);
    expect(new Set(COMMAND_INDICATORS.map(item => item.id)).size).toBe(COMMAND_INDICATORS.length);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-scenario.test.ts`
Expected: FAIL — `Cannot find module '../src/command'`.

- [ ] **Step 3: Implement types, labels and `defaultCommandScenario` in `packages/kshvi/src/command/command-scenario.ts`**

`defaultCommandScenario(draft)`: стороны — `draft.sides ?? defaultScenarioSides()`, все `playable: true`, `agentBoldness: 'BOLD'`; `startAt` — `draft.initialMap?.initialOperationalAt ?? draft.updatedAt`; `endAt` — плюс трое суток в ISO; `tempo: 24`, `checkpointEveryOperationalMinutes: 300`, `checkpointsOnMajorEvents: true`; `completion: { onObjectiveOutcome: true, combatIneffectivePercent: 40 }`; `escalation: [{ at: startAt, intensity: 0.3 }, { at: endAt, intensity: 0.9 }]`; остальные списки пустые; `staffAreas` — все восемь.

- [ ] **Step 4: Implement `COMMAND_INDICATORS` in `packages/kshvi/src/command/indicator-catalog.ts`**

Группы и единицы по разделу 8.1: «Личный состав» (чел.), «Техника» (ед.), «Огонь» (залп, мин), «ГСМ и подвоз» (км, т, рейс), «Темп и план» (%, км/ч, ч), «Небо» (ед., обнаружений), «ПВО» (%, ед.), «РЭБ и связь» (%, мин), «Разведка и осведомлённость» (мин, %, ед.), «Инженерия» (ед., км), «Медицина» (чел., ч), «Морально-психологическое состояние» (%), «Противник по своим сведениям» (ед., %), «Погода и местность» (ч, км, %), «Нагрузка штаба» (ед.). Не меньше 40 строк, у каждой группы не меньше двух.

- [ ] **Step 5: Add the section to `PreparationDraft`**

В тип — `command?: CommandScenario | null`. В схему — `command: optional(nullable(commandScenario))`. Проверка `commandScenario` строится существующими комбинаторами `object`, `array`, `oneOf`, `nullable`; числа: `tempo > 0`, `checkpointEveryOperationalMinutes > 0`, `intensity` и `probability` в `[0, 1]`, `quantity` — неотрицательное целое, `combatIneffectivePercent` — `null` или `(0, 100]`, `modes` — непустой. `emptyPreparationDraft` поле `command` не добавляет. Реэкспорт из `packages/kshvi/src/command/index.ts`.

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-scenario.test.ts packages/kshvi/tests/preparation-draft.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/src/scenario/preparation-draft.ts packages/kshvi/package.json packages/kshvi/tests/command-scenario.test.ts
git commit -m "КШВИ: раздел сценария проведения в подготовке и каталог показателей"
```

---

### Task 2: Готовность сценария к проведению

**Files:**
- Create: `packages/kshvi/src/command/command-readiness.ts`
- Modify: `packages/kshvi/src/command/index.ts`
- Test: `packages/kshvi/tests/command-readiness.test.ts`

**Interfaces:**
- Consumes: `CommandScenario`, `COMMAND_INDICATORS` (задача 1)
- Produces:
  - `type CommandReadinessInput = Readonly<{ command?: CommandScenario | null; sides?: readonly ScenarioSide[]; initialMap?: Readonly<{ markers: readonly Readonly<{ id: string }>[] }> | null }>` — `PreparationDraft` подходит под этот тип без приведения
  - `function commandScenarioReadiness(input: CommandReadinessInput): Readonly<{ ready: boolean; issues: readonly string[] }>`

Причины (точный текст, в этом порядке проверки):
1. `В подготовке нет раздела «Проведение»` — `draft.command` отсутствует или `null`.
2. `Для режима «Команда против команды» нужны две играбельные стороны`.
3. `Сторона «{имя}» играбельна, но у неё нет направлений` — для каждой играбельной стороны.
4. `Сторона «{имя}» играбельна, но у неё нет задач`.
5. `Задача «{title}» ссылается на неизвестное направление`.
6. `Плановый показатель ссылается на неизвестный показатель «{indicatorId}»`.
7. `Окончание операции должно быть позже начала`.
8. `Кривая наращивания пуста`.
9. `Событие «{title}» ссылается на знак, которого нет на исходной карте` — `markerId` не `null` и нет в `draft.initialMap?.markers`.
10. `Район неба ссылается на знак, которого нет на исходной карте`.
11. `Не выбрана область штаба «Направления»` — в `staffAreas` нет `DIRECTIONS`.

Имя стороны — из `draft.sides ?? defaultScenarioSides()`, иначе идентификатор.

- [ ] **Step 1: Write the failing tests** в `packages/kshvi/tests/command-readiness.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { emptyPreparationDraft } from '../src/scenario/preparation-draft';
import { commandScenarioReadiness, defaultCommandScenario } from '../src/command';

const at = '2030-01-01T06:00:00Z';
const base = emptyPreparationDraft(at);
const ready = () => {
  const command = defaultCommandScenario(base);
  return {
    ...base,
    command: {
      ...command,
      directions: [{ id: 'dir-red', name: 'Северное', sideId: 'red' }, { id: 'dir-blue', name: 'Южное', sideId: 'blue' }],
      objectives: [
        { id: 'obj-red', sideId: 'red', directionId: 'dir-red', title: 'Выход к реке', lineMarkerId: null, deadlineAt: '2030-01-02T06:00:00Z' },
        { id: 'obj-blue', sideId: 'blue', directionId: 'dir-blue', title: 'Удержание рубежа', lineMarkerId: null, deadlineAt: '2030-01-02T06:00:00Z' },
      ],
    },
  };
};

describe('готовность сценария к проведению', () => {
  it('без раздела не готов', () => {
    expect(commandScenarioReadiness(base)).toEqual({ ready: false, issues: ['В подготовке нет раздела «Проведение»'] });
  });
  it('полный раздел готов', () => {
    expect(commandScenarioReadiness(ready())).toEqual({ ready: true, issues: [] });
  });
  it('две команды при одной играбельной стороне не готовы', () => {
    const draft = ready();
    const command = { ...draft.command, modes: ['TEAM_VS_TEAM' as const], sides: draft.command.sides.map(side => ({ ...side, playable: side.sideId === 'red' })) };
    expect(commandScenarioReadiness({ ...draft, command }).issues).toContain('Для режима «Команда против команды» нужны две играбельные стороны');
  });
  it('событие со ссылкой на отсутствующий знак называет причину', () => {
    const draft = ready();
    const command = { ...draft.command, majorEvents: [{ id: 'dam', kind: 'DAM_BREACH' as const, title: 'Прорыв плотины', markerId: 'нет-такого', from: at, to: '2030-01-03T06:00:00Z', probability: 0.5 }] };
    expect(commandScenarioReadiness({ ...draft, command }).issues).toContain('Событие «Прорыв плотины» ссылается на знак, которого нет на исходной карте');
  });
  it('неизвестный плановый показатель называет причину', () => {
    const draft = ready();
    const command = { ...draft.command, plannedIndicators: [{ id: 'p1', sideId: 'red', indicatorId: 'нет', at, value: 1 }] };
    expect(commandScenarioReadiness({ ...draft, command }).issues).toContain('Плановый показатель ссылается на неизвестный показатель «нет»');
  });
  it('без области «Направления» не готов', () => {
    const draft = ready();
    const command = { ...draft.command, staffAreas: draft.command.staffAreas.filter(area => area !== 'DIRECTIONS') };
    expect(commandScenarioReadiness({ ...draft, command }).issues).toContain('Не выбрана область штаба «Направления»');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-readiness.test.ts`
Expected: FAIL — `commandScenarioReadiness is not a function`.

- [ ] **Step 3: Implement `commandScenarioReadiness` in `packages/kshvi/src/command/command-readiness.ts`** по списку причин выше; функция не бросает исключений.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/kshvi/tests/command-readiness.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-readiness.test.ts
git commit -m "КШВИ: проверка готовности сценария к проведению"
```

---

### Task 3: Эталонный сценарий для тестов и следующих частей

**Files:**
- Create: `packages/kshvi/src/command/reference-scenario.ts`
- Modify: `packages/kshvi/src/command/index.ts`
- Test: `packages/kshvi/tests/command-reference-scenario.test.ts`

**Interfaces:**
- Consumes: `CommandScenario`, `commandScenarioReadiness`, `COMMAND_INDICATORS`
- Produces:
  - `const REFERENCE_MARKER_IDS = { dam: 'ref-dam', npp: 'ref-npp', skyNorth: 'ref-sky-north', skySouth: 'ref-sky-south', lineNorth: 'ref-line-north', lineSouth: 'ref-line-south' } as const`
  - `function referenceCommandScenario(startAt: string): CommandScenario`

Состав эталона: оба режима; стороны `red` и `blue`, обе играбельные, `agentBoldness: 'BOLD'`; три направления у синих и два у красных; по задаче на направление с рубежом `ref-line-*`; плановые показатели — по каждой стороне не меньше 10 строк из разных групп каталога на начало, середину и конец операции; время — трое суток, `tempo: 24`, точка `300`; наращивание — пять точек от `0.3` до `0.95`; события большого размера — `DAM_BREACH` на `ref-dam`, `NPP_ACCIDENT` на `ref-npp`, `SABOTAGE` без знака; районы неба `SATURATED` на `ref-sky-north` и `HIGH` на `ref-sky-south`; современные средства всех двенадцати видов у каждой стороны; все восемь областей штаба.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { emptyPreparationDraft, validatePreparationDraft } from '../src/scenario/preparation-draft';
import { MODERN_ASSET_KIND_LABELS, REFERENCE_MARKER_IDS, commandScenarioReadiness, referenceCommandScenario } from '../src/command';

const at = '2030-01-01T06:00:00Z';

it('эталонный сценарий валиден и готов при наличии знаков эталона', () => {
  const command = referenceCommandScenario(at);
  const markers = Object.values(REFERENCE_MARKER_IDS).map(id => ({ id }));
  const draft = { ...emptyPreparationDraft(at), command };
  expect(() => validatePreparationDraft(draft)).not.toThrow();
  expect(commandScenarioReadiness({ command, initialMap: { markers } })).toEqual({ ready: true, issues: [] });
  expect(command.modes).toEqual(['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM']);
  expect(command.majorEvents.map(item => item.kind)).toEqual(['DAM_BREACH', 'NPP_ACCIDENT', 'SABOTAGE']);
  for (const side of ['red', 'blue']) {
    expect(new Set(command.modernAssets.filter(item => item.sideId === side).map(item => item.kind)).size)
      .toBe(Object.keys(MODERN_ASSET_KIND_LABELS).length);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/kshvi/tests/command-reference-scenario.test.ts`
Expected: FAIL — `referenceCommandScenario is not a function`.

- [ ] **Step 3: Implement `referenceCommandScenario(startAt)`** по составу выше.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/kshvi/tests/command-reference-scenario.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command packages/kshvi/tests/command-reference-scenario.test.ts
git commit -m "КШВИ: эталонный сценарий проведения"
```

---

### Task 4: Роли «Командующий» и «Офицер штаба»

**Files:**
- Create: `services/kshvi/src/auth/command-roles.ts`
- Modify: `services/kshvi/src/auth/development-account.ts:18-27`
- Modify: `apps/editor/src/modern/kshvi/LoginPanel.tsx:4-9`
- Test: `services/kshvi/tests/command-roles.test.ts`

**Interfaces:**
- Produces:
  - `const COMMAND_DECIDE = 'command:decide'`, `const COMMAND_AREA = 'command:area'`
  - `const COMMANDER_ROLE = 'COMMANDER'`, `const STAFF_OFFICER_ROLE = 'STAFF_OFFICER'`
  - `const COMMANDER_AUTHORITIES = ['exercise:read', 'exercise:conduct', 'projection:read', COMMAND_DECIDE, COMMAND_AREA] as const`
  - `const STAFF_OFFICER_AUTHORITIES = ['exercise:read', 'projection:read', COMMAND_AREA] as const`
  - в редакторе `roleNames.COMMANDER = 'Командующий'`, `roleNames.STAFF_OFFICER = 'Офицер штаба'`

Учётная запись разработки получает ещё две роли: `{ id: 'local-commander-role', role: 'COMMANDER', sideId: null, authorities: COMMANDER_AUTHORITIES }` и `{ id: 'local-staff-role', role: 'STAFF_OFFICER', sideId: null, authorities: STAFF_OFFICER_AUTHORITIES }`. Роль `DIRECTOR` не меняется.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { SessionManager } from '../src/auth/sessions';
import { InMemorySessionStore } from '../src/auth/session-store';
import { ensureDevelopmentAccount } from '../src/auth/development-account';
import { COMMANDER_AUTHORITIES, STAFF_OFFICER_AUTHORITIES } from '../src/auth/command-roles';

it('учётная запись разработки получает роли командующего и офицера штаба', async () => {
  const sessions = new SessionManager({ store: new InMemorySessionStore() });
  await ensureDevelopmentAccount(sessions, { KSHVI_DEVELOPMENT_AUTH: '1' });
  const [account] = await sessions.listAccounts('default');
  const roles = Object.fromEntries(account!.roles.map(role => [role.role, role.authorities]));
  expect(roles.COMMANDER).toEqual([...COMMANDER_AUTHORITIES]);
  expect(roles.STAFF_OFFICER).toEqual([...STAFF_OFFICER_AUTHORITIES]);
  expect(roles.STAFF_OFFICER).not.toContain('command:decide');
  expect(roles.DIRECTOR).toContain('TRUTH_READ');
});
```

Импорт `InMemorySessionStore` взять из того же модуля, что и в `services/kshvi/tests/exercise-store.test.ts` (строка с `new InMemorySessionStore()`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run services/kshvi/tests/command-roles.test.ts`
Expected: FAIL — `Cannot find module '../src/auth/command-roles'`.

- [ ] **Step 3: Implement `command-roles.ts`, extend `ensureDevelopmentAccount`, add labels to `roleNames`.**

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run services/kshvi/tests/command-roles.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src/auth services/kshvi/tests/command-roles.test.ts apps/editor/src/modern/kshvi/LoginPanel.tsx
git commit -m "КШВИ: роли командующего и офицера штаба"
```

---

### Task 5: Запуск сеанса в режиме проведения

**Files:**
- Create: `services/kshvi/src/command/command-mode-gate.ts`
- Create: `services/kshvi/src/store/migrations/011-command-sessions.sql`
- Modify: `services/kshvi/src/store/exercise-store.ts` — `ExerciseSession` (`:64-75`), `CreateSessionInput` (`:154-158`), `validateSessionInput` (`:686`), `InMemoryExerciseStore.createSession` (`:1112`), `mapSession` (`:1224`), `PgExerciseStore.createSession` (`:1474`, вставка `:1489`)
- Modify: `apps/editor/src/modern/kshvi/kshvi-api.ts` — `ExerciseSession`, `createSession(exerciseId, input: { revision: number; commandMode?: CommandMode })`
- Test: `services/kshvi/tests/command-mode-gate.test.ts`, `services/kshvi/tests/command-session-start.test.ts`

**Interfaces:**
- Consumes: `commandScenarioReadiness`, `CommandMode`, `COMMAND_MODE_LABELS` (задачи 1–2); существующие `preparationOf`, `validatePreparationDraft`
- Produces:
  - `CreateSessionInput.commandMode?: CommandMode`
  - `ExerciseSession.commandMode: CommandMode | null` (без режима — `null`)
  - `function assertCommandModeAllowed(preparation: JsonValue | undefined, mode: CommandMode): void` — читает из подготовки только `command` (через `validateCommandScenario`), `sides` и идентификаторы знаков `initialMap.markers[].id`, передаёт их в `commandScenarioReadiness`; полную проверку черновика не повторяет. Бросает `ExerciseStoreError` с кодом `VALIDATION`:
    - нет подготовки или раздела — `Сценарий не готов к проведению: в подготовке нет раздела «Проведение»`;
    - не готов — `Сценарий не готов к проведению: {первая причина}`;
    - режима нет в `modes` — `Сценарий не поддерживает режим «{метка режима}»`.

Миграция:

```sql
alter table exercise_sessions add column command_mode text null
  check (command_mode is null or command_mode in ('TEAM_VS_COMPUTER', 'TEAM_VS_TEAM'));
```

`validateSessionInput` отклоняет неизвестный `commandMode` сообщением `Выберите режим проведения`. `createSession` вызывает `assertCommandModeAllowed(preparationOf(revision.payload), input.commandMode)` только при заданном режиме, до создания записи.

- [ ] **Step 1: Write the failing tests**

`services/kshvi/tests/command-mode-gate.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { emptyPreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { REFERENCE_MARKER_IDS, referenceCommandScenario } from '@def-ops/kshvi/command';
import { assertCommandModeAllowed } from '../src/command/command-mode-gate';

const at = '2030-01-01T06:00:00Z';
const readyPreparation = (modes = ['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM']) => ({
  ...emptyPreparationDraft(at),
  initialMap: { markers: Object.values(REFERENCE_MARKER_IDS).map(id => ({ id })) },
  command: { ...referenceCommandScenario(at), modes },
});

describe('допуск режима проведения', () => {
  it('без подготовки — понятная причина', () => {
    expect(() => assertCommandModeAllowed(undefined, 'TEAM_VS_COMPUTER'))
      .toThrow('Сценарий не готов к проведению: в подготовке нет раздела «Проведение»');
  });
  it('режим вне сценария отклоняется', () => {
    expect(() => assertCommandModeAllowed(readyPreparation(['TEAM_VS_COMPUTER']) as never, 'TEAM_VS_TEAM'))
      .toThrow('Сценарий не поддерживает режим «Команда против команды»');
  });
  it('готовый сценарий допускает режим', () => {
    expect(() => assertCommandModeAllowed(readyPreparation() as never, 'TEAM_VS_TEAM')).not.toThrow();
  });
});
```

`services/kshvi/tests/command-session-start.test.ts`:

```ts
import { expect, it } from 'vitest';
import { InMemoryExerciseStore } from '../src/store/exercise-store';
import { linkedExercisePayload, sealApprovedExercise, serverExerciseEvidence } from './helpers/full-seal';

const actor = { userId: 'director', organizationId: 'org', activeRole: 'DIRECTOR', sideId: null, authorities: ['scenario.seal', 'exercise:revise', 'exercise:conduct'] } as const;

it('сеанс без режима создаётся, как раньше', async () => {
  const store = new InMemoryExerciseStore({ evidence: serverExerciseEvidence() });
  const card = await store.create(actor, { title: 'Без режима', purpose: 'planned', scale: 'operational', payload: linkedExercisePayload() });
  await sealApprovedExercise(store, actor, card);
  await expect(store.createSession(actor, card.id, { revision: 1 })).resolves.toMatchObject({ state: 'ACTIVE', commandMode: null });
});

it('сеанс в режиме проведения без раздела отклоняется русской причиной', async () => {
  const store = new InMemoryExerciseStore({ evidence: serverExerciseEvidence() });
  const card = await store.create(actor, { title: 'Без раздела', purpose: 'planned', scale: 'operational', payload: linkedExercisePayload() });
  await sealApprovedExercise(store, actor, card);
  await expect(store.createSession(actor, card.id, { revision: 1, commandMode: 'TEAM_VS_COMPUTER' }))
    .rejects.toThrow('Сценарий не готов к проведению: в подготовке нет раздела «Проведение»');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run services/kshvi/tests/command-mode-gate.test.ts services/kshvi/tests/command-session-start.test.ts`
Expected: FAIL — нет модуля `command-mode-gate`; `commandMode` отсутствует в сеансе.

- [ ] **Step 3: Implement gate, session fields, migration, both stores, editor client types.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run services/kshvi/tests/command-mode-gate.test.ts services/kshvi/tests/command-session-start.test.ts services/kshvi/tests/exercise-store.test.ts services/kshvi/tests/server-evidence.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/kshvi/src/command services/kshvi/src/store services/kshvi/tests/command-mode-gate.test.ts services/kshvi/tests/command-session-start.test.ts apps/editor/src/modern/kshvi/kshvi-api.ts
git commit -m "КШВИ: запуск сеанса в режиме проведения только по готовому сценарию"
```

---

### Task 6: Шаг подготовки «Проведение»

**Files:**
- Modify: `apps/editor/src/modern/kshvi/preparation/preparation-steps.ts` — шаг `{ id: 'command', label: 'Проведение', description: 'Режимы, задачи, темп, наращивание и события большого размера' }` перед `launch`
- Modify: `apps/editor/src/modern/kshvi/preparation/PreparationWorkspace.tsx` — отрисовка шага `command`
- Modify: `apps/editor/src/modern/kshvi/preparation/PreparationStatus.tsx` — состояние шага по `commandScenarioReadiness`
- Create: `apps/editor/src/modern/kshvi/preparation/command/CommandScenarioStep.tsx`
- Create: `apps/editor/src/modern/kshvi/preparation/command/CommandModesEditor.tsx`
- Create: `apps/editor/src/modern/kshvi/preparation/command/CommandPlanEditor.tsx`
- Create: `apps/editor/src/modern/kshvi/preparation/command/CommandTimeEditor.tsx`
- Create: `apps/editor/src/modern/kshvi/preparation/command/CommandThreatsEditor.tsx`
- Create: `apps/editor/src/modern/kshvi/preparation/command/command-step.css`
- Test: `apps/editor/tests/kshvi-command-scenario-step.test.tsx`

**Interfaces:**
- Consumes: `defaultCommandScenario`, `commandScenarioReadiness`, метки режимов, областей, видов событий и средств, `COMMAND_INDICATORS` (задачи 1–2); существующий `onDraftChange(draft: PreparationDraft)` шага подготовки
- Produces: `function CommandScenarioStep(props: { draft: PreparationDraft; onChange(draft: PreparationDraft): void; disabled?: boolean }): JSX.Element`

Состав шага, всё выбором, переключателями, числами и датами:
- без раздела — пояснение и кнопка «Создать раздел проведения» (`defaultCommandScenario`);
- список причин неготовности сверху; при готовности — «Сценарий готов к проведению»;
- «Режимы и стороны»: флажки режимов; по каждой стороне — переключатель «Играбельна» и выбор дерзости агентов; флажки областей штаба;
- «Замысел и план»: направления (название, сторона), задачи (название, направление из списка, рубеж — выбор знака исходной карты, срок), плановые показатели (сторона, показатель из каталога с единицей, момент, значение);
- «Время и завершение»: начало, окончание, темп, интервал контрольных точек, переключатель точек на событиях большого размера, условия завершения; точки наращивания — момент и ползунок интенсивности;
- «Угрозы и средства»: события большого размера (вид, название, знак карты, окно, ползунок вероятности), районы неба (сторона, знак-область, плотность), современные средства (сторона, вид, количество).

Названия направлений, задач и событий — короткие поля ввода; это подготовка организатора, не бой.

- [ ] **Step 1: Write the failing tests**

```tsx
// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { emptyPreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { CommandScenarioStep } from '../src/modern/kshvi/preparation/command/CommandScenarioStep';

afterEach(cleanup);
const at = '2030-01-01T06:00:00Z';

it('создаёт раздел проведения по кнопке', () => {
  const onChange = vi.fn();
  render(<CommandScenarioStep draft={emptyPreparationDraft(at)} onChange={onChange} />);
  expect(screen.getByText('В подготовке нет раздела «Проведение»')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Создать раздел проведения' }));
  expect(onChange.mock.calls[0][0].command.modes).toEqual(['TEAM_VS_COMPUTER']);
});

it('показывает причины неготовности и включает режим двух команд', () => {
  const onChange = vi.fn();
  const draft = emptyPreparationDraft(at);
  const { rerender } = render(<CommandScenarioStep draft={draft} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Создать раздел проведения' }));
  const created = onChange.mock.calls[0][0];
  rerender(<CommandScenarioStep draft={created} onChange={onChange} />);
  expect(screen.getByText('Сторона «Красные» играбельна, но у неё нет направлений')).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Команда против команды' }));
  expect(onChange.mock.calls.at(-1)![0].command.modes).toEqual(['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM']);
});

it('плановый показатель выбирается из каталога с единицей', () => {
  const draft = emptyPreparationDraft(at);
  const onChange = vi.fn();
  const { rerender } = render(<CommandScenarioStep draft={draft} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Создать раздел проведения' }));
  rerender(<CommandScenarioStep draft={onChange.mock.calls[0][0]} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Добавить плановый показатель' }));
  const select = screen.getByLabelText('Показатель') as HTMLSelectElement;
  expect(select.options.length).toBeGreaterThanOrEqual(40);
  expect(Array.from(select.options).some(option => option.text.includes('(чел.)'))).toBe(true);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run apps/editor/tests/kshvi-command-scenario-step.test.tsx`
Expected: FAIL — нет модуля `CommandScenarioStep`.

- [ ] **Step 3: Implement the step components and wire the `command` step** в `preparation-steps.ts`, `PreparationWorkspace.tsx`, `PreparationStatus.tsx`; стили в духе `preparation.css`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run apps/editor/tests/kshvi-command-scenario-step.test.tsx apps/editor/tests/kshvi-preparation-steps.test.tsx apps/editor/tests/kshvi-preparation-layout.test.tsx`
Expected: PASS. Если существующие тесты перечисляют шаги подготовки, обновить ожидаемый список: шаг «Проведение» стоит перед «Запуск».

- [ ] **Step 5: Commit**

```bash
git add apps/editor/src/modern/kshvi/preparation apps/editor/tests/kshvi-command-scenario-step.test.tsx
git commit -m "КШВИ: шаг подготовки «Проведение» для организаторов"
```

---

### Task 7: Описание системы, снимок и полная проверка

**Files:**
- Modify: `docs/system.md` — раздел подготовки КШВИ: шаг «Проведение» и его поля, проверка готовности, запуск в режиме, роли командующего и офицера штаба
- Create: `docs/img/kshvi-preparation-command.jpg`
- Modify: `docs/system.pdf`, `docs/system.docx`

- [ ] **Step 1: Update `docs/system.md`**

Абзац после описания шага «Готовность»: что организатор задаёт на шаге «Проведение» (режимы, стороны и дерзость агентов, области штаба, направления, задачи и плановые показатели, время, контрольные точки, условия завершения, наращивание, события большого размера, районы неба, современные средства), что сервер не создаёт сеанс в режиме по неготовому сценарию и называет причину, какие роли появились. Без дат.

- [ ] **Step 2: Снять снимок** шага «Проведение» с эталонным сценарием: Playwright, окно 1440×900, JPEG, `docs/img/kshvi-preparation-command.jpg`; подпись курсивом под снимком описывает видимое.

- [ ] **Step 3: Собрать PDF и Word**

Run: `npm run docs:system 2>&1 | tail -3`
Expected: строки `PDF:` и `Word:` с путями `docs/system.pdf` и `docs/system.docx`.

- [ ] **Step 4: Полная проверка**

Run: `npm run typecheck 2>&1 | tail -3 && npm test 2>&1 | grep -E "Test Files|Tests |FAIL"`
Expected: typecheck без ошибок; `Test Files` и `Tests` без `failed`.

- [ ] **Step 5: Commit**

```bash
git add docs/system.md docs/system.pdf docs/system.docx docs/img/kshvi-preparation-command.jpg
git commit -m "КШВИ: описание шага «Проведение» и ролей командной комнаты"
```
