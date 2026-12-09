import { Op, Transaction } from 'sequelize';
import { sequelize } from '../../db/sequelize';
import { httpErrors } from '../../lib/errors/http';
import { logger } from '../../config/logger';
import { PredictionModel, PronosticModel } from '../../db/models';
import { PredictionsRepository, RESOLVABLE_STATUSES } from './predictions.repository';
import { PREDICTION_TYPES, ResolveInput } from './predictions.dto';
import { autoResolve, isWinnerForType } from './predictions.autoresolve';
import { PredictionsReconciliationService } from './predictions.reconciliation.service';
import { notifyUser } from '../push/push.service';
import { emitToUser } from '../../realtime/ws.handler';
import { championshipService } from '../championship/championship.service';
import { computeAwardedPoints } from '../championship/rewardScale';

const RESOLVE_LOCK_NAMESPACE = 41_001;
type PredictionType = (typeof PREDICTION_TYPES)[number];

export type Outcome = {
  userId: number;
  pronosticId: number;
  value: string;
  won: boolean;
  pointsAwarded: number;
  pointsEarned?: number;
  pointsStaked?: number;
  scoringModel: 'legacy_stake' | 'fixed_reward';
  corrected?: boolean;
  pointsDelta?: number;
};

export type ResolutionResult = {
  resolved: number;
  awaiting: number;
  winningValue: string | null;
  resultStatus: 'pending' | 'provisional' | 'corrected' | 'final';
  candidateWinningValue?: string | null;
  corrected?: boolean;
};

export class PredictionsResolutionService {
  private readonly reconciliation: PredictionsReconciliationService;
  constructor(private readonly repo: PredictionsRepository) {
    this.reconciliation = new PredictionsReconciliationService(repo, this);
  }

  /** Verrou exclusif (durée de la transaction) sur la résolution d'une prédiction. */
  async lockPrediction(predictionId: number, tx: Transaction) {
    await sequelize.query('SELECT pg_advisory_xact_lock(:ns, :id)', {
      replacements: { ns: RESOLVE_LOCK_NAMESPACE, id: predictionId },
      transaction: tx,
    });
  }

  /**
   * Résolution en deux temps :
   * - automatique : `/session_result` doit fournir deux fois la même valeur ;
   * - manuelle : attribution immédiate, et `force=true` permet une correction tracée.
   * Une valeur attribuée reste provisoire pendant la fenêtre de réconciliation.
   */
  async resolve(
    predictionId: number,
    input: ResolveInput,
    actorUserId?: number
  ): Promise<ResolutionResult> {
    const pred = await this.repo.findById(predictionId);
    if (!pred) throw httpErrors.notFound('Prediction not found');
    if (pred.voidedAt)
      throw httpErrors.unprocessableEntity(
        'This prediction has been cancelled',
        'PREDICTION_VOIDED'
      );
    if (input.force && !input.winningValue) {
      throw httpErrors.unprocessableEntity(
        'winningValue is required with force',
        'VALIDATION_ERROR'
      );
    }

    if (input.winningValue) {
      return this.reconciliation.applyManualResult(
        predictionId,
        pred.type,
        input.winningValue,
        Boolean(input.force),
        actorUserId
      );
    }

    const sessionKey = pred.session?.idCourseExternal ?? null;
    if (!sessionKey) {
      throw httpErrors.unprocessableEntity(
        'No winningValue provided and session has no OpenF1 key (idCourseExternal)'
      );
    }

    // Aucun verrou n'est tenu pendant l'appel réseau.
    const officialValue = await autoResolve(pred.type, sessionKey);
    if (!officialValue) {
      const [awaiting] = await PronosticModel.update(
        { status: 'awaiting_verification' },
        { where: { predictionId, status: 'submitted' } }
      );
      await PredictionModel.update(
        { resultCheckedAt: new Date(), resultSource: 'openf1_session_result' },
        { where: { id: predictionId } }
      );
      return {
        resolved: 0,
        awaiting,
        winningValue: pred.winningValue ?? null,
        resultStatus: pred.resultStatus ?? 'pending',
      };
    }

    return this.reconciliation.observeOfficialResult(predictionId, pred.type, officialValue);
  }

  afterResultCommit(
    predictionId: number,
    outcomes: Outcome[],
    winningValue: string | null,
    resultStatus: string
  ) {
    if (!outcomes.length) return;
    logger.info(
      {
        predictionId,
        winningValue,
        resultStatus,
        resolved: outcomes.length,
        won: outcomes.filter((o) => o.won).length,
        pointsAwarded: outcomes.reduce((sum, o) => sum + o.pointsAwarded, 0),
      },
      outcomes.some((o) => o.corrected)
        ? 'Prediction result corrected'
        : 'Prediction resolved provisionally'
    );
    for (const outcome of outcomes) this.notifyOutcome(outcome, predictionId);
  }

  /**
   * Modèle championship : correct → +récompense snapshotée ; incorrect → 0, rien n'est retiré.
   * Le passage de statut est CONDITIONNEL : si le pronostic n'est plus ouvert (déjà
   * résolu par un autre processus), on ne fait rien.
   */
  async resolveFixedReward(
    type: string,
    pronostic: PronosticModel,
    winningValue: string,
    tx: Transaction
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

    const [changed] = await PronosticModel.update(
      {
        status: correct ? 'won' : 'lost',
        championshipPointsAwarded: points,
        resolvedAt: new Date(),
      },
      {
        where: { id: pronostic.id, status: { [Op.in]: [...RESOLVABLE_STATUSES] } },
        transaction: tx,
      }
    );
    if (changed !== 1) return null;

    if (!pronostic.seasonId) {
      // Ne devrait jamais arriver (season_id renseigné à la validation).
      throw new Error(`fixed_reward pronostic ${pronostic.id} has no season_id`);
    }
    await championshipService.recordPronosticResult(tx, {
      seasonId: pronostic.seasonId,
      userId: pronostic.userId,
      pronosticId: pronostic.id,
      points,
    });

    return {
      userId: pronostic.userId,
      pronosticId: pronostic.id,
      value: userValue,
      won: correct,
      pointsAwarded: points,
      scoringModel: 'fixed_reward',
    };
  }

  /**
   * Un ancien pari encore ouvert alors que le mode championship est actif : il aurait dû
   * être traité par le script de bascule. On ne le touche pas (pas de gain de mise).
   */
  skipLegacyInChampionship(pronostic: PronosticModel): null {
    logger.warn(
      { pronosticId: pronostic.id, status: pronostic.status },
      'Legacy stake pronostic still open in championship mode — left untouched (run the cutover script)'
    );
    return null;
  }

  /** [MODÈLE LEGACY] Crédit de mise × multiplicateur sur profiles.points. */
  async resolveLegacy(
    type: string,
    pronostic: PronosticModel,
    winningValue: string,
    tx: Transaction
  ): Promise<Outcome> {
    // Re-résolution `force` : annuler d'abord les gains déjà crédités (sinon double compte).
    if (pronostic.status === 'won' && (pronostic.pointsEarned ?? 0) > 0) {
      const prevProfile = await this.repo.findProfileByUserId(pronostic.userId, tx, true);
      if (prevProfile) {
        await prevProfile.update(
          { points: prevProfile.points - (pronostic.pointsEarned ?? 0) },
          { transaction: tx }
        );
      }
    }

    const userValue = pronostic.detail?.value ?? '';
    let isWinner = false;
    let multiplier = pronostic.detail?.multiplier ?? 2;

    if (type === 'PODIUM') {
      const winningArr = winningValue.split(',');
      const userArr = userValue.split(',');
      const hasSameDrivers =
        winningArr.length === 3 &&
        userArr.length === 3 &&
        winningArr.every((d) => userArr.includes(d));
      if (userValue === winningValue) {
        isWinner = true;
        multiplier = 4;
      } else if (hasSameDrivers) {
        isWinner = true;
      }
    } else {
      isWinner = userValue
        ? isWinnerForType(type as PredictionType, userValue, winningValue)
        : false;
    }

    const pointsEarned = isWinner ? Math.floor(pronostic.pointsStaked * multiplier) : 0;
    await pronostic.update(
      { status: isWinner ? 'won' : 'lost', pointsEarned, resolvedAt: new Date() },
      { transaction: tx }
    );

    if (isWinner) {
      const profile = await this.repo.findProfileByUserId(pronostic.userId, tx, true);
      if (profile) {
        await profile.update({ points: profile.points + pointsEarned }, { transaction: tx });
      }
    }

    return {
      userId: pronostic.userId,
      pronosticId: pronostic.id,
      value: userValue,
      won: isWinner,
      pointsAwarded: 0,
      pointsEarned,
      pointsStaked: pronostic.pointsStaked,
      scoringModel: 'legacy_stake',
    };
  }

  /** Notifications temps réel + push, sans aucun vocabulaire de pari en mode championship. */
  private notifyOutcome(o: Outcome, predictionId: number) {
    if (o.scoringModel === 'fixed_reward') {
      emitToUser(o.userId, 'prono:resolved', {
        pronosticId: o.pronosticId,
        predictionId,
        status: o.won ? 'won' : 'lost',
        value: o.value,
        pointsAwarded: o.pointsAwarded,
        ...(o.corrected ? { corrected: true, pointsDelta: o.pointsDelta ?? 0 } : {}),
      });
      void notifyUser(o.userId, {
        title: o.corrected
          ? 'Résultat officiel corrigé'
          : o.won
            ? '🏁 Pronostic correct !'
            : 'Résultat disponible',
        body: o.corrected
          ? o.won
            ? `${o.value} devient correct : ${o.pointsAwarded} points de championnat.`
            : `${o.value} n'est plus le résultat officiel. Le classement a été ajusté.`
          : o.won
            ? `${o.value} : +${o.pointsAwarded} points de championnat !`
            : `${o.value} : pas de points cette fois. Rendez-vous au prochain Grand Prix !`,
        data: { type: 'prono', predictionId },
      });
      return;
    }

    // [MODÈLE LEGACY] — messages historiques, supprimés avec le modèle legacy.
    emitToUser(o.userId, 'prono:resolved', {
      pronosticId: o.pronosticId,
      predictionId,
      status: o.won ? 'won' : 'lost',
      value: o.value,
      pointsEarned: o.pointsEarned,
      pointsStaked: o.pointsStaked,
    });
    void notifyUser(o.userId, {
      title: o.won ? '🏁 Prono gagné !' : 'Prono terminé',
      body: o.won
        ? `${o.value} : +${o.pointsEarned} pts remportés !`
        : `${o.value} : pas cette fois (-${o.pointsStaked} pts).`,
      data: { type: 'prono', predictionId },
    });
  }
}
