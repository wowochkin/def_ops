import { useEffect, useState } from 'react';
import type { EnvironmentSnapshot } from '../../../../../../packages/kshvi/src/environment/provider';
import type { InitialSituationMap } from '../../../../../../packages/kshvi/src/scenario/initial-map';
import type { KshviClient } from '../kshvi-api';
import { InitialMapCanvas } from '../preparation/InitialMapCanvas';

export function ConductSessionMap({ client, map, snapshotId: snapshotIdProp }: {
  client: KshviClient;
  map?: InitialSituationMap | null;
  snapshotId?: string | null;
}) {
  const [snapshot, setSnapshot] = useState<EnvironmentSnapshot | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const snapshotId = map?.environment.snapshotId ?? snapshotIdProp ?? undefined;

  useEffect(() => {
    if (!snapshotId) {
      setSnapshot(null);
      setError('');
      setLoading(false);
      return;
    }
    let current = true;
    setLoading(true);
    setError('');
    void client.getEnvironmentSnapshot(snapshotId).then(value => {
      if (!current) return;
      setSnapshot(value);
      setLoading(false);
    }).catch(cause => {
      if (!current) return;
      setSnapshot(null);
      setLoading(false);
      setError(cause instanceof Error ? cause.message : 'Снимок среды недоступен');
    });
    return () => { current = false; };
  }, [client, snapshotId]);

  if (!snapshotId) {
    return <div className="kshvi-map-marker" aria-label="Карта сеанса">Исходная карта фиксации недоступна в этой проекции</div>;
  }
  if (loading) return <div className="kshvi-map-marker" role="status">Загружаем служебную карту сеанса…</div>;
  if (error) return <div className="kshvi-map-marker" role="alert">{error}</div>;
  if (!snapshot) return <div className="kshvi-map-marker">Нет снимка среды для карты</div>;
  return <div className="kshvi-conduct-map" aria-label="Общая служебная карта">
    <InitialMapCanvas client={client} snapshot={snapshot} map={map ?? undefined} />
  </div>;
}
