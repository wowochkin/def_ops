import type { CommandDebriefResponse } from './debrief-client';
import { createRoot } from 'react-dom/client';
import { STAFF_AREA_LABELS, type StaffAreaId } from './debrief-package';
import { DebriefDecisions } from './DebriefDecisions';
import { DebriefTimeline } from './DebriefTimeline';
import '../../kshvi.css';
import './debrief.css';

declare global {
  interface Window {
    __debriefShot__?: CommandDebriefResponse;
  }
}

const response = window.__debriefShot__;
if (!response) {
  throw new Error('Нет данных разбора: задайте window.__debriefShot__');
}

const params = new URLSearchParams(location.search);
if (params.has('shot') || params.has('fit')) {
  document.body.classList.add('kshvi-debrief-shot-fit');
}

const { debrief } = response;

const root = document.getElementById('root');
if (!root) throw new Error('Нет #root');
createRoot(root).render(
  <div className="debrief-facilitator-shell">
    <header className="debrief-facilitator-toolbar">
      {response.openedAt ? <p>Разбор открыт комнате</p> : null}
    </header>
    <div className="debrief debrief--facilitator">
      {debrief.twoTeams ? (
        <section>
          <h2>Разрыв знаний сторон</h2>
          <table aria-label="Разрыв знаний сторон">
            <thead>
              <tr>
                <th>Сторона</th>
                <th>Известно</th>
                <th>Всего</th>
                <th>Доля ложных</th>
                <th>Средняя ошибка, км</th>
              </tr>
            </thead>
            <tbody>
              {debrief.twoTeams.knowledgeGap.map((row, index) => (
                <tr key={`${row.sideId}-${index}`}>
                  <td>{row.sideId}</td>
                  <td>{row.enemyKnown}</td>
                  <td>{row.enemyTotal}</td>
                  <td>{row.falseShare ?? 'неизвестно'}</td>
                  <td>{row.meanErrorKm ?? 'неизвестно'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <div className="debrief-facilitator-columns">
        {debrief.sides.map(side => (
          <div key={side.sideId} className="debrief-side-column" data-testid="debrief-side-column">
            <h2>Сторона {side.sideId}</h2>
            <DebriefTimeline debrief={debrief} sideId={side.sideId} />
            <DebriefDecisions debrief={debrief} sideId={side.sideId} />
            {response.audience === 'TRUTH' ? (
              <section>
                <h3>Раскрытое скрытое</h3>
                <ul>
                  {side.revealed.opposingDecisions.map(item => (
                    <li key={item.decisionId}>
                      {item.sideId}: {item.actionTypeId} ({STAFF_AREA_LABELS[item.sideId as StaffAreaId] ?? item.sideId})
                    </li>
                  ))}
                  {side.revealed.agentIntents.map((item, index) => (
                    <li key={`intent-${index}`}>{item.summary}</li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  </div>,
);