"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const influencer_service_1 = require("./influencer.service");
const prisma_1 = require("../../shared/database/prisma");
const redis_1 = require("../../shared/database/redis");
const influencer_zod_1 = require("../../shared/zod/influencer.zod");
jest.mock("../../shared/database/redis", () => {
    const mPipeline = {
        get: jest.fn(),
        exec: jest.fn()
    };
    return {
        redis: {
            get: jest.fn(),
            incr: jest.fn(),
            pipeline: jest.fn(() => mPipeline)
        }
    };
});
jest.mock("../../shared/database/prisma", () => ({
    prisma: {
        influencer: {
            create: jest.fn(),
            findMany: jest.fn(),
            findFirst: jest.fn(),
            update: jest.fn(),
            delete: jest.fn()
        },
        enterprise: {
            findUnique: jest.fn()
        },
        application: {
            findUnique: jest.fn()
        }
    }
}));
describe("Influencer Module", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });
    describe("CRUD & Validation", () => {
        it("1. deve criar influenciador com sucesso (counterEntries = 0)", async () => {
            const mockInfluencer = { id: "inf1", name: "Fulano", slug: "fulano", counterEntries: 0 };
            prisma_1.prisma.influencer.create.mockResolvedValue(mockInfluencer);
            prisma_1.prisma.enterprise.findUnique.mockResolvedValue({ application: { domain: "example.com" } });
            const result = await (0, influencer_service_1.createInfluencer)("ent1", {
                name: "Fulano",
                slug: "fulano"
            }, "http://localhost:8080");
            expect(prisma_1.prisma.influencer.create).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    name: "Fulano",
                    slug: "fulano",
                    personalUrl: "http://localhost:8080/fulano", // matching domain
                    counterEntries: 0,
                    enterpriseId: "ent1"
                }),
                select: expect.any(Object)
            });
            expect(result).toEqual(mockInfluencer);
            expect(result).not.toHaveProperty("password");
            expect(result).not.toHaveProperty("enterpriseId");
            expect(result).not.toHaveProperty("createAt");
            expect(result).not.toHaveProperty("updateAt");
        });
        it("2. deve impedir criação de influenciador com campos inválidos", () => {
            const result1 = influencer_zod_1.createInfluencerZod.safeParse({
                name: "",
                slug: "fulano"
            });
            expect(result1.success).toBe(false);
            const result2 = influencer_zod_1.createInfluencerZod.safeParse({
                name: "Fulano",
                slug: "inválido!"
            });
            expect(result2.success).toBe(false);
            // Não aceita password
            const result4 = influencer_zod_1.createInfluencerZod.safeParse({
                name: "Fulano",
                slug: "fulano",
                password: "123"
            });
            expect(result4.success).toBe(false);
        });
        it("3. deve retornar erro 409 se violar unicidade de slug/email/url no mesmo enterprise", async () => {
            const p2002Error = new Error("Unique constraint");
            p2002Error.code = "P2002";
            p2002Error.meta = { target: ["slug", "enterprise_id"] };
            prisma_1.prisma.influencer.create.mockRejectedValue(p2002Error);
            await expect((0, influencer_service_1.createInfluencer)("ent1", {
                name: "Fulano",
                slug: "fulano"
            }, "http://localhost:8080")).rejects.toMatchObject({
                statusCode: 409,
                message: "Já existe um influenciador com este slug nesta empresa."
            });
        });
        it("3b. deve retornar erro específico 409 se violar unicidade de email", async () => {
            const p2002Error = new Error("Unique constraint");
            p2002Error.code = "P2002";
            p2002Error.meta = { target: ["email", "enterprise_id"] };
            prisma_1.prisma.influencer.create.mockRejectedValue(p2002Error);
            await expect((0, influencer_service_1.createInfluencer)("ent1", {
                name: "Fulano",
                slug: "fulano"
            }, "http://localhost:8080")).rejects.toMatchObject({
                statusCode: 409,
                message: "Já existe um influenciador com este e-mail nesta empresa."
            });
        });
        it("4. deve listar influenciadores limitados ao tenant (enterpriseId)", async () => {
            prisma_1.prisma.influencer.findMany.mockResolvedValue([{ id: "inf1", counterEntries: 10 }]);
            // Mock pipeline exec
            const mPipeline = redis_1.redis.pipeline();
            mPipeline.exec.mockResolvedValueOnce([[null, "5"]]);
            const result = await (0, influencer_service_1.getInfluencers)("ent1");
            expect(prisma_1.prisma.influencer.findMany).toHaveBeenCalledWith({
                where: { enterpriseId: "ent1" },
                orderBy: { createAt: 'desc' },
                select: expect.any(Object)
            });
            expect(mPipeline.get).toHaveBeenCalledWith("influencer_clicks:ent1:inf1");
            expect(result.length).toBe(1);
            expect(result[0].counterEntries).toBe(15);
        });
        it("4b. deve listar influenciadores considerando 0 quando não tem chave no redis", async () => {
            prisma_1.prisma.influencer.findMany.mockResolvedValue([{ id: "inf1", counterEntries: 10 }]);
            const mPipeline = redis_1.redis.pipeline();
            mPipeline.exec.mockResolvedValueOnce([[null, null]]);
            const result = await (0, influencer_service_1.getInfluencers)("ent1");
            expect(result[0].counterEntries).toBe(10);
        });
        it("5. deve buscar um influenciador pelo ID confirmando enterpriseId", async () => {
            prisma_1.prisma.influencer.findFirst.mockResolvedValue({ id: "inf1", counterEntries: 100 });
            redis_1.redis.get.mockResolvedValueOnce("7");
            const result = await (0, influencer_service_1.getInfluencerById)("inf1", "ent1");
            expect(prisma_1.prisma.influencer.findFirst).toHaveBeenCalledWith({
                where: { id: "inf1", enterpriseId: "ent1" },
                select: expect.any(Object)
            });
            expect(redis_1.redis.get).toHaveBeenCalledWith("influencer_clicks:ent1:inf1");
            expect(result?.id).toBe("inf1");
            expect(result?.counterEntries).toBe(107);
        });
        it("5b. deve buscar um influenciador pelo ID ignorando falha no redis", async () => {
            const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => { });
            prisma_1.prisma.influencer.findFirst.mockResolvedValue({ id: "inf1", counterEntries: 100 });
            redis_1.redis.get.mockRejectedValueOnce(new Error("Redis error"));
            const result = await (0, influencer_service_1.getInfluencerById)("inf1", "ent1");
            expect(result?.counterEntries).toBe(100);
            consoleSpy.mockRestore();
        });
        it("6. deve impedir de buscar influenciador de outro tenant e retornar 404", async () => {
            prisma_1.prisma.influencer.findFirst.mockResolvedValue(null);
            await expect((0, influencer_service_1.getInfluencerById)("inf2", "ent1")).rejects.toMatchObject({
                statusCode: 404,
                message: "Influenciador não encontrado ou acesso negado"
            });
        });
        it("7. deve atualizar influenciador com sucesso (valida acesso ao tenant)", async () => {
            prisma_1.prisma.influencer.findFirst.mockResolvedValue({ id: "inf1" });
            prisma_1.prisma.enterprise.findUnique.mockResolvedValue({ application: { domain: "example.com" } });
            prisma_1.prisma.influencer.update.mockResolvedValue({ id: "inf1", name: "Ciclano" });
            const result = await (0, influencer_service_1.updateInfluencer)("inf1", "ent1", { name: "Ciclano" }, "http://localhost:8080");
            expect(prisma_1.prisma.influencer.update).toHaveBeenCalledWith({
                where: { id: "inf1" },
                data: expect.objectContaining({
                    name: "Ciclano"
                }),
                select: expect.any(Object)
            });
            expect(result?.name).toBe("Ciclano");
        });
        it("7b. deve retornar erro 409 ao tentar UPDATE com slug de outro influencer", async () => {
            prisma_1.prisma.influencer.findFirst.mockResolvedValue({ id: "inf1", slug: "fulano" });
            const p2002Error = new Error("Unique constraint");
            p2002Error.code = "P2002";
            p2002Error.meta = { target: ["slug", "enterprise_id"] };
            prisma_1.prisma.influencer.update.mockRejectedValue(p2002Error);
            await expect((0, influencer_service_1.updateInfluencer)("inf1", "ent1", { name: "Ciclano", slug: "kzn3" }, "http://localhost:8080")).rejects.toMatchObject({
                statusCode: 409,
                message: "Já existe um influenciador com este slug nesta empresa."
            });
        });
        it("7c. deve retornar erro 409 preventivo se findFirst encontrar slug duplicado de outro influencer no update", async () => {
            prisma_1.prisma.influencer.findFirst
                .mockResolvedValueOnce({ id: "inf1", slug: "fulano" }) // getInfluencerById
                .mockResolvedValueOnce({ id: "inf2", slug: "outro-slug" }); // findFirst slug duplicado
            await expect((0, influencer_service_1.updateInfluencer)("inf1", "ent1", { slug: "outro-slug" }, "http://localhost:8080")).rejects.toMatchObject({
                statusCode: 409,
                message: "Já existe um influenciador com este slug nesta empresa."
            });
            expect(prisma_1.prisma.influencer.update).not.toHaveBeenCalled();
        });
        it("7d. deve retornar erro 409 preventivo se findFirst encontrar email duplicado de outro influencer no update", async () => {
            prisma_1.prisma.influencer.findFirst
                .mockResolvedValueOnce({ id: "inf1", slug: "fulano", email: "fulano@test.com" }) // getInfluencerById
                .mockResolvedValueOnce({ id: "inf2", email: "outro@test.com" }); // findFirst email duplicado
            await expect((0, influencer_service_1.updateInfluencer)("inf1", "ent1", { email: "outro@test.com" }, "http://localhost:8080")).rejects.toMatchObject({
                statusCode: 409,
                message: "Já existe um influenciador com este e-mail nesta empresa."
            });
            expect(prisma_1.prisma.influencer.update).not.toHaveBeenCalled();
        });
        it("7e. deve atualizar slug e recalcular personalUrl preservando o padrão baseUrl + slug", async () => {
            prisma_1.prisma.influencer.findFirst
                .mockResolvedValueOnce({ id: "inf1", slug: "antigo-slug", personalUrl: "http://localhost:8080/antigo-slug" }) // getInfluencerById
                .mockResolvedValueOnce(null); // findFirst slug duplicado (nenhum conflito)
            prisma_1.prisma.influencer.update.mockResolvedValue({
                id: "inf1",
                slug: "novo-slug",
                personalUrl: "http://localhost:8080/novo-slug"
            });
            const result = await (0, influencer_service_1.updateInfluencer)("inf1", "ent1", { slug: "novo-slug" }, "http://localhost:8080");
            expect(prisma_1.prisma.influencer.update).toHaveBeenCalledWith({
                where: { id: "inf1" },
                data: expect.objectContaining({
                    slug: "novo-slug",
                    personalUrl: "http://localhost:8080/novo-slug"
                }),
                select: expect.any(Object)
            });
            expect(result?.slug).toBe("novo-slug");
        });
        it("8. deve impedir atualização de influenciador de outro tenant e retornar 404", async () => {
            prisma_1.prisma.influencer.findFirst.mockResolvedValue(null); // findById falha
            await expect((0, influencer_service_1.updateInfluencer)("inf1", "ent2", { name: "Novo" }, "example.com")).rejects.toMatchObject({
                statusCode: 404,
                message: "Influenciador não encontrado ou acesso negado"
            });
            expect(prisma_1.prisma.influencer.update).not.toHaveBeenCalled();
        });
        it("9. deve remover influenciador com sucesso (valida acesso ao tenant)", async () => {
            prisma_1.prisma.influencer.findFirst.mockResolvedValue({ id: "inf1" });
            await (0, influencer_service_1.deleteInfluencer)("inf1", "ent1");
            expect(prisma_1.prisma.influencer.delete).toHaveBeenCalledWith({
                where: { id: "inf1" }
            });
        });
        it("10. deve impedir exclusão de influenciador de outro tenant e retornar 404", async () => {
            prisma_1.prisma.influencer.findFirst.mockResolvedValue(null); // findById falha
            await expect((0, influencer_service_1.deleteInfluencer)("inf1", "ent2")).rejects.toMatchObject({
                statusCode: 404,
                message: "Influenciador não encontrado ou acesso negado"
            });
            expect(prisma_1.prisma.influencer.delete).not.toHaveBeenCalled();
        });
    });
    describe("Public Validation", () => {
        const mockApp = { id: "app1", domain: "kzngg.com" };
        const publicInfluencer = {
            id: "inf1",
            name: "Fulano",
            slug: "fulano",
            personalUrl: "https://kzngg.com/fulano",
            urlImgProfile: null,
            imgKey: null
        };
        const authenticatedOptions = { shouldCountAccess: false };
        beforeEach(() => {
            prisma_1.prisma.application.findUnique.mockResolvedValue(mockApp);
            prisma_1.prisma.influencer.findFirst.mockResolvedValue({ ...publicInfluencer, enterpriseId: "ent1" });
        });
        it("11. deve retornar influenciador público (sem expor enterpriseId) quando domínio e slug combinam no mesmo tenant", async () => {
            const { influencer } = await (0, influencer_service_1.getPublicInfluencerBySlug)("fulano", "kzngg.com", authenticatedOptions);
            expect(prisma_1.prisma.application.findUnique).toHaveBeenCalledWith({
                where: { domain: "kzngg.com" }
            });
            expect(prisma_1.prisma.influencer.findFirst).toHaveBeenCalledWith({
                where: {
                    slug: "fulano",
                    enterprise: { applicationId: "app1" }
                },
                select: expect.objectContaining({ id: true, enterpriseId: true })
            });
            expect(influencer).toEqual(publicInfluencer);
            expect(influencer).not.toHaveProperty("enterpriseId");
            expect(influencer).not.toHaveProperty("email");
            expect(influencer).not.toHaveProperty("counterEntries");
        });
        it("12. deve retornar 403 se o domínio for inexistente (sem contabilizar acesso)", async () => {
            prisma_1.prisma.application.findUnique.mockResolvedValue(null);
            await expect((0, influencer_service_1.getPublicInfluencerBySlug)("fulano", "fake.com", { shouldCountAccess: true, visitorPayload: { id: "v1", influencers: {} } })).rejects.toMatchObject({
                statusCode: 403,
                message: "Aplicação não encontrada para este domínio."
            });
            expect(redis_1.redis.incr).not.toHaveBeenCalled();
        });
        it("13. deve retornar 404 se o slug não existir ou pertencer a outro domínio/tenant (sem contabilizar acesso)", async () => {
            prisma_1.prisma.influencer.findFirst.mockResolvedValue(null);
            await expect((0, influencer_service_1.getPublicInfluencerBySlug)("wrong-slug", "kzngg.com", { shouldCountAccess: true, visitorPayload: { id: "v1", influencers: {} } })).rejects.toMatchObject({
                statusCode: 404,
                message: "Influenciador não encontrado."
            });
            expect(redis_1.redis.incr).not.toHaveBeenCalled();
        });
    });
    describe("Public Access Tracking (acessos à página /[slug])", () => {
        const NOW = 1_800_000_000_000;
        const DAY_MS = 24 * 60 * 60 * 1000;
        const INFLUENCER_KEY = "influencer_clicks:ent1:inf1";
        const visitorOptions = (influencers) => ({
            shouldCountAccess: true,
            visitorPayload: { id: "visitor-1", influencers }
        });
        beforeEach(() => {
            jest.spyOn(Date, "now").mockReturnValue(NOW);
            prisma_1.prisma.application.findUnique.mockResolvedValue({ id: "app1", domain: "kzngg.com" });
            prisma_1.prisma.influencer.findFirst.mockResolvedValue({ id: "inf1", name: "Fulano", slug: "fulano", enterpriseId: "ent1" });
            redis_1.redis.incr.mockResolvedValue(1);
        });
        afterEach(() => {
            jest.restoreAllMocks();
        });
        it("14. primeiro acesso deve incrementar o contador do influenciador e registrar o timestamp na cookie", async () => {
            const { updatedVisitorPayload } = await (0, influencer_service_1.getPublicInfluencerBySlug)("fulano", "kzngg.com", visitorOptions({}));
            expect(redis_1.redis.incr).toHaveBeenCalledTimes(1);
            expect(redis_1.redis.incr).toHaveBeenCalledWith(INFLUENCER_KEY);
            expect(updatedVisitorPayload).toEqual({ id: "visitor-1", influencers: { inf1: NOW } });
        });
        it("15. acesso repetido ao mesmo influenciador dentro de 30 dias NÃO deve incrementar nem regravar a cookie", async () => {
            const { updatedVisitorPayload } = await (0, influencer_service_1.getPublicInfluencerBySlug)("fulano", "kzngg.com", visitorOptions({ inf1: NOW - DAY_MS }));
            expect(redis_1.redis.incr).not.toHaveBeenCalled();
            expect(updatedVisitorPayload).toBeUndefined();
        });
        it("16. acesso a influenciadores diferentes deve ser contabilizado de forma independente", async () => {
            const { updatedVisitorPayload } = await (0, influencer_service_1.getPublicInfluencerBySlug)("fulano", "kzngg.com", visitorOptions({ inf2: NOW - DAY_MS }));
            expect(redis_1.redis.incr).toHaveBeenCalledWith(INFLUENCER_KEY);
            expect(updatedVisitorPayload).toEqual({ id: "visitor-1", influencers: { inf2: NOW - DAY_MS, inf1: NOW } });
        });
        it("17. usuário autenticado (shouldCountAccess = false) NÃO deve ser contabilizado nem receber cookie", async () => {
            const { influencer, updatedVisitorPayload } = await (0, influencer_service_1.getPublicInfluencerBySlug)("fulano", "kzngg.com", { shouldCountAccess: false });
            expect(influencer.id).toBe("inf1");
            expect(redis_1.redis.incr).not.toHaveBeenCalled();
            expect(updatedVisitorPayload).toBeUndefined();
        });
        it("18. acesso cuja deduplicação expirou (>= 30 dias) deve ser contabilizado novamente", async () => {
            const { updatedVisitorPayload } = await (0, influencer_service_1.getPublicInfluencerBySlug)("fulano", "kzngg.com", visitorOptions({ inf1: NOW - 30 * DAY_MS }));
            expect(redis_1.redis.incr).toHaveBeenCalledWith(INFLUENCER_KEY);
            expect(updatedVisitorPayload).toEqual({ id: "visitor-1", influencers: { inf1: NOW } });
        });
        it("19. acesso repetido deve devolver a cookie encolhida quando houver entradas expiradas de outros influenciadores", async () => {
            const { updatedVisitorPayload } = await (0, influencer_service_1.getPublicInfluencerBySlug)("fulano", "kzngg.com", visitorOptions({ inf1: NOW - DAY_MS, antigo: NOW - 31 * DAY_MS }));
            expect(redis_1.redis.incr).not.toHaveBeenCalled();
            expect(updatedVisitorPayload).toEqual({ id: "visitor-1", influencers: { inf1: NOW - DAY_MS } });
        });
        it("20. deve manter no máximo 20 influenciadores na cookie, descartando o acesso mais antigo", async () => {
            const influencers = {};
            for (let i = 0; i < 20; i++) {
                influencers[`inf-${i}`] = NOW - (20 - i) * 1000; // inf-0 é o mais antigo
            }
            const { updatedVisitorPayload } = await (0, influencer_service_1.getPublicInfluencerBySlug)("fulano", "kzngg.com", visitorOptions(influencers));
            expect(redis_1.redis.incr).toHaveBeenCalledWith(INFLUENCER_KEY);
            expect(Object.keys(updatedVisitorPayload.influencers)).toHaveLength(20);
            expect(updatedVisitorPayload.influencers).not.toHaveProperty("inf-0");
            expect(updatedVisitorPayload.influencers).toHaveProperty("inf-19");
            expect(updatedVisitorPayload.influencers.inf1).toBe(NOW);
        });
        it("21. falha no Redis NÃO deve derrubar a página nem marcar o acesso como contabilizado", async () => {
            const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => { });
            redis_1.redis.incr.mockRejectedValueOnce(new Error("Redis connection lost"));
            const { influencer, updatedVisitorPayload } = await (0, influencer_service_1.getPublicInfluencerBySlug)("fulano", "kzngg.com", visitorOptions({}));
            expect(influencer.id).toBe("inf1");
            expect(consoleSpy).toHaveBeenCalled();
            // Sem registrar o timestamp, a próxima visita tenta contabilizar novamente
            expect(updatedVisitorPayload).toBeUndefined();
        });
    });
});
