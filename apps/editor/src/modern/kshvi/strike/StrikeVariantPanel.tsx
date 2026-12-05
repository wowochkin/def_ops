import { useEffect, useState, type JSX } from 'react';
import type { VariantResult } from '@def-ops/kshvi/command';
import type { CommandBus } from '../command/command-bus';
import type { PlanningFormation, PlanningUnitRef } from '../kshvi-api';
import { PotentialBreakdown } from './PotentialBreakdown';
import { effortDirectionName } from './strike-map-features';
import type { StrikeState } from './strike-sync';
import './strike-window.css';

type Side = 'own' | 'enemy';
type Moment = 'start' | 'end';
type Group = 'side' | 'enemySide' | 'strike' | 'secondEchelon' | 'defense';

const GROUPS: Readonly<Record<Side, ReadonlyArray<readonly [Group, string]>>> = {
  own: [['side', 'Вся сторона'], ['strike', 'Ударная группировка'], ['secondEchelon', 'Второй эшелон']],
  enemy: [['enemySide', 'Вся сторона'], ['defense', 'Оборона на направлении']],
};

function isResult(o: unknown): o is VariantResult {
  return typeof o === 'object' && o !== null && 'breakdowns' in o;
}

function clock(at: string): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? at : `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

const LONG_LIST = 4;

function Units(props: Readonly<{ title: string; units: readonly PlanningUnitRef[] }>): JSX.Element {
  return <div className="strike-variant__card" data-long={props.units.length > LONG_LIST}>
    <h3>{props.title}</h3>
    {props.units.length === 0 ? <p>—</p> : <ul>{props.units.map((u) => <li key={u.id}>{u.name}</li>)}</ul>}
  </div>;
}

/** Экран 3 в результатах: вариант подробно, развёртка потенциала, принятие. */
export function StrikeVariantPanel(props: Readonly<{ state: StrikeState; bus: CommandBus }>): JSX.Element {
  const { state, bus } = props;
  const view = state.view;
  const outcomes = view?.record.results ?? [];
  const arrows = view?.record.arrows ?? [];
  const outcome = outcomes.find((o) => o.arrowId === state.selectedArrowId) ?? null;
  const arrowId = outcome?.arrowId ?? null;
  const index = arrows.findIndex((a) => a.id === arrowId);
  const result = outcome && isResult(outcome) ? outcome : null;
  const failed = outcome && !isResult(outcome) ? outcome.failed : null;
  const formation: PlanningFormation | undefined = arrowId ? view?.formations[arrowId] : undefined;

  const [side, setSide] = useState<Side>('own');
  const [moment, setMoment] = useState<Moment>('end');
  const [group, setGroup] = useState<Group>('side');
  const rowId = state.breakdown?.rowId;
  const requestKey = state.breakdown ? (state.breakdown.seq ?? `${state.breakdown.arrowId}|${rowId ?? ''}`) : null;
  useEffect(() => {
    if (!rowId) return;
    const nextSide: Side | null = rowId.startsWith('pot.enemy.') ? 'enemy' : rowId.startsWith('pot.own.') ? 'own' : null;
    if (nextSide) { setSide(nextSide); setGroup(GROUPS[nextSide][0]![0]); }
    if (rowId.endsWith('.start')) setMoment('start');
    else if (rowId.endsWith('.end')) setMoment('end');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  if (!view || outcomes.length === 0) return <section className="strike-variant"><p role="status" className="strike-variant__empty">Нет результатов расчёта</p></section>;
  if (!outcome) return <section className="strike-variant"><p role="status" className="strike-variant__empty">Выберите вариант на экране 1 или 2</p></section>;
  const groups = GROUPS[side];
  const activeGroup = groups.some(([g]) => g === group) ? group : groups[0]![0];
  const accept = state.accept ?? { busy: false, error: null };
  const alreadyAccepted = !!view.record.acceptedArrowId && !accept.accepted;
  const label = `Вар. ${index + 1}`;
  const effort = result?.mainEffort ?? null;
  const guessed = result?.rows['enemy.guessed'];
  const direction = result ? effortDirectionName(result) : null;

  return <section className="strike-variant" aria-label="Вариант подробно">
    <div className="strike-variant__head">
      <h1>{label}</h1>
    </div>
    {failed !== null
      ? <p role="alert" className="strike-variant__failed">Вариант не рассчитан: {failed}</p>
      : <>
        <section className="strike-variant__plan" aria-label="Замысел варианта">
          <h2>Замысел варианта</h2>
          <div className="strike-variant__cards">
            <Units title="Ударная группировка" units={formation?.strike ?? []} />
            <Units title="Второй эшелон" units={formation?.echelon ?? []} />
            <Units title="Резерв" units={formation?.reserve ?? []} />
            <Units title="Огневая подготовка" units={formation?.fires ?? []} />
          </div>
        </section>
        <section className="strike-variant__defense" aria-label="Оборона">
          <h2>Оборона</h2>
          {effort
            ? <>
              <p className="strike-variant__effort">Основные усилия: <strong>{direction ?? 'не определены'}</strong></p>
              {guessed && <p className="strike-variant__guess">Угадала удар: <strong>{guessed}</strong></p>}
              <ul>{effort.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
            </>
            : <p>Данных о решении обороны нет.</p>}
        </section>
        <section className="strike-variant__day" aria-label="Ход суток">
          <h2>Ход суток</h2>
          <ol className="strike-variant__timeline">
            {(result?.timeline ?? []).map((t, i) => <li key={i}><time>{clock(t.at)}</time><span>{t.text}</span></li>)}
          </ol>
        </section>
        <section className="strike-variant__breakdown" aria-label="Развёртка боевого потенциала">
          <h2>Развёртка боевого потенциала</h2>
          <div className="strike-variant__switches">
            <div role="group" aria-label="Сторона">
              <button type="button" aria-pressed={side === 'own'} onClick={() => { setSide('own'); setGroup('side'); }}>Наши силы</button>
              <button type="button" aria-pressed={side === 'enemy'} onClick={() => { setSide('enemy'); setGroup('enemySide'); }}>Противник</button>
            </div>
            <div role="group" aria-label="Группа">
              {groups.map(([g, title]) => <button key={g} type="button" aria-pressed={activeGroup === g} onClick={() => setGroup(g)}>{title}</button>)}
            </div>
            <div role="group" aria-label="Момент">
              <button type="button" aria-pressed={moment === 'start'} onClick={() => setMoment('start')}>Начало суток</button>
              <button type="button" aria-pressed={moment === 'end'} onClick={() => setMoment('end')}>Конец суток</button>
            </div>
          </div>
          <PotentialBreakdown
            start={result?.breakdowns.start[activeGroup] ?? null}
            end={result?.breakdowns.end[activeGroup] ?? null}
            moment={moment}
          />
        </section>
      </>}
    {accept.error && <p role="alert" className="strike-variant__error">{accept.error}</p>}
    <footer className="strike-variant__footer">
      <button type="button" className="strike-variant__accept" disabled={failed !== null || accept.busy || alreadyAccepted}
        onClick={() => arrowId && bus.send({ type: 'strikeAccept', arrowId })}>
        {accept.accepted ? 'Открыть Проведение' : 'Принять вариант и начать КШВИ'}
      </button>
    </footer>
  </section>;
}
