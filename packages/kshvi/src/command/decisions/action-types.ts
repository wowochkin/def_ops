import type { StaffAreaId } from '../command-scenario';
import type { CommandUnit } from '../operation/types';
import type { ActionType } from './types';

function act(
  id: string,
  area: StaffAreaId,
  title: string,
  needsUnits: boolean,
  target: ActionType['target'],
  resource: ActionType['resource'] = null,
  irreversible = false,
): ActionType {
  return { id, area, title, needsUnits, target, resource, irreversible };
}

export const ACTION_TYPES: readonly ActionType[] = [
  act('attack', 'DIRECTIONS', 'Наступление на район', true, 'AREA'),
  act('defend', 'DIRECTIONS', 'Переход к обороне района', true, 'AREA'),
  act('regroup', 'DIRECTIONS', 'Перегруппировка по маршруту', true, 'ROUTE'),
  act('commit-second-echelon', 'DIRECTIONS', 'Ввод второго эшелона', true, 'AREA', null, true),
  act('cross-river', 'DIRECTIONS', 'Форсирование реки', true, 'POINT', null, true),
  act('withdraw', 'DIRECTIONS', 'Отход на рубеж', true, 'LINE'),
  act('cover-flank', 'DIRECTIONS', 'Прикрытие фланга и стыка', true, 'AREA'),
  act('commit-strategic-reserve', 'DIRECTIONS', 'Ввод стратегического резерва', true, 'AREA', null, true),
  act('recon-area', 'INTELLIGENCE', 'Разведка района', true, 'AREA'),
  act('recon-route', 'INTELLIGENCE', 'Разведка маршрута', true, 'ROUTE'),
  act('satellite-tasking', 'INTELLIGENCE', 'Задание космической разведке', false, 'AREA'),
  act('confirm-contact', 'INTELLIGENCE', 'Подтверждение сведений о противнике', true, 'POINT'),
  act('counter-recon', 'INTELLIGENCE', 'Противодействие разведке противника', true, 'AREA'),
  act('missile-strike-node', 'FIRES', 'Ракетный удар по узлу', true, 'POINT', 'MISSILES', true),
  act('artillery-fire-area', 'FIRES', 'Огонь артиллерии по району', true, 'AREA', 'AMMO_SALVOS', true),
  act('counter-battery', 'FIRES', 'Контрбатарейная борьба', true, 'AREA', 'AMMO_SALVOS', true),
  act('mlrs-salvo', 'FIRES', 'Залп реактивных систем', true, 'AREA', 'AMMO_SALVOS', true),
  act('artillery-reposition', 'FIRES', 'Смена огневых позиций', true, 'AREA'),
  act('air-strike', 'AIR_AND_AIR_DEFENSE', 'Удар авиации', true, 'POINT', 'SORTIES', true),
  act('combat-air-patrol', 'AIR_AND_AIR_DEFENSE', 'Боевое патрулирование', true, 'AREA', 'SORTIES'),
  act('air-cover', 'AIR_AND_AIR_DEFENSE', 'Прикрытие войск с воздуха', true, 'AREA', 'SORTIES'),
  act('air-defense-cover', 'AIR_AND_AIR_DEFENSE', 'Прикрытие района средствами ПВО', true, 'AREA'),
  act('air-defense-redeploy', 'AIR_AND_AIR_DEFENSE', 'Перемещение средств ПВО', true, 'ROUTE'),
  act('air-defense-infrastructure', 'AIR_AND_AIR_DEFENSE', 'Прикрытие объекта инфраструктуры', true, 'POINT'),
  act('drone-recon-sweep', 'DRONES_AND_EW', 'Воздушная разведка беспилотниками', true, 'AREA', 'DRONES'),
  act('drone-strike', 'DRONES_AND_EW', 'Удар беспилотниками', true, 'POINT', 'DRONES', true),
  act('loitering-strike', 'DRONES_AND_EW', 'Удар барражирующими боеприпасами', true, 'POINT', 'DRONES', true),
  act('drone-cover', 'DRONES_AND_EW', 'Прикрытие войск беспилотниками', true, 'AREA', 'DRONES'),
  act('ew-suppress', 'DRONES_AND_EW', 'Подавление связи и навигации', true, 'AREA'),
  act('ew-protect', 'DRONES_AND_EW', 'Защита своей связи', true, 'AREA'),
  act('supply-convoy', 'LOGISTICS', 'Подвоз по маршруту', true, 'ROUTE', 'SUPPLY_TONS'),
  act('fuel-resupply', 'LOGISTICS', 'Пополнение ГСМ', true, 'ROUTE', 'SUPPLY_TONS'),
  act('ammo-resupply', 'LOGISTICS', 'Подвоз боеприпасов', true, 'ROUTE', 'SUPPLY_TONS'),
  act('redistribute-stocks', 'LOGISTICS', 'Перераспределение запасов', true, null, 'SUPPLY_TONS'),
  act('evacuate-wounded', 'LOGISTICS', 'Эвакуация раненых', true, 'ROUTE'),
  act('rotate-for-recovery', 'LOGISTICS', 'Вывод на отдых и ротация', true, 'AREA'),
  act('repair-equipment', 'LOGISTICS', 'Ремонт и эвакуация техники', true, 'AREA'),
  act('relay-restore', 'COMMUNICATIONS', 'Восстановление связи', true, 'AREA'),
  act('comms-reroute', 'COMMUNICATIONS', 'Переход на резервный канал', true, null),
  act('command-post-relocate', 'COMMUNICATIONS', 'Перенос пункта управления', true, 'POINT'),
  act('command-post-camouflage', 'COMMUNICATIONS', 'Маскировка пункта управления', true, 'AREA'),
  act('radio-silence', 'COMMUNICATIONS', 'Режим радиомолчания', true, 'AREA'),
  act('build-crossing', 'ENGINEERING_AND_PROTECTION', 'Наведение переправы', true, 'POINT'),
  act('demine-route', 'ENGINEERING_AND_PROTECTION', 'Разминирование маршрута', true, 'ROUTE'),
  act('lay-obstacles', 'ENGINEERING_AND_PROTECTION', 'Установка заграждений', true, 'LINE', null, true),
  act('fortify-line', 'ENGINEERING_AND_PROTECTION', 'Оборудование рубежа', true, 'LINE'),
  act('disaster-response', 'ENGINEERING_AND_PROTECTION', 'Ликвидация последствий катастрофы', true, 'AREA'),
  act('radiation-chemical-protection', 'ENGINEERING_AND_PROTECTION', 'Защита от заражения', true, 'AREA'),
  act('evacuate-zone', 'ENGINEERING_AND_PROTECTION', 'Вывод сил из опасной зоны', true, 'AREA'),
  act('demolish-bridge', 'ENGINEERING_AND_PROTECTION', 'Подрыв моста', true, 'POINT', null, true),
  act('remote-mining', 'ENGINEERING_AND_PROTECTION', 'Дистанционное минирование', true, 'POINT', null, true),
  act('special-raid', 'INTELLIGENCE', 'Рейд спецназа', true, 'POINT'),
  act('sabotage-rear', 'DIRECTIONS', 'Диверсия в тылу противника', true, 'POINT', null, true),
  act('demonstrate-false-position', 'DIRECTIONS', 'Демонстрация ложного развёртывания', true, 'AREA'),
] as const;

const ACTION_TYPE_BY_ID = new Map(ACTION_TYPES.map(item => [item.id, item]));

export function actionTypeById(id: string): ActionType | null {
  return ACTION_TYPE_BY_ID.get(id) ?? null;
}

export function actionTypesOfArea(area: StaffAreaId): readonly ActionType[] {
  return ACTION_TYPES.filter(item => item.area === area);
}

export const AREA_TYPICAL_ACTION_IDS: Readonly<Record<StaffAreaId, readonly string[]>> = {
  DIRECTIONS: ['defend', 'attack', 'cover-flank'],
  INTELLIGENCE: ['recon-area', 'satellite-tasking', 'confirm-contact'],
  FIRES: ['artillery-fire-area', 'counter-battery', 'missile-strike-node'],
  AIR_AND_AIR_DEFENSE: ['air-defense-cover', 'combat-air-patrol', 'air-strike'],
  DRONES_AND_EW: ['drone-recon-sweep', 'ew-protect', 'ew-suppress'],
  LOGISTICS: ['rotate-for-recovery', 'repair-equipment', 'redistribute-stocks'],
  COMMUNICATIONS: ['relay-restore', 'comms-reroute', 'command-post-camouflage'],
  ENGINEERING_AND_PROTECTION: ['disaster-response', 'radiation-chemical-protection', 'evacuate-zone'],
};

export const AREA_SERVICES: Readonly<Record<StaffAreaId, readonly CommandUnit['service'][]>> = {
  DIRECTIONS: ['GROUND', 'SPECIAL'],
  INTELLIGENCE: ['DRONES', 'SPECIAL'],
  FIRES: ['MISSILE', 'ARTILLERY'],
  AIR_AND_AIR_DEFENSE: ['AIR', 'AIR_DEFENSE'],
  DRONES_AND_EW: ['DRONES', 'EW'],
  LOGISTICS: ['LOGISTICS'],
  COMMUNICATIONS: ['SIGNALS'],
  ENGINEERING_AND_PROTECTION: ['ENGINEERS', 'PROTECTION'],
};