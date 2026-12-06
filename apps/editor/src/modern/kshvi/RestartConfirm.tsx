import type { JSX } from 'react';
import './restart-confirm.css';

/**
 * Предупреждение перед перезапуском операции. Своё, а не `window.confirm`: в окне приложения системный диалог
 * не показывается, и кнопка «Начать заново» молча ничего не делала.
 */
export function RestartConfirm(props: Readonly<{
  busy: boolean;
  error: string | null;
  onConfirm(): void;
  onCancel(): void;
}>): JSX.Element {
  return <div className="restart-confirm" role="alertdialog" aria-label="Начать операцию заново">
    <p>
      <strong>Начать операцию заново?</strong> Текущий сеанс будет прерван — его ход, стрелки и результаты останутся в учении,
      но продолжить его будет нельзя. Планирование начнётся с первых суток.
    </p>
    {props.error && <p role="alert" className="restart-confirm__error">{props.error}</p>}
    <div className="restart-confirm__buttons">
      <button type="button" className="restart-confirm__go" disabled={props.busy} onClick={props.onConfirm}>
        {props.busy ? 'Перезапускаем…' : 'Начать заново'}
      </button>
      <button type="button" disabled={props.busy} onClick={props.onCancel}>Отмена</button>
    </div>
  </div>;
}
