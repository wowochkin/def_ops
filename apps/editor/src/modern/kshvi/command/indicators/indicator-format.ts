import {
  formatQuantityParts,
  formatSignedDelta,
} from '../language';

export { formatNumberPart, formatQuantity, formatQuantityParts } from '../language';

export function formatIndicatorValue(value: number | null, unit: string): Readonly<{ text: string; unit: string }> {
  return formatQuantityParts(value, unit);
}

export const formatDelta = formatSignedDelta;