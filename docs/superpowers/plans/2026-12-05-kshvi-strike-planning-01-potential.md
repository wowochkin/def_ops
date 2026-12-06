# Часть 01. Боевой потенциал — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** боевой потенциал части, группировки и стороны считается из образцов вооружения в строю × коэффициенты (допущения по открытым источникам) × поправки (МПС, обеспеченность, связь, усталость), раскладывается в развёртку и становится силой части в бою вместо нынешнего `combatPower`; есть показатели потенциала стороны.

**Architecture:** новый модуль `packages/kshvi/src/command/potential/` (классы образцов, коэффициенты, расчёт и развёртка — чистые функции); каталог «образец → класс → коэффициент» строится один раз при создании операции и лежит в `OperationState.weaponCatalog`; `combat.ts` берёт силу из `unitPotential`; показатели — в `base-indicators.ts`.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-kshvi-strike-planning-design.md` (раздел «Боевой потенциал», «Бой в модели — доработка»). **Общий план:** `docs/superpowers/plans/2026-12-05-kshvi-strike-planning-roadmap.md` (раздел «Общие интерфейсы» — имена дословно).

## Global Constraints

- Коэффициент образца — вклад одной единицы относительно танка Т-72Б3 (= 1,0). Все числа — в `COMBAT_POTENTIAL` (`potential/coefficients.ts`) с `assumptionId: 'CP-COMMAND-V1'` и дословно в строках `kshvi-potential-*` блока `modernEnvironment` файла `packages/sim/data/rules/norms.json`; источник — «Открытые публикации о методиках сравнения боевых потенциалов (коэффициенты боевых потенциалов образцов, эталон — танк); учебное допущение CP-COMMAND-V1»; `limitations` содержит «калибровка не выполнена».
- Транспорт, заправщики, командно-штабные машины в потенциал не входят (коэффициент 0), но видны в развёртке строкой с вкладом 0.
- Образец, не попавший ни в один класс, — класс `OTHER`, коэффициент 0, в развёртке с пометкой «не учитывается».
- Ударные средства стороны из пулов `modernWar` (`STRIKE_DRONE`, `LOITERING_MUNITION`) входят только в потенциал стороны (`sidePotential`), не в потенциал части.
- Язык подписей — русский. Проверки — `npx vitest run <файл>` (с `export TMPDIR=$PWD/.tmp-prof/tmp`), перед коммитом — `npm run typecheck 2>&1 | tail -3`.

## Review Focus

- Части без каталога (старые сохранённые операции без `weaponCatalog`) — потенциал считается по классу из `typeId` и не падает — тест в задаче 2.
- Часть с нулевой численностью и без техники — потенциал 0, бой не делит на ноль (`EPS` сохраняется) — тест в задаче 4.
- `stocks === null` и отсутствие `supplyCaps[unit.id]` — поправка обеспеченности 1, а не NaN — тест в задаче 3.
- Повтор журнала (`replayOperation`) после смены силы боя сходится — тест в задаче 4.
- Таблица классов распознаёт все 23 образца «Белгорода» без `OTHER` — тест в задаче 1.

---

### Task 1: Классы образцов и коэффициенты-допущения

**Files:**
- Create: `packages/kshvi/src/command/potential/coefficients.ts`
- Create: `packages/kshvi/src/command/potential/weapon-classes.ts`
- Create: `packages/kshvi/src/command/potential/index.ts`
- Modify: `packages/kshvi/src/command/index.ts` (реэкспорт `./potential`)
- Modify: `packages/sim/data/rules/norms.json` (две строки в `modernEnvironment`)
- Test: `packages/kshvi/tests/command-potential-classes.test.ts`, `packages/kshvi/tests/command-potential-norms.test.ts`

**Interfaces:**
- Produces:
  - `type WeaponClass` — как в общем плане.
  - `const COMBAT_POTENTIAL` (значения дословно):
    ```ts
    export const COMBAT_POTENTIAL = {
      assumptionId: 'CP-COMMAND-V1',
      classes: { TANK: 1.0, IFV: 0.5, APC: 0.3, ARTILLERY: 0.9, MLRS: 1.4, ATGM: 0.35, SPAAG: 0.4, SAM: 0.3, UAV: 0.05,
        ATTACK_AIRCRAFT: 2.5, BOMBER: 3.0, FIGHTER: 1.5, HELICOPTER: 1.6, COMMAND: 0, TRANSPORT: 0, OTHER: 0 },
      samples: [ { match: 'т-90м', coefficient: 1.3 }, { match: 'бмп-3', coefficient: 0.6 }, { match: 'бмп-2', coefficient: 0.45 } ],
      personnelPer1000: 0.8,
      sidePools: { STRIKE_DRONE: 0.08, LOITERING_MUNITION: 0.05 },
      corrections: {
        morale: { HIGH: 1.0, STABLE: 0.9, LOW: 0.75, CRITICAL: 0.5 },
        supply: { ammoFullShare: 0.5, ammoFloor: 0.4, noAmmo: 0.3, noFuel: 0.7 },
        comms: { CONNECTED: 1.0, DEGRADED: 0.85, LOST: 0.6 },
        fatigue: { floor: 0.7, fullAfterHoursMultiple: 2 },
      },
    } as const;
    ```
  - `classifyWeapon(title: string): WeaponClass` — регистронезависимо (флаги `iu`), первое совпадение по порядку правил ниже (порядок важен: зенитные и РСЗО раньше артиллерии). Граница слова, обозначенная ниже `⟨…⟩`, пишется как `(?<!\p{L})…(?!\p{L})`: `\b` в JavaScript не работает с кириллицей.
    1. `SPAAG`: `зрпк|панцирь|тунгуска`
    2. `SAM`: `зрк|зенитн|бук|⟨тор⟩|с-300|с-400`
    3. `MLRS`: `рсзо|залпового огня|торнадо|град|ураган|смерч|mlrs`
    4. `TANK`: `танк|⟨т-\d⟩|tank`
    5. `IFV`: `бмп|бмд|боевая машина пехоты|ifv`
    6. `APC`: `бтр|бронетранспорт|apc`
    7. `ARTILLERY`: `сау|гаубиц|миномёт|миномет|пушк|орудие|artillery`
    8. `ATGM`: `птрк|корнет|конкурс`
    9. `UAV`: `бпла|беспилот|орлан|ланцет|герань`
    10. `ATTACK_AIRCRAFT`: `штурмовик|су-25`
    11. `BOMBER`: `бомбардировщик|су-34|су-24`
    12. `FIGHTER`: `истребител|су-35|су-30|миг-29|миг-31`
    13. `HELICOPTER`: `вертол[её]т|ка-52|ми-28|ми-24|ми-8`
    14. `COMMAND`: `кшм|р-149|командно-штабн`
    15. `TRANSPORT`: `камаз|урал|автомоб|заправщик|атз|грузов|тягач`
    16. иначе `OTHER`
  - `weaponCoefficient(title: string, weaponClass: WeaponClass): number` — первый `samples[].match`, входящий в `title.toLowerCase()`, иначе `classes[weaponClass]`.
  - `const POTENTIAL_NORM_ROWS = { 'kshvi-potential-classes': ['classes', 'samples', 'personnelPer1000', 'sidePools'], 'kshvi-potential-corrections': ['corrections'] } as const`

- [ ] **Step 1: Write the failing tests**

`command-potential-classes.test.ts`:
```ts
const BELGOROD: Record<string, WeaponClass> = {
  'Автомобиль КамАЗ-5350': 'TRANSPORT', 'БМП-3': 'IFV', 'БМП-2': 'IFV', '152-мм САУ 2С19 «Мста-С»': 'ARTILLERY',
  'Автотопливозаправщик АТЗ-10': 'TRANSPORT', 'Грузовой автомобиль': 'TRANSPORT', 'Танк Т-90М «Прорыв»': 'TANK',
  'Танк Т-72Б3': 'TANK', 'Боевая машина пехоты': 'IFV', '122-мм РСЗО «Торнадо-Г»': 'MLRS', 'Основной танк': 'TANK',
  'КШМ Р-149МА1': 'COMMAND', 'ЗРПК «Панцирь-С1»': 'SPAAG', 'Топливозаправщик': 'TRANSPORT',
  '155-мм самоходная гаубица': 'ARTILLERY', 'Комплекс БПЛА «Орлан-10»': 'UAV', 'Истребитель Су-35С': 'FIGHTER',
  'БТР-82А': 'APC', 'СОУ ЗРК «Бук-М3»': 'SAM', 'Зенитный ракетный комплекс': 'SAM', 'Штурмовик Су-25СМ3': 'ATTACK_AIRCRAFT',
  'Реактивная система залпового огня': 'MLRS', 'Бомбардировщик Су-34': 'BOMBER',
};
it('все образцы «Белгорода» распознаны', () => { for (const [t, c] of Object.entries(BELGOROD)) expect(classifyWeapon(t), t).toBe(c); });
it('фикстурные латинские typeId распознаются', () => { expect(classifyWeapon('tank')).toBe('TANK'); expect(classifyWeapon('ifv')).toBe('IFV'); });
it('неизвестный образец — OTHER', () => expect(classifyWeapon('Понтонный парк ПП-2005')).toBe('OTHER'));
it('«тор» и «т-» — только отдельным словом', () => { expect(classifyWeapon('ЗРК «Тор-М2»')).toBe('SAM'); expect(classifyWeapon('Моторная лодка')).toBe('OTHER'); });
it('коэффициент образца перекрывает класс', () => {
  expect(weaponCoefficient('Танк Т-90М «Прорыв»', 'TANK')).toBe(1.3);
  expect(weaponCoefficient('Танк Т-72Б3', 'TANK')).toBe(1.0);
  expect(weaponCoefficient('Грузовой автомобиль', 'TRANSPORT')).toBe(0);
});
```
`command-potential-norms.test.ts` — по образцу `command-operation-norms.test.ts`: для каждой пары `POTENTIAL_NORM_ROWS` строка с этим `id` есть в `modernEnvironment`, `kind === 'assumption'`, `source` содержит `CP-COMMAND-V1`, `parameters` равны `JSON.parse(JSON.stringify(pick(COMBAT_POTENTIAL, keys)))`, `limitations` содержит «калибровка не выполнена», `module` начинается с `packages/kshvi/src/command/potential/`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/kshvi/tests/command-potential-classes.test.ts packages/kshvi/tests/command-potential-norms.test.ts`
Expected: FAIL — модуль `potential` не найден.

- [ ] **Step 3: Implement `coefficients.ts`, `weapon-classes.ts`, `index.ts`, реэкспорт; добавить две строки в `norms.json`**

Строки `norms.json`: `title` — «Боевой потенциал: коэффициенты образцов (учебное допущение)» и «Боевой потенциал: поправки (учебное допущение)»; `description` — одна фраза о смысле чисел; `module` — `packages/kshvi/src/command/potential/coefficients.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: та же команда. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/kshvi/src/command/potential packages/kshvi/src/command/index.ts packages/sim/data/rules/norms.json packages/kshvi/tests/command-potential-classes.test.ts packages/kshvi/tests/command-potential-norms.test.ts
git commit -m "Боевой потенциал: классы образцов и коэффициенты-допущения"
```

---

### Task 2: Каталог образцов в состоянии операции

**Files:**
- Create: `packages/kshvi/src/command/potential/catalog.ts`
- Modify: `packages/kshvi/src/command/operation/types.ts:89-124` (поле `weaponCatalog?: WeaponCatalog`)
- Modify: `packages/kshvi/src/command/operation/create.ts` (заполнить `weaponCatalog: buildWeaponCatalog(draft.equipment)` рядом с `supplyCaps: frame.supplyCaps`)
- Test: `packages/kshvi/tests/command-potential-catalog.test.ts`

**Interfaces:**
- Consumes: `classifyWeapon`, `weaponCoefficient` (задача 1); `EquipmentHolding` из `packages/kshvi/src/forces/equipment.ts:107`.
- Produces:
  - `buildWeaponCatalog(holdings: readonly EquipmentHolding[]): WeaponCatalog` — ключ `holding.equipmentType.id`, `title` — `equipmentType.title`.
  - `catalogEntry(state: OperationState, typeId: string): WeaponCatalog[string]` — из `state.weaponCatalog`, а без каталога или без записи — `{ title: typeId, weaponClass: classifyWeapon(typeId), coefficient: weaponCoefficient(typeId, …) }`.

- [ ] **Step 1: Write the failing test**

```ts
it('createOperation кладёт каталог: typeId → название, класс, коэффициент', () => {
  const state = fixtureOperation();               // фикстура: equipmentType.title = typeId ('tank')
  expect(state.weaponCatalog?.['tank']).toEqual({ title: 'tank', weaponClass: 'TANK', coefficient: 1.0 });
});
it('без каталога запись строится по typeId и не падает', () => {
  const { weaponCatalog: _, ...old } = fixtureOperation();
  expect(catalogEntry(old as OperationState, 'tank').weaponClass).toBe('TANK');
  expect(catalogEntry(old as OperationState, 'ffff-unknown').weaponClass).toBe('OTHER');
});
```

- [ ] **Step 2: Run** `npx vitest run packages/kshvi/tests/command-potential-catalog.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `catalog.ts`, поле в `OperationState`, заполнение в `createOperation`.
- [ ] **Step 4: Run** тот же тест и `npx vitest run packages/kshvi/tests/command-operation-run.test.ts packages/kshvi/tests/command-operation-advance.test.ts` — Expected: PASS (каталог не меняет ход).
- [ ] **Step 5: Commit** — `git commit -m "Боевой потенциал: каталог образцов в состоянии операции"` (файлы задачи).

---

### Task 3: Потенциал части, группировки, стороны и развёртка

**Files:**
- Create: `packages/kshvi/src/command/potential/potential.ts`
- Modify: `packages/kshvi/src/command/potential/index.ts`
- Test: `packages/kshvi/tests/command-potential.test.ts`

**Interfaces:**
- Consumes: `catalogEntry` (задача 2), `moraleBand` (`packages/kshvi/src/command/morale/effects.ts:13`), `COMMAND_MORALE.triggers…fatigueAfterHours` (найти: `rg -n fatigueAfterHours packages/kshvi/src/command/morale/coefficients.ts`, сейчас 12 ч), `state.morale?.tracks[unit.id]?.combatMinutes`, `state.supplyCaps[unit.id]`.
- Produces (сигнатуры — как в общем плане):
  - `potentialCorrections(unit: CommandUnit, state: OperationState): PotentialCorrections`
    - `morale` = `corrections.morale[moraleBand(unit.morale)]`, при `null` — 1;
    - `supply` = произведение боеприпасов и горючего: `stocks === null` → 1; `ammoSalvos === 0` → `noAmmo`; иначе доля `share = ammoSalvos / supplyCaps[unit.id].ammoSalvos` (нет предела → 1): `share >= ammoFullShare` → 1, иначе `ammoFloor + (1 − ammoFloor) · share / ammoFullShare`; `fuelKm === 0` → ×`noFuel`;
    - `comms` = `corrections.comms[unit.comms]`;
    - `fatigue`: `h = combatMinutes / 60`, `T = fatigueAfterHours`; `h ≤ T` → 1; `h ≥ T · fullAfterHoursMultiple` → `floor`; между — линейно.
  - `unitPotentialBreakdown(unit, state): PotentialBreakdown` — строка на каждый `typeId` из `unit.equipment` (`ready` — готовые, `contribution = ready · coefficient`), личный состав `strength / 1000 · personnelPer1000`, `base` — сумма, `total = base · morale · supply · comms · fatigue`.
  - `unitPotential(unit, state): number` — `unitPotentialBreakdown(…).total`.
  - `groupPotential(unitIds, state): PotentialBreakdown` — строки суммируются по `typeId`; `base`, `total` — суммы по частям; `corrections` — средневзвешенные по `base` частей (чтобы развёртка группировки читалась так же, как у части).
  - `sidePotential(state, sideId): number` — сумма `unitPotential` частей стороны с `strength > 0` + `Σ pools[k].ready · sidePools[k]` по `state.modernWar?.sides[sideId]?.pools`.

- [ ] **Step 1: Write the failing tests**

```ts
it('часть: 10 танков Т-72Б3 и 1000 чел. при полных поправках — 10,8', () => {
  const s = withUnit(fixtureOperation(), 'b-brig-1', { equipment: { tank: { ready: 10, damaged: 0, destroyed: 0 } },
    personnel: { strength: 1000, authorized: 1000, killed: 0, wounded: 0 }, morale: 80, comms: 'CONNECTED' });
  const b = unitPotentialBreakdown(s.units['b-brig-1']!, s);
  expect(b.base).toBeCloseTo(10.8, 6);
  expect(b.total).toBeCloseTo(10.8, 6);
});
it('поправки перемножаются: МПС LOW 0,75 × связь DEGRADED 0,85', () => { /* morale: 30, comms: 'DEGRADED' → total = base · 0.6375 */ });
it('без боеприпасов — ×0,3; без горючего — ×0,7; stocks null — 1', () => { /* три случая */ });
it('усталость: 12 ч боя — 1; 18 ч — 0,85; 24 ч и больше — 0,7', () => { /* combatMinutes 720 / 1080 / 1440 */ });
it('образец OTHER виден строкой с вкладом 0', () => { /* equipment: { 'ffff-unknown': { ready: 5, … } } → row.weaponClass 'OTHER', contribution 0 */ });
it('нулевая часть без техники — 0, не NaN', () => { /* strength 0, equipment {} → total 0 */ });
it('группировка складывает строки по образцу; сторона добавляет ударные БПЛА пулов', () => { /* две части по 10 танков → row.ready 20; sidePotential включает STRIKE_DRONE.ready · 0.08 */ });
```

- [ ] **Step 2: Run** `npx vitest run packages/kshvi/tests/command-potential.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `potential.ts` и реэкспорт.
- [ ] **Step 4: Run** тот же тест — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Боевой потенциал: расчёт части, группировки, стороны и развёртка"`.

---

### Task 4: Потенциал — сила части в бою

**Files:**
- Modify: `packages/kshvi/src/command/operation/systems/combat.ts:13-29,108-110` (удалить `readyShare` и `combatPower`, сила — `unitPotential(unit, state)`)
- Modify: `packages/kshvi/src/command/operation/coefficients.ts:20-25` (из `combat` убрать `serviceWeight`, `readinessFloor`, `noAmmoPowerFactor` — их роль перешла в `COMBAT_POTENTIAL`)
- Modify: `packages/sim/data/rules/norms.json` (`parameters` и `description` строки `kshvi-operation-combat`)
- Modify: `packages/kshvi/tests/command-combat.test.ts` (ожидания, завязанные на вес рода войск)
- Modify: `docs/system.md:558-561` (абзац «Бой:» в описании модели проведения), затем `npm run kb:seed`, `npm run model:index`, `npm run docs:system`
- Test: `packages/kshvi/tests/command-combat.test.ts`, `packages/kshvi/tests/command-operation-norms.test.ts`

**Interfaces:**
- Consumes: `unitPotential` (задача 3).
- Produces: `combatSystem` с силой из потенциала; `combatPower` больше не экспортируется (внешних использований в коде нет — проверено `rg -n combatPower packages services apps`).

- [ ] **Step 1: Write the failing test** (в `command-combat.test.ts`)

```ts
it('сила в бою — боевой потенциал: танковая часть против равной по людям пехотной несёт меньше потерь', () => {
  let s = contact();
  s = withUnit(s, 'b-brig-1', { equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } } });
  s = withUnit(s, 'r-brig-1', { equipment: {} });
  const { state } = runSystem(s, 'combat');
  const lost = (id: string) => 4000 - state.units[id]!.personnel.strength;
  expect(lost('b-brig-1')).toBeLessThan(lost('r-brig-1'));
});
it('низкое МПС противника снижает его силу и наши потери', () => { /* morale r-brig-1 = 10 против 80 → потери синих меньше, чем при 80/80 */ });
```

- [ ] **Step 2: Run** `npx vitest run packages/kshvi/tests/command-combat.test.ts` — Expected: новые тесты FAIL (сила ещё по роду войск).
- [ ] **Step 3: Implement** замену силы и правку коэффициентов; строку `kshvi-operation-combat` привести к новым `parameters`; в `description` — «сила стороны — боевой потенциал частей (см. kshvi-potential-*)».
- [ ] **Step 4: Run** `npx vitest run packages/kshvi/tests/command-combat.test.ts packages/kshvi/tests/command-operation-norms.test.ts packages/kshvi/tests/command-operation-advance.test.ts packages/kshvi/tests/command-operation-run.test.ts packages/kshvi/tests/command-morale-system.test.ts packages/kshvi/tests/command-flow-longrun.test.ts` — Expected: PASS. Тест, упавший из-за изменившихся чисел потерь (а не из-за поломки повтора журнала), пересчитать: новое ожидаемое значение — из прогона, с причиной в сообщении коммита.
- [ ] **Step 5: Update description** — в `docs/system.md` абзац «Бой:» переписать: сила части — боевой потенциал (образцы × коэффициенты, личный состав 0,8 на 1000 человек, поправки МПС, обеспеченности, связи, усталости; ссылка на раздел о потенциале, который добавит часть 09); остальные числа абзаца сохранить. Затем `npm run kb:seed && npm run model:index && npm run docs:system` и `npx vitest run packages/knowledge` — Expected: PASS.
- [ ] **Step 6: Commit**

```bash
git add packages/kshvi/src/command/operation packages/kshvi/tests packages/sim/data/rules/norms.json docs/system.md docs/system.pdf docs/system.docx packages/knowledge/data packages/kshvi/assets/vendor/knowledge
git commit -m "Бой в проведении: сила части — боевой потенциал"
```

---

### Task 5: Показатели потенциала стороны

**Files:**
- Modify: `packages/kshvi/src/command/indicator-catalog.ts` (группа `'Боевой потенциал'` в union групп и две строки)
- Modify: `packages/kshvi/src/command/operation/types.ts` (поле `potentialStart?: Readonly<Record<string, number>>`)
- Modify: `packages/kshvi/src/command/operation/create.ts` (`potentialStart` — `sidePotential` каждой стороны после первого кадра и `seedModernWar`)
- Modify: `packages/kshvi/src/command/indicators/base-indicators.ts` (два вычислителя)
- Modify: `packages/kshvi/tests/command-indicators.test.ts` (число вычисляемых показателей 12 → 14)
- Test: `packages/kshvi/tests/command-potential-indicators.test.ts`

**Interfaces:**
- Consumes: `sidePotential` (задача 3).
- Produces: показатели `{ id: 'potential.total', group: 'Боевой потенциал', title: 'Боевой потенциал стороны', unit: 'усл. ед.' }` и `{ id: 'potential.share', group: 'Боевой потенциал', title: 'Сохранённый боевой потенциал', unit: '%' }` (`share = total / potentialStart[sideId] · 100`, без `potentialStart` — `null`). Часть 08 строит на них плитку «Сводки».

- [ ] **Step 1: Write the failing test**

```ts
it('потенциал стороны и доля сохранённого: в начале — 100 %, после потерь — меньше', () => {
  const s0 = fixtureOperation();
  const v0 = computeIndicators(s0, 'blue');
  expect(v0.find(i => i.indicatorId === 'potential.share')!.value).toBeCloseTo(100, 6);
  const s1 = withUnit(s0, 'b-brig-1', { personnel: { strength: 2000, authorized: 4000, killed: 500, wounded: 1500 } });
  expect(computeIndicators(s1, 'blue').find(i => i.indicatorId === 'potential.share')!.value).toBeLessThan(100);
});
```

- [ ] **Step 2: Run** `npx vitest run packages/kshvi/tests/command-potential-indicators.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** каталог, `potentialStart`, вычислители; поправить счётчик в `command-indicators.test.ts`.
- [ ] **Step 4: Run** `npx vitest run packages/kshvi/tests/command-potential-indicators.test.ts packages/kshvi/tests/command-indicators.test.ts apps/editor/tests/kshvi-command-indicators-model.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Боевой потенциал: показатели стороны"`.

---

### Task 6: Проверка части

- [ ] **Step 1:** `npm run typecheck 2>&1 | tail -3` — Expected: без ошибок.
- [ ] **Step 2:** `npx vitest run packages/kshvi services/kshvi 2>&1 | grep -E "Test Files|Tests |FAIL"` — Expected: новых падений нет относительно `main` до части (сравнить со списком падений на `main`, снятым перед задачей 1 той же командой).
- [ ] **Step 3:** Замер суток на копии «Белгорода» (`.tmp-measure.ts` из корня, без командиров и с ними) — записать время в сообщение итогового коммита части; рост больше 10 % к замеру из общего плана (16,6 с / 31,2 с) — повод оптимизировать `unitPotential` (кеш каталога по `typeId` на шаг) до перехода к части 02.
