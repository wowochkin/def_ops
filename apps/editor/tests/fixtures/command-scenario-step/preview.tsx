import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { emptyPreparationDraft, type PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { REFERENCE_MARKER_IDS, referenceCommandScenario } from '@def-ops/kshvi/command';
import type { ExerciseCard } from '../../../src/modern/kshvi/kshvi-api';
import { PreparationWorkspace } from '../../../src/modern/kshvi/preparation/PreparationWorkspace';
import '../../../src/modern/kshvi/kshvi.css';
import '../../../src/modern/kshvi/preparation/preparation.css';

const at = '2030-01-01T06:00:00Z';
const draft = {
  ...emptyPreparationDraft(at),
  command: referenceCommandScenario(at),
  initialMap: { markers: Object.values(REFERENCE_MARKER_IDS).map(id => ({ id })) },
} as unknown as PreparationDraft;
const card: ExerciseCard = {
  id: 'e-command-shot',
  title: 'Учение «Северный рубеж»',
  revision: 2,
  state: 'DRAFT',
  validation: 'NOT_RUN',
  payloadAccess: 'FULL',
  purpose: 'planned',
  scale: 'operational',
  ownerId: 'author-1',
  startsAt: at,
  endsAt: null,
  readiness: 0,
  createdAt: at,
  updatedAt: at,
  archivedAt: null,
  lastSessionId: null,
  sessions: [],
  revisions: [],
};

function Preview() {
  const [current, setCurrent] = useState(draft);
  return <PreparationWorkspace
    card={card}
    draft={current}
    confirmedDraft={current}
    role="DIRECTOR"
    userId="author-1"
    initialStep="command"
    dirty={false}
    onDraftChange={setCurrent}
  />;
}

createRoot(document.getElementById('root')!).render(<Preview />);