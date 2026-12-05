import type { WeaponClass } from './coefficients';

// `\b` в JavaScript не работает с кириллицей — граница слова задана через \p{L}.
const WORD_START = '(?<!\\p{L})';
const WORD_END = '(?!\\p{L})';

// Порядок важен: зенитные и РСЗО — раньше артиллерии.
const RULES: Array<[WeaponClass, string]> = [
  ['SPAAG', 'зрпк|панцирь|тунгуска'],
  ['SAM', `зрк|зенитн|бук|${WORD_START}тор${WORD_END}|с-300|с-400`],
  ['MLRS', 'рсзо|залпового огня|торнадо|град|ураган|смерч|mlrs'],
  ['TANK', `танк|${WORD_START}т-\\d|tank`],
  ['IFV', 'бмп|бмд|боевая машина пехоты|ifv'],
  ['APC', 'бтр|бронетранспорт|apc'],
  ['ARTILLERY', 'сау|гаубиц|миномёт|миномет|пушк|орудие|artillery'],
  ['ATGM', 'птрк|корнет|конкурс'],
  ['UAV', 'бпла|беспилот|орлан|ланцет|герань'],
  ['ATTACK_AIRCRAFT', 'штурмовик|су-25'],
  ['BOMBER', 'бомбардировщик|су-34|су-24'],
  ['FIGHTER', 'истребител|су-35|су-30|миг-29|миг-31'],
  ['HELICOPTER', 'вертол[её]т|ка-52|ми-28|ми-24|ми-8'],
  ['COMMAND', 'кшм|р-149|командно-штабн'],
  ['TRANSPORT', 'камаз|урал|автомоб|заправщик|атз|грузов|тягач'],
];

const COMPILED = RULES.map(([weaponClass, pattern]) => [weaponClass, new RegExp(pattern, 'iu')] as const);

export function classifyWeapon(title: string): WeaponClass {
  for (const [weaponClass, regex] of COMPILED) if (regex.test(title)) return weaponClass;
  return 'OTHER';
}
