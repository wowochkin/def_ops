import type { JSX } from 'react';
import type { VariantProgress } from '@def-ops/kshvi/command';
import type { PlanningView } from '../kshvi-api';
import { COMMAND_NEUTRAL } from '../command/palette';
import { WEAPON_CLASS_LABELS } from './PotentialBreakdown';
import type { StrikeNote, StrikeStage } from './strike-sync';

const fmt = (value: number): string => Math.round(value).toLocaleString('ru-RU');

export const MIN_STRIKE_ARROWS = 2;
export const MAX_STRIKE_ARROWS = 4;

const CLASS_LABELS: Readonly<Record<string, string>> = {
  ...WEAPON_CLASS_LABELS,
  personnel: 'Личный состав',
  COMBAT: 'Боевые', SUPPLY: 'Обеспечение', COMMAND_POST: 'Пункты управления', UNKNOWN: 'Не опознано',
};

export function sideColor(isBlue: boolean): string {
  return isBlue ? COMMAND_NEUTRAL.mapSideBlue : COMMAND_NEUTRAL.mapSideRed;
}

function clock(modelAt: string): string {
  const t = new Date(modelAt);
  return Number.isNaN(t.getTime()) ? modelAt : `${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`;
}

/** Экран 1, этап нанесения: задача дня, силы сторон, варианты и расчёт. */
export function StrikeDrawPanel(props: Readonly<{
  view: PlanningView;
  stage: StrikeStage;
  isBlue: boolean;
  selectedArrowId: string | null;
  progress: Readonly<Record<string, VariantProgress>>;
  notes: readonly StrikeNote[];
  error: string | null;
  saving?: boolean;
  notice?: string | null;
  onSelect(arrowId: string): void;
  onDelete(arrowId: string): void;
  onCompute(): void;
  onBreakdown(): void;
}>): JSX.Element {
  const { view, stage, selectedArrowId, progress, notes } = props;
  const arrows = view.record.arrows;
  const color = sideColor(props.isBlue);
  const computing = stage === 'COMPUTING';
  const canCompute = stage === 'DRAW' && !props.saving && arrows.length >= MIN_STRIKE_ARROWS && arrows.length <= MAX_STRIKE_ARROWS && view.issues.length === 0;
  const enemy = view.enemy;
  const own = view.own;

  return <section className="strike-draw" aria-label="Нанесение вариантов удара">
    <div className="strike-draw__block">
      <h3>Задача дня</h3>
      <p>{view.dayTask.label ?? 'Рубеж задачи дня не задан'}</p>
    </div>

    <div className="strike-draw__block">
      <h3>Наши силы</h3>
      <button type="button" className="strike-draw__potential" title="Развёртка расчёта — на экране 3" onClick={props.onBreakdown}>
        <span>Боевой потенциал</span><strong>{fmt(own.potential)}</strong>
      </button>
      <ul className="strike-draw__classes">
        {Object.entries(own.byClass).filter(([, value]) => value > 0).map(([key, value]) => <li key={key}><span>{CLASS_LABELS[key] ?? key}</span><span>{fmt(value)}</span></li>)}
      </ul>
    </div>

    <div className="strike-draw__block">
      <h3>Противник · оценка разведки</h3>
      <p className="strike-draw__potential-line">
        Боевой потенциал: {fmt(enemy.potential.low)}–{fmt(enemy.potential.high)}
        {' '}(достоверность {Math.round(enemy.confidence * 100)}%)
      </p>
    </div>

    <div className="strike-draw__block">
      <h3>Варианты направления главного удара — после расчёта выбирается один</h3>
      {arrows.length === 0 && <p className="strike-draw__hint">Нанесите стрелки на карте (экран 2): от {MIN_STRIKE_ARROWS} до {MAX_STRIKE_ARROWS} вариантов.</p>}
      <ol className="strike-draw__variants">
        {arrows.map((arrow, index) => {
          const selected = arrow.id === selectedArrowId;
          const p = progress[arrow.id];
          const pct = p ? Math.round(p.fraction * 100) : 0;
          const own_notes = notes.filter((n) => n.arrowId === arrow.id);
          return <li key={arrow.id} className="strike-draw__variant" data-selected={selected} style={{ borderColor: color }}>
            <button type="button" className="strike-draw__pick" aria-pressed={selected} onClick={() => props.onSelect(arrow.id)}>
              <span className="strike-draw__dot" style={{ borderColor: color, color }}>{index + 1}</span>
              <span className="strike-draw__name" style={{ fontWeight: selected ? 700 : 400 }}>Вар. {index + 1}</span>
            </button>
            {stage === 'DRAW' && <button type="button" className="strike-draw__delete" aria-label={`Удалить Вар. ${index + 1}`} onClick={() => props.onDelete(arrow.id)}>×</button>}
            {(computing || p) && <div className="strike-draw__progress">
              <div role="progressbar" aria-label={`Вар. ${index + 1}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="strike-draw__strip">
                <i style={{ width: `${pct}%`, background: color }} />
              </div>
              {p && <span>{clock(p.modelAt)}</span>}
              {own_notes.length > 0 && <span className="strike-draw__note">{own_notes[own_notes.length - 1]!.text}</span>}
            </div>}
          </li>;
        })}
      </ol>
      {view.issues.length > 0 && <ul className="strike-draw__issues" role="alert">
        {view.issues.map((issue, i) => <li key={`${issue.arrowId}-${issue.code}-${i}`}>{issue.message}</li>)}
      </ul>}
    </div>

    {props.notice && <p role="status" className="strike-draw__notice">{props.notice}</p>}
    {props.error && <p role="alert" className="strike-draw__error">{props.error}</p>}
    {stage === 'RESULTS'
      ? <p role="status" className="strike-draw__done">Расчёт завершён — результаты на экране 3.</p>
      : <button type="button" className="strike-draw__compute" disabled={!canCompute} onClick={props.onCompute}>Просчитать</button>}
  </section>;
}
