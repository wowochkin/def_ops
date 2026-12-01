import type { CommandMode } from '../command-scenario';
import type { KnowledgeGapRow, SideDebrief, TwoTeamDebrief } from './types';

export function buildTwoTeams(
  sides: readonly SideDebrief[],
  mode: CommandMode,
): TwoTeamDebrief | null {
  if (mode !== 'TEAM_VS_TEAM') return null;

  const rows: KnowledgeGapRow[] = [];
  for (const side of sides) {
    const frames = [...side.revealed.truthVsKnowledge].sort(
      (a, b) => (a.checkpointIndex ?? -1) - (b.checkpointIndex ?? -1)
        || a.at.localeCompare(b.at)
        || a.seq - b.seq,
    );
    for (const frame of frames) {
      const enemyRows = [...frame.rows].sort((a, b) => a.unitId.localeCompare(b.unitId));
      const enemyTotal = enemyRows.length;
      const knownRows = enemyRows.filter(row => row.status !== 'UNKNOWN');
      const enemyKnown = knownRows.length;
      const falseCount = knownRows.filter(row => row.status === 'FALSE').length;
      const knownAccurate = knownRows.filter(row => row.status === 'KNOWN' && row.errorKm !== null);
      const falseShare = enemyKnown === 0 ? null : falseCount / enemyKnown;
      const meanErrorKm = knownAccurate.length === 0
        ? null
        : knownAccurate.reduce((sum, row) => sum + (row.errorKm ?? 0), 0) / knownAccurate.length;
      rows.push({
        checkpointIndex: frame.checkpointIndex,
        at: frame.at,
        sideId: side.sideId,
        enemyTotal,
        enemyKnown,
        falseShare,
        meanErrorKm,
      });
    }
  }

  rows.sort(
    (a, b) => a.sideId.localeCompare(b.sideId)
      || (a.checkpointIndex ?? -1) - (b.checkpointIndex ?? -1)
      || a.at.localeCompare(b.at),
  );

  return { knowledgeGap: rows };
}