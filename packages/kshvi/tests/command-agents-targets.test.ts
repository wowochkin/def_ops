import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  classifyTargets,
  chooseTargets,
  projectSide,
  type Contact,
  type SideProjection,
} from '../src/command';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { AT, testUnit } from './helpers/command-morale-fixture';

function agentSourceFiles(): string[] {
  const dir = join(import.meta.dirname, '../src/command/agents');
  return readdirSync(dir)
    .filter(name => name.endsWith('.ts') && name !== 'control.ts' && name !== 'agent-cycle.ts' && name !== 'index.ts')
    .map(name => join(dir, name));
}

function contact(over: Partial<Contact> & Pick<Contact, 'id' | 'position'>): Contact {
  return {
    observerSideId: 'red',
    unitId: over.unitId ?? over.id,
    observedAt: over.observedAt ?? AT,
    confidence: over.confidence ?? 1,
    source: over.source ?? 'RECON',
    isFalse: false,
    ...over,
  };
}

function targetsView(contacts: readonly Contact[], ownPosition: LonLat = [30, 50]): SideProjection {
  const state = withContacts(
    agentOperation({ units: [testUnit({ id: 'r1', sideId: 'red', position: ownPosition })] }),
    'red',
    [...contacts],
  );
  return projectSide(state, 'red');
}

type LonLat = readonly [number, number];

const boldnessFixture = (): SideProjection => targetsView([
  contact({ id: 'f1', position: [30.3, 50], observedClass: 'COMBAT' }),
  contact({ id: 'f2', position: [30.3, 50], observedClass: 'COMBAT' }),
  contact({ id: 'f3', position: [30.3, 50], observedClass: 'COMBAT' }),
  contact({ id: 'rear1', position: [31.5, 50], observedClass: 'COMBAT' }),
]);

describe('цели агента', () => {
  it('классификация: спутниковое скопление, пункт управления, склад, стык, тыл', () => {
    const view = targetsView([
      contact({ id: 'conc-a', position: [30.82, 50.05], source: 'SATELLITE' }),
      contact({ id: 'conc-b', position: [30.83, 50.05], source: 'SATELLITE' }),
      contact({ id: 'conc-c', position: [30.81, 50.05], source: 'DRONE' }),
      contact({
        id: 'cp-in-cluster',
        position: [30.825, 50.05],
        source: 'SATELLITE',
        observedClass: 'COMMAND_POST',
      }),
      contact({ id: 'cp', position: [30.02, 50.2], source: 'RADIO', observedClass: 'COMMAND_POST' }),
      contact({ id: 'sup', position: [29.95, 49.85], observedClass: 'SUPPLY' }),
      contact({ id: 'j1a', position: [30.08, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j1b', position: [30.09, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j1c', position: [30.1, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j2a', position: [30.33, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j2b', position: [30.34, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j2c', position: [30.35, 50], observedClass: 'COMBAT' }),
      contact({ id: 'rear-far', position: [31.5, 50], observedClass: 'COMBAT' }),
    ]);
    const kinds = new Map(classifyTargets(view).map(row => [row.kind, row]));
    expect(kinds.get('CONCENTRATION')?.viaSky).toBe(true);
    expect(kinds.get('COMMAND_POST')?.kind).toBe('COMMAND_POST');
    expect(classifyTargets(view).find(row => row.contactIds.includes('cp-in-cluster'))?.kind).toBe('COMMAND_POST');
    expect(kinds.get('SUPPLY')?.kind).toBe('SUPPLY');
    expect(kinds.get('JUNCTION')?.kind).toBe('JUNCTION');
    expect(kinds.get('REAR')?.kind).toBe('REAR');
  });

  it('риск и дерзость меняют выбор: осторожный — фронт, дерзкий и безрассудный — тыл (без шума)', () => {
    const view = boldnessFixture();
    const pick = (boldness: 'CAUTIOUS' | 'BOLD' | 'RECKLESS') =>
      chooseTargets(view, { boldness, cycleIndex: 1, seed: 's', noiseOverride: 0 })[0]!.target.kind;
    expect(pick('CAUTIOUS')).toBe('FRONT');
    expect(pick('BOLD')).toBe('REAR');
    expect(pick('RECKLESS')).toBe('REAR');
  });

  it('Review Focus: изменение невидимого не меняет выбор, видимого — меняет', () => {
    const contacts = [
      contact({ id: 'f1', position: [30.3, 50], observedClass: 'COMBAT' }),
      contact({ id: 'f2', position: [30.3, 50], observedClass: 'COMBAT' }),
      contact({ id: 'f3', position: [30.3, 50], observedClass: 'COMBAT' }),
      contact({ id: 'rear1', position: [31.5, 50], observedClass: 'COMBAT' }),
    ];
    const state = agentOperation({
      units: [testUnit({ id: 'r1', sideId: 'red', position: [30, 50] })],
    });
    const withKnown = withContacts(state, 'red', contacts);
    const input = { boldness: 'BOLD' as const, cycleIndex: 1, seed: 's', noiseOverride: 0 };
    const baseline = chooseTargets(projectSide(withKnown, 'red'), input);
    const hidden = {
      ...withKnown,
      units: {
        ...withKnown.units,
        'blue-hidden': testUnit({ id: 'blue-hidden', sideId: 'blue', position: [30.05, 50.02] }),
      },
    };
    expect(chooseTargets(projectSide(hidden, 'red'), input)).toEqual(baseline);
    const extra = contact({ id: 'extra-visible', position: [30.28, 50.01], observedClass: 'COMBAT' });
    expect(chooseTargets(projectSide(withContacts(withKnown, 'red', [...contacts, extra]), 'red'), input)).not.toEqual(baseline);
  });

  it('без неба и спутника скопление не классифицируется как скопление', () => {
    const view = targetsView([
      contact({ id: 'r1', position: [30.31, 50], source: 'RECON' }),
      contact({ id: 'r2', position: [30.32, 50], source: 'RECON' }),
      contact({ id: 'r3', position: [30.33, 50], source: 'RECON' }),
    ]);
    const kinds = classifyTargets(view).map(row => row.kind);
    expect(kinds).not.toContain('CONCENTRATION');
    expect(kinds.every(kind => kind === 'FRONT')).toBe(true);
  });

  it('одинаковый вход и зерно — одинаковый порядок; другой cycleIndex при шуме RECKLESS меняет оценки', () => {
    const view = boldnessFixture();
    const input = { boldness: 'RECKLESS' as const, cycleIndex: 2, seed: 'stable' };
    const first = chooseTargets(view, input);
    const second = chooseTargets(view, input);
    expect(second.map(row => row.target.id)).toEqual(first.map(row => row.target.id));
    expect(second.map(row => row.score)).toEqual(first.map(row => row.score));
    const shifted = chooseTargets(view, { ...input, cycleIndex: 3 });
    expect(shifted.map(row => row.score)).not.toEqual(first.map(row => row.score));
  });

  it('модули планировщика не импортируют истину', () => {
    for (const file of agentSourceFiles()) {
      expect(readFileSync(file, 'utf8')).not.toMatch(/projectTruth|OperationState/);
    }
  });
});