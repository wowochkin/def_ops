import type { JSX } from 'react';
import type { PotentialBreakdown as Breakdown } from '@def-ops/kshvi/command';

export const WEAPON_CLASS_LABELS: Readonly<Record<string, string>> = {
  TANK: 'Танки', IFV: 'БМП', APC: 'БТР', ARTILLERY: 'Артиллерия', MLRS: 'РСЗО', ATGM: 'ПТРК', SPAAG: 'ЗСУ',
  SAM: 'ЗРК', UAV: 'Беспилотники', ATTACK_AIRCRAFT: 'Штурмовая авиация', BOMBER: 'Бомбардировщики',
  FIGHTER: 'Истребители', HELICOPTER: 'Вертолёты', COMMAND: 'Командная техника', TRANSPORT: 'Транспорт', OTHER: 'Прочее',
};

const CORRECTIONS: ReadonlyArray<readonly [keyof Breakdown['corrections'], string]> = [
  ['morale', 'МПС'], ['supply', 'Боеприпасы и горючее'], ['comms', 'Связь'], ['fatigue', 'Усталость'],
];

const num = (v: number, digits = 1) => v.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits });

type ClassRow = { weaponClass: string; ready: number; contribution: number };

function byClass(b: Breakdown): Map<string, ClassRow> {
  const map = new Map<string, ClassRow>();
  for (const r of b.rows) {
    const row = map.get(r.weaponClass) ?? { weaponClass: r.weaponClass, ready: 0, contribution: 0 };
    row.ready += r.ready;
    row.contribution += r.contribution;
    map.set(r.weaponClass, row);
  }
  return map;
}

/** Развёртка боевого потенциала одной группы: по классам, поправки по шагам, итог и разница начала и конца. */
export function PotentialBreakdown(props: Readonly<{
  start: Breakdown | null;
  end: Breakdown | null;
  /** Какой момент показан в столбцах «коэффициент» и «вклад». */
  moment: 'start' | 'end';
}>): JSX.Element {
  const { start, end, moment } = props;
  const shown = moment === 'start' ? start : end;
  if (!shown) return <p role="status">Нет данных для развёртки</p>;
  const before = start ? byClass(start) : new Map<string, ClassRow>();
  const after = end ? byClass(end) : new Map<string, ClassRow>();
  const current = byClass(shown);
  const classes = [...new Set([...before.keys(), ...after.keys()])].filter((k) => current.has(k) || before.has(k) || after.has(k));
  const weaponsSum = shown.rows.reduce((a, r) => a + r.contribution, 0);
  const change = start && end && start.total > 0 ? Math.round((end.total - start.total) / start.total * 100) : null;
  return <table className="potential" aria-label="Развёртка боевого потенциала">
    <thead><tr><th>Класс</th><th>В строю (начало → конец)</th><th>Коэффициент</th><th>Вклад</th></tr></thead>
    <tbody>
      {classes.map((key) => {
        const c = current.get(key);
        const coefficient = c && c.ready > 0 ? c.contribution / c.ready : null;
        return <tr key={key}>
          <td>{WEAPON_CLASS_LABELS[key] ?? key}</td>
          <td>{before.get(key)?.ready ?? 0} → {after.get(key)?.ready ?? 0}</td>
          <td>{coefficient === null ? '—' : num(coefficient, 2)}</td>
          <td>{c ? num(c.contribution) : '—'}</td>
        </tr>;
      })}
      <tr>
        <td>Личный состав</td>
        <td>{start ? num(start.personnel.strength / 1000) : '—'} → {end ? num(end.personnel.strength / 1000) : '—'} тыс.</td>
        <td>{num(shown.personnel.coefficientPer1000, 2)}</td>
        <td>{num(shown.personnel.contribution)}</td>
      </tr>
      <tr><th scope="row">Сумма по вооружению и личному составу</th><td /><td /><td><strong>{num(weaponsSum + shown.personnel.contribution)}</strong></td></tr>
      {CORRECTIONS.map(([key, label]) => <tr key={key}>
        <td>× {label}</td><td /><td /><td>×{num(shown.corrections[key], 2)}</td>
      </tr>)}
      <tr><th scope="row">Боевой потенциал</th><td /><td /><td><strong>{num(shown.total)}</strong></td></tr>
    </tbody>
    <tfoot><tr><td colSpan={4}>
      {start && end
        ? <>Начало → конец суток: {num(start.total)} → {num(end.total)}{change === null ? '' : ` (${change > 0 ? '+' : ''}${change}%)`}</>
        : 'Разница начала и конца суток не определена'}
    </td></tr></tfoot>
  </table>;
}
