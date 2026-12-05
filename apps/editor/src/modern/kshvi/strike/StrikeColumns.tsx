import type { JSX } from 'react';
import { VARIANT_ROWS, type VariantRow } from '@def-ops/kshvi/command';
import type { PlanningOutcome, PlanningView } from '../kshvi-api';

const POTENTIAL_GROUP = 'Боевой потенциал';

function failedOf(outcome: PlanningOutcome | undefined): string | null {
  return outcome && 'failed' in outcome ? outcome.failed : null;
}

function valueOf(outcome: PlanningOutcome | undefined, rowId: string): number | string | null {
  return outcome && 'rows' in outcome ? outcome.rows[rowId] ?? null : null;
}

function format(value: number | string | null): string {
  if (value === null) return '—';
  return typeof value === 'number' ? value.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) : value;
}

/** Экран 1, этап результатов: колонка на вариант, строки по группам; лучшее подсвечено, выбор — за оператором. */
export function StrikeColumns(props: Readonly<{
  view: PlanningView;
  selectedArrowId: string | null;
  onSelect(arrowId: string): void;
  onBreakdown(rowId: string): void;
}>): JSX.Element {
  const { view, selectedArrowId } = props;
  const { arrows, results, summary, best } = view.record;
  const outcomes = arrows.map((arrow) => results?.find((r) => r.arrowId === arrow.id));

  const rows = VARIANT_ROWS.filter((row) => outcomes.some((o) => valueOf(o, row.id) !== null));
  const groups: { title: string; rows: VariantRow[] }[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.title === row.group) last.rows.push(row);
    else groups.push({ title: row.group, rows: [row] });
  }
  const failed = outcomes.map(failedOf);

  return <section className="strike-columns" aria-label="Сравнение вариантов">
    <p role="status" className="strike-columns__summary">
      <span>Расчёт завершён.</span> {summary && <strong>{summary}</strong>}
    </p>
    <div className="strike-columns__head" style={{ gridTemplateColumns: `repeat(${arrows.length}, minmax(0, 1fr))` }}>
      {arrows.map((arrow, index) => {
        const selected = arrow.id === selectedArrowId;
        return <button key={arrow.id} type="button" className="strike-columns__pick" aria-pressed={selected} data-selected={selected}
          onClick={() => props.onSelect(arrow.id)}>
          <span className="strike-columns__badge">{index + 1}</span>
          <span style={{ fontWeight: selected ? 700 : 400 }}>Вар. {index + 1}</span>
          {failed[index] && <span className="strike-columns__failed">не рассчитан</span>}
        </button>;
      })}
    </div>
    {failed.some((f) => f) && <ul className="strike-columns__reasons">
      {arrows.map((arrow, index) => failed[index] && <li key={arrow.id}>Вар. {index + 1}: {failed[index]}</li>)}
    </ul>}
    {groups.map((group) => <div key={group.title} className="strike-columns__group">
      <h3>{group.title}</h3>
      <table>
        <tbody>
          {group.rows.map((row) => <tr key={row.id} title={row.hint}>
            <th scope="row">
              {group.title === POTENTIAL_GROUP
                ? <button type="button" className="strike-columns__row-open" title="Развёртка расчёта — на экране 3" onClick={() => props.onBreakdown(row.id)}>{row.title}</button>
                : row.title}
              {row.unit && <small> {row.unit}</small>}
            </th>
            {arrows.map((arrow, index) => {
              const isBest = (best?.[row.id] ?? []).includes(arrow.id);
              return <td key={arrow.id} data-best={isBest} data-selected={arrow.id === selectedArrowId}>
                {failed[index] ? '—' : format(valueOf(outcomes[index], row.id))}
              </td>;
            })}
          </tr>)}
        </tbody>
      </table>
    </div>)}
  </section>;
}
