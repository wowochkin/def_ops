import type { SymbolDefinition } from '@def-ops/tactical-symbols';
import type { MapSymbolUse } from '../../../../../../packages/kshvi/src/scenario/initial-map';

export const STAFF_OPERATION_SYMBOL_ID = 'staff-banner-operation';
export const STAFF_FRONT_SYMBOL_ID = 'staff-banner-front';

export function isStaffMapBannerId(symbolId: string | undefined | null): boolean {
  return symbolId === STAFF_OPERATION_SYMBOL_ID || symbolId === STAFF_FRONT_SYMBOL_ID;
}

const BANNER_HASH = '0'.repeat(64);

const baseSource = {
  sourceDocument: 'Оперативное оформление штабных карт',
  page: 1,
  variant: 1,
  ruleText: 'Оперативный титр штабной карты',
  referenceFragment: { format: 'JPEG' as const, path: 'staff-banner', sha256: BANNER_HASH },
  gaps: [] as readonly string[],
};

export const STAFF_OPERATION_SYMBOL: SymbolDefinition = {
  id: STAFF_OPERATION_SYMBOL_ID,
  version: '1',
  name: 'Заголовок операции (сверху карты)',
  code: 'STAFF-OP-TITLE',
  purpose: 'Крупный центрированный заголовок операции с периодом проведения в верхней части карты',
  kind: 'POINT',
  frame: 'NONE',
  affiliation: 'FRIENDLY',
  forceType: 'COMMAND_POSTS',
  objectType: 'OPERATION_TITLE',
  organizationalLevel: null,
  modifiers: [],
  allowedModifierIds: [],
  labels: {},
  inscriptions: [
    {
      id: 'opLine1',
      text: 'Ход боевых действий в операции',
      elements: [],
      x: 0,
      y: 0,
      width: 360,
      height: 28,
      fontSize: 22,
      fill: '#161817',
      fontFamily: 'Arial Narrow, Roboto Condensed, sans-serif',
      fontWeight: '700',
      fontStyle: 'normal',
    },
    {
      id: 'opLine2',
      text: 'на главном операционном направлении',
      elements: [],
      x: 0,
      y: 28,
      width: 360,
      height: 28,
      fontSize: 22,
      fill: '#161817',
      fontFamily: 'Arial Narrow, Roboto Condensed, sans-serif',
      fontWeight: '700',
      fontStyle: 'normal',
    },
    {
      id: 'opDates',
      text: '(период проведения учения)',
      elements: [],
      x: 0,
      y: 56,
      width: 300,
      height: 24,
      fontSize: 19,
      fill: '#161817',
      fontFamily: 'Arial Narrow, Roboto Condensed, sans-serif',
      fontWeight: '700',
      fontStyle: 'normal',
    },
  ],
  labelLayout: {},
  color: '#161817',
  anchor: [0.5, 0.5],
  scaling: { minPx: 64, maxPx: 640, simplifyBelowZoom: 3 },
  geometry: { version: 1, template: 'UNIT', parameters: { viewBox: '0 0 220 68' } },
  status: 'APPROVED',
  source: { ...baseSource, symbolNumber: 'Т-1', fragmentId: 'staff-op-title' },
};

export const STAFF_FRONT_SYMBOL: SymbolDefinition = {
  id: STAFF_FRONT_SYMBOL_ID,
  version: '1',
  name: 'Фронт / группа армий (надпись с составом под чертой)',
  code: 'STAFF-FRONT-BANNER',
  purpose: 'Оперативное наименование фронта, группы армий или группировки войск с подчёркиванием и перечнем объединений',
  kind: 'POINT',
  frame: 'NONE',
  affiliation: 'FRIENDLY',
  forceType: 'COMMAND_POSTS',
  objectType: 'FRONT_BANNER',
  organizationalLevel: 'FRONT',
  modifiers: [],
  allowedModifierIds: [],
  labels: {},
  inscriptions: [
    {
      id: 'frontTitle',
      text: 'Степной фронт',
      elements: [],
      x: 0,
      y: 0,
      width: 280,
      height: 34,
      fontSize: 28,
      fill: '#161817',
      fontFamily: 'Arial Narrow, Roboto Condensed, sans-serif',
      fontWeight: '700',
      fontStyle: 'normal',
    },
    {
      id: 'frontUnits',
      text: '53, 69 А, 7 гв. А, 5 ВА',
      elements: [],
      x: 0,
      y: 38,
      width: 260,
      height: 20,
      fontSize: 15,
      fill: '#161817',
      fontFamily: 'Arial Narrow, Roboto Condensed, sans-serif',
      fontWeight: '700',
      fontStyle: 'normal',
    },
  ],
  labelLayout: {},
  color: '#161817',
  anchor: [0.5, 0.5],
  scaling: { minPx: 48, maxPx: 520, simplifyBelowZoom: 3 },
  geometry: { version: 1, template: 'UNIT', parameters: { viewBox: '0 0 200 58' } },
  status: 'APPROVED',
  source: { ...baseSource, symbolNumber: 'Т-2', fragmentId: 'staff-front-banner' },
};

export const STAFF_MAP_SYMBOLS: readonly SymbolDefinition[] = [
  STAFF_OPERATION_SYMBOL,
  STAFF_FRONT_SYMBOL,
];

export function isStaffBannerSymbolId(symbolId: string): boolean {
  return symbolId === STAFF_OPERATION_SYMBOL_ID || symbolId === STAFF_FRONT_SYMBOL_ID;
}

export function findStaffBannerSymbol(symbolId: string): SymbolDefinition | undefined {
  return STAFF_MAP_SYMBOLS.find(item => item.id === symbolId);
}

function escapeXml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function estimateCondensedWidth(text: string, fontSize: number): number {
  let units = 0;
  for (const ch of text) {
    if ('ШЩЖМЮФЫшщжмюфыWMW'.includes(ch)) units += 0.72;
    else if (' .,;:!|()[]"\'1Iil'.includes(ch)) units += 0.34;
    else units += 0.54;
  }
  return Math.ceil(units * fontSize);
}

export function renderStaffBannerSvg(
  symbolId: string,
  usage: Pick<MapSymbolUse, 'labels' | 'inscriptionStyles'> | undefined,
  isBlue: boolean,
): { svg: string; width: number; height: number } {
  const fontStack = "'Impact', 'Arial Narrow', 'Roboto Condensed', 'PT Sans Narrow', 'Helvetica Neue', Arial, sans-serif";
  if (symbolId === STAFF_OPERATION_SYMBOL_ID) {
    const line1 = (usage?.labels?.opLine1 ?? 'Ход боевых действий в операции').trim();
    const line2 = (usage?.labels?.opLine2 ?? 'на главном операционном направлении').trim();
    const dates = (usage?.labels?.opDates ?? '').trim();
    const lines = [
      ...(line1 ? [{ text: line1, size: 25, style: usage?.inscriptionStyles?.opLine1 }] : []),
      ...(line2 ? [{ text: line2, size: 25, style: usage?.inscriptionStyles?.opLine2 }] : []),
      ...(dates ? [{ text: dates, size: 21, style: usage?.inscriptionStyles?.opDates }] : []),
    ];
    if (!lines.length) lines.push({ text: 'Название операции', size: 25, style: undefined });
    const maxTextW = Math.max(180, ...lines.map(item => estimateCondensedWidth(item.text, item.size)));
    const width = Math.min(920, maxTextW + 36);
    const lineStep = 30;
    const height = lines.length * lineStep + 18;
    const cx = Math.round(width / 2);
    const ink = '#151716';
    const textEls = lines.map((item, index) => {
      const y = 28 + index * lineStep;
      const italic = item.style?.fontStyle === 'italic' ? 'italic' : 'normal';
      const weight = item.style?.fontWeight === '400' ? '700' : '900';
      return `<text x="${cx}" y="${y}" text-anchor="middle" font-family="${fontStack}" font-stretch="condensed" font-size="${item.size}" font-weight="${weight}" font-style="${italic}" letter-spacing="0.2" fill="${ink}" stroke="#f6f4ec" stroke-width="4.2" stroke-linejoin="round" paint-order="stroke fill">${escapeXml(item.text)}</text>`;
    }).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${textEls}</svg>`;
    return { svg, width, height };
  }

  // Надпись фронта / группы армий с чертой и составом армий снизу (как на образцах штабных карт)
  const defaultTitle = isBlue ? 'Группа армий «Юг»' : 'Степной фронт';
  const defaultUnits = isBlue ? '4 ТА, ОГ «Кемпф», 1 ТА, 6 А' : '53, 69 А, 7 гв. А, 5 ВА';
  const rawTitle = usage?.labels?.frontTitle;
  const rawUnits = usage?.labels?.frontUnits;
  const title = (rawTitle !== undefined ? rawTitle : defaultTitle).trim() || defaultTitle;
  const units = (rawUnits !== undefined ? rawUnits : defaultUnits).trim();
  const titleSize = 31;
  const unitsSize = 16;
  const titleStyle = usage?.inscriptionStyles?.frontTitle;
  const unitsStyle = usage?.inscriptionStyles?.frontUnits;
  const italic = titleStyle?.fontStyle
    ? titleStyle.fontStyle === 'italic'
    : isBlue;
  const fontStyleAttr = italic ? 'italic' : 'normal';
  const ink = isBlue ? '#153a8a' : '#161817';
  const titleW = estimateCondensedWidth(title, titleSize);
  const unitsW = units ? estimateCondensedWidth(units, unitsSize) : 0;
  const contentW = Math.max(150, titleW, unitsW);
  const width = Math.min(820, contentW + 32);
  const height = units ? 66 : 46;
  const cx = Math.round(width / 2);
  const ruleHalf = Math.round((contentW + 10) / 2);
  const ruleX1 = cx - ruleHalf;
  const ruleX2 = cx + ruleHalf;
  const ruleY = 37;

  const underlineSvg = isBlue
    ? `<line x1="${ruleX1}" y1="${ruleY}" x2="${ruleX2}" y2="${ruleY}" stroke="#f6f4ec" stroke-width="4.4" stroke-linecap="round"/><line x1="${ruleX1}" y1="${ruleY}" x2="${ruleX2}" y2="${ruleY}" stroke="${ink}" stroke-width="1.9" stroke-linecap="round"/>`
    : `<line x1="${ruleX1}" y1="${ruleY}" x2="${ruleX2}" y2="${ruleY}" stroke="#f6f4ec" stroke-width="5.5" stroke-linecap="square"/><line x1="${ruleX1}" y1="${ruleY - 1.1}" x2="${ruleX2}" y2="${ruleY - 1.1}" stroke="${ink}" stroke-width="1.6"/><line x1="${ruleX1}" y1="${ruleY + 1.5}" x2="${ruleX2}" y2="${ruleY + 1.5}" stroke="${ink}" stroke-width="1.1"/>`;

  const unitsFontStyle = unitsStyle?.fontStyle ? unitsStyle.fontStyle : fontStyleAttr;
  const unitsSvg = units
    ? `<text x="${cx}" y="56" text-anchor="middle" font-family="${fontStack}" font-stretch="condensed" font-size="${unitsSize}" font-weight="800" font-style="${unitsFontStyle}" letter-spacing="0.25" fill="${ink}" stroke="#f6f4ec" stroke-width="3.6" stroke-linejoin="round" paint-order="stroke fill">${escapeXml(units)}</text>`
    : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<text x="${cx}" y="31" text-anchor="middle" font-family="${fontStack}" font-stretch="condensed" font-size="${titleSize}" font-weight="900" font-style="${fontStyleAttr}" letter-spacing="0.3" fill="${ink}" stroke="#f6f4ec" stroke-width="4.4" stroke-linejoin="round" paint-order="stroke fill">${escapeXml(title)}</text>`
    + underlineSvg
    + unitsSvg
    + `</svg>`;
  return { svg, width, height };
}

export function renderStaffBannerPreviewSvg(symbolId: string): string {
  if (symbolId === STAFF_OPERATION_SYMBOL_ID) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 44" width="64" height="32">`
      + `<rect x="2" y="2" width="84" height="40" rx="3" fill="#f3f1e8" stroke="#4b5250" stroke-width="1.5" stroke-dasharray="4 2"/>`
      + `<text x="44" y="18" text-anchor="middle" font-family="Arial Narrow, sans-serif" font-size="9.5" font-weight="800" fill="#161817">ХОД ОПЕРАЦИИ</text>`
      + `<text x="44" y="30" text-anchor="middle" font-family="Arial Narrow, sans-serif" font-size="8" font-weight="700" fill="#2e3533">(даты учения)</text>`
      + `</svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 44" width="64" height="32">`
    + `<rect x="2" y="2" width="84" height="40" rx="3" fill="#f3f1e8"/>`
    + `<text x="44" y="19" text-anchor="middle" font-family="Arial Narrow, sans-serif" font-size="11" font-weight="900" fill="#161817">Степной фронт</text>`
    + `<line x1="10" y1="23.5" x2="78" y2="23.5" stroke="#161817" stroke-width="1.5"/>`
    + `<text x="44" y="34" text-anchor="middle" font-family="Arial Narrow, sans-serif" font-size="7.5" font-weight="800" fill="#161817">53, 69 А, 7 гв. А, 5 ВА</text>`
    + `</svg>`;
}
