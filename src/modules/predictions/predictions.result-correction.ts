import { Transaction } from 'sequelize';
import { sequelize } from '../../db/sequelize';
import { PronosticModel } from '../../db/models';
import { computeAwardedPoints } from '../championship/rewardScale';
import { isWinnerForType } from './predictions.autoresolve';
import { PREDICTION_TYPES } from './predictions.dto';
import type { Outcome } from './predictions.resolution.service';

type PredictionType = (typeof PREDICTION_TYPES)[number];

export async function correctFixedReward(
  type: string,
  pronostic: PronosticModel,
  winningValue: string,
  previousValue: string,
  revisionId: number,
  tx: Transaction,
  actorUserId?: number
): Promise<Outcome | null> {
  const userValue = pronostic.detail?.value ?? '';
  const { correct, points } = userValue
    ? computeAwardedPoints(
        type,
        userValue,
        winningValue,
        {
          rewardPoints: pronostic.rewardPointsSnapshot ?? 0,
          partialRewardPoints: pronostic.partialRewardPointsSnapshot ?? null,
        },
        (u, w) => isWinnerForType(type as PredictionType, u, w)
      )
    : { correct: false, points: 0 };
  const previousPoints = pronostic.championshipPointsAwarded ?? 0;
  const nextStatus = correct ? 'won' : 'lost';
  const delta = points - previousPoints;
  if (pronostic.status === nextStatus && delta === 0) return null;
  if (!pronostic.seasonId)
    throw new Error(`fixed_reward pronostic ${pronostic.id} has no season_id`);

  await pronostic.update(
    { status: nextStatus, championshipPointsAwarded: points, resolvedAt: new Date() },
    { transaction: tx }
  );
  if (delta !== 0) {
    await sequelize.query(
      `INSERT INTO championship_score_events
                    (season_id, user_id, source_type, source_id, points, reason, created_by)
                 VALUES
                    (:seasonId, :userId, 'admin_correction',
                     nextval('championship_admin_correction_source_id_seq'), :delta, :reason, :actorUserId)`,
      {
        replacements: {
          seasonId: pronostic.seasonId,
          userId: pronostic.userId,
          delta,
          actorUserId: actorUserId ?? null,
          reason: `official_result_revision:${revisionId}:${previousValue}->${winningValue}:pronostic:${pronostic.id}`,
        },
        transaction: tx,
      }
    );
  }

  return {
    userId: pronostic.userId,
    pronosticId: pronostic.id,
    value: userValue,
    won: correct,
    pointsAwarded: points,
    pointsDelta: delta,
    corrected: true,
    scoringModel: 'fixed_reward',
  };
}

export async function rebuildSeasonScores(
  pairs: Array<{ seasonId: number; userId: number }>,
  now: Date,
  tx: Transaction
) {
  const unique = Array.from(new Map(pairs.map((p) => [`${p.seasonId}:${p.userId}`, p])).values());
  const seasonIds = unique.map((p) => p.seasonId);
  const userIds = unique.map((p) => p.userId);

  await sequelize.query(
    `WITH affected AS (
                 SELECT * FROM unnest(CAST($1 AS int[]), CAST($2 AS int[])) AS a(season_id, user_id)
             )
             INSERT INTO season_scores (season_id, user_id)
             SELECT season_id, user_id FROM affected
             ON CONFLICT (season_id, user_id) DO NOTHING`,
    { bind: [seasonIds, userIds], transaction: tx }
  );
  await sequelize.query(
    `WITH affected AS (
                 SELECT * FROM unnest(CAST($1 AS int[]), CAST($2 AS int[])) AS a(season_id, user_id)
             )
             UPDATE season_scores ss
                SET points = (SELECT COALESCE(SUM(e.points), 0)::int
                                FROM championship_score_events e
                               WHERE e.season_id = ss.season_id AND e.user_id = ss.user_id),
                    correct_count = (SELECT COUNT(*)::int FROM pronostics p
                                      WHERE p.season_id = ss.season_id AND p.user_id = ss.user_id
                                        AND p.scoring_model = 'fixed_reward' AND p.status = 'won'),
                    resolved_count = (SELECT COUNT(*)::int FROM pronostics p
                                       WHERE p.season_id = ss.season_id AND p.user_id = ss.user_id
                                         AND p.scoring_model = 'fixed_reward' AND p.status IN ('won', 'lost')),
                    last_scored_at = (SELECT MAX(p.resolved_at) FROM pronostics p
                                       WHERE p.season_id = ss.season_id AND p.user_id = ss.user_id
                                         AND p.scoring_model = 'fixed_reward' AND p.status = 'won'),
                    updated_at = $3
               FROM affected a
              WHERE ss.season_id = a.season_id AND ss.user_id = a.user_id`,
    { bind: [seasonIds, userIds, now], transaction: tx }
  );
}
