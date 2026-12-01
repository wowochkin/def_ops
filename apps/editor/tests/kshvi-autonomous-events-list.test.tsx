// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { createAutonomyProfile, updateAutonomyProfile } from '../../../packages/kshvi-events/src/profile/autonomy-profile';
import { AutonomousEventsList, expectedPerDay } from '../src/modern/kshvi/preparation/AutonomousEventsList';

afterEach(cleanup);

const medium = createAutonomyProfile({ profileId: 'p', level: 'MEDIUM' });

it('показывает воздействия на местности и штабные осложнения вместо справочника', () => {
  render(<AutonomousEventsList profile={medium} />);
  expect(screen.getByText('Воздействия на местности (10)')).toBeTruthy();
  expect(screen.getByText('Штабные осложнения (16)')).toBeTruthy();
  expect(screen.getByText('Налёт ударных беспилотников')).toBeTruthy();
  expect(screen.getByText('Ложное положение противника в донесениях')).toBeTruthy();
  expect(screen.queryByText('В этом черновике не выбирается')).toBeNull();
});

it('оценка частоты следует профилю: ноль отключает, перерыв ограничивает сверху', () => {
  expect(expectedPerDay(medium, 'int-contact-lost')).toBeGreaterThan(0);
  expect(expectedPerDay(medium, 'log-depot-hit')).toBeLessThanOrEqual(1);
  const off = updateAutonomyProfile(medium, { intensity: { categories: { logistics: 0 } } }, 'DRAFT');
  expect(expectedPerDay(off, 'log-depot-hit')).toBe(0);
  expect(expectedPerDay(off, 'int-contact-lost')).toBe(expectedPerDay(medium, 'int-contact-lost'));
});
