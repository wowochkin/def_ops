import { frontKmOf } from '../agents/strike-plan';
import { distanceKm } from '../operation/geo';
import type { CommandUnit, OperationState } from '../operation/types';
import { contactSpeedFactor, movementSpeedKmh } from '../operation/systems/movement';
import { PLANNING } from './coefficients';
import { aliveUnits, avg, crossedDirection, directionRatio, otherSide, sideUnits, SUPPRESSED_ABOVE } from './direction';
import { arrowLengthKm, firstCrossKm, pointAlongArrow, pointInStrip } from './geometry';
import type { StrikePlan } from './types';

export type IntentNote = Readonly<{ tone: 'good' | 'warn' | 'bad'; text: string }>;

export type IntentAssessment = Readonly<{
  at: string;
  ours: Readonly<{
    arrowLabel: string; phase: StrikePlan['phase']; dayLineTaken: boolean; remainingKm: number | null;
    strike: readonly string[]; echelon: readonly string[]; reserve: readonly string[]; fires: readonly string[];
  }>;
  /** Замысел противника — по данным модели, не по разведке. */
  theirs: Readonly<{
    directionName: string | null; reasons: readonly string[]; reserveCommitted: number; decidedAt: string | null;
  }> | null;
  ratio: Readonly<{ now: number | null; needed: number }>;
  notes: readonly IntentNote[];
}>;

const MS_PER_HOUR = 3_600_000;

const ru = (value: number): string => value.toFixed(1).replace('.', ',');
const clockText = (ms: number): string => new Date(ms).toISOString().slice(11, 16);

function names(state: OperationState, ids: readonly string[]): string[] {
  return aliveUnits(state, ids).map(unit => unit.name);
}

function directionName(state: OperationState, id: string): string {
  return state.scenario.directions.find(direction => direction.id === id)?.name ?? id;
}

/** Текущий темп части, км/ч: скорость марша на её месте с учётом соприкосновения. */
function paceKmh(state: OperationState, unit: CommandUnit): number {
  return movementSpeedKmh(state, unit) * contactSpeedFactor(unit, state);
}

/** Оценка замысла стороны против замысла противника в проведении: фразы только из фактов модели. */
export function assessIntent(state: OperationState, sideId: string): IntentAssessment | null {
  const plan = state.strikePlan;
  if (!plan || plan.sideId !== sideId) return null;
  const { arrow, formation } = plan;
  const enemyId = otherSide(state, sideId);
  const nowMs = Date.parse(state.clock.now);
  const notes: IntentNote[] = [];

  const strike = aliveUnits(state, formation.strikeGroup);
  const alongLine = firstCrossKm(arrow, formation.dayTaskLine, PLANNING.arrow.minLineDistanceKm) ?? arrowLengthKm(arrow);
  const leadKm = strike.length > 0 ? frontKmOf(arrow, strike) : null;
  const remainingKm = leadKm === null ? null : Math.round(Math.max(0, alongLine - leadKm) * 10) / 10;
  const dayLineTaken = plan.phase !== 'PREPARATION' && leadKm !== null
    && leadKm >= alongLine - PLANNING.formation.dayTaskReachedKm;

  // Противник: решение об основных усилиях — истина модели
  const mainEffort = enemyId ? state.agents?.[enemyId]?.mainEffort ?? null : null;
  const effortId = mainEffort?.directionId ?? null;
  const effortName = effortId ? directionName(state, effortId) : null;
  const crossed = enemyId ? crossedDirection(state, enemyId, arrow) : null;
  if (effortId && crossed) {
    const crossedName = directionName(state, crossed);
    notes.push(effortId === crossed
      ? { tone: 'bad', text: `Противник угадал направление: основные усилия на «${crossedName}»` }
      : { tone: 'good', text: `Противник ждёт удара на «${effortName}», удар идёт на «${crossedName}»` });
  }

  // Соотношение на направлении удара
  const needed = PLANNING.intent.breakthroughRatio;
  const ratioNow = directionRatio(state, sideId, enemyId, arrow);
  if (ratioNow !== null) {
    const pair = `${ru(ratioNow)}:1 при нужных ${needed}:1`;
    notes.push(ratioNow < needed
      ? { tone: 'warn', text: `Соотношение на направлении ${pair} — нужен второй эшелон или огонь` }
      : { tone: 'good', text: `Соотношение на направлении ${pair} — достаточно` });
  }

  // Огневая подготовка: подавление частей противника в полосе удара
  if (enemyId && plan.phase !== 'DONE') {
    const inStrip = sideUnits(state, enemyId).filter(unit => unit.personnel.strength > 0
      && pointInStrip(unit.position, arrow, PLANNING.fires.stripHalfWidthKm));
    if (inStrip.length > 0) {
      const suppressed = inStrip.filter(unit => (state.defense?.suppression[unit.id] ?? 0) > SUPPRESSED_ABOVE).length;
      const enough = suppressed * 2 >= inStrip.length;
      const share = `${suppressed} из ${inStrip.length} частей противника в полосе`;
      if (plan.phase === 'PREPARATION') {
        notes.push(suppressed === 0
          ? { tone: 'warn', text: 'Огневая подготовка идёт, подавленных частей противника в полосе пока нет' }
          : { tone: enough ? 'good' : 'warn', text: `Огневая подготовка: подавлено ${share}` });
      } else {
        notes.push(enough
          ? { tone: 'good', text: `Атака идёт при подавленных ${share}` }
          : { tone: 'warn', text: `Атака идёт при слабом подавлении: подавлено ${share}` });
      }
    }
  }

  // Резерв противника: введён — идёт с маршрутом, ближе к точке рубежа на стрелке
  const lineKm = Math.min(alongLine, arrowLengthKm(arrow));
  const linePoint = pointAlongArrow(arrow, lineKm);
  const reserve = aliveUnits(state, mainEffort?.reserveUnitIds ?? []);
  const committed = reserve.filter(unit => unit.route !== null && unit.route.length > 0);
  const toLine = committed.filter(unit => distanceKm(unit.route![unit.route!.length - 1]!, linePoint) < distanceKm(unit.position, linePoint));
  if (reserve.length > 0) {
    const arrivals = toLine.map(unit => ({ unit, speed: paceKmh(state, unit) })).filter(row => row.speed > 0)
      .map(row => distanceKm(row.unit.position, linePoint) / row.speed);
    if (arrivals.length > 0) {
      const eta = Math.min(...arrivals);
      const when = eta < 1 ? `~${Math.max(5, Math.round(eta * 12) * 5)} мин` : `~${Math.round(eta)} ч`;
      notes.push({ tone: 'warn', text: `Резерв противника выйдет к рубежу через ${when} — к этому времени нужен второй эшелон` });
    } else if (committed.length > 0) {
      const where = effortName ? ` на «${effortName}»` : '';
      notes.push({ tone: 'good', text: `Резерв противника введён${where}, к рубежу не идёт` });
    } else {
      notes.push({ tone: 'good', text: 'Резерв противника не введён' });
    }
  }

  // Темп: остаток до рубежа против времени до конца суток плана
  if (dayLineTaken) {
    notes.push({ tone: 'good', text: 'Рубеж задачи дня взят' });
  } else if (remainingKm !== null) {
    const pace = avg(strike.map(unit => paceKmh(state, unit))) ?? 0;
    const deadlineMs = Date.parse(plan.acceptedAt) + PLANNING.formation.dayTaskHours * MS_PER_HOUR;
    const waitMs = plan.phase === 'PREPARATION' ? Math.max(0, Date.parse(plan.assaultAt) - nowMs) : 0;
    const etaMs = pace > 0 ? nowMs + waitMs + (remainingKm / pace) * MS_PER_HOUR : Number.POSITIVE_INFINITY;
    notes.push(etaMs <= deadlineMs
      ? { tone: 'good', text: `Рубеж будет взят к ${clockText(etaMs)}` }
      : { tone: 'bad', text: 'При нынешнем темпе рубеж до конца суток не взять' });
  }

  return {
    at: state.clock.now,
    ours: {
      arrowLabel: arrow.label, phase: plan.phase, dayLineTaken, remainingKm,
      strike: names(state, formation.strikeGroup), echelon: names(state, formation.secondEchelon),
      reserve: names(state, formation.reserve), fires: names(state, formation.artillery),
    },
    theirs: mainEffort
      ? { directionName: effortName, reasons: mainEffort.reasons, reserveCommitted: committed.length, decidedAt: mainEffort.at }
      : null,
    ratio: { now: ratioNow, needed },
    notes,
  };
}
