import { sequelize } from '../../db/sequelize';
import { httpErrors } from '../../lib/errors/http';
import { isChampionshipMode } from '../../config/env';
import { logger } from '../../config/logger';
import { PredictionModel } from '../../db/models';
import { OPEN_PRONOSTIC_STATUSES, PredictionsRepository } from './predictions.repository';
import {
  CreatePredictionInput,
  ListMyPronosticsQuery,
  PlacePronosticInput,
  ResolveInput,
  UpdatePredictionInput,
  UpdatePronosticInput,
} from './predictions.dto';
import { rewardOptionsService } from '../championship/rewardOptions.service';
import { PredictionsEntryService } from './predictions.entry.service';
import { PredictionsResolutionService, ResolutionResult } from './predictions.resolution.service';

export type { ResolutionResult } from './predictions.resolution.service';

export class PredictionsService {
  private readonly entry: PredictionsEntryService;
  private readonly resolution: PredictionsResolutionService;

  constructor(private readonly repo = new PredictionsRepository()) {
    this.entry = new PredictionsEntryService(repo);
    this.resolution = new PredictionsResolutionService(repo);
  }

  async getCurrentWeekend(userId: number) {
    const rows = await this.repo.findCurrentWeekend(userId);
    if (!rows.length) return null;

    const sessions = rows.map((row: any) => {
      const session = typeof row.toJSON === 'function' ? row.toJSON() : row;
      const predictions = (session.predictions ?? [])
        .filter((prediction: any) => !isChampionshipMode() || !prediction.voidedAt)
        .sort((a: any, b: any) => Number(a.id) - Number(b.id))
        .map((prediction: any) => {
          const pronostic = prediction.pronostics?.[0] ?? null;
          return {
            id: prediction.id,
            sessionId: prediction.sessionId,
            type: prediction.type,
            closesAt: prediction.closesAt,
            winningValue: prediction.winningValue,
            resultStatus: prediction.resultStatus,
            rewardOptions: (prediction.rewardOptions ?? []).map((option: any) => ({
              value: option.optionValue,
              rewardPoints: option.rewardPoints,
              partialRewardPoints: option.partialRewardPoints,
            })),
            pronostic: pronostic
              ? {
                  id: pronostic.id,
                  predictionId: pronostic.predictionId,
                  status: pronostic.status,
                  scoringModel: pronostic.scoringModel,
                  rewardPointsSnapshot: pronostic.rewardPointsSnapshot,
                  partialRewardPointsSnapshot: pronostic.partialRewardPointsSnapshot,
                  championshipPointsAwarded: pronostic.championshipPointsAwarded,
                  detail: pronostic.detail ? { value: pronostic.detail.value } : undefined,
                }
              : null,
          };
        });

      return {
        id: session.id,
        idCourseExternal: session.idCourseExternal,
        name: session.name,
        type: session.type,
        location: session.location,
        dateStart: session.dateStart,
        predictions,
      };
    });
    const first = sessions[0];

    return {
      name: first.name.includes(' - ') ? first.name.split(' - ')[0].trim() : first.name,
      location: first.location,
      seasonYear: new Date(first.dateStart).getFullYear(),
      sessions,
    };
  }

  async getBySession(sessionId: number) {
    const predictions = await this.repo.findAllBySession(sessionId);
    if (!isChampionshipMode()) return predictions;

    // Mode championship : on expose le barème « N points si correct » de chaque
    // prédiction (généré à la première lecture puis figé) et on masque les annulées.
    const visible = predictions.filter((p) => !p.voidedAt);
    return Promise.all(visible.map((p) => this.withRewardOptions(p)));
  }

  async getById(predictionId: number) {
    const pred = await this.repo.findById(predictionId);
    if (!pred) throw httpErrors.notFound('Prediction not found');
    return isChampionshipMode() ? this.withRewardOptions(pred) : pred;
  }

  /** Sérialise une prédiction avec ses récompenses (jamais présentées comme des cotes). */
  private async withRewardOptions(pred: PredictionModel) {
    const options = await rewardOptionsService.ensureForPrediction(pred);
    return {
      ...pred.toJSON(),
      rewardOptions: options.map((o) => ({
        value: o.optionValue,
        rewardPoints: o.rewardPoints,
        partialRewardPoints: o.partialRewardPoints,
      })),
    };
  }

  // ── Admin : prédictions ──────────────────────────────────────────────────

  create(sessionId: number, data: CreatePredictionInput) {
    return this.repo.create(sessionId, data);
  }

  async update(predictionId: number, patch: UpdatePredictionInput) {
    const pred = await this.repo.update(predictionId, patch);
    if (!pred) throw httpErrors.notFound('Prediction not found');
    return pred;
  }

  /**
   * Suppression physique d'une prédiction. Interdite dès qu'elle a des pronostics :
   * la FK ON DELETE CASCADE effacerait silencieusement l'historique (et, en legacy,
   * les mises sans remboursement). Utiliser `voidPrediction` à la place.
   */
  async delete(predictionId: number) {
    const count = await this.repo.countPronostics(predictionId);
    if (count > 0) {
      throw httpErrors.conflict(
        `Prediction has ${count} pronostic(s): void it instead of deleting it`,
        'PREDICTION_HAS_PRONOSTICS'
      );
    }
    const deleted = await this.repo.delete(predictionId);
    if (!deleted) throw httpErrors.notFound('Prediction not found');
  }

  /**
   * Annule une prédiction (ex. course annulée) sans rien supprimer :
   *  - pronostics ouverts → statut `void` ;
   *  - legacy : la mise est remboursée ; championship : rien à rembourser (aucune mise).
   */
  async voidPrediction(predictionId: number) {
    return sequelize.transaction(async (tx) => {
      await this.resolution.lockPrediction(predictionId, tx);
      const pred = await PredictionModel.findByPk(predictionId, {
        transaction: tx,
        lock: tx.LOCK.UPDATE,
      });
      if (!pred) throw httpErrors.notFound('Prediction not found');
      if (pred.resolvedAt || pred.winningValue) {
        throw httpErrors.conflict('Prediction already resolved', 'PREDICTION_ALREADY_RESOLVED');
      }

      const open = await this.repo.findPronosticsForResolution(
        predictionId,
        OPEN_PRONOSTIC_STATUSES,
        tx
      );
      let refunded = 0;
      for (const p of open) {
        if (p.scoringModel === 'legacy_stake' && p.pointsStaked > 0) {
          const profile = await this.repo.findProfileByUserId(p.userId, tx, true);
          if (profile) {
            await profile.update({ points: profile.points + p.pointsStaked }, { transaction: tx });
            refunded += p.pointsStaked;
          }
        }
        await p.update({ status: 'void', resolvedAt: new Date() }, { transaction: tx });
      }
      await pred.update({ voidedAt: new Date(), resultStatus: 'final' }, { transaction: tx });
      logger.info({ predictionId, voided: open.length, refunded }, 'Prediction voided');
      return { voided: open.length, refundedLegacyPoints: refunded };
    });
  }

  // ── Utilisateur : pronostics ─────────────────────────────────────────────

  placePronostic(userId: number, predictionId: number, input: PlacePronosticInput) {
    return this.entry.placePronostic(userId, predictionId, input);
  }

  updatePronostic(userId: number, predictionId: number, input: UpdatePronosticInput) {
    return this.entry.updatePronostic(userId, predictionId, input);
  }

  cancelPronostic(userId: number, predictionId: number) {
    return this.entry.cancelPronostic(userId, predictionId);
  }

  getMyPronostic(userId: number, predictionId: number) {
    return this.entry.getMyPronostic(userId, predictionId);
  }

  listMyPronostics(userId: number, query: ListMyPronosticsQuery) {
    return this.entry.listMyPronostics(userId, query);
  }

  getMyPronosticsForSession(userId: number, sessionId: number) {
    return this.entry.getMyPronosticsForSession(userId, sessionId);
  }

  getAllPronosticsForPrediction(predictionId: number) {
    return this.entry.getAllPronosticsForPrediction(predictionId);
  }

  resolve(
    predictionId: number,
    input: ResolveInput,
    actorUserId?: number
  ): Promise<ResolutionResult> {
    return this.resolution.resolve(predictionId, input, actorUserId);
  }
}
