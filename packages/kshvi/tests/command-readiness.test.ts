import { describe, expect, it } from 'vitest';
import { emptyPreparationDraft } from '../src/scenario/preparation-draft';
import { commandScenarioReadiness, defaultCommandScenario } from '../src/command';

const at = '2030-01-01T06:00:00Z';
const base = emptyPreparationDraft(at);
const ready = () => {
  const command = defaultCommandScenario(base);
  return {
    ...base,
    command: {
      ...command,
      directions: [{ id: 'dir-red', name: 'Северное', sideId: 'red' }, { id: 'dir-blue', name: 'Южное', sideId: 'blue' }],
      objectives: [
        { id: 'obj-red', sideId: 'red', directionId: 'dir-red', title: 'Выход к реке', lineMarkerId: null, deadlineAt: '2030-01-02T06:00:00Z' },
        { id: 'obj-blue', sideId: 'blue', directionId: 'dir-blue', title: 'Удержание рубежа', lineMarkerId: null, deadlineAt: '2030-01-02T06:00:00Z' },
      ],
    },
  };
};

describe('готовность сценария к проведению', () => {
  it('без раздела не готов', () => {
    expect(commandScenarioReadiness(base)).toEqual({ ready: false, issues: ['В подготовке нет раздела «Проведение»'] });
  });
  it('полный раздел готов', () => {
    expect(commandScenarioReadiness(ready())).toEqual({ ready: true, issues: [] });
  });
  it('против компьютера без играбельной стороны не готов', () => {
    const draft = ready();
    const command = {
      ...draft.command,
      modes: ['TEAM_VS_COMPUTER' as const],
      sides: draft.command.sides.map(side => ({ ...side, playable: false })),
    };
    expect(commandScenarioReadiness({ ...draft, command }).issues).toContain('Для режима «Команда против компьютера» нужна играбельная сторона');
  });
  it('две команды при одной играбельной стороне не готовы', () => {
    const draft = ready();
    const command = { ...draft.command, modes: ['TEAM_VS_TEAM' as const], sides: draft.command.sides.map(side => ({ ...side, playable: side.sideId === 'red' })) };
    expect(commandScenarioReadiness({ ...draft, command }).issues).toContain('Для режима «Команда против команды» нужны две играбельные стороны');
  });
  it('событие со ссылкой на отсутствующий знак называет причину', () => {
    const draft = ready();
    const command = { ...draft.command, majorEvents: [{ id: 'dam', kind: 'DAM_BREACH' as const, title: 'Прорыв плотины', markerId: 'нет-такого', from: at, to: '2030-01-03T06:00:00Z', probability: 0.5 }] };
    expect(commandScenarioReadiness({ ...draft, command }).issues).toContain('Событие «Прорыв плотины» ссылается на знак, которого нет на исходной карте');
  });
  it('неизвестный плановый показатель называет причину', () => {
    const draft = ready();
    const command = { ...draft.command, plannedIndicators: [{ id: 'p1', sideId: 'red', indicatorId: 'нет', at, value: 1 }] };
    expect(commandScenarioReadiness({ ...draft, command }).issues).toContain('Плановый показатель ссылается на неизвестный показатель «нет»');
  });
  it('без области «Направления» не готов', () => {
    const draft = ready();
    const command = { ...draft.command, staffAreas: draft.command.staffAreas.filter(area => area !== 'DIRECTIONS') };
    expect(commandScenarioReadiness({ ...draft, command }).issues).toContain('Не выбрана область штаба «Направления»');
  });
});