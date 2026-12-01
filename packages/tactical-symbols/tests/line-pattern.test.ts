import { expect, it } from 'vitest';
import { getSymbol } from '../src/registry';
import { areaSignPattern, lineSignPattern, signMode } from '../src/source-vector';

it('разгранлиния полка — штрихпунктир с крюком на обоих концах, а не сплошная линия', () => {
  const pattern = lineSignPattern(getSymbol('source-35-1'));
  expect(pattern?.hooks).toBe(true);
  expect(pattern?.parallel).toBe(false);
  expect(pattern?.paired).toBe(false);
  expect(pattern?.dashes[0]).toEqual([4, 3, 1, 3]);
  expect(signMode(getSymbol('source-35-1'))).toBe('line');
});

it('разгранлиния корпуса — две линии, одна из них пунктир, крюки только на концах', () => {
  const pattern = lineSignPattern(getSymbol('source-33-1'))!;
  expect(pattern.hooks).toBe(true);
  expect(pattern.parallel).toBe(true);
  expect(pattern.paired).toBe(false);
  expect(pattern.dashes[0]).toEqual([4, 3]);
  expect(pattern.dashes[1]).toBeNull();
  expect(signMode(getSymbol('source-30-1'))).toBe('line');
  expect(lineSignPattern(getSymbol('source-30-1'))?.parallel).toBe(true);
  expect(signMode(getSymbol('source-36-1'))).toBe('line');
  expect(lineSignPattern(getSymbol('source-36-1'))?.dashes[0]).toEqual([8, 3]);
});

it('расположение части — область, танк остаётся точкой, район авиации не теряет овалы', () => {
  expect(signMode(getSymbol('source-38-1'))).toBe('area');
  expect(signMode(getSymbol('source-37-1'))).toBe('area');
  expect(signMode(getSymbol('source-75-1'))).toBe('point');
  expect(signMode(getSymbol('source-71-1'))).toBe('point');
  expect(signMode(getSymbol('source-41-1'))).toBe('area');
  expect(lineSignPattern(getSymbol('source-41-1'))?.hooks).toBe(false);
  expect(lineSignPattern(getSymbol('source-41-1'))?.paired).toBe(true);
});

it('у границы оставляет засечку, а не весь образец линии с подписью', () => {
  const pattern = lineSignPattern(getSymbol('source-34-1'));
  expect(pattern?.stroke).toBe('#ff0000');
  expect(pattern?.markSvg).toContain('<path');
  expect(pattern?.markSvg).not.toContain('L 195.998436');
  expect(pattern!.spacing).toBeGreaterThanOrEqual(72);
  expect(pattern!.spacing).toBeLessThanOrEqual(160);
});

it('у района авиации засечка — овал, а не голый контур, подпись «6 иад» отдельно', () => {
  const pattern = lineSignPattern(getSymbol('source-41-1'));
  expect(pattern?.stroke).toBe('#ff0000');
  expect(pattern?.label).toBe('6 иад');
  expect(pattern?.paired).toBe(true);
  expect(pattern?.markSvg).toContain('221.649487');
  expect(pattern?.markSvg).not.toContain('6 иад');
  const width = Number(pattern?.markSvg.match(/width="(\d+)"/)?.[1]);
  expect(width).toBeGreaterThan(8);
  expect(width).toBeLessThan(50);
});

it('у артиллерийской колонны короткие чёрные засечки не превращают маршрут во вторую линию', () => {
  const pattern = lineSignPattern(getSymbol('source-68-3'));
  expect(pattern?.paired).toBe(false);
  expect(pattern?.head).toBe(true);
  expect(pattern?.label).toBe('2 ад');
  expect(pattern?.bodySvg).toContain('160.398265');
});

it('исходный рубеж — пунктир с засечкой на обоих концах, а не широкая плашка', () => {
  const pattern = lineSignPattern(getSymbol('source-52-1'))!;
  expect(pattern.endTicks).toBe(true);
  expect(pattern.sideArrow).toBe(false);
  expect(pattern.markSvg).toBe('');
  expect(pattern.dashes[0]).toEqual([8, 3]);
});

it('рубеж перехода в атаку — засечки на концах и стрелка сбоку, без линейки подписи', () => {
  const pattern = lineSignPattern(getSymbol('source-54-1'))!;
  expect(pattern.endTicks).toBe(true);
  expect(pattern.sideArrow).toBe(true);
  expect(pattern.head).toBe(false);
  const width = Number(pattern.markSvg.match(/width="(\d+)"/)?.[1]);
  expect(width).toBeGreaterThan(6);
  expect(width).toBeLessThan(40);
});

it('удар на главном направлении — две линии и стрелка, второй штрих не становится засечкой', () => {
  const pattern = lineSignPattern(getSymbol('source-49-1'))!;
  expect(pattern.head).toBe(true);
  expect(pattern.parallel).toBe(true);
  expect(pattern.paired).toBe(false);
  expect(pattern.bodySvg).toBeNull();
});

it('рамка походной колонны сидит над штрихом, а не центром на нём', () => {
  const pattern = lineSignPattern(getSymbol('source-68-6'))!;
  const box = pattern.bodySvg?.match(/viewBox="([^"]+)"/)?.[1].split(/\s+/).map(Number);
  expect(box).toHaveLength(4);
  const centerY = box![1]! + box![3]! / 2;
  expect(centerY).toBeGreaterThan(90);
  expect(centerY).toBeLessThan(96);
  expect(box![1]!).toBeLessThan(80);
});

it('у колонны одна линия и стрелка на конце, а не парный штрих границы', () => {
  const pattern = lineSignPattern(getSymbol('source-68-1'));
  expect(pattern?.label).toContain('мсд');
  expect(pattern?.paired).toBe(false);
  expect(pattern?.head).toBe(true);
  expect(pattern?.bodySvg).toContain('151.849218');
  expect(pattern?.markSvg).not.toContain('151.849218');
  expect(pattern?.markSvg).not.toContain('<text');
  expect(pattern?.markSvg).not.toContain('xlink:href');
});

it('точечные знаки с белой подложкой и стационарные пункты управления не превращаются в линии или квадраты', () => {
  for (const id of ['source-6-1', 'source-100-1', 'mpo-013', 'mpo-016', 'mpo-017', 'source-455-1', 'source-497-1', 'source-556-1', 'source-596-1', 'source-605-1']) {
    expect(signMode(getSymbol(id)), id).toBe('point');
  }
  const mobileHq = lineSignPattern(getSymbol('source-72-1'))!;
  expect(signMode(getSymbol('source-72-1'))).toBe('line');
  expect(mobileHq.head).toBe(true);
  expect(mobileHq.bodySvg).toContain('<svg');
});

it('позиционный район ЗРВ и район эвакуации выделяют угловой знак для вершин полигона', () => {
  const zrv = areaSignPattern(getSymbol('source-45-1'))!;
  expect(signMode(getSymbol('source-45-1'))).toBe('area');
  expect(zrv.vertexMarkSvg).toContain('<svg');
  expect(zrv.interiorSvg).toBeNull();
  expect(areaSignPattern(getSymbol('source-263-1'))?.vertexMarkSvg).toContain('<svg');
});

it('зоны затопления и районы МПО сохраняют диагональную штриховку, пунктир и внутренние эмблемы', () => {
  expect(areaSignPattern(getSymbol('source-309-1'))?.hatchColors).toEqual(['#007cc3']);
  expect(areaSignPattern(getSymbol('source-310-1'))?.dashes).toEqual([5, 3]);
  const floodWithDam = areaSignPattern(getSymbol('source-311-1'))!;
  expect(floodWithDam.hatchColors).toEqual(['#007cc3']);
  expect(floodWithDam.interiorSvg).toContain('<svg');
  const mpo8 = areaSignPattern(getSymbol('mpo-008'))!;
  expect(mpo8.fill).toBe('#ffff00');
  expect(mpo8.hatchColors).toEqual(['#808000']);
  const mpo11 = areaSignPattern(getSymbol('mpo-011'))!;
  expect(mpo11.hatchColors).toEqual(['#0000ff', '#ff0000']);
  expect(mpo11.interiorSvg).toBeNull();
  for (const id of ['source-181-1', 'source-184-1', 'source-324-1', 'source-475-1']) {
    expect(areaSignPattern(getSymbol(id))?.interiorSvg, id).toContain('<svg');
  }
});

it('манёвренные стрелки, перевозки и военно-автомобильные дороги сохраняют дуги рубежей, шпалы и цветные полосы', () => {
  const counterstrike = lineSignPattern(getSymbol('source-51-1'))!;
  expect(counterstrike.head).toBe(true);
  expect(counterstrike.tailSvg).toContain('<svg');

  const retreat = lineSignPattern(getSymbol('source-60-1'))!;
  expect(retreat.head).toBe(true);
  expect(retreat.headAngle).toBe(0);
  expect(retreat.tailSvg).toContain('<svg');

  const stopped = lineSignPattern(getSymbol('source-59-1'))!;
  expect(stopped.head).toBe(true);
  expect(stopped.markSvg).toContain('<svg');

  const railMove = lineSignPattern(getSymbol('source-69-1'))!;
  expect(railMove.head).toBe(true);
  expect(railMove.crossTicks).toBe(true);

  const seaMove = lineSignPattern(getSymbol('source-69-3'))!;
  expect(seaMove.head).toBe(true);
  expect(seaMove.parallel).toBe(false);
  expect(seaMove.bodySvg).toContain('<svg');

  const road = lineSignPattern(getSymbol('source-477-3'))!;
  expect(road.stroke).toBe('#ff6600');
  expect(road.parallel).toBe(true);
  expect(road.markSvg).toBe('');

  for (const schematicId of ['source-74-3', 'source-111-1', 'source-114-1', 'source-115-1', 'source-117-1', 'source-318-1', 'source-330-1']) {
    expect(lineSignPattern(getSymbol(schematicId)), schematicId).toBeNull();
  }
});

it('распознаёт сужающиеся стрелы (сплошную и пунктирную), рубеж ПТРез, участок прорыва, оборону и зону разведки', () => {
  const solidStrike = lineSignPattern(getSymbol('source-49-1'))!;
  expect(solidStrike.taperedArrow).toBe(true);
  expect(solidStrike.filledHead).toBe(true);
  expect(solidStrike.dashes[0]).toBeNull();

  const dashedStrike = lineSignPattern(getSymbol('source-50-1'))!;
  expect(signMode(getSymbol('source-50-1'))).toBe('line');
  expect(dashedStrike.taperedArrow).toBe(true);
  expect(dashedStrike.filledHead).toBe(false);
  expect(dashedStrike.dashes[0]).toEqual([8, 3]);

  const army3 = lineSignPattern(getSymbol('source-39-1'))!;
  const army5 = lineSignPattern(getSymbol('source-39-2'))!;
  expect(army3.bracketHooks).toBe(true);
  expect(army3.flankStartSvg).toBeNull();
  expect(army5.bracketHooks).toBe(true);
  expect(army5.flankStartSvg).toContain('<svg');
  expect(army5.flankEndSvg).toContain('<svg');

  const ptReserve = lineSignPattern(getSymbol('source-55-1'))!;
  expect(signMode(getSymbol('source-55-1'))).toBe('line');
  expect(ptReserve.endTicks).toBe(true);
  expect(ptReserve.dashes[0]).toEqual([5, 3.5]);
  expect(ptReserve.flankStartSvg).toContain('<svg');
  expect(ptReserve.flankEndSvg).toContain('<svg');

  expect(lineSignPattern(getSymbol('source-61-1'))?.exteriorTeeth).toBe(true);
  expect(signMode(getSymbol('source-64-1'))).toBe('line');
  expect(lineSignPattern(getSymbol('source-64-1'))?.corridorArrows).toBe('forward');
  expect(signMode(getSymbol('source-157-1'))).toBe('line');
  expect(lineSignPattern(getSymbol('source-157-1'))?.corridorArrows).toBe('both');

  expect(areaSignPattern(getSymbol('source-56-1'))?.tacticalShape).toBe('breakthrough');
  const counterprep = areaSignPattern(getSymbol('source-57-1'))!;
  expect(counterprep.tacticalShape).toBe('counterprep');
  expect(counterprep.interiorSvg).toBeNull();

  expect(areaSignPattern(getSymbol('source-37-1'))?.interiorSvg).toContain('<svg');
  expect(areaSignPattern(getSymbol('source-37-1'))?.fill).toBeNull();

  const tankDef = areaSignPattern(getSymbol('source-40-1'))!;
  const motorDef = areaSignPattern(getSymbol('source-40-2'))!;
  expect(tankDef.edgeTeeth).toBe('front');
  expect(tankDef.edgeMarkSvg).toContain('<svg');
  expect(motorDef.edgeTeeth).toBe('front');
  expect(motorDef.edgeMarkSvg).toBeNull();
  expect(areaSignPattern(getSymbol('source-62-1'))?.edgeTeeth).toBe('all');

  const reconZone = areaSignPattern(getSymbol('source-202-1'))!;
  expect(reconZone.edgeBadgeText).toBe('Ф');
  expect(reconZone.suppressSampleCaption).toBe(true);
  expect(reconZone.interiorSvg).toBeNull();

  expect(areaSignPattern(getSymbol('source-291-1'))?.hatchColors).toEqual(['#000000']);
  expect(areaSignPattern(getSymbol('source-236-1'))?.hatchColors).toEqual(['#000000']);
});
