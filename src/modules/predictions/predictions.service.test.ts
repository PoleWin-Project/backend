const mockTx = { LOCK: { UPDATE: "UPDATE" } };

jest.mock("../../db/sequelize", () => ({
    sequelize: {
        transaction: jest.fn((cb: (tx: object) => unknown) => cb(mockTx)),
        query: jest.fn(async (sql: string) => sql.includes("RETURNING id") ? [{ id: "1" }] : []),
    },
}));

const mockRepo = {
    findCurrentWeekend:                 jest.fn(),
    findAllBySession:                  jest.fn(),
    findById:                          jest.fn(),
    create:                            jest.fn(),
    update:                            jest.fn(),
    delete:                            jest.fn(),
    findPronosticByUserAndPrediction:  jest.fn(),
    findAllPronosticsForPrediction:    jest.fn(),
    findPronosticsForResolution:       jest.fn(),
    countPronostics:                   jest.fn(),
    findMyPronostics:                  jest.fn(),
    findMyPronosticsForSession:        jest.fn(),
    findProfileByUserId:               jest.fn(),
    createPronosticWithDetail:         jest.fn(),
};

jest.mock("./predictions.repository", () => ({
    PredictionsRepository: jest.fn().mockImplementation(() => mockRepo),
    OPEN_PRONOSTIC_STATUSES: ["draft", "submitted", "awaiting_verification"],
    RESOLVABLE_STATUSES: ["submitted", "awaiting_verification"],
}));

jest.mock("./predictions.autoresolve", () => ({
    autoResolve:     jest.fn(),
    isWinnerForType: jest.requireActual("./predictions.autoresolve").isWinnerForType,
}));

jest.mock("../push/push.service", () => ({
    notifyUser: jest.fn(),
}));

jest.mock("../../realtime/ws.handler", () => ({
    emitToUser: jest.fn(),
}));

import { PredictionsService } from "./predictions.service";
import { autoResolve } from "./predictions.autoresolve";
import { PredictionModel, PronosticModel } from "../../db/models";
const mockAutoResolve = autoResolve as jest.Mock;
const mockPredictionFindByPk = jest.spyOn(PredictionModel, "findByPk");
const mockPredictionUpdate = jest.spyOn(PredictionModel, "update");
const mockPronosticUpdate = jest.spyOn(PronosticModel, "update");

describe("PredictionsService", () => {
    let service: PredictionsService;

    beforeEach(() => {
        service = new PredictionsService();
        mockRepo.countPronostics.mockResolvedValue(0);
    });

    // ── CRUD ────────────────────────────────────────────────────────────────────

    describe("getCurrentWeekend", () => {
        it("agrège les sessions, les barèmes et le pronostic du joueur", async () => {
            mockRepo.findCurrentWeekend.mockResolvedValue([{
                id: 10,
                idCourseExternal: 9001,
                name: "France - Race",
                type: "Race",
                location: "Le Castellet",
                dateStart: "2026-06-28T13:00:00.000Z",
                predictions: [{
                    id: 20,
                    sessionId: 10,
                    type: "RACE_WINNER",
                    closesAt: "2026-06-28T13:00:00.000Z",
                    rewardOptions: [{ optionValue: "VER", rewardPoints: 100, partialRewardPoints: null }],
                    pronostics: [{
                        id: 30,
                        predictionId: 20,
                        status: "submitted",
                        detail: { value: "VER" },
                    }],
                }],
            }]);

            await expect(service.getCurrentWeekend(7)).resolves.toMatchObject({
                name: "France",
                location: "Le Castellet",
                seasonYear: 2026,
                sessions: [{
                    id: 10,
                    predictions: [{
                        id: 20,
                        rewardOptions: [{ value: "VER", rewardPoints: 100 }],
                        pronostic: { id: 30, detail: { value: "VER" } },
                    }],
                }],
            });
            expect(mockRepo.findCurrentWeekend).toHaveBeenCalledWith(7);
        });

        it("renvoie null quand aucun week-end n'est encore en base", async () => {
            mockRepo.findCurrentWeekend.mockResolvedValue([]);
            await expect(service.getCurrentWeekend(7)).resolves.toBeNull();
        });
    });

    describe("getBySession", () => {
        it("returns all predictions for a session", async () => {
            const fakePreds = [{ id: 1 }, { id: 2 }] as any;
            mockRepo.findAllBySession.mockResolvedValue(fakePreds);

            await expect(service.getBySession(10)).resolves.toBe(fakePreds);
            expect(mockRepo.findAllBySession).toHaveBeenCalledWith(10);
        });
    });

    describe("getById", () => {
        it("returns prediction when found", async () => {
            const fakePred = { id: 1 } as any;
            mockRepo.findById.mockResolvedValue(fakePred);

            await expect(service.getById(1)).resolves.toBe(fakePred);
        });

        it("throws 404 when not found", async () => {
            mockRepo.findById.mockResolvedValue(null);

            await expect(service.getById(99)).rejects.toMatchObject({ statusCode: 404 });
        });
    });

    describe("create", () => {
        it("delegates to repository", async () => {
            const input = { type: "RACE_WINNER" } as any;
            const created = { id: 1, ...input } as any;
            mockRepo.create.mockResolvedValue(created);

            await expect(service.create(5, input)).resolves.toBe(created);
            expect(mockRepo.create).toHaveBeenCalledWith(5, input);
        });
    });

    describe("update", () => {
        it("returns updated prediction", async () => {
            const updated = { id: 1, type: "SPRINT_WINNER" } as any;
            mockRepo.update.mockResolvedValue(updated);

            await expect(service.update(1, { type: "SPRINT_WINNER" } as any)).resolves.toBe(updated);
        });

        it("throws 404 when not found", async () => {
            mockRepo.update.mockResolvedValue(null);

            await expect(service.update(99, {} as any)).rejects.toMatchObject({ statusCode: 404 });
        });
    });

    describe("delete", () => {
        it("resolves when deleted", async () => {
            mockRepo.delete.mockResolvedValue(true);

            await expect(service.delete(1)).resolves.toBeUndefined();
        });

        it("throws 404 when not found", async () => {
            mockRepo.delete.mockResolvedValue(false);

            await expect(service.delete(99)).rejects.toMatchObject({ statusCode: 404 });
        });

        it("refuses deletion when pronostics exist", async () => {
            mockRepo.countPronostics.mockResolvedValue(1);

            await expect(service.delete(1)).rejects.toMatchObject({ statusCode: 409 });
            expect(mockRepo.delete).not.toHaveBeenCalled();
        });
    });

    // ── placePronostic ──────────────────────────────────────────────────────────

    describe("placePronostic", () => {
        const fakePred = { id: 1, closesAt: null, defaultMultiplier: 2, type: "RACE_WINNER", session: null };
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

        it("debits points and creates pronostic", async () => {
            const result = await service.placePronostic(1, 1, { value: "VER", pointsStaked: 50 });

            expect(fakeProfile.update).toHaveBeenCalledWith({ points: 50 }, { transaction: mockTx });
            expect(mockRepo.createPronosticWithDetail).toHaveBeenCalledWith(1, 1, 50, "VER", 2, mockTx);
            expect(result).toBe(fakePronostic);
        });

        it("throws 422 when prediction is closed", async () => {
            const closedPred = { ...fakePred, closesAt: new Date(Date.now() - 1000) };
            mockRepo.findById.mockResolvedValue(closedPred);

            await expect(
                service.placePronostic(1, 1, { value: "VER", pointsStaked: 10 }),
            ).rejects.toMatchObject({ statusCode: 422 });
        });

        it("throws 409 when pronostic already exists", async () => {
            mockRepo.findPronosticByUserAndPrediction.mockReset();
            mockRepo.findPronosticByUserAndPrediction.mockResolvedValue(fakePronostic);

            await expect(
                service.placePronostic(1, 1, { value: "VER", pointsStaked: 10 }),
            ).rejects.toMatchObject({ statusCode: 409 });
        });

        it("throws 422 when not enough points", async () => {
            mockRepo.findPronosticByUserAndPrediction.mockReset();
            mockRepo.findPronosticByUserAndPrediction.mockResolvedValue(null);
            mockRepo.findProfileByUserId.mockResolvedValue({ ...fakeProfile, points: 5 });

            await expect(
                service.placePronostic(1, 1, { value: "VER", pointsStaked: 50 }),
            ).rejects.toMatchObject({ statusCode: 422 });
        });
    });

    // ── cancelPronostic ─────────────────────────────────────────────────────────

    describe("cancelPronostic", () => {
        it("refunds points and destroys pronostic", async () => {
            const fakeDetail = { destroy: jest.fn().mockResolvedValue(undefined) };
            const fakePronostic = {
                status: "submitted",
                scoringModel: "legacy_stake",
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

        it("throws 422 when prediction is closed", async () => {
            mockRepo.findById.mockResolvedValue({ id: 1, closesAt: new Date(Date.now() - 1000) });

            await expect(service.cancelPronostic(1, 1)).rejects.toMatchObject({ statusCode: 422 });
        });

        it("throws 404 when pronostic not found", async () => {
            mockRepo.findById.mockResolvedValue({ id: 1, closesAt: null });
            mockRepo.findPronosticByUserAndPrediction.mockResolvedValue(null);
            mockRepo.findProfileByUserId.mockResolvedValue({ points: 100 });

            await expect(service.cancelPronostic(1, 1)).rejects.toMatchObject({ statusCode: 404 });
        });
    });

    // ── resolve ─────────────────────────────────────────────────────────────────

    describe("resolve", () => {
        const fakePred = { id: 1, type: "RACE_WINNER", session: { idCourseExternal: 9000 }, update: jest.fn().mockResolvedValue({}) } as any;

        beforeEach(() => {
            mockPredictionFindByPk.mockResolvedValue(fakePred);
            mockPronosticUpdate.mockResolvedValue([0]);
            mockPredictionUpdate.mockResolvedValue([0]);
        });

        const makePronostic = (value: string) => ({
            id:          1,
            userId:      1,
            pointsStaked: 100,
            status:      "submitted",
            scoringModel: "legacy_stake",
            detail:      { value, multiplier: 2 },
            update:      jest.fn().mockResolvedValue({}),
        });

        it("resolves winners and credits points with manual winningValue", async () => {
            const winner = makePronostic("VER");
            const loser  = makePronostic("LEC");
            const fakeProfile = { points: 0, update: jest.fn().mockResolvedValue({}) } as any;

            mockRepo.findById.mockResolvedValue(fakePred);
            mockRepo.findPronosticsForResolution.mockResolvedValue([winner, loser] as any);
            mockRepo.findProfileByUserId.mockResolvedValue(fakeProfile);

            const result = await service.resolve(1, { winningValue: "VER" });

            expect(winner.update).toHaveBeenCalledWith(
                { status: "won", pointsEarned: 200, resolvedAt: expect.any(Date) }, { transaction: mockTx },
            );
            expect(loser.update).toHaveBeenCalledWith(
                { status: "lost", pointsEarned: 0, resolvedAt: expect.any(Date) }, { transaction: mockTx },
            );
            expect(fakeProfile.update).toHaveBeenCalledWith({ points: 200 }, { transaction: mockTx });
            expect(result).toMatchObject({ resolved: 2, winningValue: "VER", resultStatus: "provisional" });
        });

        // Test : Un pronostic PODIUM avec le bon ordre exact applique le multiplicateur x4
        it("resolves PODIUM with exact order (x4 multiplier)", async () => {
            const predPodium = { id: 2, type: "PODIUM", session: { idCourseExternal: 9000 }, update: jest.fn().mockResolvedValue({}) } as any;
            const exactWinner = makePronostic("VER,HAM,LEC");
            const fakeProfile = { points: 0, update: jest.fn().mockResolvedValue({}) } as any;

            mockRepo.findById.mockResolvedValue(predPodium);
            mockPredictionFindByPk.mockResolvedValue(predPodium);
            mockRepo.findPronosticsForResolution.mockResolvedValue([exactWinner] as any);
            mockRepo.findProfileByUserId.mockResolvedValue(fakeProfile);

            const result = await service.resolve(2, { winningValue: "VER,HAM,LEC" });

            // 100 points misés * 4 (multiplicateur pour l'ordre exact) = 400 points gagnés
            expect(exactWinner.update).toHaveBeenCalledWith(
                { status: "won", pointsEarned: 400, resolvedAt: expect.any(Date) }, { transaction: mockTx },
            );
            expect(fakeProfile.update).toHaveBeenCalledWith({ points: 400 }, { transaction: mockTx });
            expect(result).toMatchObject({ resolved: 1, winningValue: "VER,HAM,LEC" });
        });

        // Test : Un pronostic PODIUM avec les bons pilotes mais dans le désordre applique le multiplicateur standard x2
        it("resolves PODIUM with out-of-order drivers (x2 multiplier)", async () => {
            const predPodium = { id: 2, type: "PODIUM", session: { idCourseExternal: 9000 }, update: jest.fn().mockResolvedValue({}) } as any;
            const partialWinner = makePronostic("HAM,LEC,VER");
            const fakeProfile = { points: 0, update: jest.fn().mockResolvedValue({}) } as any;

            mockRepo.findById.mockResolvedValue(predPodium);
            mockPredictionFindByPk.mockResolvedValue(predPodium);
            mockRepo.findPronosticsForResolution.mockResolvedValue([partialWinner] as any);
            mockRepo.findProfileByUserId.mockResolvedValue(fakeProfile);

            const result = await service.resolve(2, { winningValue: "VER,HAM,LEC" });

            // 100 points misés * 2 (multiplicateur de base conservé) = 200 points gagnés
            expect(partialWinner.update).toHaveBeenCalledWith(
                { status: "won", pointsEarned: 200, resolvedAt: expect.any(Date) }, { transaction: mockTx },
            );
            expect(fakeProfile.update).toHaveBeenCalledWith({ points: 200 }, { transaction: mockTx });
            expect(result).toMatchObject({ resolved: 1, winningValue: "VER,HAM,LEC" });
        });

        // Test : Un pronostic PODIUM est totalement perdu s'il manque au moins un des 3 pilotes
        it("fails PODIUM if one driver is incorrect", async () => {
            const predPodium = { id: 2, type: "PODIUM", session: { idCourseExternal: 9000 }, update: jest.fn().mockResolvedValue({}) } as any;
            const loser = makePronostic("VER,HAM,NOR"); // NOR instead of LEC
            const fakeProfile = { points: 0, update: jest.fn().mockResolvedValue({}) } as any;

            mockRepo.findById.mockResolvedValue(predPodium);
            mockPredictionFindByPk.mockResolvedValue(predPodium);
            mockRepo.findPronosticsForResolution.mockResolvedValue([loser] as any);
            mockRepo.findProfileByUserId.mockResolvedValue(fakeProfile);

            const result = await service.resolve(2, { winningValue: "VER,HAM,LEC" });

            // Le pronostic est perdu, 0 point gagné
            expect(loser.update).toHaveBeenCalledWith(
                { status: "lost", pointsEarned: 0, resolvedAt: expect.any(Date) }, { transaction: mockTx },
            );
            expect(fakeProfile.update).not.toHaveBeenCalled();
            expect(result).toMatchObject({ resolved: 1, winningValue: "VER,HAM,LEC" });
        });

        it("sets awaiting_verification when auto-resolve returns null", async () => {
            mockRepo.findById.mockResolvedValue(fakePred);
            mockAutoResolve.mockResolvedValue(null);
            mockPronosticUpdate.mockResolvedValue([1]);

            const result = await service.resolve(1, {});

            expect(mockPronosticUpdate).toHaveBeenCalledWith(
                { status: "awaiting_verification" }, { where: { predictionId: 1, status: "submitted" } },
            );
            expect(result).toMatchObject({ resolved: 0, awaiting: 1, winningValue: null });
        });

        it("auto-resolves a stable official result", async () => {
            const pronostic = makePronostic("VER");
            const fakeProfile = { points: 0, update: jest.fn().mockResolvedValue({}) } as any;
            const candidatePred = {
                ...fakePred,
                candidateWinningValue: "VER",
                candidateSeenAt: new Date(Date.now() - 6 * 60_000),
            };

            mockRepo.findById.mockResolvedValue(candidatePred);
            mockPredictionFindByPk.mockResolvedValue(candidatePred);
            mockRepo.findPronosticsForResolution.mockResolvedValue([pronostic] as any);
            mockRepo.findProfileByUserId.mockResolvedValue(fakeProfile);
            mockAutoResolve.mockResolvedValue("VER");

            const result = await service.resolve(1, {});

            expect(mockAutoResolve).toHaveBeenCalledWith("RACE_WINNER", 9000);
            expect(result).toMatchObject({ resolved: 1, winningValue: "VER", resultStatus: "provisional" });
        });

        it("throws 422 when no winningValue and no OpenF1 session key", async () => {
            mockRepo.findById.mockResolvedValue({ id: 1, type: "RACE_WINNER", session: null });

            await expect(service.resolve(1, {})).rejects.toMatchObject({ statusCode: 422 });
        });
    });
});
