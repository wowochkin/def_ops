/**
 * Заготовка «Белгорода» для документации: из копии библиотеки открыть планирование за синих, нанести три стрелки,
 * рассчитать и сохранить в apps/editor/tests/fixtures/strike-belgorod.json то, что видят экраны 1–3.
 * Запуск: npx tsx scripts/strike-fixture.ts [путь к library.json — рядом может лежать каталог kshvi-library]
 */
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createKshviPersistence } from '../services/kshvi/src/persistence';
import { copyExerciseLibrary } from '../services/kshvi/src/store/file-exercise-store';
import { CommandSessionService, exerciseDraftSource } from '../services/kshvi/src/command/command-session-service';
import { createProductionCommandSessionLifecycle } from '../services/kshvi/src/app';
import { PlanningService } from '../services/kshvi/src/command/planning/planning-service';
import { FilePlanningStore } from '../services/kshvi/src/command/planning/planning-store';
import { projectSide, sheetForSide, type StrikeArrow, type VariantProgress } from '../packages/kshvi/src/command';

const ORG = 'default';
const SOURCE = process.argv[2] ?? '/Users/vladimirabramov/def_ops/.tmp-synth/kshvi/library.json';
const OUT_FILE = resolve('apps/editor/tests/fixtures/strike-belgorod.json');

// Стрелки: хорошая и плохая — с настоящих прогонов «Белгорода», третья — сдвиг хорошей к югу.
const good: StrikeArrow = {
  id: 'v1', label: 'Вариант 1',
  points: [[36.53928764036131, 50.61998153414145], [36.376555337651496, 50.70659502808053], [36.21382303494169, 50.79320852201961]],
};
const bad: StrikeArrow = {
  id: 'v2', label: 'Вариант 2',
  points: [[36.522508455766186, 50.649223276194974], [36.48562003751979, 50.51652370473267], [36.44873161927339, 50.38382413327037]],
};
const third: StrikeArrow = {
  id: 'v3', label: 'Вариант 3',
  points: good.points.map((p, i) => (i === 0 ? [p[0], p[1]] : [p[0], p[1] - 0.045 * i])) as StrikeArrow['points'],
};
const arrows = [good, bad, third];

const dir = mkdtempSync(join(tmpdir(), 'strike-fixture-'));
const library = join(dir, 'library.json');
await copyExerciseLibrary(SOURCE, library);
const persistence = await createKshviPersistence({ KSHVI_LIBRARY_FILE: library } as NodeJS.ProcessEnv);
const exercises = persistence.exerciseStore;
const card = (await exercises.list(ORG, {})).find(item => item.title === 'Белгород' && item.state === 'SEALED');
if (!card) throw new Error('В библиотеке нет запечатанного учения «Белгород»');
const actor = { organizationId: ORG, userId: 'local-director', activeRole: 'DIRECTOR', authorities: ['exercise:conduct', 'TRUTH_READ', 'command:decide'] } as const;
const command = new CommandSessionService({ source: exerciseDraftSource(exercises), operations: persistence.commandOperations, seed: () => 'strike-fixture' });
const { lifecycle, agentRunner } = createProductionCommandSessionLifecycle(command, exercises);
const store = new FilePlanningStore(join(dir, 'command'));
const prepare = async (org: string, exerciseId: string, sid: string, hours: number) => {
  const first = (await command.loadOperation(org, sid))!;
  const until = Date.parse(first.clock.now) + hours * 3_600_000;
  for (let at = Date.parse(first.clock.now); at < until;) {
    at = Math.min(at + 10 * 60_000, until);
    await command.advance(org, exerciseId, sid, new Date(at).toISOString());
    await agentRunner.runDue(sid);
  }
};
const planning = new PlanningService({ exercises: exercises as never, command, lifecycle, store, prepare });

const { sessionId } = await planning.start(actor as never, card.id, 'blue');
const drawn = await planning.saveArrows(ORG, sessionId, arrows);

// Ход расчёта: события progress, из которых берём несколько кадров (по одному на вариант и с пометками).
const progress: VariantProgress[] = [];
const computed = await planning.compute(ORG, sessionId, event => {
  if (event.type === 'progress') progress.push(event.progress);
});
// Кадры хода: четыре равноотстоящих события потока и до четырёх пометок хода (разного содержания).
const frames: VariantProgress[] = [0.2, 0.45, 0.7, 0.9].map(share => progress[Math.floor(progress.length * share)]!);
const noted: VariantProgress[] = [];
for (const p of progress) if (p.note && noted.length < 4 && !noted.some(n => n.note === p.note)) noted.push(p);
console.log('пометок в потоке:', progress.filter(p => p.note).length);

const state = (await command.loadOperation(ORG, sessionId))!;
const full = projectSide(state, 'blue');
const sheet = sheetForSide(state, 'blue');
// Карте нужны: сторона, часы, среда, свои части и контакты; остальное проекции экранам планирования не требуется.
const projection = {
  sessionId: full.sessionId, sideId: full.sideId, clock: full.clock, environment: full.environment,
  ownUnits: full.ownUnits,
  contacts: full.contacts,
};

const fixture = {
  exerciseId: card.id, sessionId, sideId: 'blue', title: card.title,
  viewDrawn: { ...drawn, record: { ...drawn.record, results: null } },
  progress: frames,
  notes: noted,
  viewResults: computed,
  projection,
  sheet,
};
mkdirSync(resolve(OUT_FILE, '..'), { recursive: true });
writeFileSync(OUT_FILE, `${JSON.stringify(fixture)}\n`);
console.log('кадров хода', frames.length, 'из', progress.length, '| файл', (statSync(OUT_FILE).size / 1024).toFixed(0), 'КБ');
console.log('части:', projection.ownUnits.length, 'контакты:', projection.contacts.length, 'лист:', sheet ? 'есть' : 'нет');
await lifecycle.stopAll();
rmSync(dir, { recursive: true, force: true });
process.exit(0);
