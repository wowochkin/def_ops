import { useState } from 'react';
import { EVENT_CATEGORIES } from '../../../../../../packages/kshvi-events/src/model/event-template';
import type { AutonomyCatalogItem } from '../kshvi-api';
import { EventTemplateCard, eventCategoryTitle, isOperationalEvent } from './EventTemplateCard';

export function CatalogBrowser({ total, categories, operations, items }: {
  total?: number;
  categories?: number;
  operations?: number;
  items?: readonly AutonomyCatalogItem[];
}) {
  const [query, setQuery] = useState('');
  const [availability, setAvailability] = useState('ALL');
  const visible = (items ?? []).filter(item => {
    const text = `${item.template.title} ${item.template.description} ${item.template.category}`.toLocaleLowerCase('ru');
    return (!query.trim() || text.includes(query.trim().toLocaleLowerCase('ru')))
      && (availability === 'ALL' || item.availability === availability);
  });
  const playable = visible.filter(isOperationalEvent);
  const mechanism = visible.filter(item => !isOperationalEvent(item));
  const unavailable = playable.filter(item => item.availability !== 'AVAILABLE').length;
  return <section aria-label="Библиотека событий">
    <h2>Библиотека событий</h2>
    {items ? <>
      <p>Во время учения посредник сам вводит события, которые наращивают обстановку: задержки марша, отказ техники, нарушение снабжения, потеря связи, давление на населённый пункт. Здесь их не включают по одному. Ползунки выше задают, как часто он пытается. Карточки про качество данных и устройство программы спрятаны внизу.</p>
      {unavailable === playable.length && playable.length > 0 && <p>Сейчас ни одно такое событие не выбирается: в черновике ещё нет фактов, на которые оно смотрит. Это не список галочек. Когда на карте и в силах появятся объекты, маршруты и донесения, часть событий начнёт подходить.</p>}
      <p>{playable.length} событий сценария · показано {playable.length}{mechanism.length ? ` · служебных проверок ${mechanism.length}` : ''}</p>
      <div className="catalog-filter-bar">
        <label>Поиск по событиям<input type="search" placeholder="Фильтр по названию или описанию…" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <label>Состояние<select value={availability} onChange={event => setAvailability(event.target.value)}>
          <option value="ALL">Все</option><option value="AVAILABLE">Может произойти</option>
          <option value="UNAVAILABLE">В этом черновике не выбирается</option><option value="UNKNOWN_DATA">Не хватает сведений</option>
        </select></label>
      </div>
      {EVENT_CATEGORIES.map(category => {
        const group = playable.filter(item => item.template.category.toLowerCase() === category);
        if (!group.length) return null;
        return <section key={category} aria-label={eventCategoryTitle(category)}>
          <h3>{eventCategoryTitle(category)}</h3>
          <div className="event-catalog-list">{group.map(item => <EventTemplateCard key={`${item.template.templateId}@${item.template.version}`} item={item} />)}</div>
        </section>;
      })}
      {!playable.length && <p>По выбранным условиям событий нет</p>}
      {!!mechanism.length && <details>
        <summary>Учёт данных и проверки программы, не ход операции ({mechanism.length})</summary>
        <p>Устаревшие сведения, неизвестные атрибуты, дубликаты заявок и ключ повторной команды. Это контроль самой модели. На карте такие карточки не случаются, и делать их доступными не нужно.</p>
        <div className="event-catalog-list">{mechanism.map(item => <EventTemplateCard key={`${item.template.templateId}@${item.template.version}`} item={item} />)}</div>
      </details>}
    </> : <p>{total} событий · {categories} категорий · {operations} операций</p>}
  </section>;
}
