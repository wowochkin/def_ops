import { useEffect, useRef, useState, type JSX } from 'react';
import { AccessibleCommandDialog } from '../../shared/AccessibleCommandDialog';
import type { CommandPotential } from '../../kshvi-api';
import { PotentialBreakdown } from '../../strike/PotentialBreakdown';

const POLL_MS = 10_000;

const CLASS_LABELS: Readonly<Record<keyof CommandPotential['enemy']['byClass'], string>> = {
  COMBAT: 'Боевые части', SUPPLY: 'Тыловые части', COMMAND_POST: 'Пункты управления', UNKNOWN: 'Класс не определён',
};

type GroupId = 'SIDE' | 'STRIKE' | 'ECHELON';
const GROUP_LABELS: Readonly<Record<GroupId, string>> = { SIDE: 'Вся сторона', STRIKE: 'Ударная группировка', ECHELON: 'Второй эшелон' };

const ru = (value: number, digits = 1): string => value.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Опрос раз в 10 с, пока плитка на экране и вкладка браузера видна; ошибка не затирает последнее значение. */
function usePotential(load: (signal: AbortSignal) => Promise<CommandPotential | null>): CommandPotential | null {
  const [state, setState] = useState<CommandPotential | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const once = (): void => {
      if (document.hidden) return;
      controller.current?.abort();
      const own = new AbortController();
      controller.current = own;
      load(own.signal).then(
        result => { if (!own.signal.aborted && result) setState(result); },
        () => undefined,
      );
    };
    once();
    const timer = window.setInterval(once, POLL_MS);
    document.addEventListener('visibilitychange', once);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', once); controller.current?.abort(); };
  }, [load]);
  return state;
}

export function PotentialTile(props: Readonly<{ load(signal: AbortSignal): Promise<CommandPotential | null> }>): JSX.Element | null {
  const data = usePotential(props.load);
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<GroupId>('SIDE');
  if (!data) return null;
  const { own, enemy, ratio, groups } = data;
  const shown = group === 'STRIKE' && groups ? groups.strike : group === 'ECHELON' && groups ? groups.secondEchelon : own;
  const known = enemy.units > 0;
  const scale = Math.max(own.total, enemy.potential.high, 1);
  const pct = (value: number): string => `${Math.min(100, Math.round(value / scale * 100))}%`;
  return (
    <>
      <button
        type="button"
        className="ind-dash-tile ind-potential"
        data-testid="potential-tile"
        data-tile="POTENTIAL"
        data-span-rows="3"
        style={{ ['--tile-color' as string]: '#4f8fe8' }}
        aria-label="Боевой потенциал: открыть развёртку"
        onClick={() => { setGroup('SIDE'); setOpen(true); }}
      >
        <header className="ind-dash-tile__head"><h2>Боевой потенциал</h2></header>
        <div>Свои <b>{ru(own.total)}</b></div>
        <div className="ind-potential__bar"><i data-side="own" style={{ width: pct(own.total) }} /></div>
        {known ? (
          <>
            <div>Противник по оценке разведки <b>{ru(enemy.potential.low, 0)}–{ru(enemy.potential.high, 0)}</b></div>
            <div className="ind-potential__bar"><i data-side="enemy" style={{ width: pct(enemy.potential.mid) }} /></div>
            <div className="ind-potential__note">достоверность сведений {Math.round(enemy.confidence * 100)}%</div>
          </>
        ) : (
          <div>Противник: <b>сведений нет</b></div>
        )}
        {ratio !== null && known && <div>На направлении удара: <b>{ru(ratio)} : 1</b></div>}
        <footer className="ind-dash-tile__foot"><span className="ind-dash-tile__more">Развёртка →</span></footer>
      </button>
      {open && (
        <AccessibleCommandDialog
          title="Боевой потенциал"
          description="Как рассчитан потенциал своей стороны сейчас и что известно о противнике."
          confirmLabel="Закрыть"
          cancelLabel="Закрыть"
          hideConfirm
          onConfirm={() => setOpen(false)}
          onCancel={() => setOpen(false)}
        >
          {groups && (
            <div className="ind-potential__groups" role="group" aria-label="Группа">
              {(Object.keys(GROUP_LABELS) as GroupId[]).map(id => (
                <button key={id} type="button" aria-pressed={group === id} onClick={() => setGroup(id)}>{GROUP_LABELS[id]}</button>
              ))}
            </div>
          )}
          <PotentialBreakdown start={null} end={shown} moment="end" single />
          <section className="ind-potential__enemy" aria-label="Противник по оценке разведки">
            <h3>Противник по оценке разведки</h3>
            {known ? (
              <>
                <p>Потенциал {ru(enemy.potential.low, 0)}–{ru(enemy.potential.high, 0)} (середина {ru(enemy.potential.mid, 0)}), достоверность сведений {Math.round(enemy.confidence * 100)}%.</p>
                <ul>
                  {(Object.keys(CLASS_LABELS) as Array<keyof typeof CLASS_LABELS>).filter(key => enemy.byClass[key] > 0)
                    .map(key => <li key={key}>{CLASS_LABELS[key]}: {enemy.byClass[key]}</li>)}
                </ul>
              </>
            ) : <p>Сведений нет.</p>}
          </section>
        </AccessibleCommandDialog>
      )}
    </>
  );
}
