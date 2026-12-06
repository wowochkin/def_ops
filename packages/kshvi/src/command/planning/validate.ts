import { insideSheet } from '../agents/geometry';
import { distanceKm } from '../operation/geo';
import type { LonLat, OperationState } from '../operation/types';
import { PLANNING } from './coefficients';
import { maneuversForeign } from './formation';
import { arrowLengthKm } from './geometry';
import type { ArrowIssue, StrikeArrow } from './types';

function midpoint(arrow: StrikeArrow): LonLat {
  const half = arrowLengthKm(arrow) / 2;
  let passed = 0;
  for (let i = 1; i < arrow.points.length; i++) {
    const a = arrow.points[i - 1]!;
    const b = arrow.points[i]!;
    const seg = distanceKm(a, b);
    if (passed + seg >= half && seg > 0) {
      const t = (half - passed) / seg;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    passed += seg;
  }
  return arrow.points[arrow.points.length - 1]!;
}

export function validateArrows(
  state: OperationState,
  sideId: string,
  arrows: readonly StrikeArrow[],
): readonly ArrowIssue[] {
  const issues: ArrowIssue[] = [];
  const { arrow: norm } = PLANNING;
  const bounds = state.initialMap?.bounds;
  const own = Object.values(state.units).filter(unit => unit.sideId === sideId && unit.personnel.strength > 0);

  arrows.forEach((arrow, index) => {
    const name = `Вариант ${index + 1}`;
    const add = (code: ArrowIssue['code'], message: string) => issues.push({ arrowId: arrow.id, code, message: `${name}: ${message}` });
    if (arrow.points.length < 2) add('ONE_POINT', 'у стрелки одна точка — нужны начало и конец');
    else if (arrowLengthKm(arrow) < norm.minLengthKm) add('TOO_SHORT', `стрелка короче ${norm.minLengthKm} км`);
    if (bounds && arrow.points.some(point => !insideSheet(point, bounds))) {
      add('OUTSIDE_SHEET', 'стрелка выходит за пределы листа карты');
    }
    const start = arrow.points[0];
    if (start) {
      const nearest = own.reduce((best, unit) => Math.min(best, distanceKm(start, unit.position)), Infinity);
      if (nearest > norm.maxStartFromOwnKm) {
        add('FAR_FROM_OWN', `начало стрелки дальше ${norm.maxStartFromOwnKm} км от своих войск`);
      } else if (arrow.points.length >= 2) {
        // Ударную группировку берут из сухопутных частей на связи, не занятых чужим манёвром, в пределах радиуса от начала.
        const free = own.filter(unit => (unit.service === 'GROUND' || unit.service === 'SPECIAL') && unit.comms !== 'LOST' && !maneuversForeign(state, unit));
        const closest = free.reduce((best, unit) => Math.min(best, distanceKm(start, unit.position)), Infinity);
        if (closest > PLANNING.formation.strikeRadiusKm) {
          const radius = PLANNING.formation.strikeRadiusKm;
          add('NO_STRIKE_GROUP', free.length === 0
            ? 'нет свободных сухопутных частей на связи — ударную группировку взять не из чего'
            : `у начала стрелки нет свободных сухопутных частей на связи в пределах ${radius} км (ближайшая — ${Math.round(closest)} км); начните стрелку ближе к своим войскам`);
        }
      }
    }
  });

  for (let i = 0; i < arrows.length; i++) {
    for (let j = i + 1; j < arrows.length; j++) {
      const a = arrows[i]!;
      const b = arrows[j]!;
      if (a.points.length < 2 || b.points.length < 2) continue;
      const endsClose = distanceKm(a.points[a.points.length - 1]!, b.points[b.points.length - 1]!) < norm.duplicateKm;
      if (endsClose && distanceKm(midpoint(a), midpoint(b)) < norm.duplicateKm) {
        issues.push({ arrowId: a.id, code: 'DUPLICATE', message: `Вариант ${i + 1} почти совпадает с вариантом ${j + 1}` });
      }
    }
  }

  if (arrows.length > norm.maxVariants) {
    issues.push({ arrowId: arrows[norm.maxVariants]!.id, code: 'TOO_MANY', message: `Не больше ${norm.maxVariants} вариантов` });
  }
  return issues;
}
