export const SUPPLY_RESOURCES = {
  fuel: { label: 'Топливо', unit: 'L' },
  ammunition: { label: 'Боеприпасы', unit: 'шт.' },
  food: { label: 'Продовольствие', unit: 'kg' },
  water: { label: 'Вода', unit: 'L' },
  medical: { label: 'Медицинские средства', unit: 'компл.' },
  spare_parts: { label: 'Запасные части', unit: 'компл.' },
} as const;
export type SupplyResourceId = keyof typeof SUPPLY_RESOURCES;
