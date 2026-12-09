const mockTx = { LOCK: { UPDATE: 'UPDATE' } };

jest.mock('../../db/sequelize', () => ({
  sequelize: {
    transaction: jest.fn((cb: (tx: object) => unknown) => cb(mockTx)),
    query: jest.fn(async (sql: string) => (sql.includes('RETURNING id') ? [{ id: '1' }] : [])),
  },
}));

const mockRepo = {
  findCurrentWeekend: jest.fn(),
  findAllBySession: jest.fn(),
  findById: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  findPronosticByUserAndPrediction: jest.fn(),
  findAllPronosticsForPrediction: jest.fn(),
  findPronosticsForResolution: jest.fn(),
  countPronostics: jest.fn(),
  findMyPronostics: jest.fn(),
  findMyPronosticsForSession: jest.fn(),
  findProfileByUserId: jest.fn(),
  createPronosticWithDetail: jest.fn(),
};

jest.mock('./predictions.repository', () => ({
  PredictionsRepository: jest.fn().mockImplementation(() => mockRepo),
  OPEN_PRONOSTIC_STATUSES: ['draft', 'submitted', 'awaiting_verification'],
  RESOLVABLE_STATUSES: ['submitted', 'awaiting_verification'],
}));

jest.mock('./predictions.autoresolve', () => ({
  autoResolve: jest.fn(),
  isWinnerForType: jest.requireActual('./predictions.autoresolve').isWinnerForType,
}));

jest.mock('../push/push.service', () => ({
  notifyUser: jest.fn(),
}));

jest.mock('../../realtime/ws.handler', () => ({
  emitToUser: jest.fn(),
}));

import { PredictionsService } from './predictions.service';
import { autoResolve } from './predictions.autoresolve';
import { PredictionModel, PronosticModel } from '../../db/models';
import { sequelize } from '../../db/sequelize';
const mockAutoResolve = autoResolve as jest.Mock;
const mockPredictionFindByPk = jest.spyOn(PredictionModel, 'findByPk');
const mockPredictionUpdate = jest.spyOn(PredictionModel, 'update');
const mockPronosticUpdate = jest.spyOn(PronosticModel, 'update');

describe('PredictionsService', () => {
  let service: PredictionsService;

  beforeEach(() => {
    service = new PredictionsService();
    mockRepo.countPronostics.mockResolvedValue(0);
  });

  // ── resolve ─────────────────────────────────────────────────────────────────

  describe('resolve', () => {
    const fakePred = {
      id: 1,
      type: 'RACE_WINNER',
      session: { idCourseExternal: 9000 },
      update: jest.fn().mockResolvedValue({}),
    } as any;

    beforeEach(() => {
      mockPredictionFindByPk.mockResolvedValue(fakePred);
      mockPronosticUpdate.mockResolvedValue([0]);
      mockPredictionUpdate.mockResolvedValue([0]);
    });

    const makePronostic = (value: string) => ({
      id: 1,
      userId: 1,
      pointsStaked: 100,
      status: 'submitted',
      scoringModel: 'legacy_stake',
      detail: { value, multiplier: 2 },
      update: jest.fn().mockResolvedValue({}),
    });

    it('resolves winners and credits points with manual winningValue', async () => {
      const winner = makePronostic('VER');
      const loser = makePronostic('LEC');
      const fakeProfile = { points: 0, update: jest.fn().mockResolvedValue({}) } as any;

      mockRepo.findById.mockResolvedValue(fakePred);
      mockRepo.findPronosticsForResolution.mockResolvedValue([winner, loser] as any);
      mockRepo.findProfileByUserId.mockResolvedValue(fakeProfile);

      const result = await service.resolve(1, { winningValue: 'VER' });

      expect(winner.update).toHaveBeenCalledWith(
        { status: 'won', pointsEarned: 200, resolvedAt: expect.any(Date) },
        { transaction: mockTx }
      );
      expect(loser.update).toHaveBeenCalledWith(
        { status: 'lost', pointsEarned: 0, resolvedAt: expect.any(Date) },
        { transaction: mockTx }
      );
      expect(fakeProfile.update).toHaveBeenCalledWith({ points: 200 }, { transaction: mockTx });
      expect(result).toMatchObject({
        resolved: 2,
        winningValue: 'VER',
        resultStatus: 'provisional',
      });
    });

    // Test : Un pronostic PODIUM avec le bon ordre exact applique le multiplicateur x4
    it('resolves PODIUM with exact order (x4 multiplier)', async () => {
      const predPodium = {
        id: 2,
        type: 'PODIUM',
        session: { idCourseExternal: 9000 },
        update: jest.fn().mockResolvedValue({}),
      } as any;
      const exactWinner = makePronostic('VER,HAM,LEC');
      const fakeProfile = { points: 0, update: jest.fn().mockResolvedValue({}) } as any;

      mockRepo.findById.mockResolvedValue(predPodium);
      mockPredictionFindByPk.mockResolvedValue(predPodium);
      mockRepo.findPronosticsForResolution.mockResolvedValue([exactWinner] as any);
      mockRepo.findProfileByUserId.mockResolvedValue(fakeProfile);

      const result = await service.resolve(2, { winningValue: 'VER,HAM,LEC' });

      // 100 points misés * 4 (multiplicateur pour l'ordre exact) = 400 points gagnés
      expect(exactWinner.update).toHaveBeenCalledWith(
        { status: 'won', pointsEarned: 400, resolvedAt: expect.any(Date) },
        { transaction: mockTx }
      );
      expect(fakeProfile.update).toHaveBeenCalledWith({ points: 400 }, { transaction: mockTx });
      expect(result).toMatchObject({ resolved: 1, winningValue: 'VER,HAM,LEC' });
    });

    // Test : Un pronostic PODIUM avec les bons pilotes mais dans le désordre applique le multiplicateur standard x2
    it('resolves PODIUM with out-of-order drivers (x2 multiplier)', async () => {
      const predPodium = {
        id: 2,
        type: 'PODIUM',
        session: { idCourseExternal: 9000 },
        update: jest.fn().mockResolvedValue({}),
      } as any;
      const partialWinner = makePronostic('HAM,LEC,VER');
      const fakeProfile = { points: 0, update: jest.fn().mockResolvedValue({}) } as any;

      mockRepo.findById.mockResolvedValue(predPodium);
      mockPredictionFindByPk.mockResolvedValue(predPodium);
      mockRepo.findPronosticsForResolution.mockResolvedValue([partialWinner] as any);
      mockRepo.findProfileByUserId.mockResolvedValue(fakeProfile);

      const result = await service.resolve(2, { winningValue: 'VER,HAM,LEC' });

      // 100 points misés * 2 (multiplicateur de base conservé) = 200 points gagnés
      expect(partialWinner.update).toHaveBeenCalledWith(
        { status: 'won', pointsEarned: 200, resolvedAt: expect.any(Date) },
        { transaction: mockTx }
      );
      expect(fakeProfile.update).toHaveBeenCalledWith({ points: 200 }, { transaction: mockTx });
      expect(result).toMatchObject({ resolved: 1, winningValue: 'VER,HAM,LEC' });
    });

    // Test : Un pronostic PODIUM est totalement perdu s'il manque au moins un des 3 pilotes
    it('fails PODIUM if one driver is incorrect', async () => {
      const predPodium = {
        id: 2,
        type: 'PODIUM',
        session: { idCourseExternal: 9000 },
        update: jest.fn().mockResolvedValue({}),
      } as any;
      const loser = makePronostic('VER,HAM,NOR'); // NOR instead of LEC
      const fakeProfile = { points: 0, update: jest.fn().mockResolvedValue({}) } as any;

      mockRepo.findById.mockResolvedValue(predPodium);
      mockPredictionFindByPk.mockResolvedValue(predPodium);
      mockRepo.findPronosticsForResolution.mockResolvedValue([loser] as any);
      mockRepo.findProfileByUserId.mockResolvedValue(fakeProfile);

      const result = await service.resolve(2, { winningValue: 'VER,HAM,LEC' });

      // Le pronostic est perdu, 0 point gagné
      expect(loser.update).toHaveBeenCalledWith(
        { status: 'lost', pointsEarned: 0, resolvedAt: expect.any(Date) },
        { transaction: mockTx }
      );
      expect(fakeProfile.update).not.toHaveBeenCalled();
      expect(result).toMatchObject({ resolved: 1, winningValue: 'VER,HAM,LEC' });
    });

    it('sets awaiting_verification when auto-resolve returns null', async () => {
      mockRepo.findById.mockResolvedValue(fakePred);
      mockAutoResolve.mockResolvedValue(null);
      mockPronosticUpdate.mockResolvedValue([1]);

      const result = await service.resolve(1, {});

      expect(mockPronosticUpdate).toHaveBeenCalledWith(
        { status: 'awaiting_verification' },
        { where: { predictionId: 1, status: 'submitted' } }
      );
      expect(result).toMatchObject({ resolved: 0, awaiting: 1, winningValue: null });
    });

    it('auto-resolves a stable official result', async () => {
      const pronostic = makePronostic('VER');
      const fakeProfile = { points: 0, update: jest.fn().mockResolvedValue({}) } as any;
      const candidatePred = {
        ...fakePred,
        candidateWinningValue: 'VER',
        candidateSeenAt: new Date(Date.now() - 6 * 60_000),
      };

      mockRepo.findById.mockResolvedValue(candidatePred);
      mockPredictionFindByPk.mockResolvedValue(candidatePred);
      mockRepo.findPronosticsForResolution.mockResolvedValue([pronostic] as any);
      mockRepo.findProfileByUserId.mockResolvedValue(fakeProfile);
      mockAutoResolve.mockResolvedValue('VER');

      const result = await service.resolve(1, {});

      expect(mockAutoResolve).toHaveBeenCalledWith('RACE_WINNER', 9000);
      expect(result).toMatchObject({
        resolved: 1,
        winningValue: 'VER',
        resultStatus: 'provisional',
      });
    });

    it('throws 422 when no winningValue and no OpenF1 session key', async () => {
      mockRepo.findById.mockResolvedValue({ id: 1, type: 'RACE_WINNER', session: null });

      await expect(service.resolve(1, {})).rejects.toMatchObject({ statusCode: 422 });
    });

    it('corrige un résultat officiel et retire les points du pronostic devenu perdu', async () => {
      const prediction = {
        ...fakePred,
        winningValue: 'VER',
        resultStatus: 'provisional',
        update: jest.fn().mockResolvedValue(undefined),
      };
      const pronostic = {
        ...makePronostic('VER'),
        seasonId: 7,
        scoringModel: 'fixed_reward',
        status: 'won',
        rewardPointsSnapshot: 100,
        partialRewardPointsSnapshot: null,
        championshipPointsAwarded: 100,
      };
      mockRepo.findById.mockResolvedValue(prediction);
      mockPredictionFindByPk.mockResolvedValue(prediction);
      mockRepo.findPronosticsForResolution.mockResolvedValue([pronostic]);

      await expect(
        service.resolve(1, { winningValue: 'NOR', force: true }, 9)
      ).resolves.toMatchObject({
        resolved: 1,
        winningValue: 'NOR',
        resultStatus: 'corrected',
        corrected: true,
      });
      expect(pronostic.update).toHaveBeenCalledWith(
        {
          status: 'lost',
          championshipPointsAwarded: 0,
          resolvedAt: expect.any(Date),
        },
        { transaction: mockTx }
      );
      expect(prediction.update).toHaveBeenCalledWith(
        expect.objectContaining({ winningValue: 'NOR', resultStatus: 'corrected' }),
        { transaction: mockTx }
      );
      expect(sequelize.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO championship_score_events'),
        expect.objectContaining({ replacements: expect.objectContaining({ delta: -100 }) })
      );
    });
  });
});
