import type { ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import { EQUIPMENT_CONDITIONS } from '../../../../../../packages/kshvi/src/forces/equipment';
import {
  createEquipmentRowsFromTemplate,
  type EquipmentEditorRow,
  type EquipmentImportResult,
} from '../../../../../../packages/kshvi/src/forces/equipment-editor';
import { hashCanonical } from '../../../../../../packages/kshvi/src/scenario/initial-map-hash';

const OTHER_CONDITIONS = ['DEGRADED', 'UNDER_REPAIR', 'DAMAGED', 'DESTROYED', 'UNKNOWN'] as const;

export type StandardEquipmentPreset = Readonly<{
  presetId: string;
  category: string;
  title: string;
  defaultAuthorized: number;
  movementClass: 'TRACKED' | 'WHEELED' | 'UNKNOWN';
  massTonnes: number;
  crewRequiredPerUnit: number;
  payloadTonnes: number | null;
  personnelCapacity: number | null;
  lengthM: number | null;
  widthM: number | null;
  heightM: number | null;
}>;

export const STANDARD_EQUIPMENT_PRESETS: readonly StandardEquipmentPreset[] = [
  { presetId: 't-90m', category: 'Бронетехника', title: 'Танк Т-90М «Прорыв»', defaultAuthorized: 10, movementClass: 'TRACKED', massTonnes: 48, crewRequiredPerUnit: 3, payloadTonnes: null, personnelCapacity: 3, lengthM: 9.63, widthM: 3.78, heightM: 2.23 },
  { presetId: 't-72b3', category: 'Бронетехника', title: 'Танк Т-72Б3', defaultAuthorized: 10, movementClass: 'TRACKED', massTonnes: 46.5, crewRequiredPerUnit: 3, payloadTonnes: null, personnelCapacity: 3, lengthM: 9.53, widthM: 3.59, heightM: 2.22 },
  { presetId: 'bmp-3', category: 'Бронетехника', title: 'БМП-3', defaultAuthorized: 10, movementClass: 'TRACKED', massTonnes: 18.7, crewRequiredPerUnit: 3, payloadTonnes: null, personnelCapacity: 10, lengthM: 7.14, widthM: 3.2, heightM: 2.4 },
  { presetId: 'bmp-2', category: 'Бронетехника', title: 'БМП-2', defaultAuthorized: 10, movementClass: 'TRACKED', massTonnes: 14.3, crewRequiredPerUnit: 3, payloadTonnes: null, personnelCapacity: 10, lengthM: 6.73, widthM: 3.15, heightM: 2.45 },
  { presetId: 'btr-82a', category: 'Бронетехника', title: 'БТР-82А', defaultAuthorized: 10, movementClass: 'WHEELED', massTonnes: 15.4, crewRequiredPerUnit: 3, payloadTonnes: null, personnelCapacity: 10, lengthM: 7.65, widthM: 2.9, heightM: 2.8 },
  { presetId: 'mt-lb', category: 'Бронетехника', title: 'Тягач МТ-ЛБ', defaultAuthorized: 6, movementClass: 'TRACKED', massTonnes: 11.9, crewRequiredPerUnit: 2, payloadTonnes: 2, personnelCapacity: 11, lengthM: 6.45, widthM: 2.86, heightM: 1.86 },
  { presetId: '2s19-msta', category: 'Артиллерия и ПВО', title: '152-мм САУ 2С19 «Мста-С»', defaultAuthorized: 6, movementClass: 'TRACKED', massTonnes: 42, crewRequiredPerUnit: 5, payloadTonnes: null, personnelCapacity: 5, lengthM: 11.9, widthM: 3.38, heightM: 2.98 },
  { presetId: 'tornado-g', category: 'Артиллерия и ПВО', title: '122-мм РСЗО «Торнадо-Г»', defaultAuthorized: 6, movementClass: 'WHEELED', massTonnes: 14, crewRequiredPerUnit: 2, payloadTonnes: null, personnelCapacity: 2, lengthM: 7.35, widthM: 2.4, heightM: 3.09 },
  { presetId: 'buk-m3', category: 'Артиллерия и ПВО', title: 'СОУ ЗРК «Бук-М3»', defaultAuthorized: 4, movementClass: 'TRACKED', massTonnes: 35, crewRequiredPerUnit: 4, payloadTonnes: null, personnelCapacity: 4, lengthM: 9.3, widthM: 3.25, heightM: 3.8 },
  { presetId: 'pantsir-s1', category: 'Артиллерия и ПВО', title: 'ЗРПК «Панцирь-С1»', defaultAuthorized: 4, movementClass: 'WHEELED', massTonnes: 30, crewRequiredPerUnit: 3, payloadTonnes: null, personnelCapacity: 3, lengthM: 12.4, widthM: 2.55, heightM: 4.1 },
  { presetId: 'kamaz-5350', category: 'Автотехника и МТО', title: 'Автомобиль КамАЗ-5350', defaultAuthorized: 12, movementClass: 'WHEELED', massTonnes: 9.8, crewRequiredPerUnit: 1, payloadTonnes: 6, personnelCapacity: 20, lengthM: 7.96, widthM: 2.55, heightM: 3.29 },
  { presetId: 'ural-4320', category: 'Автотехника и МТО', title: 'Автомобиль Урал-4320', defaultAuthorized: 10, movementClass: 'WHEELED', massTonnes: 8.6, crewRequiredPerUnit: 1, payloadTonnes: 6, personnelCapacity: 24, lengthM: 7.58, widthM: 2.5, heightM: 3.0 },
  { presetId: 'atz-10', category: 'Автотехника и МТО', title: 'Автотопливозаправщик АТЗ-10', defaultAuthorized: 6, movementClass: 'WHEELED', massTonnes: 11.2, crewRequiredPerUnit: 1, payloadTonnes: 10, personnelCapacity: 2, lengthM: 8.3, widthM: 2.55, heightM: 3.2 },
  { presetId: 'kshm-r149', category: 'Связь, инж. и БПЛА', title: 'КШМ Р-149МА1', defaultAuthorized: 2, movementClass: 'WHEELED', massTonnes: 14.5, crewRequiredPerUnit: 2, payloadTonnes: null, personnelCapacity: 6, lengthM: 7.65, widthM: 2.9, heightM: 2.75 },
  { presetId: 'pp-2005', category: 'Связь, инж. и БПЛА', title: 'Понтонный парк ПП-2005 (звено)', defaultAuthorized: 8, movementClass: 'WHEELED', massTonnes: 18.5, crewRequiredPerUnit: 2, payloadTonnes: 10, personnelCapacity: 2, lengthM: 10.2, widthM: 2.55, heightM: 3.4 },
  { presetId: 'orlan-10', category: 'Связь, инж. и БПЛА', title: 'Комплекс БПЛА «Орлан-10»', defaultAuthorized: 2, movementClass: 'WHEELED', massTonnes: 3.5, crewRequiredPerUnit: 3, payloadTonnes: 0.5, personnelCapacity: 4, lengthM: 5.2, widthM: 2.1, heightM: 2.2 },
];

export type ServiceableReconcile = Readonly<{
  rowId: string;
  current: number | null;
  proposed: number | null;
  reason: 'OK' | 'UNKNOWN' | 'NEGATIVE';
}>;

export function proposeServiceableReconcile(row: EquipmentEditorRow): ServiceableReconcile {
  const others = OTHER_CONDITIONS.map(name => row.stateCounts[name]);
  const current = row.stateCounts.SERVICEABLE;
  if (row.actual === null || others.some(value => value === null)) {
    return { rowId: row.id, current, proposed: null, reason: 'UNKNOWN' };
  }
  const knownOthers = others.flatMap(value => value === null ? [] : [value]);
  const proposed = row.actual - knownOthers.reduce((sum, value) => sum + value, 0);
  return { rowId: row.id, current, proposed, reason: proposed < 0 ? 'NEGATIVE' : 'OK' };
}

export function equipmentTypeOptions(rows: readonly EquipmentEditorRow[]): readonly { typeId: string; title: string }[] {
  const types = new Map<string, string>();
  for (const row of rows) if (!types.has(row.typeId)) types.set(row.typeId, row.typeTitle);
  return [...types].map(([typeId, title]) => ({ typeId, title })).sort((a, b) => a.title.localeCompare(b.title, 'ru'));
}

function nextReadableRowId(existingRows: readonly EquipmentEditorRow[]): string {
  const taken = new Set(existingRows.map(r => r.id));
  let idx = existingRows.length + 1;
  while (taken.has(`eq-${idx}`)) idx += 1;
  return `eq-${idx}`;
}

export function newEquipmentRow(input: {
  rows: readonly EquipmentEditorRow[]; forceId: string; typeId?: string; typeTitle: string;
  accounting: 'AGGREGATE' | 'INDIVIDUAL'; authorized: number | null; actual: number | null;
  stateCounts: EquipmentEditorRow['stateCounts']; characteristics?: Partial<EquipmentEditorRow>;
}): EquipmentEditorRow {
  const rowId = nextReadableRowId(input.rows);
  const existing = input.rows.find(row => row.typeId === input.typeId);
  if (existing) {
    return { ...existing, id: rowId, forceId: input.forceId, accounting: input.accounting,
      authorized: input.authorized, actual: input.actual, stateCounts: { ...input.stateCounts }, distribution: [], items: undefined };
  }
  const typeId = input.typeId && input.typeId !== 'NEW' ? input.typeId : crypto.randomUUID();
  const typeTitle = input.typeTitle.trim();
  if (!typeTitle) throw new Error('Укажите название типа техники');
  const characteristics = input.characteristics ?? {};
  const typeSha256 = hashCanonical({ typeId, typeRevision: 1, typeTitle, characteristics });
  const sourceSha256 = hashCanonical({ sourceId: 'manual-equipment-entry', typeId, typeRevision: 1, typeSha256 });
  const [row] = createEquipmentRowsFromTemplate([{ id: rowId, forceId: input.forceId, typeId, typeRevision: 1,
    typeSha256, typeTitle, movementClass: characteristics.movementClass ?? 'UNKNOWN', accounting: input.accounting, authorized: input.authorized,
    sourceId: 'manual-equipment-entry', sourceRevision: 1, sourceSha256 }]);
  return { ...row, ...characteristics, actual: input.actual, stateCounts: { ...input.stateCounts } };
}

export function buildSampleEquipmentCsv(forces: readonly ScenarioForce[]): string {
  const f1 = forces[0]?.identity.type ?? '1-я бригада, общевойсковые';
  const f2 = forces[1]?.identity.type ?? f1;
  return [
    'Подразделение;Образец;Штат;Факт;Исправно;В ремонте;Повреждено',
    `${f1};Танк Т-72Б3;10;10;9;1;0`,
    `${f1};БМП-3;20;18;18;0;0`,
    `${f2};Автомобиль КамАЗ-5350;12;12;12;0;0`,
  ].join('\n');
}

export function importFlexibleEquipmentTable(
  text: string,
  forces: readonly ScenarioForce[],
  existingRows: readonly EquipmentEditorRow[],
  fullImport: (csv: string) => EquipmentImportResult,
): EquipmentImportResult {
  const trimmed = text.trim();
  if (!trimmed) return { rows: [], unknown: [], issues: [] };
  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? '';
  // Полный 29-колоночный формат с SHA-256 передаём в штатный импортёр ядра
  if (/\btypeSha256\b|\bsourceSha256\b/.test(firstLine)) {
    return fullImport(text);
  }
  const delim = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ',';
  const lines = trimmed.split(/\r?\n/).map(line => line.split(delim).map(cell => cell.trim().replace(/^"|"$/g, '')));
  if (lines.length < 2) throw new Error('В таблице должна быть строка заголовков и хотя бы одна строка данных');
  const headers = lines[0]!.map(h => h.toLowerCase());
  const colIdx = (patterns: readonly RegExp[]): number => headers.findIndex(h => patterns.some(p => p.test(h)));

  const forceCol = colIdx([/подраздел|сила|^force/]);
  const titleCol = colIdx([/образец|тип|наимен|назван|техник|^title|^type/]);
  const authCol = colIdx([/штат|^auth/]);
  const actualCol = colIdx([/факт|наличи|^actual/]);
  const servCol = colIdx([/исправ|^serviceable/]);
  const repairCol = colIdx([/ремонт|^under_repair/]);
  const damagedCol = colIdx([/поврежд|^damaged/]);

  if (titleCol < 0) {
    return fullImport(text);
  }

  const parseNum = (val: string | undefined): number | null => {
    if (!val || val.toUpperCase() === 'UNKNOWN') return null;
    const n = Number(val.replace(',', '.'));
    if (!Number.isSafeInteger(n) || n < 0) throw new Error(`Некорректное целое число в таблице: «${val}»`);
    return n;
  };

  let built: EquipmentEditorRow[] = [];
  for (const cells of lines.slice(1)) {
    if (cells.every(c => !c)) continue;
    const rawTitle = cells[titleCol] ?? '';
    if (!rawTitle) continue;
    const rawForce = forceCol >= 0 ? (cells[forceCol] ?? '') : '';
    const matchedForce = forces.find(f => f.id === rawForce || f.identity.type.toLowerCase() === rawForce.toLowerCase()) ?? forces[0];
    const forceId = matchedForce?.id ?? (rawForce || 'force-1');
    const auth = authCol >= 0 ? parseNum(cells[authCol]) : null;
    const act = actualCol >= 0 ? parseNum(cells[actualCol]) : auth;
    const repair = repairCol >= 0 ? (parseNum(cells[repairCol]) ?? 0) : 0;
    const damaged = damagedCol >= 0 ? (parseNum(cells[damagedCol]) ?? 0) : 0;
    const serv = servCol >= 0
      ? parseNum(cells[servCol])
      : (act !== null ? Math.max(0, act - repair - damaged) : null);

    const preset = STANDARD_EQUIPMENT_PRESETS.find(p =>
      p.title.toLowerCase() === rawTitle.toLowerCase() || p.title.toLowerCase().includes(rawTitle.toLowerCase()),
    );
    const stateCounts = Object.fromEntries(EQUIPMENT_CONDITIONS.map(c => [c, act === null && serv === null ? null : 0])) as Record<(typeof EQUIPMENT_CONDITIONS)[number], number | null>;
    stateCounts.SERVICEABLE = serv;
    if (act !== null) {
      stateCounts.UNDER_REPAIR = repair;
      stateCounts.DAMAGED = damaged;
    }

    const row = newEquipmentRow({
      rows: [...existingRows, ...built],
      forceId,
      typeId: preset ? `preset:${preset.presetId}` : undefined,
      typeTitle: preset?.title ?? rawTitle,
      accounting: 'AGGREGATE',
      authorized: auth,
      actual: act,
      stateCounts,
      characteristics: preset ? {
        movementClass: preset.movementClass,
        massTonnes: preset.massTonnes,
        crewRequiredPerUnit: preset.crewRequiredPerUnit,
        crewAssigned: act !== null ? act * preset.crewRequiredPerUnit : null,
        payloadTonnes: preset.payloadTonnes,
        personnelCapacity: preset.personnelCapacity,
        lengthM: preset.lengthM,
        widthM: preset.widthM,
        heightM: preset.heightM,
      } : undefined,
    });
    built = [...built, row];
  }

  return { rows: built, unknown: [], issues: [] };
}
