import type { JSX } from 'react';
import type { StrikeState } from './strike-sync';

const CLASS_LABELS: Readonly<Record<string, string>> = {
  COMBAT: 'Боевые', SUPPLY: 'Обеспечение', COMMAND_POST: 'Пункты управления', UNKNOWN: 'Не опознано',
};

function clock(modelAt: string): string {
  const t = new Date(modelAt);
  return Number.isNaN(t.getTime()) ? modelAt : `${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`;
}

/** Экран 3, этапы нанесения и расчёта: противник по оценке разведки и ход расчёта вариантов. */
export function StrikeEnemyPanel(props: Readonly<{ state: StrikeState }>): JSX.Element {
  const { state } = props;
  const view = state.view;
  if (!view) return <section className="strike-enemy"><p role="status">Загружаем планирование…</p></section>;
  const enemy = view.enemy;
  const arrows = view.record.arrows;
  const computing = state.stage === 'COMPUTING';
  return <section className="strike-enemy" aria-label="Противник — оценка разведки">
    <h1>Противник — оценка разведки</h1>
    <p className="strike-enemy__note">Это оценка разведки, а не достоверные данные: противник может быть сильнее или слабее.</p>
    <div className="strike-enemy__potential">
      <span>Боевой потенциал (оценка разведки)</span>
      <strong>{Math.round(enemy.potential.low)}–{Math.round(enemy.potential.high)}</strong>
      <span>середина {Math.round(enemy.potential.mid)} · достоверность {Math.round(enemy.confidence * 100)}%</span>
    </div>
    {enemy.units !== undefined && <p>Обнаружено частей (оценка разведки): {enemy.units}</p>}
    <h2>По классам (оценка разведки)</h2>
    <ul className="strike-enemy__classes">
      {Object.entries(enemy.byClass).map(([key, value]) => <li key={key}><span>{CLASS_LABELS[key] ?? key}</span><span>{Math.round(value)}</span></li>)}
    </ul>
    {computing && <>
      <h2>Ход расчёта</h2>
      <ol className="strike-enemy__feed" aria-label="Ход расчёта">
        {arrows.map((arrow, index) => {
          const p = state.progress[arrow.id];
          const pct = p ? Math.round(p.fraction * 100) : 0;
          const own = state.notes.filter((n) => n.arrowId === arrow.id);
          return <li key={arrow.id}>
            <strong>Вар. {index + 1}</strong>
            <div role="progressbar" aria-label={`Вар. ${index + 1}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="strike-draw__strip"><i style={{ width: `${pct}%` }} /></div>
            {p && <span>{clock(p.modelAt)}</span>}
            <ul>{own.map((n, i) => <li key={`${n.at}-${i}`}>{n.text}</li>)}</ul>
          </li>;
        })}
      </ol>
    </>}
  </section>;
}
