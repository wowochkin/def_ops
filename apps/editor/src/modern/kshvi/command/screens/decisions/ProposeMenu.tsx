import type { EscalationReason } from '@def-ops/kshvi/command';
import { useEffect, useMemo, useState, type JSX } from 'react';
import './decisions.css';
import { ESCALATION_REASON_LABELS } from './model/labels';
import { ESCALATION_REASON_ORDER } from './model/decision-actions';

export function ProposeMenu(props: {
  suggested: readonly EscalationReason[];
  forced: readonly EscalationReason[];
  onSubmit(reasons: readonly EscalationReason[]): void;
  onCancel(): void;
}): JSX.Element {
  const initial = useMemo(
    () => new Set<EscalationReason>([...props.forced, ...props.suggested]),
    [props.forced, props.suggested],
  );
  const [checked, setChecked] = useState<Set<EscalationReason>>(() => new Set(initial));
  const forcedSet = useMemo(() => new Set(props.forced), [props.forced]);

  useEffect(() => {
    setChecked(new Set([...props.forced, ...props.suggested]));
  }, [props.forced, props.suggested]);

  const toggle = (reason: EscalationReason) => {
    if (forcedSet.has(reason)) return;
    setChecked(prev => {
      const next = new Set(prev);
      if (next.has(reason)) next.delete(reason);
      else next.add(reason);
      return next;
    });
  };

  const submitEnabled = checked.size > 0;

  const submit = () => {
    if (!submitEnabled) return;
    const reasons = ESCALATION_REASON_ORDER.filter(reason => checked.has(reason));
    props.onSubmit(reasons);
  };

  return (
    <div className="kshvi-command-decisions kshvi-dec-menu" data-testid="propose-menu">
      <fieldset className="kshvi-dec-menu-field">
        <legend>Основания передачи</legend>
        <ul className="kshvi-dec-escalation-list">
          {ESCALATION_REASON_ORDER.map(reason => (
            <li key={reason}>
              <label className="kshvi-dec-escalation-row">
                <input
                  type="checkbox"
                  checked={checked.has(reason)}
                  disabled={forcedSet.has(reason)}
                  onChange={() => toggle(reason)}
                />
                <span>{ESCALATION_REASON_LABELS[reason]}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div className="kshvi-dec-menu-actions">
        <button type="button" className="kshvi-dec-primary" disabled={!submitEnabled} onClick={submit}>
          Передать командующему
        </button>
        <button type="button" className="kshvi-dec-chip" onClick={props.onCancel}>
          Отмена
        </button>
      </div>
    </div>
  );
}