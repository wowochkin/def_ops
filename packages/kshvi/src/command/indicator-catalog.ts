export type CommandIndicatorGroup =
  | 'Личный состав'
  | 'Техника'
  | 'Огонь'
  | 'ГСМ и подвоз'
  | 'Темп и план'
  | 'Небо'
  | 'ПВО'
  | 'РЭБ и связь'
  | 'Разведка и осведомлённость'
  | 'Инженерия'
  | 'Медицина'
  | 'Морально-психологическое состояние'
  | 'Противник по своим сведениям'
  | 'Погода и местность'
  | 'Нагрузка штаба';

export type CommandIndicator = Readonly<{
  id: string;
  group: CommandIndicatorGroup;
  title: string;
  unit: string;
}>;

export const COMMAND_INDICATORS: readonly CommandIndicator[] = [
  { id: 'personnel.total', group: 'Личный состав', title: 'Численность личного состава', unit: 'чел.' },
  { id: 'personnel.combat_ready', group: 'Личный состав', title: 'Боеспособный личный состав', unit: 'чел.' },
  { id: 'personnel.wounded', group: 'Личный состав', title: 'Раненые', unit: 'чел.' },
  { id: 'equipment.tanks', group: 'Техника', title: 'Танки в строю', unit: 'ед.' },
  { id: 'equipment.ifv', group: 'Техника', title: 'БМП и БТР в строю', unit: 'ед.' },
  { id: 'equipment.arty', group: 'Техника', title: 'Артиллерийские системы в строю', unit: 'ед.' },
  { id: 'fires.rounds_fired', group: 'Огонь', title: 'Израсходовано залпов артиллерии', unit: 'залп' },
  { id: 'fires.minutes_active', group: 'Огонь', title: 'Время ведения огня', unit: 'мин' },
  { id: 'fires.mlrs_salvos', group: 'Огонь', title: 'Залпы РСЗО', unit: 'залп' },
  { id: 'supply.fuel_km', group: 'ГСМ и подвоз', title: 'Запас хода по ГСМ', unit: 'км' },
  { id: 'supply.fuel_tonnes', group: 'ГСМ и подвоз', title: 'Запасы ГСМ', unit: 'т' },
  { id: 'supply.convoys', group: 'ГСМ и подвоз', title: 'Рейсов подвоза', unit: 'рейс' },
  { id: 'tempo.plan_percent', group: 'Темп и план', title: 'Выполнение плана по времени', unit: '%' },
  { id: 'tempo.advance_kmh', group: 'Темп и план', title: 'Скорость продвижения', unit: 'км/ч' },
  { id: 'tempo.delay_hours', group: 'Темп и план', title: 'Отставание от графика', unit: 'ч' },
  { id: 'sky.uav_in_air', group: 'Небо', title: 'БПЛА в воздухе', unit: 'ед.' },
  { id: 'sky.detections', group: 'Небо', title: 'Воздушные обнаружения', unit: 'обнаружений' },
  { id: 'sky.aircraft_sorties', group: 'Небо', title: 'Вылеты авиации', unit: 'ед.' },
  { id: 'airdef.coverage', group: 'ПВО', title: 'Покрытие зоны ПВО', unit: '%' },
  { id: 'airdef.systems_ready', group: 'ПВО', title: 'Готовые средства ПВО', unit: 'ед.' },
  { id: 'airdef.interceptions', group: 'ПВО', title: 'Перехваты целей', unit: 'ед.' },
  { id: 'ew.link_quality', group: 'РЭБ и связь', title: 'Устойчивость каналов связи', unit: '%' },
  { id: 'ew.jamming_minutes', group: 'РЭБ и связь', title: 'Время активного подавления', unit: 'мин' },
  { id: 'ew.radio_silence', group: 'РЭБ и связь', title: 'Доля времени в маскировке излучений', unit: '%' },
  { id: 'recon.contact_delay', group: 'Разведка и осведомлённость', title: 'Задержка донесения разведданных', unit: 'мин' },
  { id: 'recon.awareness', group: 'Разведка и осведомлённость', title: 'Полнота осведомлённости', unit: '%' },
  { id: 'recon.sensors_active', group: 'Разведка и осведомлённость', title: 'Активные средства разведки', unit: 'ед.' },
  { id: 'engineering.obstacles', group: 'Инженерия', title: 'Заграждения на линии', unit: 'ед.' },
  { id: 'engineering.roads_km', group: 'Инженерия', title: 'Подготовленные маршруты', unit: 'км' },
  { id: 'engineering.fortifications', group: 'Инженерия', title: 'Укреплённые позиции', unit: 'ед.' },
  { id: 'medical.casualties', group: 'Медицина', title: 'Потребность в эвакуации', unit: 'чел.' },
  { id: 'medical.evac_hours', group: 'Медицина', title: 'Время до эвакуации', unit: 'ч' },
  { id: 'medical.beds_available', group: 'Медицина', title: 'Места медицинской помощи', unit: 'чел.' },
  { id: 'morale.unit_cohesion', group: 'Морально-психологическое состояние', title: 'Сплочённость подразделений', unit: '%' },
  { id: 'morale.stress', group: 'Морально-психологическое состояние', title: 'Уровень стресса', unit: '%' },
  { id: 'enemy.forces_estimated', group: 'Противник по своим сведениям', title: 'Оценочная численность противника', unit: 'ед.' },
  { id: 'enemy.reserve_percent', group: 'Противник по своим сведениям', title: 'Доля предполагаемых резервов', unit: '%' },
  { id: 'enemy.counterattack_risk', group: 'Противник по своим сведениям', title: 'Вероятность контрудара', unit: '%' },
  { id: 'terrain.visibility', group: 'Погода и местность', title: 'Условия видимости', unit: 'км' },
  { id: 'terrain.mobility', group: 'Погода и местность', title: 'Проходимость местности', unit: '%' },
  { id: 'terrain.weather_hold', group: 'Погода и местность', title: 'Время непогоды', unit: 'ч' },
  { id: 'staff.decisions_pending', group: 'Нагрузка штаба', title: 'Решения в очереди', unit: 'ед.' },
  { id: 'staff.tasks_active', group: 'Нагрузка штаба', title: 'Поручения штаба в работе', unit: 'ед.' },
  { id: 'staff.briefings', group: 'Нагрузка штаба', title: 'Запланированные доклады', unit: 'ед.' },
];