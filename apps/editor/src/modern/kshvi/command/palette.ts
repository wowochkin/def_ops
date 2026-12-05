import { STAFF_AREAS, type StaffAreaId } from '@def-ops/kshvi/command';

export const COMMAND_BACKGROUND = '#0e141b';

export type CommandSemanticId = 'OWN' | 'ENEMY' | 'UNCONFIRMED' | 'PLAN_BROKEN' | 'DEADLINE';

export type ColorVision = 'protanopia' | 'deuteranopia' | 'tritanopia';

export const COMMAND_SEMANTICS: Readonly<
  Record<
    CommandSemanticId,
    Readonly<{ label: string; color: string; glyph: string; dash: 'solid' | 'dashed' | 'dotted' }>
  >
> = {
  OWN: { label: 'Свои', color: '#56B4E9', glyph: '■', dash: 'solid' },
  ENEMY: { label: 'Противник', color: '#CC79A7', glyph: '◆', dash: 'solid' },
  UNCONFIRMED: { label: 'Неподтверждённое', color: '#E2E6EA', glyph: '?', dash: 'dashed' },
  PLAN_BROKEN: { label: 'Срыв плана', color: '#D55E00', glyph: '▲', dash: 'solid' },
  DEADLINE: { label: 'Срок истекает', color: '#F0E442', glyph: '◔', dash: 'solid' },
};

export function semanticColor(id: CommandSemanticId): string {
  return COMMAND_SEMANTICS[id].color;
}

/** Нейтральные и вспомогательные тона (не пять смыслов). */
export const COMMAND_NEUTRAL = {
  ink: '#E8F0EB',
  fg: '#E6EAED',
  muted: '#A8B8BC',
  dim: '#7F9997',
  line: '#385157',
  surface: '#182B31',
  surfaceDeep: '#0B181B',
  accent: '#B4DCCE',
  halo: '#1A1D21',
  stroke: '#EDF5EF',
  white: '#FFFFFF',
  black: '#000000',
  mapBg: '#1A1D21',
  commander: '#F5F5F5',
  labelOnMap: '#F5F5F5',
  roomBg: '#14181C',
  roomSyncOk: '#4CAF87',
  roomSyncLag: '#D4A54A',
  roomSyncLost: '#C95D5D',
  roomSyncAbsent: '#8B949A',
  statusOk: '#009E73',
  statusWarn: '#E69F00',
  statusNoPlan: '#A7BBB8',
  statusUnknown: '#7F9997',
  chartPlan: '#C8DCD6',
  chartForecast: '#56B4E9',
  chartOther: '#9AB0AA',
  chartAxis: '#2F4248',
  chartEmpty: '#8A9A9E',
  chartHighlight: '#E69F00',
  chartInk: '#102A2B',
  chartGaugeHub: '#1B2D32',
  chartGaugeTrack: '#3F555C',
  chartMark: '#5F6F73',
  chartSevere: '#C62828',
  chartBreakFill: '#1A2A2C',
  multi1: '#0072B2',
  multi2: '#E69F00',
  multi3: '#009E73',
  multi4: '#CC79A7',
  sparkMulti: '#56B4E9',
  debriefMuted: '#9AA0A6',
  debriefAlert: '#F28B82',
  debriefWarn: '#FDD663',
  debriefBorder: '#3C4043',
  debriefFocus: '#8AB4F8',
  decisionsBg: '#0D1C21',
  decisionsAccent: '#F4C87D',
  decisionsFocus: '#B4DCCE',
  decisionsMuted: '#C8D8D3',
  decisionsBtnBg: '#21373D',
  decisionsBtnHover: '#29453F',
  decisionsPrimaryBg: '#B4DCCE',
  decisionsPrimaryFg: '#102A2B',
  decisionsFieldBorder: '#536B70',
  decisionsScrollbar: '#658780',
  decisionsOwnBorder: '#658780',
  decisionsEnemyBorder: '#9A6858',
  decisionsEnemyFg: '#EFC4AE',
  decisionsDeadlineBorder: '#E6AC79',
  mapFocus: '#5DE0FF',
  mapSkyLow: '#7896BE',
  mapSkyHigh: '#5A78AA',
  mapSkySat: '#3C5A96',
  mapAdCover: '#50C878',
  mapEw: '#A050DC',
  mapStrike: '#FF922B',
  mapSideRed: '#F0524A',
  mapSideBlue: '#5B9BFF',
  mapMine: '#E03131',
  mapMineSuspect: '#F08C00',
  mapFlood: '#4DABF7',
  mapExclusion: '#FF922B',
  mapDestroyed: '#A87C4F',
  mapSatellite: '#C6E84A',
  mapSkyLine: '#C8D4E8',
  mapCommsLost: '#9AA3AD',
  mapZoneFallback: '#888888',
  mapZoneFillFallback: '#C8C8C8',
  indicatorOverview: [
    '#4A9FD4',
    '#7CB87A',
    '#E07B39',
    '#C9A227',
    '#9B7ED8',
    '#5BC0DE',
    '#6AB04C',
    '#8E7CC3',
    '#45B7AA',
    '#A67C52',
    '#E17055',
    '#B5838D',
    '#D63031',
    '#74B9FF',
    '#636E72',
    '#F1C40F',
  ],
  area: ['#B388FF', '#2EE6C5', '#FFA040', '#C6E84A', '#FF7EB6', '#5DE0FF', '#D8B98A', '#FFE14D'],
} as const;

const AREA_COLOR_LIST = COMMAND_NEUTRAL.area;

export const AREA_COLORS: Readonly<Record<StaffAreaId, string>> = Object.fromEntries(
  STAFF_AREAS.map((area, index) => [area, AREA_COLOR_LIST[index]!]),
) as Record<StaffAreaId, string>;

export const COMMANDER_COLOR = COMMAND_NEUTRAL.commander;

export const SEMANTIC_COLORS = {
  own: semanticColor('OWN'),
  enemy: semanticColor('ENEMY'),
  unconfirmed: semanticColor('UNCONFIRMED'),
  overdue: semanticColor('PLAN_BROKEN'),
  soon: semanticColor('DEADLINE'),
} as const;

export const STACK_SERIES_COLORS = [
  COMMAND_NEUTRAL.multi1,
  COMMAND_NEUTRAL.multi2,
  COMMAND_NEUTRAL.multi3,
  COMMAND_NEUTRAL.multi4,
] as const;

export const MULTI_SERIES_COLORS = [
  COMMAND_NEUTRAL.sparkMulti,
  COMMAND_NEUTRAL.multi2,
  COMMAND_NEUTRAL.multi3,
  COMMAND_NEUTRAL.multi4,
] as const;

export function areaColor(area: StaffAreaId | 'COMMANDER' | null): string {
  if (area === null || area === 'COMMANDER') return COMMANDER_COLOR;
  return AREA_COLORS[area];
}

export function neutralColor<K extends keyof typeof COMMAND_NEUTRAL>(key: K): (typeof COMMAND_NEUTRAL)[K] {
  return COMMAND_NEUTRAL[key];
}

export function hexToRgbString(hex: string): string {
  const raw = hex.replace('#', '');
  const r = Number.parseInt(raw.slice(0, 2), 16);
  const g = Number.parseInt(raw.slice(2, 4), 16);
  const b = Number.parseInt(raw.slice(4, 6), 16);
  return `rgb(${r}, ${g}, ${b})`;
}

export function withAlpha(hex: string, alpha: number): string {
  const raw = hex.replace('#', '');
  const r = Number.parseInt(raw.slice(0, 2), 16);
  const g = Number.parseInt(raw.slice(2, 4), 16);
  const b = Number.parseInt(raw.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const MACHADO: Record<ColorVision, readonly (readonly [number, number, number])[]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}

function parseHex(hex: string): [number, number, number] {
  const raw = hex.replace('#', '');
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : raw;
  return [
    Number.parseInt(full.slice(0, 2), 16) / 255,
    Number.parseInt(full.slice(2, 4), 16) / 255,
    Number.parseInt(full.slice(4, 6), 16) / 255,
  ];
}

function toHex(rgb: [number, number, number]): string {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const parts = rgb.map((v) => Math.round(clamp(v) * 255).toString(16).padStart(2, '0'));
  return `#${parts.join('')}`;
}

export function simulateColorBlind(hex: string, vision: ColorVision): string {
  const [r, g, b] = parseHex(hex);
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const m = MACHADO[vision];
  const out: [number, number, number] = [
    m[0]![0]! * lr + m[0]![1]! * lg + m[0]![2]! * lb,
    m[1]![0]! * lr + m[1]![1]! * lg + m[1]![2]! * lb,
    m[2]![0]! * lr + m[2]![1]! * lg + m[2]![2]! * lb,
  ];
  return toHex([linearToSrgb(out[0]), linearToSrgb(out[1]), linearToSrgb(out[2])]);
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  const R = srgbToLinear(r);
  const G = srgbToLinear(g);
  const B = srgbToLinear(b);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

export function contrastRatio(foreground: string, background: string): number {
  const l1 = relativeLuminance(foreground);
  const l2 = relativeLuminance(background);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function hexToXyz(hex: string): [number, number, number] {
  const [r, g, b] = parseHex(hex);
  const R = srgbToLinear(r);
  const G = srgbToLinear(g);
  const B = srgbToLinear(b);
  return [
    (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047,
    0.2126729 * R + 0.7151522 * G + 0.072175 * B,
    (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883,
  ];
}

function xyzToLab(x: number, y: number, z: number): [number, number, number] {
  const f = (t: number) => (t > 0.008856 ? t ** (1 / 3) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function hexToLab(hex: string): [number, number, number] {
  const [x, y, z] = hexToXyz(hex);
  return xyzToLab(x, y, z);
}

export function colorDistance(a: string, b: string): number {
  const [l1, a1, b1] = hexToLab(a);
  const [l2, a2, b2] = hexToLab(b);
  return Math.sqrt((l2 - l1) ** 2 + (a2 - a1) ** 2 + (b2 - b1) ** 2);
}

export function heatColor(share: number | null): string {
  if (share === null) return 'url(#ind-unknown-hatch)';
  const t = Math.max(0, Math.min(1, share));
  const base = COMMAND_NEUTRAL.surfaceDeep.replace('#', '');
  const accent = semanticColor('OWN').replace('#', '');
  const br = Number.parseInt(base.slice(0, 2), 16);
  const bg = Number.parseInt(base.slice(2, 4), 16);
  const bb = Number.parseInt(base.slice(4, 6), 16);
  const ar = Number.parseInt(accent.slice(0, 2), 16);
  const ag = Number.parseInt(accent.slice(2, 4), 16);
  const ab = Number.parseInt(accent.slice(4, 6), 16);
  const r = Math.round(br + t * (ar - br));
  const g = Math.round(bg + t * (ag - bg));
  const b = Math.round(bb + t * (ab - bb));
  return `rgb(${r},${g},${b})`;
}