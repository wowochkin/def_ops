import { describe, expect, it } from 'vitest';
import {
  PLANNING,
  applyStrikePlan,
  assessIntent,
  type AgentSideMemory,
  type CommandUnit,
  type OperationState,
  type StrikeArrow,
} from '../src/command';
import type { MainEffortDecision } from '../src/command/agents/main-effort';
import { applySuppression } from '../src/command/defense/suppression';
import { agentOperation } from './helpers/command-agents-fixture';
import { AT, testUnit } from './helpers/command-morale-fixture';

const CENTER = 'ref-dir-blue-center';
const WEST = 'ref-dir-blue-west';
const KM_LON = 111.195 * Math.cos((50 * Math.PI) / 180);
const lonAt = (km: number): number => 30 + km / KM_LON;
const at = (km: number, lat = 50): [number, number] => [lonAt(km), lat];
const ARROW: StrikeArrow = { id: 'v2', label: '2', points: [[30, 50], [30.5, 50]] };

const own = (id: string, km: number, over: Partial<CommandUnit> = {}): CommandUnit => testUnit({
  id, sideId: 'red', directionId: 'ref-dir-red-north', position: at(km),
  equipment: { tank: { ready: 10, damaged: 0, destroyed: 0 }, ifv: { ready: 10, damaged: 0, destroyed: 0 } }, ...over,
});
const gun = (id: string): CommandUnit => testUnit({
  id, sideId: 'red', directionId: 'ref-dir-red-east', position: at(-6), service: 'ARTILLERY',
  equipment: { artillery: { ready: 10, damaged: 0, destroyed: 0 } }, stocks: { fuelKm: 300, ammoSalvos: 30 },
});
const foe = (id: string, km: number, over: Partial<CommandUnit> = {}): CommandUnit => testUnit({
  id, sideId: 'blue', directionId: CENTER, position: at(km),
  equipment: { tank: { ready: 10, damaged: 0, destroyed: 0 } }, ...over,
});

const UNITS = [own('r-s1', 0), own('r-s2', 0.5), gun('r-a1'), foe('b-5', 5), foe('b-14', 14), foe('b-res', 60)];
const hours = (iso: string, h: number): string => new Date(Date.parse(iso) + h * 3_600_000).toISOString();

function planned(units: readonly CommandUnit[] = UNITS): OperationState {
  const state = agentOperation({ units, mode: 'TEAM_VS_COMPUTER', playerSideId: 'blue' });
  return applyStrikePlan({ ...state, clock: { ...state.clock, now: AT } }, 'red', ARROW).state;
}

const withUnits = (state: OperationState, change: Record<string, Partial<CommandUnit>>): OperationState => ({
  ...state,
  units: Object.fromEntries(Object.entries(state.units).map(([id, unit]) => [id, change[id] ? { ...unit, ...change[id] } : unit])),
});

const inPhase = (state: OperationState, phase: 'PREPARATION' | 'ASSAULT' | 'EXPLOITATION' | 'DONE'): OperationState => ({
  ...state, strikePlan: { ...state.strikePlan!, phase },
});

function withEffort(state: OperationState, over: Partial<MainEffortDecision> = {}): OperationState {
  const effort: MainEffortDecision = {
    sideId: 'blue', directionId: CENTER, sectorCenter: at(10), threatByDirection: {}, reserveUnitIds: [],
    at: AT, reasons: ['угроза на направлении'], ...over,
  };
  const memory = { ...(state.agents?.blue ?? {}), sideId: 'blue', mainEffort: effort } as unknown as AgentSideMemory;
  return { ...state, agents: { ...state.agents, blue: memory } };
}

const texts = (state: OperationState, tone?: 'good' | 'warn' | 'bad'): string[] =>
  assessIntent(state, 'red')!.notes.filter(note => tone === undefined || note.tone === tone).map(note => note.text);

describe('оценка замысла в проведении', () => {
  it('нет принятого плана стороны — null', () => {
    const state = agentOperation({ units: UNITS, mode: 'TEAM_VS_COMPUTER', playerSideId: 'blue' });
    expect(assessIntent(state, 'red')).toBeNull();
    expect(assessIntent(planned(), 'blue')).toBeNull();
  });

  it('наша сторона: стрелка, фаза, состав, рубеж; противник — по решению основных усилий', () => {
    const state = withEffort(planned(), { reserveUnitIds: ['b-res'], reasons: ['угроза выше'] });
    const result = assessIntent(state, 'red')!;
    expect(result.at).toBe(AT);
    expect(result.ours.arrowLabel).toBe('2');
    expect(result.ours.phase).toBe('PREPARATION');
    expect(result.ours.dayLineTaken).toBe(false);
    expect(result.ours.remainingKm).toBeGreaterThan(0);
    expect(result.ours.strike.length).toBeGreaterThan(0);
    expect(result.ours.fires).toContain('r-a1');
    expect(result.theirs).toEqual({ directionName: 'Центральное', reasons: ['угроза выше'], reserveCommitted: 0, decidedAt: AT });
    expect(result.ratio.needed).toBe(PLANNING.intent.breakthroughRatio);
  });

  it('нет решения противника — theirs null и нет фразы про угадывание', () => {
    const result = assessIntent(planned(), 'red')!;
    expect(result.theirs).toBeNull();
    expect(result.notes.some(note => note.text.includes('Противник ждёт') || note.text.includes('угадал'))).toBe(false);
  });

  describe('угадал ли противник', () => {
    it('основные усилия на другом направлении — «ждёт удара на X, удар идёт на Y» (хорошо)', () => {
      const notes = texts(withEffort(planned(), { directionId: WEST }), 'good');
      expect(notes).toContain('Противник ждёт удара на «Западное», удар идёт на «Центральное»');
    });

    it('основные усилия на направлении удара — «угадал» (плохо)', () => {
      const notes = texts(withEffort(planned(), { directionId: CENTER }), 'bad');
      expect(notes).toContain('Противник угадал направление: основные усилия на «Центральное»');
    });
  });

  describe('соотношение на направлении', () => {
    it('ниже нужного — предупреждение про второй эшелон или огонь', () => {
      const state = withUnits(planned(), { 'b-5': { equipment: { tank: { ready: 60, damaged: 0, destroyed: 0 } } } });
      const result = assessIntent(state, 'red')!;
      expect(result.ratio.now).toBeLessThan(result.ratio.needed);
      const text = result.notes.find(note => note.text.startsWith('Соотношение на направлении'))!;
      expect(text.tone).toBe('warn');
      expect(text.text).toBe(`Соотношение на направлении ${result.ratio.now!.toFixed(1).replace('.', ',')}:1 при нужных 3:1 — нужен второй эшелон или огонь`);
    });

    it('не ниже нужного — достаточно (хорошо)', () => {
      const state = withUnits(planned(), {
        'b-5': { equipment: { tank: { ready: 1, damaged: 0, destroyed: 0 } } },
        'b-14': { equipment: { tank: { ready: 1, damaged: 0, destroyed: 0 } } },
      });
      const result = assessIntent(state, 'red')!;
      expect(result.ratio.now).toBeGreaterThanOrEqual(result.ratio.needed);
      const note = result.notes.find(item => item.text.startsWith('Соотношение на направлении'))!;
      expect(note.tone).toBe('good');
      expect(note.text).toContain('достаточно');
    });

    it('у противника в полосе ничего нет — соотношения нет, фразы нет', () => {
      const state = withUnits(planned(), { 'b-5': { personnel: { strength: 0, authorized: 3000, killed: 0, wounded: 0 } }, 'b-14': { personnel: { strength: 0, authorized: 3000, killed: 0, wounded: 0 } } });
      const result = assessIntent(state, 'red')!;
      expect(result.ratio.now).toBeNull();
      expect(result.notes.some(note => note.text.startsWith('Соотношение'))).toBe(false);
    });
  });

  describe('огневая подготовка', () => {
    const suppress = (state: OperationState, km: number): OperationState =>
      applySuppression(state, { center: at(km), radiusKm: 1, amount: 0.6, targetSideId: 'blue' });

    it('подготовка идёт, позиции в полосе подавлены — хорошо', () => {
      const state = suppress(suppress(planned(), 5), 14);
      expect(texts(state, 'good')).toContain('Огневая подготовка: подавлено 2 из 2 частей противника в полосе');
    });

    it('подготовка идёт, подавленных нет — предупреждение', () => {
      const state = planned();
      expect(texts(state, 'warn')).toContain('Огневая подготовка идёт, подавленных частей противника в полосе пока нет');
    });

    it('атака началась без подавления — предупреждение', () => {
      const state = inPhase(planned(), 'ASSAULT');
      expect(texts(state, 'warn')).toContain('Атака идёт при слабом подавлении: подавлено 0 из 2 частей противника в полосе');
    });

    it('атака при подавлении — хорошо; после завершения плана фразы нет', () => {
      const state = inPhase(suppress(suppress(planned(), 5), 14), 'EXPLOITATION');
      expect(texts(state, 'good')).toContain('Атака идёт при подавленных 2 из 2 частей противника в полосе');
      expect(texts(inPhase(state, 'DONE')).some(text => text.includes('одавлен'))).toBe(false);
    });
  });

  describe('резерв противника', () => {
    it('введён и идёт к рубежу — оценка времени выхода (предупреждение)', () => {
      const state = withEffort(withUnits(planned(), {
        'b-res': { position: at(60), route: [at(30)], speedKmh: 10 },
      }), { reserveUnitIds: ['b-res'] });
      const result = assessIntent(state, 'red')!;
      expect(result.theirs!.reserveCommitted).toBe(1);
      const note = result.notes.find(item => item.text.startsWith('Резерв противника'))!;
      expect(note.tone).toBe('warn');
      expect(note.text).toMatch(/^Резерв противника выйдет к рубежу через ~\d+ ч — к этому времени нужен второй эшелон$/);
    });

    it('введён, но идёт от рубежа — хорошо, с названием направления', () => {
      const state = withEffort(withUnits(planned(), {
        'b-res': { position: at(60), route: [at(90)], speedKmh: 10 },
      }), { reserveUnitIds: ['b-res'] });
      const result = assessIntent(state, 'red')!;
      expect(result.theirs!.reserveCommitted).toBe(1);
      const note = result.notes.find(item => item.text.startsWith('Резерв противника'))!;
      expect(note.tone).toBe('good');
      expect(note.text).toBe('Резерв противника введён на «Центральное», к рубежу не идёт');
    });

    it('не введён — хорошо; резерва нет — фразы нет', () => {
      const idle = withEffort(planned(), { reserveUnitIds: ['b-res'] });
      expect(assessIntent(idle, 'red')!.theirs!.reserveCommitted).toBe(0);
      expect(texts(idle, 'good')).toContain('Резерв противника не введён');
      expect(texts(withEffort(planned())).some(text => text.startsWith('Резерв противника'))).toBe(false);
    });
  });

  describe('темп', () => {
    const fast = (state: OperationState): OperationState => withUnits(inPhase(state, 'EXPLOITATION'), {
      'r-s1': { speedKmh: 60 }, 'r-s2': { speedKmh: 60 },
    });
    const slow = (state: OperationState): OperationState => withUnits(inPhase(state, 'EXPLOITATION'), {
      'r-s1': { speedKmh: 0.5 }, 'r-s2': { speedKmh: 0.5 },
    });

    it('успевает — «Рубеж будет взят к HH:MM» (хорошо)', () => {
      const note = assessIntent(fast(planned()), 'red')!.notes.find(item => item.text.startsWith('Рубеж'))!;
      expect(note.tone).toBe('good');
      expect(note.text).toMatch(/^Рубеж будет взят к \d\d:\d\d$/);
    });

    it('не успевает до конца суток — плохо', () => {
      const note = assessIntent(slow(planned()), 'red')!.notes.find(item => item.text.includes('рубеж'))!;
      expect(note.tone).toBe('bad');
      expect(note.text).toBe('При нынешнем темпе рубеж до конца суток не взять');
    });

    it('конец суток — срок плана: поздно принятый срок не оставляет времени', () => {
      const state = fast(planned());
      const late = { ...state, clock: { ...state.clock, now: hours(AT, PLANNING.formation.dayTaskHours) } };
      expect(texts(late, 'bad')).toContain('При нынешнем темпе рубеж до конца суток не взять');
    });

    it('в подготовке время ожидания атаки входит в расчёт', () => {
      const state = fast(planned());
      const preparing = inPhase(state, 'PREPARATION');
      const early = assessIntent({ ...preparing, strikePlan: { ...preparing.strikePlan!, assaultAt: hours(AT, 1) } }, 'red')!;
      const later = assessIntent({ ...preparing, strikePlan: { ...preparing.strikePlan!, assaultAt: hours(AT, 3) } }, 'red')!;
      const clock = (r: typeof early): string => r.notes.find(item => item.text.startsWith('Рубеж будет взят'))!.text.slice(-5);
      expect(clock(later) > clock(early)).toBe(true);
    });

    it('рубеж взят — remainingKm около нуля, dayLineTaken, фраза «взят»', () => {
      const base = planned();
      const line = base.strikePlan!.formation.dayTaskLine;
      expect(line.length).toBeGreaterThan(0);
      const moved = withUnits(inPhase(base, 'EXPLOITATION'), { 'r-s1': { position: at(34) }, 'r-s2': { position: at(34.5) } });
      const result = assessIntent(moved, 'red')!;
      expect(result.ours.dayLineTaken).toBe(true);
      expect(result.notes.some(note => note.tone === 'good' && note.text === 'Рубеж задачи дня взят')).toBe(true);
    });

    it('нет ударной группы — остатка и фразы про темп нет', () => {
      const dead = { strength: 0, authorized: 3000, killed: 0, wounded: 0 };
      const state = withUnits(planned(), { 'r-s1': { personnel: dead }, 'r-s2': { personnel: dead } });
      const result = assessIntent(state, 'red')!;
      expect(result.ours.remainingKm).toBeNull();
      expect(result.notes.some(note => note.text.includes('убеж'))).toBe(false);
    });
  });
});
