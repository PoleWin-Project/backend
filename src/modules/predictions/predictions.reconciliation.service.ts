import { Op, QueryTypes, Transaction } from 'sequelize';
import { sequelize } from '../../db/sequelize';
import { httpErrors } from '../../lib/errors/http';
import { env, isChampionshipMode } from '../../config/env';
import { PredictionModel, PronosticModel } from '../../db/models';
import { PredictionsRepository, RESOLVABLE_STATUSES } from './predictions.repository';
import { isResultCandidateConfirmed } from './predictionResultState';
import { correctFixedReward, rebuildSeasonScores } from './predictions.result-correction';
import type { Outcome, PredictionsResolutionService } from './predictions.resolution.service';

type ResultSource = 'openf1_session_result' | 'admin';

export class PredictionsReconciliationService {
  constructor(
    private readonly repo: PredictionsRepository,
    private readonly resolution: PredictionsResolutionService
  ) {}

  private confirmationMs() {
    return env.resultConfirmationMinutes * 60 * 1000;
  }

  private reconciliationUntil(now: Date) {
    return new Date(now.getTime() + env.resultReconciliationHours * 60 * 60 * 1000);
  }

  async applyManualResult(
    predictionId: number,
    type: string,
    winningValue: string,
    force: boolean,
    actorUserId?: number
  ) {
    const result = await sequelize.transaction(async (tx) => {
      await this.resolution.lockPrediction(predictionId, tx);
      const lockedPred = await PredictionModel.findByPk(predictionId, {
        transaction: tx,
        lock: tx.LOCK.UPDATE,
      });
      if (!lockedPred) throw httpErrors.notFound('Prediction not found');
      if (lockedPred.winningValue && lockedPred.winningValue !== winningValue && !force) {
        throw httpErrors.conflict(
          'Prediction already has a different result; use force to create a traced correction',
          'RESULT_ALREADY_SET'
        );
      }
      return this.applyConfirmedResultLocked(
        lockedPred,
        type,
        winningValue,
        'admin',
        tx,
        actorUserId
      );
    });
    this.resolution.afterResultCommit(
      predictionId,
      result.outcomes,
      result.winningValue,
      result.resultStatus
    );
    return result.response;
  }

  async observeOfficialResult(predictionId: number, type: string, officialValue: string) {
    const result = await sequelize.transaction(async (tx) => {
      await this.resolution.lockPrediction(predictionId, tx);
      const pred = await PredictionModel.findByPk(predictionId, {
        transaction: tx,
        lock: tx.LOCK.UPDATE,
      });
      if (!pred) throw httpErrors.notFound('Prediction not found');
      if (pred.voidedAt)
        throw httpErrors.unprocessableEntity(
          'This prediction has been cancelled',
          'PREDICTION_VOIDED'
        );

      const now = new Date();
      const status = pred.resultStatus ?? (pred.winningValue ? 'final' : 'pending');
      if (status === 'final') {
        return this.noResultChange(pred, 0);
      }

      // Première attribution : deux observations identiques sont obligatoires.
      if (!pred.winningValue) {
        if (pred.candidateWinningValue !== officialValue || !pred.candidateSeenAt) {
          await pred.update(
            {
              candidateWinningValue: officialValue,
              candidateSeenAt: now,
              resultCheckedAt: now,
              resultSource: 'openf1_session_result',
            },
            { transaction: tx }
          );
          const awaiting = await this.markAwaiting(predictionId, tx);
          return this.noResultChange(pred, awaiting, officialValue);
        }
        if (
          !isResultCandidateConfirmed(
            pred.candidateWinningValue,
            pred.candidateSeenAt,
            officialValue,
            now,
            this.confirmationMs()
          )
        ) {
          await pred.update({ resultCheckedAt: now }, { transaction: tx });
          const awaiting = await this.countAwaiting(predictionId, tx);
          return this.noResultChange(pred, awaiting, officialValue);
        }
        return this.applyConfirmedResultLocked(
          pred,
          type,
          officialValue,
          'openf1_session_result',
          tx
        );
      }

      // Le fournisseur confirme la valeur courante : on finalise à l'échéance.
      if (pred.winningValue === officialValue) {
        if (pred.reconciliationUntil && now >= pred.reconciliationUntil) {
          await pred.update(
            {
              resultStatus: 'final',
              candidateWinningValue: null,
              candidateSeenAt: null,
              resultCheckedAt: now,
              resultSource: 'openf1_session_result',
            },
            { transaction: tx }
          );
          await this.recordResultRevision(
            pred.id,
            pred.winningValue,
            pred.winningValue,
            'final',
            'openf1_session_result',
            now,
            tx
          );
          return this.noResultChange(pred, 0, undefined, 'final');
        }
        await pred.update(
          {
            candidateWinningValue: null,
            candidateSeenAt: null,
            resultCheckedAt: now,
            resultSource: 'openf1_session_result',
          },
          { transaction: tx }
        );
        return this.noResultChange(pred, 0);
      }

      // Changement officiel : lui aussi doit être stable entre deux observations.
      if (pred.candidateWinningValue !== officialValue || !pred.candidateSeenAt) {
        await pred.update(
          {
            candidateWinningValue: officialValue,
            candidateSeenAt: now,
            resultCheckedAt: now,
            resultSource: 'openf1_session_result',
          },
          { transaction: tx }
        );
        return this.noResultChange(pred, 0, officialValue);
      }
      if (
        !isResultCandidateConfirmed(
          pred.candidateWinningValue,
          pred.candidateSeenAt,
          officialValue,
          now,
          this.confirmationMs()
        )
      ) {
        await pred.update({ resultCheckedAt: now }, { transaction: tx });
        return this.noResultChange(pred, 0, officialValue);
      }
      return this.applyConfirmedResultLocked(
        pred,
        type,
        officialValue,
        'openf1_session_result',
        tx
      );
    });

    this.resolution.afterResultCommit(
      predictionId,
      result.outcomes,
      result.winningValue,
      result.resultStatus
    );
    return result.response;
  }

  private noResultChange(
    pred: PredictionModel,
    awaiting: number,
    candidateWinningValue?: string,
    resultStatus?: 'pending' | 'provisional' | 'corrected' | 'final'
  ) {
    const status = resultStatus ?? pred.resultStatus ?? (pred.winningValue ? 'final' : 'pending');
    return {
      outcomes: [] as Outcome[],
      winningValue: pred.winningValue ?? null,
      resultStatus: status,
      response: {
        resolved: 0,
        awaiting,
        winningValue: pred.winningValue ?? null,
        resultStatus: status,
        candidateWinningValue: candidateWinningValue ?? null,
      },
    };
  }

  private markAwaiting(predictionId: number, tx: Transaction) {
    return PronosticModel.update(
      { status: 'awaiting_verification' },
      { where: { predictionId, status: 'submitted' }, transaction: tx }
    ).then(([changed]) => changed);
  }

  private countAwaiting(predictionId: number, tx: Transaction) {
    return PronosticModel.count({
      where: { predictionId, status: { [Op.in]: [...RESOLVABLE_STATUSES] } },
      transaction: tx,
    });
  }

  private async applyConfirmedResultLocked(
    pred: PredictionModel,
    type: string,
    winningValue: string,
    source: ResultSource,
    tx: Transaction,
    actorUserId?: number
  ) {
    const now = new Date();
    const previousValue = pred.winningValue;
    const isCorrection = Boolean(previousValue && previousValue !== winningValue);

    // Même résultat rejoué : strictement idempotent.
    if (previousValue === winningValue) return this.noResultChange(pred, 0);

    const resultStatus: 'corrected' | 'provisional' = isCorrection ? 'corrected' : 'provisional';
    const revisionId = await this.recordResultRevision(
      pred.id,
      previousValue,
      winningValue,
      resultStatus,
      source,
      now,
      tx,
      actorUserId
    );

    await pred.update(
      {
        winningValue,
        resultStatus,
        candidateWinningValue: null,
        candidateSeenAt: null,
        resultSource: source,
        resultCheckedAt: now,
        reconciliationUntil: this.reconciliationUntil(now),
        resolvedAt: now,
      },
      { transaction: tx }
    );

    const statuses = isCorrection ? ['won', 'lost'] : [...RESOLVABLE_STATUSES];
    const pronostics = await this.repo.findPronosticsForResolution(pred.id, statuses, tx);
    const outcomes: Outcome[] = [];
    const affectedScores: Array<{ seasonId: number; userId: number }> = [];

    for (const pronostic of pronostics) {
      if (pronostic.scoringModel === 'fixed_reward') {
        const outcome = isCorrection
          ? await correctFixedReward(
              type,
              pronostic,
              winningValue,
              previousValue!,
              revisionId,
              tx,
              actorUserId
            )
          : await this.resolution.resolveFixedReward(type, pronostic, winningValue, tx);
        if (outcome) {
          outcomes.push(outcome);
          if (isCorrection && pronostic.seasonId) {
            affectedScores.push({ seasonId: pronostic.seasonId, userId: pronostic.userId });
          }
        }
      } else if (isChampionshipMode()) {
        this.resolution.skipLegacyInChampionship(pronostic);
      } else {
        outcomes.push(await this.resolution.resolveLegacy(type, pronostic, winningValue, tx));
      }
    }

    if (affectedScores.length) await rebuildSeasonScores(affectedScores, now, tx);

    return {
      outcomes,
      winningValue,
      resultStatus,
      response: {
        resolved: outcomes.length,
        awaiting: 0,
        winningValue,
        resultStatus,
        corrected: isCorrection,
      },
    };
  }

  private async recordResultRevision(
    predictionId: number,
    previousValue: string | null,
    newValue: string,
    state: 'provisional' | 'corrected' | 'final',
    source: ResultSource,
    observedAt: Date,
    tx: Transaction,
    actorUserId?: number
  ) {
    const rows = await sequelize.query<{ id: string }>(
      `INSERT INTO prediction_result_revisions
                (prediction_id, previous_value, new_value, state, source, created_by, observed_at)
             VALUES (:predictionId, :previousValue, :newValue, :state, :source, :actorUserId, :observedAt)
             RETURNING id`,
      {
        replacements: {
          predictionId,
          previousValue,
          newValue,
          state,
          source,
          actorUserId: actorUserId ?? null,
          observedAt,
        },
        type: QueryTypes.SELECT,
        transaction: tx,
      }
    );
    return Number(rows[0].id);
  }
}
