import type { JSX, ReactNode } from 'react';
import { SHEET_H, SHEET_W, type SheetPlot } from './model/ai-plot';

export function AiSheet(props: Readonly<{
  phase: 'drawing' | 'ready' | 'down';
  plot: SheetPlot;
}>): JSX.Element {
  const parked = props.phase === 'down';
  const status = props.phase === 'drawing'
    ? 'Модель собирает решение по своим силам и сведениям о противнике'
    : props.phase === 'ready'
      ? props.plot.title
      : 'Модель не собрала решение';
  const arrow = props.plot.arrow;
  return (
    <div
      className={parked ? 'kshvi-ai-sheet is-parked' : props.phase === 'ready' ? 'kshvi-ai-sheet is-ready' : 'kshvi-ai-sheet'}
      data-testid="ai-decision-sheet"
      data-phase={props.phase}
    >
      <p className="kshvi-ai-sr" role="status">{status}</p>
      <svg viewBox={`0 0 ${SHEET_W} ${SHEET_H}`} aria-hidden="true">
        {Array.from({ length: 24 }, (_, index) => (
          <line
            key={`v${index}`}
            x1={36 + index * 48}
            y1="12"
            x2={36 + index * 48}
            y2="156"
            stroke="#385157"
            strokeWidth="1"
          />
        ))}
        {Array.from({ length: 4 }, (_, index) => (
          <line
            key={`h${index}`}
            x1="12"
            y1={24 + index * 36}
            x2="1188"
            y2={24 + index * 36}
            stroke="#385157"
            strokeWidth="1"
          />
        ))}
        <text x="20" y="22" fill="#f4c87d" fontSize="15">{props.plot.title}</text>
        {props.plot.marks.map((mark, index) => mark.kind === 'own' ? (
          <rect key={`o${index}`} className="kshvi-ai-own" x={mark.x - 7} y={mark.y - 7} width="14" height="14" fill="#56b4e9" />
        ) : (
          <path
            key={`e${index}`}
            className="kshvi-ai-enemy"
            d={`M ${mark.x} ${mark.y - 8} L ${mark.x + 8} ${mark.y} L ${mark.x} ${mark.y + 8} L ${mark.x - 8} ${mark.y} Z`}
            fill="#cc79a7"
          />
        ))}
        {arrow && (
          <>
            <path
              d={`M ${arrow.x1} ${arrow.y1} L ${arrow.x2} ${arrow.y2}`}
              fill="none"
              stroke="#56b4e9"
              strokeOpacity="0.35"
              strokeWidth="6"
              strokeLinecap="round"
            />
            <path
              className="kshvi-ai-stroke"
              d={`M ${arrow.x1} ${arrow.y1} L ${arrow.x2} ${arrow.y2}`}
              pathLength={100}
              fill="none"
              stroke="#f4c87d"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <path className="kshvi-ai-head" d={arrow.head} fill="none" stroke="#f4c87d" strokeWidth="2.4" strokeLinejoin="round" />
          </>
        )}
        {props.plot.scale && (
          <>
            <line x1={props.plot.scale.x1} y1={props.plot.scale.y} x2={props.plot.scale.x2} y2={props.plot.scale.y} stroke="#e8f0eb" strokeWidth="2" />
            <text x={props.plot.scale.x1} y={props.plot.scale.y - 6} fill="#c8d8d3" fontSize="13">{props.plot.scale.label}</text>
          </>
        )}
      </svg>
    </div>
  );
}

export function AiSlip(props: Readonly<{ children: ReactNode }>): JSX.Element {
  return (
    <article className="kshvi-ai-slip" data-testid="ai-decision-slip">
      <div className="kshvi-ai-slip-rail" aria-hidden="true" />
      <div className="kshvi-ai-slip-body">{props.children}</div>
    </article>
  );
}
