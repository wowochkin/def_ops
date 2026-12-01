import { gunzipSync } from 'node:zlib';
import type { AtlasMeta } from '../../../../../packages/kshvi/src/environment/provider';
import type { LonLat } from '@def-ops/kshvi/command';
import type { ShowcaseCartography } from './terrain';

const ELEVATION_CHUNK = 626;

function isGzip(body: Uint8Array): boolean {
  return body.length >= 2 && body[0] === 0x1f && body[1] === 0x8b;
}

type ElevationResponse = Readonly<{
  values?: readonly Readonly<{ elevationM: number | null }>[];
}>;

export function httpShowcaseCartography(
  baseUrl: string,
  tenant: string,
  fetchImpl: typeof fetch = fetch,
): ShowcaseCartography {
  const root = baseUrl.replace(/\/$/, '');
  const headers: Record<string, string> = {};
  if (tenant) headers['x-tenant-id'] = tenant;

  async function listAtlases(): Promise<readonly AtlasMeta[]> {
    const response = await fetchImpl(`${root}/atlas`, { headers });
    if (!response.ok) throw new Error(`Каталог атласов: HTTP ${response.status}`);
    return (await response.json()) as AtlasMeta[];
  }

  async function tile(atlasId: string, z: number, x: number, y: number): Promise<Uint8Array | null> {
    const response = await fetchImpl(`${root}/atlas/${encodeURIComponent(atlasId)}/tiles/${z}/${x}/${y}`, { headers });
    if (response.status === 404 || response.status === 204) return null;
    if (!response.ok) throw new Error(`Тайл атласа: HTTP ${response.status}`);
    const buffer = new Uint8Array(await response.arrayBuffer());
    return isGzip(buffer) ? gunzipSync(buffer) : buffer;
  }

  async function elevations(atlasId: string, points: readonly LonLat[]): Promise<readonly (number | null)[]> {
    const out: (number | null)[] = [];
    for (let i = 0; i < points.length; i += ELEVATION_CHUNK) {
      const chunk = points.slice(i, i + ELEVATION_CHUNK);
      const response = await fetchImpl(`${root}/atlas/${encodeURIComponent(atlasId)}/elevations`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ points: chunk }),
      });
      if (!response.ok) throw new Error(`Высоты атласа: HTTP ${response.status}`);
      const body = (await response.json()) as ElevationResponse;
      out.push(...(body.values?.map(v => v.elevationM ?? null) ?? []));
    }
    return out;
  }

  return { listAtlases, tile, elevations };
}