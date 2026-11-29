import { distanceKm } from '../operation/geo';
import type { SideProjection } from '../operation/projection';

type SideContact = SideProjection['contacts'][number];

export function clusterContacts(
  contacts: SideProjection['contacts'],
  radiusKm: number,
): readonly (readonly SideContact[])[] {
  const sorted = [...contacts].sort((a, b) => a.id.localeCompare(b.id));
  const used = new Set<string>();
  const clusters: SideContact[][] = [];

  for (const seed of sorted) {
    if (used.has(seed.id)) continue;
    const cluster: SideContact[] = [seed];
    used.add(seed.id);
    let grown = true;
    while (grown) {
      grown = false;
      for (const candidate of sorted) {
        if (used.has(candidate.id)) continue;
        const adjacent = cluster.some(item => distanceKm(item.position, candidate.position) <= radiusKm);
        if (!adjacent) continue;
        cluster.push(candidate);
        used.add(candidate.id);
        grown = true;
      }
    }
    clusters.push(cluster);
  }

  return clusters;
}