import { atlasCoversBounds, type AtlasMeta, type Bounds } from '../../environment/provider';

const KM_PER_DEG_LAT = 111.32;

export const SHOWCASE_ATLAS_REQUIREMENTS = {
  minSideKm: 120,
  maxSideKm: 700,
  minMaxzoom: 9,
  waterLayers: ['waterway', 'water'],
  roadLayer: 'transportation',
  preferredSideKm: 300,
} as const;

export type ShowcaseAtlasChoice = Readonly<{
  vector: AtlasMeta;
  terrain: AtlasMeta;
  landcover: AtlasMeta | null;
  sideKm: readonly [number, number];
  score: number;
}>;

export type ShowcaseAtlasRanking = Readonly<{
  ranked: readonly ShowcaseAtlasChoice[];
  reason: string | null;
}>;

const LANDCOVER_RE = /worldcover|покров/i;

export function atlasSideKm(bounds: Bounds): readonly [number, number] {
  const midLat = (bounds[1] + bounds[3]) / 2;
  const cos = Math.cos((midLat * Math.PI) / 180);
  const ew = (bounds[2] - bounds[0]) * KM_PER_DEG_LAT * cos;
  const ns = (bounds[3] - bounds[1]) * KM_PER_DEG_LAT;
  return [ew, ns];
}

function layerIds(atlas: AtlasMeta): Set<string> {
  return new Set(atlas.layers.map(layer => layer.id));
}

function sideInRange(bounds: Bounds): boolean {
  const [ew, ns] = atlasSideKm(bounds);
  const { minSideKm, maxSideKm } = SHOWCASE_ATLAS_REQUIREMENTS;
  return (
    ew >= minSideKm &&
    ew <= maxSideKm &&
    ns >= minSideKm &&
    ns <= maxSideKm
  );
}

function isVectorCandidate(atlas: AtlasMeta): boolean {
  if (atlas.kind !== 'vector') return false;
  if (atlas.maxzoom < SHOWCASE_ATLAS_REQUIREMENTS.minMaxzoom) return false;
  const layers = layerIds(atlas);
  if (!layers.has(SHOWCASE_ATLAS_REQUIREMENTS.roadLayer)) return false;
  if (!SHOWCASE_ATLAS_REQUIREMENTS.waterLayers.some(id => layers.has(id))) return false;
  return sideInRange(atlas.bounds);
}

function isLandcover(atlas: AtlasMeta): boolean {
  if (atlas.kind !== 'raster') return false;
  return LANDCOVER_RE.test(`${atlas.source ?? ''} ${atlas.name}`);
}

function findCoveringTerrain(atlases: readonly AtlasMeta[], region: Bounds): AtlasMeta | null {
  for (const atlas of atlases) {
    if (atlas.kind === 'terrain' && atlasCoversBounds(atlas.bounds, region)) return atlas;
  }
  return null;
}

function findCoveringLandcover(atlases: readonly AtlasMeta[], region: Bounds): AtlasMeta | null {
  for (const atlas of atlases) {
    if (isLandcover(atlas) && atlasCoversBounds(atlas.bounds, region)) return atlas;
  }
  return null;
}

function scoreVector(vector: AtlasMeta, landcover: AtlasMeta | null): number {
  const layers = layerIds(vector);
  let score = 0;
  if (layers.has('waterway')) score += 3;
  if (landcover) score += 2;
  const [ew, ns] = atlasSideKm(vector.bounds);
  const minSide = Math.min(ew, ns);
  score -= Math.abs(Math.log(minSide / SHOWCASE_ATLAS_REQUIREMENTS.preferredSideKm));
  return score;
}

function buildChoice(
  vector: AtlasMeta,
  terrain: AtlasMeta,
  landcover: AtlasMeta | null,
): ShowcaseAtlasChoice {
  const sideKm = atlasSideKm(vector.bounds);
  return {
    vector,
    terrain,
    landcover,
    sideKm,
    score: scoreVector(vector, landcover),
  };
}

function vectorCandidateFailureReason(vector: AtlasMeta): string | null {
  if (!isVectorCandidate(vector)) {
    return 'Нет векторного набора с реками, дорогами и стороной от 120 до 700 км';
  }
  return null;
}

function rankCandidates(
  atlases: readonly AtlasMeta[],
  candidates: readonly AtlasMeta[],
): ShowcaseAtlasRanking {
  const choices: ShowcaseAtlasChoice[] = [];
  for (const vector of candidates) {
    const terrain = findCoveringTerrain(atlases, vector.bounds);
    if (!terrain) continue;
    const landcover = findCoveringLandcover(atlases, vector.bounds);
    choices.push(buildChoice(vector, terrain, landcover));
  }
  choices.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.vector.id.localeCompare(b.vector.id, 'ru');
  });
  if (choices.length > 0) return { ranked: choices, reason: null };

  const byScore = [...candidates].sort((a, b) => {
    const scoreA = scoreVector(a, null);
    const scoreB = scoreVector(b, null);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return a.id.localeCompare(b.id, 'ru');
  });
  const best = byScore[0]!;
  return { ranked: [], reason: `Для набора «${best.name}» нет покрывающего рельефа` };
}

export function rankShowcaseAtlases(
  atlases: readonly AtlasMeta[],
  pinnedVectorId?: string | null,
): ShowcaseAtlasRanking {
  const vectors = atlases.filter(a => a.kind === 'vector');

  if (pinnedVectorId) {
    const pinned = atlases.find(a => a.id === pinnedVectorId);
    if (!pinned) {
      return { ranked: [], reason: `Набор «${pinnedVectorId}» не найден в каталоге` };
    }
    const fail = vectorCandidateFailureReason(pinned);
    if (fail) return { ranked: [], reason: fail };
    const terrain = findCoveringTerrain(atlases, pinned.bounds);
    if (!terrain) {
      return { ranked: [], reason: `Для набора «${pinned.name}» нет покрывающего рельефа` };
    }
    const landcover = findCoveringLandcover(atlases, pinned.bounds);
    return { ranked: [buildChoice(pinned, terrain, landcover)], reason: null };
  }

  if (vectors.length === 0) {
    return {
      ranked: [],
      reason: 'В каталоге атласов нет векторного набора. Подготовьте район в разделе «Карта и погода»',
    };
  }

  const candidates = vectors.filter(isVectorCandidate);
  if (candidates.length === 0) {
    return {
      ranked: [],
      reason: 'Нет векторного набора с реками, дорогами и стороной от 120 до 700 км',
    };
  }

  return rankCandidates(atlases, candidates);
}