import type { EventCategory } from '../../../../../../packages/kshvi-events/src/model/event-template';
import type { AutonomyCatalogItem } from '../kshvi-api';

const availabilityLabels = {
  AVAILABLE: 'Может произойти',
  UNAVAILABLE: 'В этом черновике не выбирается',
  UNKNOWN_DATA: 'Не хватает сведений',
} as const;

const categoryTitles: Record<EventCategory, string> = {
  control: 'Управление и связь', reconnaissance: 'Разведка', maneuver: 'Манёвр', combat: 'Боевые эпизоды',
  engineering: 'Инженерные события', environment: 'Среда', logistics: 'МТО', maintenance: 'Ремонт',
  personnel: 'Личный состав', medical: 'Медицина', settlements: 'Населённые пункты', interaction: 'Взаимодействие',
};

const reasonText: Record<string, string> = {
  NO_ELIGIBLE_CANDIDATES: 'В черновике нет объекта и фактов, при которых посредник выбрал бы это событие',
  NO_CANDIDATES: 'Для этой попытки нет события',
  PRECONDITION_UNKNOWN: 'В сценарии нет сведения, без которого событие нельзя проверить',
  PRECONDITION_FAILED: 'Имеющееся сведение не подходит под условие события',
  STAGE_NOT_APPLICABLE: 'Текущий этап не входит в окно этого события',
  SIDE_NOT_APPLICABLE: 'Сторона на карте не совпадает с той, для кого написано событие',
  AREA_NOT_APPLICABLE: 'На карте нет объекта того вида, которого ждёт событие',
  SCALE_NOT_APPLICABLE: 'Масштаб учения не подходит этому событию',
  ENVIRONMENT_COVERAGE_MISSING: 'Для района нет покрытия среды',
  OBSERVATION_SOURCE_UNAVAILABLE: 'Некому наблюдать это событие',
  OBSERVATION_CHANNEL_UNAVAILABLE: 'Наблюдение некому доложить',
  ZERO_INTENSITY: 'Интенсивность этой группы выставлена в ноль',
  RESOURCE_INSUFFICIENT: 'Для последствий не хватает ресурсов',
};

export function explainEventReason(reason: string): string {
  return reasonText[reason] ?? reason;
}

export function eventCategoryTitle(category: string): string {
  return categoryTitles[category.toLowerCase() as EventCategory] ?? category;
}

export function isMechanismEvent(item: AutonomyCatalogItem): boolean {
  const text = `${item.template.templateId} ${item.template.title} ${item.template.description} ${item.template.learningQuestion}`;
  return /идемпотен|доменн\p{L}*\s+ключ|domain-key|IDEMPOTENCY/iu.test(text);
}

/** Событие хода операции, а не карточка про качество данных или устройство программы. */
export function isOperationalEvent(item: AutonomyCatalogItem): boolean {
  if (isMechanismEvent(item)) return false;
  const text = `${item.template.title} ${item.template.description}`;
  return !/устарев|неизвестн|дубликат|метаданн|виртуальн|доказательств|повторн\p{L}*\s+учёт|использованн\p{L}*\s+ключ|запрет раскрытия|неполн\p{L}*\s+подтвержден|подтверждени[ея]\s+(передачи|поступления|ознакомления)|учебн\p{L}*\s+(шкал|комплект|единиц|потребност)/iu.test(text);
}

export function EventTemplateCard({ item }: { item: AutonomyCatalogItem }) {
  const { template } = item;
  const reasons = item.reasons.map(explainEventReason);
  return <article className="event-template-card" data-availability={item.availability}>
    <details>
      <summary>
        <span className="event-template-title"><strong>{template.title}</strong>
          {reasons[0] && <small>{reasons[0]}</small>}
        </span>
        <span>{eventCategoryTitle(template.category)} · {availabilityLabels[item.availability]}</span>
      </summary>
      <p>{template.description}</p>
      {reasons.length > 1 && <ul aria-label="Почему событие сейчас не выбирается">{reasons.slice(1).map(reason => <li key={reason}>{reason}</li>)}</ul>}
      <details>
        <summary>Для методиста</summary>
        <p>Учебный вопрос: {template.learningQuestion}</p>
        <p>Тяжесть: {template.severity.cost}; базовый вес: {template.baseWeight}; версия {template.version}</p>
        <h4>Что проверяет модель</h4>
        {template.preconditions.length ? <ul>{template.preconditions.map((condition, index) => <li key={index}>{condition.fact} {condition.operator} {String(condition.value)}</li>)}</ul> : <p>Отдельного условия нет</p>}
        <h4>Последствия</h4>
        {template.effects.length ? <ul>{template.effects.map((effect, index) => <li key={index}>{effect.type}{effect.type === 'catalog.effect' ? `: ${effect.reason}` : ''}</li>)}</ul> : <p>Отдельного последствия нет</p>}
        <small>{template.provenance.type === 'TRAINING_ASSUMPTION'
          ? `${template.provenance.statement}; ${template.provenance.rationale}; ${template.provenance.approvedBy}`
          : `${template.provenance.citation}; ${template.provenance.locator}; ${template.provenance.approvedBy}`}</small>
      </details>
    </details>
  </article>;
}
