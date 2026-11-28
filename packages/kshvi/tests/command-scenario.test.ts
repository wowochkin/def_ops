import { describe, expect, it } from 'vitest';
import { emptyPreparationDraft, validatePreparationDraft } from '../src/scenario/preparation-draft';
import { COMMAND_INDICATORS, defaultCommandScenario } from '../src/command';

const at = '2030-01-01T06:00:00Z';

describe('раздел проведения в подготовке', () => {
  it('черновик без поля command проходит проверку', () => {
    const legacy = emptyPreparationDraft(at);
    expect('command' in legacy).toBe(false);
    expect(() => validatePreparationDraft(legacy)).not.toThrow();
  });
  it('черновик с разделом по умолчанию проходит проверку', () => {
    const draft = emptyPreparationDraft(at);
    const command = defaultCommandScenario(draft);
    expect(validatePreparationDraft({ ...draft, command }).command).toEqual(command);
  });
  it('раздел по умолчанию: режим против компьютера, все области штаба, эталонный темп', () => {
    const command = defaultCommandScenario(emptyPreparationDraft(at));
    expect(command.modes).toEqual(['TEAM_VS_COMPUTER']);
    expect(command.staffAreas).toHaveLength(8);
    expect(command.time).toMatchObject({ startAt: at, endAt: '2030-01-04T06:00:00.000Z', tempo: 24, checkpointEveryOperationalMinutes: 300, checkpointsOnMajorEvents: true });
    expect(command.sides.map(side => side.sideId)).toEqual(['red', 'blue']);
  });
  it('неизвестное поле внутри раздела отклоняется', () => {
    const draft = emptyPreparationDraft(at);
    expect(() => validatePreparationDraft({ ...draft, command: { ...defaultCommandScenario(draft), extra: 1 } }))
      .toThrow('Неизвестное поле');
  });
  it('интенсивность наращивания вне 0..1 отклоняется', () => {
    const draft = emptyPreparationDraft(at);
    const command = { ...defaultCommandScenario(draft), escalation: [{ at, intensity: 1.5 }] };
    expect(() => validatePreparationDraft({ ...draft, command })).toThrow('command.escalation[0].intensity');
  });
  it('каталог показателей: не меньше 40, 15 групп, у каждого единица измерения', () => {
    expect(COMMAND_INDICATORS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(COMMAND_INDICATORS.map(item => item.group)).size).toBe(15);
    expect(COMMAND_INDICATORS.every(item => item.unit.trim().length > 0)).toBe(true);
    expect(new Set(COMMAND_INDICATORS.map(item => item.id)).size).toBe(COMMAND_INDICATORS.length);
  });
});