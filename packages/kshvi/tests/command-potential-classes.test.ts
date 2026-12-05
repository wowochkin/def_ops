import { describe, expect, it } from 'vitest';
import { classifyWeapon, weaponCoefficient, type WeaponClass } from '../src/command';

const BELGOROD: Record<string, WeaponClass> = {
  'Автомобиль КамАЗ-5350': 'TRANSPORT', 'БМП-3': 'IFV', 'БМП-2': 'IFV', '152-мм САУ 2С19 «Мста-С»': 'ARTILLERY',
  'Автотопливозаправщик АТЗ-10': 'TRANSPORT', 'Грузовой автомобиль': 'TRANSPORT', 'Танк Т-90М «Прорыв»': 'TANK',
  'Танк Т-72Б3': 'TANK', 'Боевая машина пехоты': 'IFV', '122-мм РСЗО «Торнадо-Г»': 'MLRS', 'Основной танк': 'TANK',
  'КШМ Р-149МА1': 'COMMAND', 'ЗРПК «Панцирь-С1»': 'SPAAG', 'Топливозаправщик': 'TRANSPORT',
  '155-мм самоходная гаубица': 'ARTILLERY', 'Комплекс БПЛА «Орлан-10»': 'UAV', 'Истребитель Су-35С': 'FIGHTER',
  'БТР-82А': 'APC', 'СОУ ЗРК «Бук-М3»': 'SAM', 'Зенитный ракетный комплекс': 'SAM', 'Штурмовик Су-25СМ3': 'ATTACK_AIRCRAFT',
  'Реактивная система залпового огня': 'MLRS', 'Бомбардировщик Су-34': 'BOMBER',
  '300-мм РСЗО «Торнадо-С»': 'MLRS', 'Орудия — калибра до 155 мм': 'ARTILLERY', 'Бомбардировщик': 'BOMBER',
  'Истребитель F-16': 'FIGHTER', 'Штурмовик': 'ATTACK_AIRCRAFT',
  'Разведывательные беспилотные летательные аппараты — среднего действия': 'UAV',
  // Ракетные комплексы и РЭБ в наземном бою не участвуют: удары ракет и РЭБ — в системах современного боя.
  'Пусковая установка ОТРК «Искандер-М»': 'OTHER', 'Пусковая установка оперативно-тактических ракет': 'OTHER',
  'Комплекс РЭБ «Борисоглебск-2»': 'OTHER', 'Комплекс радиоэлектронной борьбы': 'OTHER',
};

describe('классы образцов боевого потенциала', () => {
  it('все образцы «Белгорода» распознаны', () => {
    for (const [t, c] of Object.entries(BELGOROD)) expect(classifyWeapon(t), t).toBe(c);
  });
  it('зенитные, РСЗО, ПТРК и вертолёты', () => {
    expect(classifyWeapon('ЗСУ «Тунгуска»')).toBe('SPAAG');
    expect(classifyWeapon('РСЗО «Град»')).toBe('MLRS');
    expect(classifyWeapon('РСЗО «Смерч»')).toBe('MLRS');
    expect(classifyWeapon('ПТРК «Корнет»')).toBe('ATGM');
    expect(classifyWeapon('Вертолёт Ка-52')).toBe('HELICOPTER');
  });
  it('фикстурные латинские typeId распознаются', () => {
    expect(classifyWeapon('tank')).toBe('TANK');
    expect(classifyWeapon('ifv')).toBe('IFV');
  });
  it('неизвестный образец — OTHER', () => expect(classifyWeapon('Понтонный парк ПП-2005')).toBe('OTHER'));
  it('«тор» и «т-» — только отдельным словом', () => {
    expect(classifyWeapon('ЗРК «Тор-М2»')).toBe('SAM');
    expect(classifyWeapon('Моторная лодка')).toBe('OTHER');
  });
  it('коэффициент образца перекрывает класс', () => {
    expect(weaponCoefficient('Танк Т-90М «Прорыв»', 'TANK')).toBe(1.3);
    expect(weaponCoefficient('Танк Т-72Б3', 'TANK')).toBe(1.0);
    expect(weaponCoefficient('Грузовой автомобиль', 'TRANSPORT')).toBe(0);
  });
});
