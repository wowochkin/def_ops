import type { JSX } from 'react';
import { formatQuantity } from './language';

export function Quantity(props: Readonly<{ value: number | null; unit: string }>): JSX.Element {
  const kind = props.value === null ? 'unknown' : 'known';
  return (
    <span data-quantity={kind} data-unit={props.unit}>
      {formatQuantity(props.value, props.unit)}
    </span>
  );
}