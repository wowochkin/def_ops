import type { RejectReason } from '@def-ops/kshvi/command';
import { useState, type JSX } from 'react';
import './decisions.css';
import { REJECT_REASON_LABELS } from './model/labels';

const REJECT_REASONS = Object.keys(REJECT_REASON_LABELS) as RejectReason[];

export function RejectMenu(props: {
  onSubmit(reason: RejectReason): void;
  onCancel(): void;
}): JSX.Element {
  const [selected, setSelected] = useState<RejectReason | null>(null);

  return (
    <div className="kshvi-command-decisions kshvi-dec-menu" data-testid="reject-menu">
      <fieldset className="kshvi-dec-menu-field">
        <legend>Причина отклонения</legend>
        <ul className="kshvi-dec-escalation-list">
          {REJECT_REASONS.map(reason => (
            <li key={reason}>
              <label className="kshvi-dec-escalation-row">
                <input
                  type="radio"
                  name="reject-reason"
                  checked={selected === reason}
                  onChange={() => setSelected(reason)}
                />
                <span>{REJECT_REASON_LABELS[reason]}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div className="kshvi-dec-menu-actions">
        <button
          type="button"
          className="kshvi-dec-primary"
          disabled={selected === null}
          onClick={() => selected !== null && props.onSubmit(selected)}
        >
          Отклонить
        </button>
        <button type="button" className="kshvi-dec-chip" onClick={props.onCancel}>
          Отмена
        </button>
      </div>
    </div>
  );
}