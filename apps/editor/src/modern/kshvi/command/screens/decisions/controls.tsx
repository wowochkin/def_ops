import type { JSX, ReactNode } from 'react';
import { Quantity } from '../../Quantity';
import { formatQuantity } from '../../language';
import './decisions.css';

export function Chips<T extends string>(props: {
  label: string;
  value: T | null;
  options: readonly Readonly<{ id: T; label: string; hint?: string; disabled?: boolean }>[];
  onChange(id: T): void;
  disabled?: boolean;
}): JSX.Element {
  return (
    <div className="kshvi-command-decisions kshvi-dec-chips-wrap">
      <span className="kshvi-dec-range-label">{props.label}</span>
      <div className="kshvi-dec-chips" role="group" aria-label={props.label}>
        {props.options.map(option => (
          <button
            key={option.id}
            type="button"
            className="kshvi-dec-chip"
            aria-pressed={props.value === option.id}
            disabled={props.disabled || option.disabled}
            title={option.hint}
            onClick={() => props.onChange(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function RangeField(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  valueText?(v: number): string;
  marks?: readonly Readonly<{
    at: number;
    label: string;
    tone: 'checkpoint' | 'deadline' | 'irreversible' | 'bound';
  }>[];
  onChange(v: number): void;
  disabled?: boolean;
}): JSX.Element {
  const valueText = props.valueText?.(props.value) ?? formatQuantity(props.value, props.unit);
  return (
    <div className="kshvi-command-decisions kshvi-dec-range">
      <label className="kshvi-dec-range-label">
        {props.label}: <Quantity value={props.value} unit={props.unit} />
        <input
          type="range"
          min={props.min}
          max={props.max}
          step={props.step}
          value={props.value}
          disabled={props.disabled}
          aria-valuetext={valueText}
          onChange={event => props.onChange(Number(event.currentTarget.value))}
        />
      </label>
      {props.marks && props.marks.length > 0 && (
        <ul className="kshvi-dec-section-meta" aria-hidden="true">
          {props.marks.map(mark => (
            <li key={`${mark.at}-${mark.label}`}>{mark.label}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Stepper(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange(v: number): void;
  disabled?: boolean;
}): JSX.Element {
  const dec = () => props.onChange(Math.max(props.min, props.value - 1));
  const inc = () => props.onChange(Math.min(props.max, props.value + 1));
  return (
    <div className="kshvi-command-decisions kshvi-dec-stepper">
      <span className="kshvi-dec-range-label">{props.label}</span>
      <button type="button" aria-label={`Уменьшить ${props.label}`} disabled={props.disabled || props.value <= props.min} onClick={dec}>
        −
      </button>
      <output aria-live="polite">
        <Quantity value={props.value} unit={props.unit} />
      </output>
      <button type="button" aria-label={`Увеличить ${props.label}`} disabled={props.disabled || props.value >= props.max} onClick={inc}>
        +
      </button>
    </div>
  );
}

export function Bar(props: { label: string; value: number | null; unit: string }): JSX.Element {
  const value = props.value;
  const unknown = value === null;
  const pct = unknown ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className="kshvi-command-decisions kshvi-dec-bar">
      <span className="kshvi-dec-range-label">
        {props.label}:{' '}
        {unknown
          ? <Quantity value={null} unit={props.unit} />
          : <Quantity value={value} unit={props.unit} />}
      </span>
      {!unknown && (
        <div className="kshvi-dec-bar-track" aria-hidden="true">
          <div className="kshvi-dec-bar-fill" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

export function Badge(props: { tone: 'new' | 'urgent' | 'dead' | 'info'; children: ReactNode }): JSX.Element {
  return <span className={`kshvi-dec-badge kshvi-dec-badge--${props.tone}`}>{props.children}</span>;
}