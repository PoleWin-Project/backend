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
import { PredictionModel } from '../../db/models';
const mockPredictionFindByPk = jest.spyOn(PredictionModel, 'findByPk');

describe('PredictionsService', () => {
  let service: PredictionsService;

  beforeEach(() => {
    service = new PredictionsService();
    mockRepo.countPronostics.mockResolvedValue(0);
  });

  // ── CRUD ────────────────────────────────────────────────────────────────────

  describe('getCurrentWeekend', () => {
    it('agrège les sessions, les barèmes et le pronostic du joueur', async () => {
      mockRepo.findCurrentWeekend.mockResolvedValue([
        {
          id: 10,
          idCourseExternal: 9001,
          name: 'France - Race',
          type: 'Race',
          location: 'Le Castellet',
          dateStart: '2026-06-28T13:00:00.000Z',
          predictions: [
            {
              id: 20,
              sessionId: 10,
              type: 'RACE_WINNER',
              closesAt: '2026-06-28T13:00:00.000Z',
              rewardOptions: [{ optionValue: 'VER', rewardPoints: 100, partialRewardPoints: null }],
              pronostics: [
                {
                  id: 30,
                  predictionId: 20,
                  status: 'submitted',
                  detail: { value: 'VER' },
                },
              ],
            },
          ],
        },
      ]);

      await expect(service.getCurrentWeekend(7)).resolves.toMatchObject({
        name: 'France',
        location: 'Le Castellet',
        seasonYear: 2026,
        sessions: [
          {
            id: 10,
            predictions: [
              {
                id: 20,
                rewardOptions: [{ value: 'VER', rewardPoints: 100 }],
                pronostic: { id: 30, detail: { value: 'VER' } },
              },
            ],
          },
        ],
      });
      expect(mockRepo.findCurrentWeekend).toHaveBeenCalledWith(7);
    });

    it("renvoie null quand aucun week-end n'est encore en base", async () => {
      mockRepo.findCurrentWeekend.mockResolvedValue([]);
      await expect(service.getCurrentWeekend(7)).resolves.toBeNull();
    });
  });

  describe('getBySession', () => {
    it('returns all predictions for a session', async () => {
      const fakePreds = [{ id: 1 }, { id: 2 }] as any;
      mockRepo.findAllBySession.mockResolvedValue(fakePreds);

      await expect(service.getBySession(10)).resolves.toBe(fakePreds);
      expect(mockRepo.findAllBySession).toHaveBeenCalledWith(10);
    });
  });

  describe('getById', () => {
    it('returns prediction when found', async () => {
      const fakePred = { id: 1 } as any;
      mockRepo.findById.mockResolvedValue(fakePred);

      await expect(service.getById(1)).resolves.toBe(fakePred);
    });

    it('throws 404 when not found', async () => {
      mockRepo.findById.mockResolvedValue(null);

      await expect(service.getById(99)).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('create', () => {
    it('delegates to repository', async () => {
      const input = { type: 'RACE_WINNER' } as any;
      const created = { id: 1, ...input } as any;
      mockRepo.create.mockResolvedValue(created);

      await expect(service.create(5, input)).resolves.toBe(created);
      expect(mockRepo.create).toHaveBeenCalledWith(5, input);
    });
  });

  describe('update', () => {
    it('returns updated prediction', async () => {
      const updated = { id: 1, type: 'SPRINT_WINNER' } as any;
      mockRepo.update.mockResolvedValue(updated);

      await expect(service.update(1, { type: 'SPRINT_WINNER' } as any)).resolves.toBe(updated);
    });

    it('throws 404 when not found', async () => {
      mockRepo.update.mockResolvedValue(null);

      await expect(service.update(99, {} as any)).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('delete', () => {
    it('resolves when deleted', async () => {
      mockRepo.delete.mockResolvedValue(true);

      await expect(service.delete(1)).resolves.toBeUndefined();
    });

    it('throws 404 when not found', async () => {
      mockRepo.delete.mockResolvedValue(false);

      await expect(service.delete(99)).rejects.toMatchObject({ statusCode: 404 });
    });

    it('refuses deletion when pronostics exist', async () => {
      mockRepo.countPronostics.mockResolvedValue(1);

      await expect(service.delete(1)).rejects.toMatchObject({ statusCode: 409 });
      expect(mockRepo.delete).not.toHaveBeenCalled();
    });
  });

  // ── placePronostic ──────────────────────────────────────────────────────────

  describe('placePronostic', () => {
    const fakePred = {
      id: 1,
      closesAt: null,
      defaultMultiplier: 2,
      type: 'RACE_WINNER',
      session: null,
    };
    const fakeProfile = { points: 100, update: jest.fn().mockResolvedValue({}) };
    const fakePronostic = { id: 1, predictionId: 1 } as any;

    beforeEach(() => {
      mockRepo.findById.mockResolvedValue(fakePred);
      mockRepo.findPronosticByUserAndPrediction
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(fakePronostic);
      mockRepo.findProfileByUserId.mockResolvedValue(fakeProfile);
      mockRepo.createPronosticWithDetail.mockResolvedValue(fakePronostic);
    });

    it('debits points and creates pronostic', async () => {
      const result = await service.placePronostic(1, 1, { value: 'VER', pointsStaked: 50 });

      expect(fakeProfile.update).toHaveBeenCalledWith({ points: 50 }, { transaction: mockTx });
      expect(mockRepo.createPronosticWithDetail).toHaveBeenCalledWith(1, 1, 50, 'VER', 2, mockTx);
      expect(result).toBe(fakePronostic);
    });

    it('throws 422 when prediction is closed', async () => {
      const closedPred = { ...fakePred, closesAt: new Date(Date.now() - 1000) };
      mockRepo.findById.mockResolvedValue(closedPred);

      await expect(
        service.placePronostic(1, 1, { value: 'VER', pointsStaked: 10 })
      ).rejects.toMatchObject({ statusCode: 422 });
    });

    it('throws 409 when pronostic already exists', async () => {
      mockRepo.findPronosticByUserAndPrediction.mockReset();
      mockRepo.findPronosticByUserAndPrediction.mockResolvedValue(fakePronostic);

      await expect(
        service.placePronostic(1, 1, { value: 'VER', pointsStaked: 10 })
      ).rejects.toMatchObject({ statusCode: 409 });
    });

    it('throws 422 when not enough points', async () => {
      mockRepo.findPronosticByUserAndPrediction.mockReset();
      mockRepo.findPronosticByUserAndPrediction.mockResolvedValue(null);
      mockRepo.findProfileByUserId.mockResolvedValue({ ...fakeProfile, points: 5 });

      await expect(
        service.placePronostic(1, 1, { value: 'VER', pointsStaked: 50 })
      ).rejects.toMatchObject({ statusCode: 422 });
    });
  });

  // ── cancelPronostic ─────────────────────────────────────────────────────────

  describe('cancelPronostic', () => {
    it('refunds points and destroys pronostic', async () => {
      const fakeDetail = { destroy: jest.fn().mockResolvedValue(undefined) };
      const fakePronostic = {
        status: 'submitted',
        scoringModel: 'legacy_stake',
        pointsStaked: 30,
        detail: fakeDetail,
        destroy: jest.fn().mockResolvedValue(undefined),
      } as any;
      const fakeProfile = { points: 70, update: jest.fn().mockResolvedValue({}) } as any;

      mockRepo.findById.mockResolvedValue({ id: 1, closesAt: null });
      mockRepo.findPronosticByUserAndPrediction.mockResolvedValue(fakePronostic);
      mockRepo.findProfileByUserId.mockResolvedValue(fakeProfile);

      await service.cancelPronostic(1, 1);

      expect(fakeProfile.update).toHaveBeenCalledWith({ points: 100 }, { transaction: mockTx });
      expect(fakeDetail.destroy).toHaveBeenCalledWith({ transaction: mockTx });
      expect(fakePronostic.destroy).toHaveBeenCalledWith({ transaction: mockTx });
    });

    it('throws 422 when prediction is closed', async () => {
      mockRepo.findById.mockResolvedValue({ id: 1, closesAt: new Date(Date.now() - 1000) });

      await expect(service.cancelPronostic(1, 1)).rejects.toMatchObject({ statusCode: 422 });
    });

    it('throws 404 when pronostic not found', async () => {
      mockRepo.findById.mockResolvedValue({ id: 1, closesAt: null });
      mockRepo.findPronosticByUserAndPrediction.mockResolvedValue(null);
      mockRepo.findProfileByUserId.mockResolvedValue({ points: 100 });

      await expect(service.cancelPronostic(1, 1)).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('voidPrediction', () => {
    it('annule les pronostics ouverts sans attribuer de points', async () => {
      const prediction = {
        id: 1,
        resolvedAt: null,
        winningValue: null,
        update: jest.fn().mockResolvedValue(undefined),
      } as unknown as PredictionModel;
      const pronostic = {
        scoringModel: 'fixed_reward',
        pointsStaked: 0,
        update: jest.fn().mockResolvedValue(undefined),
      };
      mockPredictionFindByPk.mockResolvedValue(prediction);
      mockRepo.findPronosticsForResolution.mockResolvedValue([pronostic]);

      await expect(service.voidPrediction(1)).resolves.toEqual({
        voided: 1,
        refundedLegacyPoints: 0,
      });
      expect(pronostic.update).toHaveBeenCalledWith(
        { status: 'void', resolvedAt: expect.any(Date) },
        { transaction: mockTx }
      );
      expect(prediction.update).toHaveBeenCalledWith(
        { voidedAt: expect.any(Date), resultStatus: 'final' },
        { transaction: mockTx }
      );
      expect(mockRepo.findProfileByUserId).not.toHaveBeenCalled();
    });
  });
});
