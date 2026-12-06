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
  | 'Нагрузка штаба'
  | 'Боевой потенциал';

export type CommandIndicator = Readonly<{
  id: string;
  group: CommandIndicatorGroup;
  title: string;
  unit: string;
}>;

export const COMMAND_INDICATORS: readonly CommandIndicator[] = [
  { id: 'personnel.total', group: 'Личный состав', title: 'Численность личного состава', unit: 'чел.' },
  { id: 'personnel.strength', group: 'Личный состав', title: 'Сводная численность своих сил', unit: 'чел.' },
  { id: 'personnel.combat_ready', group: 'Личный состав', title: 'Боеспособный личный состав', unit: 'чел.' },
  { id: 'personnel.killed', group: 'Личный состав', title: 'Погибшие', unit: 'чел.' },
  { id: 'personnel.wounded', group: 'Личный состав', title: 'Раненые', unit: 'чел.' },
  { id: 'equipment.tanks', group: 'Техника', title: 'Танки в строю', unit: 'ед.' },
  { id: 'equipment.ifv', group: 'Техника', title: 'БМП и БТР в строю', unit: 'ед.' },
  { id: 'equipment.arty', group: 'Техника', title: 'Артиллерийские системы в строю', unit: 'ед.' },
  { id: 'equipment.ready', group: 'Техника', title: 'Техника в строю (свод)', unit: 'ед.' },
  { id: 'equipment.destroyed', group: 'Техника', title: 'Уничтоженная техника', unit: 'ед.' },
  { id: 'fires.rounds_fired', group: 'Огонь', title: 'Израсходовано залпов артиллерии', unit: 'залп' },
  { id: 'fire.ammoSalvos', group: 'Огонь', title: 'Запас залпов (свод)', unit: 'залп' },
  { id: 'fires.minutes_active', group: 'Огонь', title: 'Время ведения огня', unit: 'мин' },
  { id: 'fires.mlrs_salvos', group: 'Огонь', title: 'Залпы РСЗО', unit: 'залп' },
  { id: 'nodes-lost', group: 'Огонь', title: 'Потеряно узлов', unit: 'ед.' },
  { id: 'counter-battery-hits', group: 'Огонь', title: 'Ответный огонь по своим батареям', unit: 'ед.' },
  { id: 'fires.suppressed-units', group: 'Огонь', title: 'Подавленные свои части', unit: 'ед.' },
  { id: 'missiles-left', group: 'Огонь', title: 'Ракетный запас', unit: 'ед.' },
  { id: 'supply.fuel_km', group: 'ГСМ и подвоз', title: 'Запас хода по ГСМ', unit: 'км' },
  { id: 'supply.fuelMinKm', group: 'ГСМ и подвоз', title: 'Минимальный запас хода по ГСМ', unit: 'км' },
  { id: 'supply.fuel_tonnes', group: 'ГСМ и подвоз', title: 'Запасы ГСМ', unit: 'т' },
  { id: 'supply.convoys', group: 'ГСМ и подвоз', title: 'Рейсов подвоза', unit: 'рейс' },
  { id: 'tempo.plan_percent', group: 'Темп и план', title: 'Выполнение плана по времени', unit: '%' },
  { id: 'tempo.advance_kmh', group: 'Темп и план', title: 'Скорость продвижения', unit: 'км/ч' },
  { id: 'tempo.delay_hours', group: 'Темп и план', title: 'Отставание от графика', unit: 'ч' },
  { id: 'sky.uav_in_air', group: 'Небо', title: 'БПЛА в воздухе', unit: 'ед.' },
  { id: 'sky.detections', group: 'Небо', title: 'Воздушные обнаружения', unit: 'обнаружений' },
  { id: 'sky.aircraft_sorties', group: 'Небо', title: 'Вылеты авиации', unit: 'ед.' },
  { id: 'sky-saturated-share', group: 'Небо', title: 'Свои силы под насыщенным небом', unit: '%' },
  { id: 'sky-density-over-own', group: 'Небо', title: 'Плотность неба над своими силами', unit: 'ед./100 км²' },
  { id: 'drones-ready', group: 'Небо', title: 'Свои беспилотники в строю', unit: 'ед.' },
  { id: 'drones-lost', group: 'Небо', title: 'Потеряно своих беспилотников', unit: 'ед.' },
  { id: 'detections-own', group: 'Небо', title: 'Обнаружения своих сил', unit: 'ед.' },
  { id: 'air-raids-received', group: 'Небо', title: 'Налёты авиации противника', unit: 'ед.' },
  { id: 'airdef.coverage', group: 'ПВО', title: 'Покрытие зоны ПВО', unit: '%' },
  { id: 'airdef.systems_ready', group: 'ПВО', title: 'Готовые средства ПВО', unit: 'ед.' },
  { id: 'airdef.interceptions', group: 'ПВО', title: 'Перехваты целей', unit: 'ед.' },
  { id: 'ad-readiness', group: 'ПВО', title: 'Готовность ПВО', unit: '%' },
  { id: 'ad-expended', group: 'ПВО', title: 'Израсходовано средств ПВО', unit: 'ед.' },
  { id: 'ad-intercepted', group: 'ПВО', title: 'Сбито целей', unit: 'ед.' },
  { id: 'ad-leaked', group: 'ПВО', title: 'Пропущено ударов', unit: 'ед.' },
  { id: 'ew.link_quality', group: 'РЭБ и связь', title: 'Устойчивость каналов связи', unit: '%' },
  { id: 'comms.connectedShare', group: 'РЭБ и связь', title: 'Доля подразделений на связи', unit: '%' },
  { id: 'comms.lostUnits', group: 'РЭБ и связь', title: 'Подразделения без связи', unit: 'ед.' },
  { id: 'ew.jamming_minutes', group: 'РЭБ и связь', title: 'Время активного подавления', unit: 'мин' },
  { id: 'ew.radio_silence', group: 'РЭБ и связь', title: 'Доля времени в маскировке излучений', unit: '%' },
  { id: 'ew-comms-area-km2', group: 'РЭБ и связь', title: 'Районы подавления связи', unit: 'км²' },
  { id: 'ew-gnss-area-km2', group: 'РЭБ и связь', title: 'Районы подавления навигации', unit: 'км²' },
  { id: 'ew-units-affected', group: 'РЭБ и связь', title: 'Свои силы в зонах подавления и отключения энергии', unit: 'ед.' },
  { id: 'ew-drones-lost', group: 'РЭБ и связь', title: 'Беспилотники, потерянные от РЭБ', unit: 'ед.' },
  { id: 'recon.contact_delay', group: 'Разведка и осведомлённость', title: 'Задержка донесения разведданных', unit: 'мин' },
  { id: 'recon.awareness', group: 'Разведка и осведомлённость', title: 'Полнота осведомлённости', unit: '%' },
  { id: 'recon.sensors_active', group: 'Разведка и осведомлённость', title: 'Активные средства разведки', unit: 'ед.' },
  { id: 'intel.contactCount', group: 'Разведка и осведомлённость', title: 'Сведения о противнике', unit: 'ед.' },
  { id: 'intel.contactAgeMin', group: 'Разведка и осведомлённость', title: 'Средний возраст сведений о противнике', unit: 'мин' },
  { id: 'intel.contactConfidence', group: 'Разведка и осведомлённость', title: 'Средняя достоверность сведений о противнике', unit: '%' },
  { id: 'engineering.obstacles', group: 'Инженерия', title: 'Заграждения на линии', unit: 'ед.' },
  { id: 'engineering.roads_km', group: 'Инженерия', title: 'Подготовленные маршруты', unit: 'км' },
  { id: 'engineering.fortifications', group: 'Инженерия', title: 'Укреплённые позиции', unit: 'ед.' },
  { id: 'engineering.positions-lost', group: 'Инженерия', title: 'Потерянные позиции', unit: 'ед.' },
  { id: 'mines-known', group: 'Инженерия', title: 'Известные минные поля', unit: 'ед.' },
  { id: 'mines-suspected', group: 'Инженерия', title: 'Предполагаемые минные поля', unit: 'ед.' },
  { id: 'mines-vehicle-losses', group: 'Инженерия', title: 'Потери техники на минах', unit: 'ед.' },
  { id: 'crossings-lost', group: 'Инженерия', title: 'Переправы выведены из строя', unit: 'ед.' },
  { id: 'routes-closed', group: 'Инженерия', title: 'Закрытые маршруты', unit: 'ед.' },
  { id: 'medical.casualties', group: 'Медицина', title: 'Потребность в эвакуации', unit: 'чел.' },
  { id: 'medical.evac_hours', group: 'Медицина', title: 'Время до эвакуации', unit: 'ч' },
  { id: 'medical.beds_available', group: 'Медицина', title: 'Места медицинской помощи', unit: 'чел.' },
  { id: 'morale.unit_cohesion', group: 'Морально-психологическое состояние', title: 'Сплочённость подразделений', unit: '%' },
  { id: 'morale.stress', group: 'Морально-психологическое состояние', title: 'Уровень стресса', unit: '%' },
  { id: 'morale-side', group: 'Морально-психологическое состояние', title: 'МПС группировки', unit: '%' },
  { id: 'morale-direction-min', group: 'Морально-психологическое состояние', title: 'МПС худшего направления', unit: '%' },
  { id: 'morale-trend', group: 'Морально-психологическое состояние', title: 'Изменение МПС с прошлой точки', unit: 'п.п.' },
  { id: 'morale-low-units', group: 'Морально-психологическое состояние', title: 'Соединения и части в сниженном и критическом МПС', unit: 'ед.' },
  { id: 'morale-refusals', group: 'Морально-психологическое состояние', title: 'Отказы от задач из-за МПС', unit: 'ед.' },
  { id: 'morale-unknown-share', group: 'Морально-психологическое состояние', title: 'Силы с неизвестным МПС', unit: '%' },
  { id: 'sabotage-groups-known', group: 'Противник по своим сведениям', title: 'Обнаруженные диверсионные группы', unit: 'ед.' },
  { id: 'enemy.forces_estimated', group: 'Противник по своим сведениям', title: 'Оценочная численность противника', unit: 'ед.' },
  { id: 'enemy.reserve_percent', group: 'Противник по своим сведениям', title: 'Доля предполагаемых резервов', unit: '%' },
  { id: 'enemy.counterattack_risk', group: 'Противник по своим сведениям', title: 'Вероятность контрудара', unit: '%' },
  { id: 'flooded-area-km2', group: 'Погода и местность', title: 'Затопленные районы', unit: 'км²' },
  { id: 'exclusion-area-km2', group: 'Погода и местность', title: 'Закрытые зоны', unit: 'км²' },
  { id: 'contaminated-area-km2', group: 'Погода и местность', title: 'Зоны заражения', unit: 'км²' },
  { id: 'terrain.visibility', group: 'Погода и местность', title: 'Условия видимости', unit: 'км' },
  { id: 'terrain.mobility', group: 'Погода и местность', title: 'Проходимость местности', unit: '%' },
  { id: 'terrain.weather_hold', group: 'Погода и местность', title: 'Время непогоды', unit: 'ч' },
  { id: 'staff.decisions_pending', group: 'Нагрузка штаба', title: 'Решения в очереди', unit: 'ед.' },
  { id: 'staff.tasks_active', group: 'Нагрузка штаба', title: 'Поручения штаба в работе', unit: 'ед.' },
  { id: 'staff.briefings', group: 'Нагрузка штаба', title: 'Запланированные доклады', unit: 'ед.' },
  { id: 'potential.total', group: 'Боевой потенциал', title: 'Боевой потенциал стороны', unit: 'усл. ед.' },
  { id: 'potential.share', group: 'Боевой потенциал', title: 'Сохранённый боевой потенциал', unit: '%' },
];