import { useState, type ReactNode } from 'react';
import { ConductShell } from './shared/ConductShell';
import { LinkedPanels } from './shared/LinkedPanels';
import type { ConductCommands, ConductProjection } from './shared/types';
import { overviewProjection } from './shared/overviewProjection';
import { SynchronizedPanels } from '../replay/SynchronizedPanels';

const commands = [
  ['PAUSE', 'Пауза', 'остановка модельного времени без остановки фиксации астрономических фактов'],
  ['RESUME', 'Продолжить', 'возобновление модельного времени после серверного подтверждения'],
  ['JUMP', 'Скачок', 'расчёт интервала, обязательное утверждение и новый снимок'],
  ['PRIVATE_STOP', 'Частный отбой', 'остановка выбранной инстанции при продолжении мира'],
  ['GENERAL_STOP', 'Общий отбой', 'остановка всех инстанций и фиксация незавершённых событий'],
  ['COMPLETE', 'Завершение', 'итоговый снимок и материалы разбора без автоматического итогового балла'],
] as const;

function guideFor(state: string | undefined): { title: string; body: string } {
  switch (state) {
    case 'PAUSED':
      return {
        title: 'Сеанс на паузе',
        body: 'Подтвердите «Продолжить», чтобы снова пошло модельное время, либо «Завершение» для разбора.',
      };
    case 'COMPLETED':
      return {
        title: 'Сеанс завершён',
        body: 'Откройте вкладку «Разбор» для оценки. Новые критические команды уже не меняют мир.',
      };
    case 'ABORTED':
      return {
        title: 'Сеанс прерван',
        body: 'Официальное проведение остановлено. Дальше — разбор или архив по журналу команд.',
      };
    case 'ACTIVE':
      return {
        title: 'Что делать сейчас',
        body: 'Ведите учение по обстановке. «Пауза» останавливает модельное время, «Завершение» фиксирует итог для разбора. Каждая команда ждёт подтверждения сервера и попадает в ленту.',
      };
    default:
      return {
        title: 'Ход проведения',
        body: 'Откройте официальный сеанс или подтвердите критическую команду — сервер обновит ревизию мира и ленту.',
      };
  }
}

export function LeaderWorkspace({ projection, commands: commandBus, onExecute, onHandover, mapContent, domains, sessionState }: {
  projection?: ConductProjection;
  commands?: Pick<ConductCommands, 'executeCritical'>;
  onExecute?: (command: typeof commands[number][0]) => string | Promise<string>;
  onHandover?: () => void | Promise<void>;
  mapContent?: ReactNode;
  domains?: Record<string, unknown>;
  sessionState?: string;
}) {
  const [selected, setSelected] = useState<typeof commands[number] | null>(null);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const view = projection ?? overviewProjection;
  const leader = view.leader;
  const state = sessionState ?? view.live.state;
  const guide = guideFor(state);
  const stage = leader?.stage && view.speed ? `${leader.stage} · скорость ${view.speed}` : 'Нет данных';
  const jumpBlocked = selected?.[0] === 'JUMP';

  function execute(): void {
    if (!selected || busy || jumpBlocked) return;
    setBusy(true);
    setError('');
    try {
      const outcome = selected[0] === 'RESUME'
        ? onExecute?.(selected[0]) ?? 'Команда не отправлялась: требуется серверное подтверждение'
        : commandBus?.executeCritical(selected[0]) ?? onExecute?.(selected[0]) ?? 'Команда не отправлялась: требуется серверное подтверждение';
      if (typeof outcome === 'string') { setResult(outcome); setBusy(false); return; }
      void outcome.then(setResult).catch(cause => setError(cause instanceof Error ? cause.message : 'Серверная команда не выполнена')).finally(() => setBusy(false));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Серверная команда не выполнена');
      setBusy(false);
    }
  }

  return <ConductShell title="Руководитель учения" projection={view} onHandover={onHandover}>
    <section className="kshvi-conduct-panel kshvi-conduct-guide" aria-label="Ход проведения">
      <h2>{guide.title}</h2>
      <p>{guide.body}</p>
      <p>Этап: {stage}</p>
      <p>Учебные вопросы: {leader?.trainingQuestions ?? 'управление, МТО, взаимодействие'}</p>
    </section>

    <section className="kshvi-conduct-panel" aria-label="Критические команды">
      <h2>Критические команды</h2>
      <div className="kshvi-command-row">{commands.map(command => <button type="button" key={command[0]} className={command[0].includes('STOP') || command[0] === 'COMPLETE' ? 'kshvi-danger' : ''} onClick={() => { setSelected(command); setResult(''); setError(''); }}>{command[1]}</button>)}</div>
      {selected && <div className="kshvi-confirmation">
        <p>Последствия: {selected[2]}</p>
        {jumpBlocked
          ? <p role="status">Скачок требует целевое время, расчёт и отдельное утверждение — команда не отправляется из этого экрана.</p>
          : <button type="button" className="kshvi-danger" disabled={busy} onClick={execute}>{busy ? 'Ждём сервер…' : `Подтвердить: ${selected[1]}`}</button>}
      </div>}
      {result && <p role="status">Фактический результат: {result}</p>}
      {error && <p role="alert">{error}</p>}
    </section>

    <LinkedPanels mapTitle="Общая служебная карта" events={view.events} live={view.live} mapContent={mapContent} />

    {domains && Object.keys(domains).length > 0 && <section className="kshvi-conduct-panel" aria-label="Домены мира сеанса">
      <h2>Домены мира сеанса</h2>
      <SynchronizedPanels domains={domains} sequence={Number.parseInt(view.officialOperationalAt.replace(/\D+/g, ''), 10) || 0} />
    </section>}

    <div className="kshvi-conduct-grid">
      <section className="kshvi-conduct-panel"><h2>Отклонения и просрочки</h2><p>{leader?.deviations ?? 'Нет данных'}</p></section>
      <section className="kshvi-conduct-panel"><h2>Очередь на утверждение</h2><p>{leader?.approvalQueue ?? 'Нет данных'}</p></section>
      <section className="kshvi-conduct-panel"><h2>Состояние участников и связи</h2><p>{leader?.stateSummary ?? 'Нет данных'}</p></section>
      <section className="kshvi-conduct-panel"><h2>Сводка исполнения целей</h2><p>{leader?.goalSummary ?? 'Нет данных'}</p></section>
    </div>
  </ConductShell>;
}
