export type VariantRowGroup = 'Боевой потенциал' | 'Задача дня' | 'Наши силы' | 'Противник';

export type VariantRow = Readonly<{
  id: string; group: VariantRowGroup; title: string; unit: string; better: 'higher' | 'lower' | null;
  /** Пояснение к строке, если величина считается не в лоб. */
  hint?: string;
}>;

const P = 'Боевой потенциал';
const D = 'Задача дня';
const O = 'Наши силы';
const E = 'Противник';

export const VARIANT_ROWS: readonly VariantRow[] = [
  { id: 'pot.own.start', group: P, title: 'Наш потенциал в начале', unit: 'усл. ед.', better: null },
  { id: 'pot.own.end', group: P, title: 'Наш потенциал в конце', unit: 'усл. ед.', better: 'higher' },
  { id: 'pot.own.kept', group: P, title: 'Наш потенциал сохранён', unit: '%', better: 'higher' },
  { id: 'pot.enemy.start', group: P, title: 'Потенциал противника в начале', unit: 'усл. ед.', better: null },
  { id: 'pot.enemy.end', group: P, title: 'Потенциал противника в конце', unit: 'усл. ед.', better: 'lower' },
  { id: 'pot.enemy.kept', group: P, title: 'Потенциал противника сохранён', unit: '%', better: 'lower' },
  { id: 'pot.ratio.start', group: P, title: 'Соотношение на направлении удара в начале', unit: 'к 1', better: null },
  { id: 'pot.ratio.end', group: P, title: 'Соотношение на направлении удара в конце', unit: 'к 1', better: 'higher' },

  { id: 'day.taken', group: D, title: 'Рубеж задачи дня взят', unit: 'время', better: null },
  { id: 'day.remaining', group: D, title: 'Осталось до рубежа', unit: 'км', better: 'lower' },
  { id: 'day.depth', group: D, title: 'Глубина продвижения передовой', unit: 'км', better: 'higher' },
  { id: 'day.tempo', group: D, title: 'Средний темп продвижения', unit: 'км/ч', better: 'higher' },
  { id: 'day.fireprep', group: D, title: 'Огонь подготовки', unit: 'ударов', better: null,
    hint: 'Удары огня до начала атаки; если атака не началась — до конца суток' },
  { id: 'day.suppressed', group: D, title: 'Частей противника подавлено до атаки', unit: 'шт.', better: 'higher',
    hint: 'Подавление на конце шага, на котором началась атака; без атаки строки нет' },

  { id: 'own.killed', group: O, title: 'Погибшие', unit: 'чел.', better: 'lower' },
  { id: 'own.wounded', group: O, title: 'Раненые', unit: 'чел.', better: 'lower' },
  { id: 'own.tanks', group: O, title: 'Танки потеряно', unit: 'шт.', better: 'lower' },
  { id: 'own.ifv', group: O, title: 'БМП и БТР потеряно', unit: 'шт.', better: 'lower' },
  { id: 'own.artillery', group: O, title: 'Артиллерия потеряна', unit: 'шт.', better: 'lower' },
  { id: 'own.ammo.spent', group: O, title: 'Залпов израсходовано', unit: 'залпов', better: null },
  { id: 'own.ammo.left', group: O, title: 'Остаток боеприпасов', unit: '%', better: 'higher' },
  { id: 'own.fuel', group: O, title: 'Горючее: запас хода ударной группировки в конце', unit: 'км', better: 'higher' },
  { id: 'own.morale', group: O, title: 'МПС средний', unit: '%', better: 'higher' },
  { id: 'own.refusal', group: O, title: 'Частей с МПС ниже порога отказа', unit: 'шт.', better: 'lower' },
  { id: 'own.drones.lost', group: O, title: 'Беспилотников потеряно', unit: 'шт.', better: 'lower' },
  { id: 'own.drones.ready', group: O, title: 'Беспилотников в строю', unit: 'шт.', better: 'higher' },
  { id: 'own.comms', group: O, title: 'Частей на связи', unit: '%', better: 'higher' },

  { id: 'enemy.casualties', group: E, title: 'Погибшие и раненые', unit: 'чел.', better: 'higher' },
  { id: 'enemy.equipment', group: E, title: 'Техника потеряна', unit: 'шт.', better: 'higher' },
  { id: 'enemy.ammo.spent', group: E, title: 'Залпов израсходовано', unit: 'залпов', better: null },
  { id: 'enemy.ad.spent', group: E, title: 'Средств ПВО израсходовано', unit: 'шт.', better: null },
  { id: 'enemy.morale', group: E, title: 'МПС средний', unit: '%', better: 'lower' },
  { id: 'enemy.effort', group: E, title: 'Основные усилия — направление', unit: '', better: null },
  { id: 'enemy.guessed', group: E, title: 'Угадал направление удара', unit: '', better: null },
  { id: 'enemy.reserve.units', group: E, title: 'Резерв введён', unit: 'частей', better: null,
    hint: 'Оценка по смещению частей резерва больше 1 км' },
  { id: 'enemy.reserve.where', group: E, title: 'Резерв введён — куда', unit: '', better: null },
  { id: 'enemy.positions', group: E, title: 'Позиций потеряно', unit: 'шт.', better: 'higher' },
  { id: 'enemy.nextline', group: E, title: 'Потенциал противника на следующем рубеже', unit: 'усл. ед.', better: 'lower' },
];
