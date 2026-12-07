import type { Map as MapLibreMap } from 'maplibre-gl';

export const RELIEF_SOURCE = 'kshvi-relief-dem';
export const TILT_PITCH = 55;

/**
 * Включает объёмный рельеф, если в картах снимка есть цифровая модель высот.
 * Для рельефа берётся отдельная копия источника: общий с оттенением он ломает тайлы.
 * Возвращает false, если модели высот нет и наклон покажет только плоскую карту.
 */
export function ensureRelief(map: MapLibreMap, exaggeration = 1.4): boolean {
  if (map.getTerrain()) return true;
  const sources = map.getStyle().sources;
  const found = Object.entries(sources).find(([id, source]) => source.type === 'raster-dem' && id !== RELIEF_SOURCE);
  if (!found) return false;
  if (!map.getSource(RELIEF_SOURCE)) map.addSource(RELIEF_SOURCE, structuredClone(found[1]));
  map.setTerrain({ source: RELIEF_SOURCE, exaggeration });
  return true;
}

/** Наклон карты кнопкой: вверх до рабочего угла и обратно. */
export function toggleTilt(map: MapLibreMap): boolean {
  const tilted = map.getPitch() > 1;
  if (!tilted) ensureRelief(map);
  map.easeTo({ pitch: tilted ? 0 : TILT_PITCH, duration: 450 });
  return !tilted;
}

/** Наклон мышью или щипком тоже должен показывать рельеф, а не плоскую карту под углом. */
export function enableTilt(map: MapLibreMap): () => void {
  map.dragRotate.enable();
  map.touchZoomRotate.enableRotation();
  map.setMaxPitch(70);
  const onPitchStart = () => { ensureRelief(map); };
  map.on('pitchstart', onPitchStart);
  return () => { map.off('pitchstart', onPitchStart); };
}
