import type { CommandUnit } from '../operation/types';
import { COMMAND_MORALE } from './coefficients';

export function moraleRefusalText(units: readonly CommandUnit[]): string {
  const { threshold } = COMMAND_MORALE.refusal;
  const parts = units.map(unit => `«${unit.name}» ${Math.round(unit.morale!)} %`);
  return `Отказ от выполнения задачи из-за МПС: ${parts.join(', ')} (порог ${threshold} %)`;
}