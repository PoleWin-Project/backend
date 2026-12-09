import { UniqueConstraintError } from 'sequelize';
import { sequelize } from '../../db/sequelize';
import { httpErrors } from '../../lib/errors/http';
import { env, isChampionshipMode } from '../../config/env';
import { PredictionModel } from '../../db/models';
import { OPEN_PRONOSTIC_STATUSES, PredictionsRepository } from './predictions.repository';
import {
  ListMyPronosticsQuery,
  PlacePronosticInput,
  UpdatePronosticInput,
} from './predictions.dto';
import { seasonsService } from '../seasons/seasons.service';
import { rewardOptionsService } from '../championship/rewardOptions.service';
import {
  normalizePronosticValue,
  pickReward,
  REWARD_RULE_VERSION,
} from '../championship/rewardScale';

export class PredictionsEntryService {
  constructor(private readonly repo: PredictionsRepository) {}

  private assertWritable() {
    if (env.predictionsFrozen) {
      throw httpErrors.serviceUnavailable(
        'Les pronostics sont momentanément indisponibles (maintenance).',
        'PREDICTIONS_FROZEN'
      );
    }
  }

  private async getOpenPrediction(
    predictionId: number,
    closedMessage = 'This prediction is closed'
  ) {
    const pred = await this.repo.findById(predictionId);
    if (!pred) throw httpErrors.notFound('Prediction not found');
    if (pred.voidedAt)
      throw httpErrors.unprocessableEntity(
        'This prediction has been cancelled',
        'PREDICTION_VOIDED'
      );
    if (pred.closesAt && new Date() > pred.closesAt) {
      throw httpErrors.unprocessableEntity(closedMessage);
    }
    return pred;
  }

  /**
   * Mode championship : refuse ou ignore une mise envoyée par un ancien client.
   * Dans tous les cas la mise n'est JAMAIS utilisée.
   */
  private rejectStakeFromLegacyClient(pointsStaked: number | undefined) {
    if (pointsStaked !== undefined && env.legacyClientPolicy === 'reject') {
      throw httpErrors.upgradeRequired(
        "Cette version de l'application n'est plus supportée. Mets-la à jour.",
        'STAKE_NOT_SUPPORTED'
      );
    }
  }

  async placePronostic(userId: number, predictionId: number, input: PlacePronosticInput) {
    this.assertWritable();
    const pred = await this.getOpenPrediction(predictionId);
    return isChampionshipMode()
      ? this.placeChampionship(userId, pred, input)
      : this.placeLegacy(userId, pred, input);
  }

  /**
   * Modèle championship : valide le choix, calcule la récompense CÔTÉ SERVEUR et la
   * fige dans le pronostic. Aucune lecture ni écriture de solde.
   */
  private async placeChampionship(
    userId: number,
    pred: PredictionModel,
    input: PlacePronosticInput
  ) {
    this.rejectStakeFromLegacyClient(input.pointsStaked);

    const season = await seasonsService.getActiveSeason();
    if (!season) {
      throw httpErrors.serviceUnavailable(
        'Aucune saison de championnat active',
        'NO_ACTIVE_SEASON'
      );
    }

    const { value, reward, ruleVersion } = await this.computeReward(pred, input.value);

    try {
      return await sequelize.transaction(async (tx) => {
        const existing = await this.repo.findPronosticByUserAndPrediction(userId, pred.id, tx);
        if (existing) throw httpErrors.conflict('You already have a pronostic for this prediction');

        await this.repo.createFixedRewardPronostic(
          {
            userId,
            predictionId: pred.id,
            seasonId: season.id,
            value,
            rewardPoints: reward.rewardPoints,
            partialRewardPoints: reward.partialRewardPoints,
            ruleVersion,
          },
          tx
        );
        return this.repo.findPronosticByUserAndPrediction(userId, pred.id, tx);
      });
    } catch (e) {
      // Deux requêtes simultanées : l'index unique (user_id, prediction_id) tranche.
      if (e instanceof UniqueConstraintError) {
        throw httpErrors.conflict('You already have a pronostic for this prediction');
      }
      throw e;
    }
  }

  /** Valide la valeur et retourne la récompense applicable (barème figé de la prédiction). */
  private async computeReward(pred: PredictionModel, rawValue: string) {
    const value = normalizePronosticValue(pred.type, rawValue);
    if (!value)
      throw httpErrors.unprocessableEntity(
        'Invalid value for this prediction',
        'INVALID_PRONOSTIC_VALUE'
      );

    const options = await rewardOptionsService.ensureForPrediction(pred);
    const reward = pickReward(pred.type, value, options);
    if (!reward)
      throw httpErrors.unprocessableEntity('No reward defined for this choice', 'NO_REWARD_OPTION');

    return { value, reward, ruleVersion: options[0]?.ruleVersion ?? REWARD_RULE_VERSION };
  }

  /** [MODÈLE LEGACY] Pari avec mise débitée. */
  private async placeLegacy(userId: number, pred: PredictionModel, input: PlacePronosticInput) {
    if (input.pointsStaked === undefined) {
      throw httpErrors.unprocessableEntity('pointsStaked is required', 'VALIDATION_ERROR');
    }
    const stake = input.pointsStaked;

    return sequelize.transaction(async (tx) => {
      // Profil verrouillé AVANT de vérifier le solde (évite le découvert en concurrence).
      const profile = await this.repo.findProfileByUserId(userId, tx, true);
      const existing = await this.repo.findPronosticByUserAndPrediction(userId, pred.id, tx);

      if (existing) throw httpErrors.conflict('You already have a pronostic for this prediction');
      if (!profile) throw httpErrors.unprocessableEntity('Profile not found');
      if (profile.points < stake) {
        throw httpErrors.unprocessableEntity(
          `Not enough points (have ${profile.points}, need ${stake})`
        );
      }

      await profile.update({ points: profile.points - stake }, { transaction: tx });

      // Le multiplicateur n'a jamais été persisté sur la prédiction : toujours ×2.
      const multiplier = 2;
      const pronostic = await this.repo.createPronosticWithDetail(
        userId,
        pred.id,
        stake,
        input.value,
        multiplier,
        tx
      );

      return this.repo.findPronosticByUserAndPrediction(userId, pronostic.predictionId, tx);
    });
  }

  async updatePronostic(userId: number, predictionId: number, input: UpdatePronosticInput) {
    this.assertWritable();
    const pred = await this.getOpenPrediction(predictionId);
    return isChampionshipMode()
      ? this.updateChampionship(userId, pred, input)
      : this.updateLegacy(userId, pred, input);
  }

  /**
   * Modèle championship : seul le choix peut changer. La récompense est re-snapshotée
   * au barème (figé) de la prédiction pour la nouvelle valeur.
   */
  private async updateChampionship(
    userId: number,
    pred: PredictionModel,
    input: UpdatePronosticInput
  ) {
    this.rejectStakeFromLegacyClient(input.pointsStaked);
    if (input.value === undefined) {
      throw httpErrors.unprocessableEntity('value is required', 'VALIDATION_ERROR');
    }
    const { value, reward, ruleVersion } = await this.computeReward(pred, input.value);

    return sequelize.transaction(async (tx) => {
      const existing = await this.repo.findPronosticByUserAndPrediction(userId, pred.id, tx);
      if (!existing) throw httpErrors.notFound('Pronostic not found');
      if (existing.scoringModel !== 'fixed_reward') {
        // Ancien pari de la Saison Bêta encore ouvert : il doit avoir été traité
        // par le script de bascule, on refuse de le transformer ici.
        throw httpErrors.conflict('Legacy pronostic cannot be modified', 'LEGACY_PRONOSTIC');
      }
      if (existing.status !== 'submitted') {
        throw httpErrors.conflict('Pronostic can no longer be modified', 'PRONOSTIC_NOT_EDITABLE');
      }

      await existing.update(
        {
          rewardPointsSnapshot: reward.rewardPoints,
          partialRewardPointsSnapshot: reward.partialRewardPoints,
          rewardRuleVersion: ruleVersion,
          submittedAt: new Date(),
        },
        { transaction: tx }
      );
      if (existing.detail) await existing.detail.update({ value }, { transaction: tx });

      return this.repo.findPronosticByUserAndPrediction(userId, pred.id, tx);
    });
  }

  /** [MODÈLE LEGACY] Modification de la mise et/ou du choix. */
  private async updateLegacy(userId: number, pred: PredictionModel, input: UpdatePronosticInput) {
    return sequelize.transaction(async (tx) => {
      const profile = await this.repo.findProfileByUserId(userId, tx, true);
      const existing = await this.repo.findPronosticByUserAndPrediction(userId, pred.id, tx);

      if (!existing) throw httpErrors.notFound('Pronostic not found');
      if (!profile) throw httpErrors.unprocessableEntity('Profile not found');

      const newStake = input.pointsStaked ?? existing.pointsStaked;
      const diff = newStake - existing.pointsStaked;

      if (diff > 0 && profile.points < diff) {
        throw httpErrors.unprocessableEntity(
          `Not enough points (need ${diff} more, have ${profile.points})`
        );
      }

      if (diff !== 0) {
        await profile.update({ points: profile.points - diff }, { transaction: tx });
        await existing.update({ pointsStaked: newStake }, { transaction: tx });
      }

      if (input.value && existing.detail) {
        await existing.detail.update({ value: input.value }, { transaction: tx });
      }

      return this.repo.findPronosticByUserAndPrediction(userId, pred.id, tx);
    });
  }

  async cancelPronostic(userId: number, predictionId: number) {
    this.assertWritable();
    await this.getOpenPrediction(predictionId, 'Cannot cancel after prediction closes');

    return sequelize.transaction(async (tx) => {
      const profile = await this.repo.findProfileByUserId(userId, tx, true);
      const pronostic = await this.repo.findPronosticByUserAndPrediction(userId, predictionId, tx);

      if (!pronostic) throw httpErrors.notFound('Pronostic not found');
      if (!(OPEN_PRONOSTIC_STATUSES as readonly string[]).includes(pronostic.status)) {
        throw httpErrors.conflict('Pronostic can no longer be cancelled', 'PRONOSTIC_NOT_EDITABLE');
      }

      // Seuls les anciens paris ont une mise à rembourser. Un pronostic
      // championship n'a rien engagé : on le retire simplement.
      if (pronostic.scoringModel === 'legacy_stake' && pronostic.pointsStaked > 0 && profile) {
        await profile.update(
          { points: (profile.points ?? 0) + pronostic.pointsStaked },
          { transaction: tx }
        );
      }
      await pronostic.detail?.destroy({ transaction: tx });
      await pronostic.destroy({ transaction: tx });
    });
  }

  getMyPronostic(userId: number, predictionId: number) {
    return this.repo.findPronosticByUserAndPrediction(userId, predictionId);
  }

  async listMyPronostics(userId: number, query: ListMyPronosticsQuery) {
    const { rows, count } = await this.repo.findMyPronostics(userId, query);
    return { items: rows, total: count, limit: query.limit, offset: query.offset };
  }

  getMyPronosticsForSession(userId: number, sessionId: number) {
    return this.repo.findMyPronosticsForSession(userId, sessionId);
  }

  getAllPronosticsForPrediction(predictionId: number) {
    return this.repo.findAllPronosticsForPrediction(predictionId);
  }
}
