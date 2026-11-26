# КШВИ: предметные редакторы сил и МТО — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Заменить текстовый ввод внутренних значений предметными мастерами, таблицами и преднастройками во всех четырёх вкладках сил и МТО, а шесть этапов подготовки разместить в одной строке.

**Architecture:** Существующие `PreparationDraft`, доменные функции и серверные API сохраняются. Новые чистые помощники отвечают за преднастройки и варианты, React-компоненты только преобразуют их в редактируемый черновик. Переходы к исходной карте используют существующий `onOpenMap`.

**Tech Stack:** TypeScript, React, MapLibre GL, Vitest, Testing Library, Playwright.

**Спецификация:** `docs/superpowers/specs/2026-11-26-kshvi-forces-logistics-ux-design.md`.

## Global Constraints

- Не менять формат `PreparationDraft`, доменные правила и серверные API.
- `UNKNOWN`/`null` не заменять нулём или выдуманными нормативами. Все преднастройки МПС — `EDUCATIONAL_ASSUMPTION`.
- Не добавлять внешний каталог техники: повторно использовать только типы из `draft.equipment`.
- Не смешивать коммиты с незавершёнными исправлениями OSM и не включать `docs/release/kshvi/evidence/ac16/recovery-drill.json`.
- Работать в `/Users/vladimirabramov/def_ops`, без субагентов и нового worktree.
- Запускать только перечисленные файлы тестов и типизацию; полный `npm test` и голосовой прогон не использовать.
- Язык интерфейса, документации и коммитов — русский.
- Task 1–6 завершаются checkpoint без коммита; весь UX-пакет фиксируется одним итоговым коммитом после обновления `docs/system.md`, PDF и DOCX, как требует репозиторий.

---

### Task 0: Отделить уже проверенное исправление OSM

**Files:**
- Modify: `apps/editor/src/modern/kshvi/preparation/EnvironmentSelectionEditor.tsx`
- Modify: `apps/editor/src/modern/kshvi/preparation/InitialMapCanvas.tsx`
- Test: `apps/editor/tests/kshvi-environment-selection.test.tsx`
- Test: `apps/editor/tests/kshvi-initial-map-canvas.test.ts`
- Modify: `docs/img/modern-kshvi-preparation.jpg`
- Modify: `docs/superpowers/specs/2026-11-26-kshvi-environment-shared-workspace-design.md`
- Modify: `docs/system.md`, `docs/system.pdf`, `docs/system.docx`

**Interfaces:** текущие незакоммиченные исправления выбора OSM и минимального масштаба, уже проверенные на реальном каталоге. Новые задачи сил и МТО их не меняют.

- [x] **Step 1: Повторить только проверки OSM**

```bash
npx vitest run apps/editor/tests/kshvi-environment-selection.test.tsx apps/editor/tests/kshvi-initial-map-canvas.test.ts apps/editor/tests/kshvi-map-resource-urls.test.ts apps/editor/tests/kshvi-preparation-environment.test.tsx 2>&1 | grep -E "Test Files|Tests |FAIL"
npm run typecheck 2>&1 | tail -3
```

Expected: 4 файла, 9 тестов passed, `tsc` без ошибок.

- [x] **Step 2: Зафиксировать OSM отдельным коммитом**

```bash
git add apps/editor/src/modern/kshvi/preparation/EnvironmentSelectionEditor.tsx apps/editor/src/modern/kshvi/preparation/InitialMapCanvas.tsx apps/editor/tests/kshvi-environment-selection.test.tsx apps/editor/tests/kshvi-initial-map-canvas.test.ts docs/img/modern-kshvi-preparation.jpg docs/superpowers/specs/2026-11-26-kshvi-environment-shared-workspace-design.md docs/system.md docs/system.pdf docs/system.docx
git commit -m "КШВИ: восстановить слой OSM в среде"
```

После этого `docs/system.*` больше не содержит незакоммиченных изменений OSM. `recovery-drill.json` не добавлять.

---

### Task 1: Шесть этапов в одной строке

**Files:**
- Modify: `apps/editor/src/modern/kshvi/preparation/preparation.css:38-43`
- Test: `apps/editor/tests/kshvi-preparation-layout.test.ts`

**Interfaces:**
- Consumes: существующие шесть `preparationSteps` и четыре `.force-step-tabs`.
- Produces: одна строка этапов при 1440 × 900; мобильная прокрутка сохраняется.

- [x] **Step 1: Добавить failing-тест компоновки**

```ts
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('размещает шесть этапов и четыре вкладки в одной строке', () => {
  const css = readFileSync('apps/editor/src/modern/kshvi/preparation/preparation.css', 'utf8');
  expect(css).toContain('.preparation-steps {\n  display: grid;\n  grid-template-columns: repeat(6, minmax(0, 1fr));');
  expect(css).toContain('.force-step-tabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));');
  expect(css).toContain('.preparation-steps { display: flex; overflow-x: auto; }');
});
```

- [x] **Step 2: Проверить FAIL**

Run: `npx vitest run apps/editor/tests/kshvi-preparation-layout.test.ts`
Expected: FAIL — CSS содержит `repeat(5, minmax(0, 1fr))` и отсутствует `repeat(6, minmax(0, 1fr))`.

- [x] **Step 3: Исправить только число колонок**

```css
.preparation-steps {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  border-bottom: 1px solid var(--prep-border);
  background: #102324;
}
```

Существующее правило `@media (max-width: 720px) { .preparation-steps { display: flex; overflow-x: auto; } }` не изменять.

- [x] **Step 4: Проверить PASS**

Run: `npx vitest run apps/editor/tests/kshvi-preparation-layout.test.ts`
Expected: 1 test passed.

- [x] **Checkpoint:** сохранить изменения в рабочем дереве без коммита; `docs/system.*` обновляется в итоговом коммите.

---

### Task 2: Преднастройки МПС

**Files:**
- Create: `apps/editor/src/modern/kshvi/preparation/morale-presets.ts`
- Modify: `apps/editor/src/modern/kshvi/preparation/MoralePsychEditor.tsx`
- Test: `apps/editor/tests/kshvi-morale-presets.test.ts`

**Interfaces:**
- `MoralePresetId = 'HIGH' | 'STABLE' | 'FATIGUED' | 'CRISIS'`.
- `applyMoralePreset(value: MoralePsychState, id: MoralePresetId | 'REPORT' | 'CUSTOM'): MoralePsychState`.
- `MORALE_PRESETS[id].values` содержит все `MORALE_COMPONENT_NAMES`.

- [x] **Step 1: Добавить failing-тесты**

```ts
import { expect, it } from 'vitest';
import { MORALE_COMPONENT_NAMES } from '../../../packages/kshvi/src/forces/morale-model';
import { initialMoralePsych } from '../src/modern/kshvi/preparation/force-operations';
import { applyMoralePreset, MORALE_PRESETS } from '../src/modern/kshvi/preparation/morale-presets';

const at = '2030-01-01T00:00:00Z';
const initial = () => initialMoralePsych('force-1', at);

it('применяет стабильную преднастройку с явным учебным источником', () => {
  const next = applyMoralePreset(initial(), 'STABLE');
  for (const name of MORALE_COMPONENT_NAMES) {
    expect(next.components[name]).toMatchObject({
      status: 'KNOWN', value: MORALE_PRESETS.STABLE.values[name], uncertainty: 'ESTIMATED', observedAt: at,
      source: { kind: 'EDUCATIONAL_ASSUMPTION', approvedBy: 'Автор сценария' },
    });
  }
});

it('сохраняет отсутствие доклада и ручные значения', () => {
  expect(applyMoralePreset(initial(), 'REPORT').components.morale).toMatchObject({ status: 'UNKNOWN' });
  expect(applyMoralePreset(initial(), 'CUSTOM')).toBe(initial());
});
```

- [x] **Step 2: Проверить FAIL**

Run: `npx vitest run apps/editor/tests/kshvi-morale-presets.test.ts`
Expected: FAIL — `morale-presets.ts` отсутствует.

- [x] **Step 3: Реализовать преднастройки**

```ts
import { MORALE_COMPONENT_NAMES, type MoraleComponentName, type MoraleComponents, type MoralePsychState } from '../../../../../../packages/kshvi/src/forces/morale-model';

export type MoralePresetId = 'HIGH' | 'STABLE' | 'FATIGUED' | 'CRISIS';
export const MORALE_PRESETS = {
  HIGH: { label: 'Высокое', values: { morale: .85, cohesion: .85, stress: .15, fatigue: .15, commandTrust: .85, recoveryCapacity: .80 } },
  STABLE: { label: 'Стабильное', values: { morale: .65, cohesion: .70, stress: .35, fatigue: .30, commandTrust: .70, recoveryCapacity: .65 } },
  FATIGUED: { label: 'Утомлённое', values: { morale: .45, cohesion: .55, stress: .65, fatigue: .75, commandTrust: .50, recoveryCapacity: .40 } },
  CRISIS: { label: 'Кризисное', values: { morale: .20, cohesion: .25, stress: .85, fatigue: .85, commandTrust: .25, recoveryCapacity: .20 } },
} as const satisfies Readonly<Record<MoralePresetId, Readonly<{ label: string; values: Readonly<Record<MoraleComponentName, number>>>>>;

export function applyMoralePreset(value: MoralePsychState, id: MoralePresetId | 'REPORT' | 'CUSTOM'): MoralePsychState {
  if (id === 'CUSTOM') return value;
  const components = Object.fromEntries(MORALE_COMPONENT_NAMES.map(name => [name, id === 'REPORT'
    ? { status: 'UNKNOWN', reason: 'Фактический доклад о состоянии ещё не внесён', observedAt: value.at }
    : {
      status: 'KNOWN', value: MORALE_PRESETS[id].values[name], uncertainty: 'ESTIMATED', observedAt: value.at,
      source: {
        kind: 'EDUCATIONAL_ASSUMPTION', reference: `Преднастройка «${MORALE_PRESETS[id].label}»`,
        assumptionId: `mps-preset-${id.toLowerCase()}-${value.subject.forceId}`, approvedBy: 'Автор сценария',
        applicability: 'Только исходное состояние моделируемой силы данного сценария',
      },
    },
  ])) as unknown as MoraleComponents;
  return { ...value, components };
}
```

- [x] **Step 4: Добавить выбор в `MoralePsychEditor`**

В начало fieldset после пояснения добавить:

```tsx
const [preset, setPreset] = useState<MoralePresetId | 'REPORT' | 'CUSTOM'>('CUSTOM');
// useState импортировать из 'react'.
<label>Преднастройка состояния
  <select aria-label="Преднастройка состояния" value={preset} onChange={event => {
    const id = event.target.value as MoralePresetId | 'REPORT' | 'CUSTOM';
    setPreset(id);
    if (id !== 'CUSTOM') onChange(applyMoralePreset(value, id));
  }}>
    <option value="CUSTOM">Пользовательское</option>
    <option value="REPORT">Нет доклада</option>
    {Object.entries(MORALE_PRESETS).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
  </select>
</label>
```

После ручного изменения любого ползунка вызывать `setPreset('CUSTOM')` вместе с `onChange`.

- [x] **Step 5: Проверить PASS**

Run: `npx vitest run apps/editor/tests/kshvi-morale-presets.test.ts`
Expected: 2 tests passed.

- [x] **Checkpoint:** сохранить изменения в рабочем дереве без коммита; `docs/system.*` обновляется в итоговом коммите.

---

### Task 3: Мастер силы и предметные dropdown

**Files:**
- Create: `apps/editor/src/modern/kshvi/preparation/force-presets.ts`
- Create: `apps/editor/src/modern/kshvi/preparation/ForceCreateDialog.tsx`
- Modify: `apps/editor/src/modern/kshvi/preparation/ForcesStep.tsx`
- Modify: `apps/editor/src/modern/kshvi/preparation/ForceEditor.tsx`
- Test: `apps/editor/tests/kshvi-force-presets.test.ts`
- Test: `apps/editor/tests/kshvi-force-editor.test.tsx`

**Interfaces:**
- `ForceLevel = 'DIVISION' | 'BRIGADE' | 'REGIMENT' | 'BATTALION' | 'COMPANY' | 'PLATOON' | 'SQUAD'`.
- `nextForceTitle(forces, level): string`.
- `createForceFromPreset({ at, forces, sideId, level, service, title?, moralePreset }): ScenarioForce`.
- `assertForceHierarchy(forces, candidate): void`.

- [x] **Step 1: Добавить failing-тесты помощников**

```ts
import { expect, it } from 'vitest';
import { createScenarioForce } from '../src/modern/kshvi/preparation/force-operations';
import { assertForceHierarchy, createForceFromPreset, nextForceTitle } from '../src/modern/kshvi/preparation/force-presets';

const at = '2030-01-01T00:00:00Z';

it('создаёт названную силу с системной инстанцией и МПС', () => {
  const force = createForceFromPreset({ at, forces: [], sideId: 'red', level: 'BRIGADE', service: 'COMBINED_ARMS', moralePreset: 'STABLE' });
  expect(force.identity).toMatchObject({ type: '1-я бригада', sideId: 'red', organizationalLevel: 'BRIGADE', service: 'COMBINED_ARMS' });
  expect(force.identity.nodeId).toBe(`node-${force.id}`);
  expect(force.state.moralePsych).toMatchObject({ components: { morale: { status: 'KNOWN', value: .65 } } });
});

it('формирует порядковый номер и запрещает цикл', () => {
  const base = createScenarioForce(at, 'first');
  const first = { ...base, identity: { ...base.identity, organizationalLevel: 'BRIGADE' as const } };
  expect(nextForceTitle([first], 'BRIGADE')).toBe('2-я бригада');
  const second = { ...first, id: 'second', identity: { ...first.identity, parentId: 'first' } };
  const cyclic = { ...first, identity: { ...first.identity, parentId: 'second' } };
  expect(() => assertForceHierarchy([second], cyclic)).toThrow(/цикл/i);
});
```

Дополнить `force-presets.ts` типом `ForceCreateInput = { at: string; forces: readonly ScenarioForce[]; sideId: string; level: ForceLevel; service: string; title?: string; moralePreset: MoralePresetId | 'REPORT' }`.

- [x] **Step 2: Проверить FAIL**

Run: `npx vitest run apps/editor/tests/kshvi-force-presets.test.ts`
Expected: FAIL — `force-presets.ts` отсутствует.

- [x] **Step 3: Реализовать `force-presets.ts`**

```ts
import type { JsonValue } from '../../../../../../packages/kshvi/src/model/types';
import type { ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import { createScenarioForce, initialMoralePsych } from './force-operations';
import { applyMoralePreset, type MoralePresetId } from './morale-presets';

export type ForceLevel = 'DIVISION' | 'BRIGADE' | 'REGIMENT' | 'BATTALION' | 'COMPANY' | 'PLATOON' | 'SQUAD';
export const FORCE_LEVEL_LABELS: Readonly<Record<ForceLevel, string>> = {
  DIVISION: 'Дивизия', BRIGADE: 'Бригада', REGIMENT: 'Полк', BATTALION: 'Батальон', COMPANY: 'Рота', PLATOON: 'Взвод', SQUAD: 'Отделение',
};
export const FORCE_SERVICE_LABELS: Readonly<Record<string, string>> = {
  COMBINED_ARMS: 'Общевойсковые', ARMOR: 'Танковые', ARTILLERY: 'Артиллерия', AIR_DEFENSE: 'ПВО',
  ENGINEERS: 'Инженерные войска', SIGNAL: 'Связь', LOGISTICS: 'МТО', RECONNAISSANCE: 'Разведка', MEDICAL: 'Медицина',
};
const names: Readonly<Record<ForceLevel, readonly [string, string]>> = {
  DIVISION: ['дивизия', '-я'], BRIGADE: ['бригада', '-я'], REGIMENT: ['полк', '-й'], BATTALION: ['батальон', '-й'],
  COMPANY: ['рота', '-я'], PLATOON: ['взвод', '-й'], SQUAD: ['отделение', '-е'],
};
export function nextForceTitle(forces: readonly ScenarioForce[], level: ForceLevel): string {
  const [title, suffix] = names[level];
  const ordinal = forces.filter(force => force.identity.organizationalLevel === level).length + 1;
  return `${ordinal}${suffix} ${title}`;
}
export function createForceFromPreset(input: {
  at: string; forces: readonly ScenarioForce[]; sideId: string; level: ForceLevel; service: string; title?: string;
  moralePreset: MoralePresetId | 'REPORT';
}): ScenarioForce {
  const force = createScenarioForce(input.at);
  const morale = applyMoralePreset(initialMoralePsych(force.id, input.at), input.moralePreset);
  return { ...force,
    identity: { ...force.identity, sideId: input.sideId, nodeId: `node-${force.id}`,
      type: input.title?.trim() || nextForceTitle(input.forces, input.level), organizationalLevel: input.level, service: input.service },
    state: { ...force.state, moralePsych: morale as unknown as JsonValue },
  };
}
export function assertForceHierarchy(forces: readonly ScenarioForce[], candidate: ScenarioForce): void {
  if (candidate.composition.units.includes(candidate.id)) throw new Error('Сила не может быть подчинённой самой себе');
  const visited = new Set<string>([candidate.id]);
  let parentId = candidate.identity.parentId;
  while (parentId) {
    if (visited.has(parentId)) throw new Error('Обнаружен цикл подчинённости сил');
    visited.add(parentId);
    parentId = forces.find(force => force.id === parentId)?.identity.parentId ?? null;
  }
}
```

- [x] **Step 4: Добавить `ForceCreateDialog`**

Компонент принимает `{ draft, onCreate(force), onClose }`, содержит `sideId`, `level`, `service`, `title`, `moralePreset` и создаёт силу только по кнопке **«Создать силу»**:

```tsx
import { useState } from 'react';
import type { PreparationDraft, ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import { createForceFromPreset, FORCE_LEVEL_LABELS, FORCE_SERVICE_LABELS, nextForceTitle, type ForceLevel } from './force-presets';
import { MORALE_PRESETS, type MoralePresetId } from './morale-presets';

export function ForceCreateDialog({ draft, onCreate, onClose }: {
  draft: PreparationDraft;
  onCreate(force: ScenarioForce): void;
  onClose(): void;
}) {
  const [sideId, setSideId] = useState(draft.sides?.[0]?.id ?? '');
  const [level, setLevel] = useState<ForceLevel>('BRIGADE');
  const [service, setService] = useState('COMBINED_ARMS');
  const [title, setTitle] = useState(nextForceTitle(draft.forces, 'BRIGADE'));
  const [moralePreset, setMoralePreset] = useState<MoralePresetId | 'REPORT'>('STABLE');
  return <fieldset aria-label="Новая сила"><legend>Новая сила</legend>
    <label>Сторона<select value={sideId} onChange={event => setSideId(event.target.value)}>
      {draft.sides?.map(side => <option key={side.id} value={side.id}>{side.name}</option>)}
    </select></label>
    <label>Организационный уровень<select value={level} onChange={event => {
      const next = event.target.value as ForceLevel;
      setLevel(next); setTitle(nextForceTitle(draft.forces, next));
    }}>{Object.entries(FORCE_LEVEL_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label>Род войск<select value={service} onChange={event => setService(event.target.value)}>
      {Object.entries(FORCE_SERVICE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>
    <label>Название подразделения<input value={title} onChange={event => setTitle(event.target.value)} /></label>
    <label>Исходное МПС<select value={moralePreset} onChange={event => setMoralePreset(event.target.value as MoralePresetId | 'REPORT')}>
      <option value="REPORT">Нет доклада</option>
      {Object.entries(MORALE_PRESETS).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
    </select></label>
    <button type="button" disabled={!title.trim()} onClick={() => onCreate(createForceFromPreset({
      at: draft.updatedAt, forces: draft.forces, sideId, level, service, title, moralePreset,
    }))}>Создать силу</button>
    <button type="button" onClick={onClose}>Отмена</button>
  </fieldset>;
}
```

`ForcesStep.add()` открывает диалог. `onCreate` вызывает `setCreated(force)`, `setSelectedId(force.id)` и закрывает диалог. Сохранение в общий draft остаётся только в `apply`.

- [x] **Step 5: Заменить технические поля редактора**

В `ForceEditor`:

- уровень и род — dropdown из `FORCE_LEVEL_LABELS` и `FORCE_SERVICE_LABELS`; для значения старой силы вне списка добавляется отдельный текущий `option`, чтобы оно не потерялось;
- `nodeId` — `<details><summary>Дополнительные параметры</summary><label>Инстанция силы<input value={form.identity.nodeId} onChange={event => patchIdentity('nodeId', event.target.value)} /></label></details>`;
- `parentId` — dropdown из `draft.forces.filter(force => force.id !== form.id)` с вариантом «Нет»;
- подчинённые — `<select multiple>` из этих же сил, значения `form.composition.units`;
- `apply` в `ForcesStep` сначала вызывает `assertForceHierarchy(draft.forces, force)`, затем существующий `upsertForce`/`bindForceToMapMarker`.

Для многоselect использовать:

```tsx
<select multiple value={form.composition.units} onChange={event => {
  const units = [...event.target.selectedOptions].map(option => option.value);
  setForm(previous => ({ ...previous, composition: { ...previous.composition, units } }));
}}>
  {draft.forces.filter(force => force.id !== form.id).map(force => <option key={force.id} value={force.id}>{force.identity.type}</option>)}
</select>
```

- [x] **Step 6: Обновить интеграционный тест создания**

В `kshvi-force-editor.test.tsx` после «Добавить силу» выбрать сторону `blue` в диалоге и нажать «Создать силу». Поле `Инстанция силы` находится в дополнительных параметрах; проверить системное значение `node-${force.id}` вместо удалённого обязательного ввода. Добавить ожидание, что `applyMoralePreset(initialMoralePsych(force.id, at), 'STABLE')` дало известную компоненту МПС.

- [x] **Step 7: Проверить PASS**

Run: `npx vitest run apps/editor/tests/kshvi-force-presets.test.ts apps/editor/tests/kshvi-force-editor.test.tsx apps/editor/tests/kshvi-morale-presets.test.ts`
Expected: все перечисленные тесты passed; старая связь позиции `marker.links.forceId` сохранена.

- [x] **Checkpoint:** сохранить изменения в рабочем дереве без коммита; `docs/system.*` обновляется в итоговом коммите.

---

### Task 4: Добавление техники и понятное групповое изменение

**Files:**
- Create: `apps/editor/src/modern/kshvi/preparation/equipment-type-options.ts`
- Create: `apps/editor/src/modern/kshvi/preparation/EquipmentCreateDialog.tsx`
- Modify: `apps/editor/src/modern/kshvi/preparation/EquipmentStep.tsx`
- Modify: `apps/editor/src/modern/kshvi/preparation/ForcesStep.tsx`
- Test: `apps/editor/tests/kshvi-equipment-type-options.test.ts`
- Test: `apps/editor/tests/kshvi-equipment.test.tsx`

**Interfaces:**
- `equipmentTypeOptions(rows): readonly { typeId: string; title: string }[]`.
- `newEquipmentRow({ rows, forceId, typeId?, typeTitle, accounting, authorized, actual, stateCounts }): EquipmentEditorRow`.
- `EquipmentStep` дополнительно принимает `forces: readonly ScenarioForce[]`.

- [x] **Step 1: Добавить failing-тесты**

```ts
import { expect, it } from 'vitest';
import { newEquipmentRow } from '../src/modern/kshvi/preparation/equipment-type-options';
import type { EquipmentEditorRow } from '../../../packages/kshvi/src/forces/equipment-editor';

const base: EquipmentEditorRow = {
  id: 'old', forceId: 'force-1', accounting: 'AGGREGATE', typeId: 'truck', typeRevision: 1, typeSha256: 'a'.repeat(64),
  typeTitle: 'Автомобиль', movementClass: 'WHEELED', authorized: 4, actual: 4,
  stateCounts: { SERVICEABLE: 4, DEGRADED: 0, UNDER_REPAIR: 0, DAMAGED: 0, DESTROYED: 0, UNKNOWN: 0 },
  crewRequiredPerUnit: 2, crewAssigned: 2, massTonnes: 5, lengthM: null, widthM: null, heightM: null,
  payloadTonnes: 2, personnelCapacity: 4, operatingResources: [], allowedTasks: [], environmentLimits: [], distribution: [],
  sourceId: 'manual-equipment-entry', sourceRevision: 1, sourceSha256: 'b'.repeat(64),
};

it('повторно использует тип, но создаёт новую запись силы', () => {
  const row = newEquipmentRow({ rows: [base], forceId: 'force-2', typeId: 'truck', typeTitle: '', accounting: 'AGGREGATE',
    authorized: 2, actual: 2, stateCounts: base.stateCounts });
  expect(row).toMatchObject({ forceId: 'force-2', typeId: 'truck', typeTitle: 'Автомобиль', massTonnes: 5, authorized: 2 });
  expect(row.id).not.toBe(base.id);
  expect(row.distribution).toEqual([]);
});
```

- [x] **Step 2: Проверить FAIL**

Run: `npx vitest run apps/editor/tests/kshvi-equipment-type-options.test.ts`
Expected: FAIL — помощник отсутствует.

- [x] **Step 3: Реализовать варианты и создание строки**

```ts
import { createEquipmentRowsFromTemplate, type EquipmentEditorRow } from '../../../../../../packages/kshvi/src/forces/equipment-editor';
import { hashCanonical } from '../../../../../../packages/kshvi/src/scenario/initial-map-hash';

export function equipmentTypeOptions(rows: readonly EquipmentEditorRow[]): readonly { typeId: string; title: string }[] {
  const types = new Map<string, string>();
  for (const row of rows) if (!types.has(row.typeId)) types.set(row.typeId, row.typeTitle);
  return [...types].map(([typeId, title]) => ({ typeId, title })).sort((a, b) => a.title.localeCompare(b.title, 'ru'));
}

export function newEquipmentRow(input: {
  rows: readonly EquipmentEditorRow[]; forceId: string; typeId?: string; typeTitle: string;
  accounting: 'AGGREGATE' | 'INDIVIDUAL'; authorized: number | null; actual: number | null;
  stateCounts: EquipmentEditorRow['stateCounts'];
}): EquipmentEditorRow {
  const existing = input.rows.find(row => row.typeId === input.typeId);
  if (existing) {
    return { ...existing, id: crypto.randomUUID(), forceId: input.forceId, accounting: input.accounting,
      authorized: input.authorized, actual: input.actual, stateCounts: { ...input.stateCounts }, distribution: [], items: undefined };
  }
  const typeId = crypto.randomUUID(), typeTitle = input.typeTitle.trim();
  if (!typeTitle) throw new Error('Укажите название типа техники');
  const typeSha256 = hashCanonical({ typeId, typeRevision: 1, typeTitle, movementClass: 'UNKNOWN' });
  const sourceSha256 = hashCanonical({ sourceId: 'manual-equipment-entry', typeId, typeRevision: 1, typeSha256 });
  const [row] = createEquipmentRowsFromTemplate([{ id: crypto.randomUUID(), forceId: input.forceId, typeId, typeRevision: 1,
    typeSha256, typeTitle, movementClass: 'UNKNOWN', accounting: input.accounting, authorized: input.authorized,
    sourceId: 'manual-equipment-entry', sourceRevision: 1, sourceSha256 }]);
  return { ...row, actual: input.actual, stateCounts: { ...input.stateCounts } };
}
```

- [x] **Step 4: Добавить мастер техники**

`EquipmentCreateDialog` получает `{ rows, forces, onCreate(row), onClose }`. Создать поля силы, существующего типа, нового названия, учёта, штата, факта и шести состояний. По кнопке **«Добавить технику»** вызывается `newEquipmentRow`. Названия состояний:

```ts
const stateLabels = {
  SERVICEABLE: 'Исправно', DEGRADED: 'Ограниченно годна', UNDER_REPAIR: 'В ремонте',
  DAMAGED: 'Повреждено', DESTROYED: 'Утрачено', UNKNOWN: 'Неизвестно',
} as const;
```

`EquipmentStep` добавляет строку через `updateRows([...rows, row])`, принимает `forces: readonly ScenarioForce[] = []` и передаёт их диалогу. Значение по умолчанию сохраняет совместимость существующих тестов и вызовов. `ForcesStep` передаёт `forces={draft.forces}`. Если сил нет, вместо диалога показывается «Сначала добавьте силу».

- [x] **Step 5: Переделать групповое изменение**

Добавить состояния `selectedIds`, `groupField: EquipmentNullableField`, `groupValue`. В каждой строке показать checkbox с `aria-label={`Выбрать ${row.id}`}`. Блок озаглавить **«Групповое изменение выбранных записей»**. Поля:

```tsx
<label>Параметр<select value={groupField} onChange={event => setGroupField(event.target.value as EquipmentNullableField)}>
  <option value="authorized">Штат</option><option value="actual">Факт</option>
  <option value="crewAssigned">Экипаж</option><option value="massTonnes">Масса, т</option>
  <option value="payloadTonnes">Грузоподъёмность, т</option>
</select></label>
<label>Значение; пусто — неизвестно<input value={groupValue} onChange={event => setGroupValue(event.target.value)} /></label>
```

`buildPreview` использует `rows.filter(row => selectedIds.includes(row.id)).map(row => row.id)` и один выбранный параметр `{ [groupField]: groupNumber(groupValue, groupField) }`. При нуле выбранных строк показать «Выберите хотя бы одну запись». Предпросмотр и применение остаются доменными функциями.

CSV и групповой блок поместить в отдельные `<details>`; таблица и «Добавить технику» остаются основным содержимым.

- [x] **Step 6: Добавить UI-проверки**

В `kshvi-equipment.test.tsx` проверить:

- «Добавить технику» создаёт строку без CSV;
- групповое изменение выбранных строк меняет только отмеченные;
- расхождение суммы состояний остаётся видимым;
- прежние импорт, экспорт и UNKNOWN проходят.

Существующий тест группового UNKNOWN заменить последовательностью: выбрать обе строки, параметр `massTonnes`, пустое значение, предпросмотр, применение. Ожидания `row-1.massTonnes: 8 → UNKNOWN` сохранить.

- [x] **Step 7: Проверить PASS**

Run: `npx vitest run apps/editor/tests/kshvi-equipment-type-options.test.ts apps/editor/tests/kshvi-equipment.test.tsx apps/editor/tests/kshvi-equipment-formation-logistics.test.tsx`
Expected: все перечисленные тесты passed.

- [x] **Checkpoint:** сохранить изменения в рабочем дереве без коммита; `docs/system.*` обновляется в итоговом коммите.

---

### Task 5: Районы эшелона из исходной карты

**Files:**
- Modify: `apps/editor/src/modern/kshvi/preparation/FormationEditor.tsx`
- Modify: `apps/editor/src/modern/kshvi/preparation/FormationStep.tsx`
- Modify: `apps/editor/src/modern/kshvi/preparation/ForcesStep.tsx`
- Test: `apps/editor/tests/kshvi-equipment-formation-logistics.test.tsx`

**Interfaces:**
- `FormationStep` и `FormationEditor` принимают `onOpenMap?(): void`.
- Район — `select` по `draft.initialMap.markers` с `kind` `AREA|BOUNDARY` и геометрией.

- [x] **Step 1: Изменить тест на dropdown**

В `baseDraft()` добавить `initialMap` с объектом:

```ts
const area = {
  id: 'area-1', revision: 1, kind: 'AREA', layerId: 'REFERENCE', truth: 'PRIVATE',
  geometry: { type: 'Polygon', coordinates: [[[35, 50], [35.1, 50], [35.1, 50.1], [35, 50]] },
  name: 'Район сосредоточения', sourceId: 'manual', authorId: 'author', eventId: 'manual',
  validFrom: at, validUntil: '', state: 'PLANNED', confidence: null,
  uncertainty: { radiusM: null, note: '' }, visibility: {}, links: {}, sideId: 'blue',
  symbol: { id: 'area', version: '1', sideId: 'blue', status: 'APPROVED', sourceDocument: 'manual', sourcePage: 1 },
};
```

В тесте эшелона проверить, что `Район эшелона` является `HTMLSelectElement`, выбрать `area-1`, не менять срок готовности и ожидать `readyAt = new Date(Date.parse(at) + 3600000).toISOString()`. Добавить отдельное ожидание кнопки **«Создать район на карте»** для `baseDraft()` без `initialMap`.

- [x] **Step 2: Проверить FAIL**

Run: `npx vitest run apps/editor/tests/kshvi-equipment-formation-logistics.test.tsx -t 'эшелон'`
Expected: FAIL — поле района пока `input`, срок совпадает с `draft.updatedAt`.

- [x] **Step 3: Реализовать выбор района и переход**

В `FormationEditor` заменить состояние `readyAt` на `draft.updatedAt + 1 час` и блок района на:

```tsx
const areas = draft.initialMap?.markers.filter(marker => ['AREA', 'BOUNDARY'].includes(marker.kind) && marker.geometry) ?? [];
// Внутри формы:
<label>Район эшелона<select value={areaId} onChange={event => setAreaId(event.target.value)}>
  <option value="">Выберите район</option>
  {areas.map(marker => <option key={marker.id} value={marker.id}>{marker.name ?? marker.id}</option>)}
</select></label>
```

`DateTimeField` получает `label="Готовность эшелона"`, `value={readyAt.slice(0, 16)}` и `onChange={value => setReadyAt(value ? `${value}:00Z` : '')}`. Если `areas.length === 0`, вместо формы показывается:

```tsx
<p>Сначала создайте район на исходной карте.</p>
{onOpenMap && <button type="button" onClick={onOpenMap}>Создать район на карте</button>}
```

`FormationStep` пробрасывает `onOpenMap`; `ForcesStep` передаёт существующий callback в оба места. `addEchelon` не менять.

- [x] **Step 4: Проверить PASS**

Run: `npx vitest run apps/editor/tests/kshvi-equipment-formation-logistics.test.tsx -t 'эшелон'`
Expected: тесты эшелона passed, произвольный идентификатор не требуется.

- [x] **Checkpoint:** сохранить изменения в рабочем дереве без коммита; `docs/system.*` обновляется в итоговом коммите.

---

### Task 6: Мастер заявки на доставку и явный транспорт

**Files:**
- Create: `apps/editor/src/modern/kshvi/preparation/supply-resources.ts`
- Modify: `apps/editor/src/modern/kshvi/preparation/logistics-operations.ts`
- Modify: `apps/editor/src/modern/kshvi/preparation/SupplyRequestEditor.tsx`
- Modify: `apps/editor/src/modern/kshvi/preparation/LogisticsEditor.tsx`
- Modify: `apps/editor/src/modern/kshvi/preparation/LogisticsStep.tsx`
- Modify: `apps/editor/src/modern/kshvi/preparation/ForcesStep.tsx`
- Test: `apps/editor/tests/kshvi-supply-resources.test.ts`
- Test: `apps/editor/tests/kshvi-equipment-formation-logistics.test.tsx`

**Interfaces:**
- `SUPPLY_RESOURCES` — преднастройки из спецификации.
- `SupplyRequestEditor` принимает `onOpenMap?(): void`.
- `emptySupplyPlan().transports` — `[]`.
- Локальный список транспорта передаётся в `planSupplyDelivery({ transports })`.

- [x] **Step 1: Добавить failing-тесты ресурсов и пустого транспорта**

```ts
import { expect, it } from 'vitest';
import { emptySupplyPlan } from '../src/modern/kshvi/preparation/logistics-operations';
import { SUPPLY_RESOURCES } from '../src/modern/kshvi/preparation/supply-resources';

it('не подставляет скрытую транспортную ёмкость', () => {
  expect(emptySupplyPlan().transports).toEqual([]);
});
it('даёт русские номенклатуры и единицы без расходных норм', () => {
  expect(SUPPLY_RESOURCES.fuel).toEqual({ label: 'Топливо', unit: 'L' });
  expect(SUPPLY_RESOURCES.food).toEqual({ label: 'Продовольствие', unit: 'kg' });
});
```

- [x] **Step 2: Проверить FAIL**

Run: `npx vitest run apps/editor/tests/kshvi-supply-resources.test.ts`
Expected: FAIL — `supply-resources.ts` отсутствует, `emptySupplyPlan()` содержит `transport-1`.

- [x] **Step 3: Реализовать ресурсы и удалить скрытую ёмкость**

```ts
export const SUPPLY_RESOURCES = {
  fuel: { label: 'Топливо', unit: 'L' },
  ammunition: { label: 'Боеприпасы', unit: 'шт.' },
  food: { label: 'Продовольствие', unit: 'kg' },
  water: { label: 'Вода', unit: 'L' },
  medical: { label: 'Медицинские средства', unit: 'компл.' },
  spare_parts: { label: 'Запасные части', unit: 'компл.' },
} as const;
export type SupplyResourceId = keyof typeof SUPPLY_RESOURCES;
```

`emptySupplyPlan()` возвращает `transports: []`; остальные поля не менять.

- [x] **Step 4: Реализовать предусловия и предметную форму**

В `SupplyRequestEditor`:

- `quantity` и `availableQuantity` начинаются с `''`;
- `weight` и `volume` начинаются с `''`, в `request()` преобразуются как `value === '' ? null : Number(value)`;
- `requiredBy` использует `DateTimeField` и значение `draft.updatedAt + 1 час`; поле получает `value={requiredBy.slice(0, 16)}` и `onChange={value => setRequiredBy(value ? `${value}:00Z` : '')}`;
- приоритет — select `1|3|5|9`, по умолчанию `3`;
- номенклатура — select `SUPPLY_RESOURCES` + `CUSTOM`; при смене ресурса подставляется `unit`;
- маршрут — select из `draft.initialMap.markers` типа `ROUTE`, отображается `marker.name`;
- пункты — select из `edge.from`/`edge.to` выбранного маршрута, подписи `Начало маршрута «${marker.name ?? marker.id}»` и `Конец маршрута «${marker.name ?? marker.id}»`.

Если `!terrain?.graph.edges.length`, форма не открывается; в `LogisticsEditor` показывается:

```tsx
<p>Для расчёта доставки сначала создайте маршрут на исходной карте.</p>
{onOpenMap && <button type="button" onClick={onOpenMap}>Создать маршрут на карте</button>}
```

Основная кнопка в `LogisticsEditor` — **«Создать заявку на доставку»**, расчёт — **«Проверить возможность доставки»**. `LogisticsStep` и `ForcesStep` пробрасывают `onOpenMap`.

- [x] **Step 5: Добавить явный транспорт**

Добавить в `SupplyRequestEditor` состояние и импорт `type SupplyTransport` из `packages/kshvi/src/logistics/supply-request`:

```ts
const [transports, setTransports] = useState<readonly SupplyTransport[]>(draft.logistics?.transports ?? []);
```

Новая запись создаётся формой **«Добавить транспорт»** с полями названия, количества, массы и объёма:

```ts
const transport: SupplyTransport = {
  id: transportTitle.trim(), status: 'SERVICEABLE',
  remainingCapacityQuantity: Number(transportQuantity), remainingWeightTonnes: Number(transportWeight), remainingVolumeM3: Number(transportVolume),
};
if (!transport.id || [transport.remainingCapacityQuantity, transport.remainingWeightTonnes, transport.remainingVolumeM3]
  .some(value => !Number.isFinite(value) || value < 0)) throw new Error('Укажите название и неотрицательные ёмкости транспорта');
setTransports(current => [...current.filter(item => item.id !== transport.id), transport]);
```

При расчёте передавать `planSupplyDelivery({ plan, request: request(), routeId, terrain, transports, availableQuantity: Number(availableQuantity) })`. `applySupplyPreview` сохраняет `preview.transports` без изменения интерфейса. Для предпросмотра использовать:

```ts
const deliveryStatusLabels: Readonly<Record<SupplyDeliveryPreview['status'], string>> = {
  OPEN: 'Доставка возможна', CLOSED: 'Маршрут закрыт', REQUIRES_REVIEW: 'Требуется уточнение', LATE: 'Прибытие позже требуемого срока',
};
// В JSX: <p role="status">Расчёт: {deliveryStatusLabels[preview.status]}; прибытие: {preview.arrivalAt ?? 'неизвестно'}; дефицит: {preview.request.deficit} {unit}; выделено: {preview.request.allocatedQuantity} {unit}</p>
```

- [x] **Step 6: Обновить тесты доставки**

В обоих существующих тестах расчёта явно добавить транспорт `transport-1` с ёмкостями `1000 / 100 / 100` через UI, затем выполнить прежние количество, остаток, массу, объём и маршрут. Проверить:

- `current.logistics.requests[0].allocatedQuantity === 400`;
- `deliveredQuantity` отсутствует;
- `current.logistics.transports[0].id === 'transport-1'`;
- русские статусы видны вместо `OPEN`;
- при `draft.initialMap = null` видна кнопка «Создать маршрут на карте», а расчёт не вызывается.

- [x] **Step 7: Проверить PASS**

Run: `npx vitest run apps/editor/tests/kshvi-supply-resources.test.ts apps/editor/tests/kshvi-equipment-formation-logistics.test.tsx`
Expected: все перечисленные тесты passed; скрытая ёмкость не используется.

- [x] **Checkpoint:** сохранить изменения в рабочем дереве без коммита; `docs/system.*` обновляется в итоговом коммите.

---

### Task 7: Совместная проверка и документация

**Files:**
- Create: `scripts/.tmp-kshvi-forces-ux-acceptance.mjs`
- Modify: `docs/system.md`
- Modify: `docs/img/modern-kshvi-forces.jpg`
- Create: `docs/img/kshvi-equipment-editor.jpg`
- Create: `docs/img/kshvi-supply-editor.jpg`
- Generate: `docs/system.pdf`, `docs/system.docx`
- Modify: `docs/superpowers/plans/2026-11-26-kshvi-forces-logistics-ux.md`

**Interfaces:**
- Четыре вкладки работают на одном `PreparationDraft`.
- Все шесть этапов видны в одной строке при 1440 × 900.

- [x] **Step 1: Запустить затронутые тесты и типизацию**

```bash
npx vitest run apps/editor/tests/kshvi-preparation-layout.test.ts apps/editor/tests/kshvi-morale-presets.test.ts apps/editor/tests/kshvi-force-presets.test.ts apps/editor/tests/kshvi-force-editor.test.tsx apps/editor/tests/kshvi-forces.test.tsx apps/editor/tests/kshvi-equipment-type-options.test.ts apps/editor/tests/kshvi-equipment.test.tsx apps/editor/tests/kshvi-equipment-formation-logistics.test.tsx apps/editor/tests/kshvi-supply-resources.test.ts 2>&1 | grep -E "Test Files|Tests |FAIL"
npm run typecheck 2>&1 | tail -3
```

Expected: все файлы и тесты passed, `tsc` без ошибок.

- [x] **Step 2: Выполнить визуальную приёмку**

Playwright при 1440 × 900 на реальном локальном сервере:

1. Проверить, что все шесть этапов находятся в одной строке (`getBoundingClientRect().y` одинаков).
2. Создать силу стабильной преднастройкой, проверить системный `nodeId` и известные компоненты МПС.
3. Добавить технику без CSV, выбрать строку и применить групповое изменение только к ней.
4. Создать район на исходной карте, выбрать его в эшелоне по названию.
5. Создать маршрут, добавить явный транспорт, рассчитать и сохранить заявку.
6. Сохранить снимки `modern-kshvi-forces.jpg`, `kshvi-equipment-editor.jpg`, `kshvi-supply-editor.jpg` в JPEG.

Expected: сценарий завершается без `pageerror` и HTTP 5xx; снимки имеют 1440 × 900 и проверены визуально.

- [x] **Step 3: Обновить описание**

В `docs/system.md` описать мастер силы, четыре преднастройки МПС как учебные допущения, добавление и повторное использование типов техники, групповое изменение выбранных строк, районы из исходной карты, предусловия доставки и отсутствие скрытой транспортной ёмкости. Отдельно описать шесть этапов в одной строке. Подписи изображений должны соответствовать только видимому содержимому.

```bash
PATH="$PWD/.worktrees/kshvi-full-release/.tmp/tools/pandoc/pandoc-3.14-arm64/bin:$PATH" npm run docs:system
```

Проверить новые фразы в PDF/DOCX через `pypdf` и `python-docx`; проверить размеры трёх JPEG.

- [x] **Step 4: Завершить план и очистить временные файлы**

Отметить все пункты плана `[x]`. Удалить `scripts/.tmp-kshvi-forces-ux-acceptance.mjs`, остановить только запущенные для приёмки процессы. Выполнить `git diff --check` и убедиться, что `recovery-drill.json` не добавлен.

- [x] **Step 5: Единый коммит после обновления описания**

```bash
git add apps/editor/src/modern/kshvi/preparation/preparation.css apps/editor/src/modern/kshvi/preparation/morale-presets.ts apps/editor/src/modern/kshvi/preparation/MoralePsychEditor.tsx apps/editor/src/modern/kshvi/preparation/force-presets.ts apps/editor/src/modern/kshvi/preparation/ForceCreateDialog.tsx apps/editor/src/modern/kshvi/preparation/ForcesStep.tsx apps/editor/src/modern/kshvi/preparation/ForceEditor.tsx apps/editor/src/modern/kshvi/preparation/equipment-type-options.ts apps/editor/src/modern/kshvi/preparation/EquipmentCreateDialog.tsx apps/editor/src/modern/kshvi/preparation/EquipmentStep.tsx apps/editor/src/modern/kshvi/preparation/FormationEditor.tsx apps/editor/src/modern/kshvi/preparation/FormationStep.tsx apps/editor/src/modern/kshvi/preparation/supply-resources.ts apps/editor/src/modern/kshvi/preparation/logistics-operations.ts apps/editor/src/modern/kshvi/preparation/SupplyRequestEditor.tsx apps/editor/src/modern/kshvi/preparation/LogisticsEditor.tsx apps/editor/src/modern/kshvi/preparation/LogisticsStep.tsx apps/editor/tests/kshvi-preparation-layout.test.ts apps/editor/tests/kshvi-morale-presets.test.ts apps/editor/tests/kshvi-force-presets.test.ts apps/editor/tests/kshvi-force-editor.test.tsx apps/editor/tests/kshvi-forces.test.tsx apps/editor/tests/kshvi-equipment-type-options.test.ts apps/editor/tests/kshvi-equipment.test.tsx apps/editor/tests/kshvi-equipment-formation-logistics.test.tsx apps/editor/tests/kshvi-supply-resources.test.ts docs/system.md docs/system.pdf docs/system.docx docs/img/modern-kshvi-forces.jpg docs/img/kshvi-equipment-editor.jpg docs/img/kshvi-supply-editor.jpg docs/superpowers/plans/2026-11-26-kshvi-forces-logistics-ux.md
git commit -m "КШВИ: улучшить редакторы сил и МТО"
```
