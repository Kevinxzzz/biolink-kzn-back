"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPublicInfluencerBySlug = exports.deleteInfluencer = exports.updateInfluencer = exports.getInfluencerById = exports.getInfluencers = exports.createInfluencer = void 0;
const prisma_1 = require("../../shared/database/prisma");
const redis_1 = require("../../shared/database/redis");
const appError_1 = require("../../shared/errors/appError");
const handleUniqueConstraintError = (error) => {
    if (error.code === 'P2002' && error.meta?.target) {
        const target = error.meta.target;
        if (target.includes('slug')) {
            throw new appError_1.AppError("Já existe um influenciador com este slug nesta empresa.", 409);
        }
        if (target.includes('email')) {
            throw new appError_1.AppError("Já existe um influenciador com este e-mail nesta empresa.", 409);
        }
        if (target.includes('personal_url')) {
            throw new appError_1.AppError("Já existe um influenciador com esta URL pessoal nesta empresa.", 409);
        }
        throw new appError_1.AppError("Dados conflitantes com um registro existente.", 409);
    }
    throw error;
};
const influencerSelect = {
    id: true,
    name: true,
    slug: true,
    email: true,
    counterEntries: true,
    personalUrl: true,
    urlImgProfile: true,
    imgKey: true
};
const createInfluencer = async (enterpriseId, data, baseUrl) => {
    const existingInfluencer = await prisma_1.prisma.influencer.findFirst({
        where: { slug: data.slug, enterpriseId }
    });
    if (existingInfluencer) {
        throw new appError_1.AppError("Já existe um influenciador com este slug nesta empresa.", 409);
    }
    if (data.email) {
        const existingEmail = await prisma_1.prisma.influencer.findFirst({
            where: { email: data.email, enterpriseId }
        });
        if (existingEmail) {
            throw new appError_1.AppError("Já existe um influenciador com este e-mail nesta empresa.", 409);
        }
    }
    try {
        const personalUrl = `${baseUrl}/${data.slug}`;
        const influencer = await prisma_1.prisma.influencer.create({
            data: {
                name: data.name,
                slug: data.slug,
                email: data.email,
                personalUrl: personalUrl,
                urlImgProfile: data.urlImgProfile,
                imgKey: data.imgKey,
                counterEntries: 0,
                enterpriseId: enterpriseId,
                createAt: new Date(),
                updateAt: new Date(),
            },
            select: influencerSelect
        });
        return influencer;
    }
    catch (error) {
        handleUniqueConstraintError(error);
    }
};
exports.createInfluencer = createInfluencer;
const getInfluencers = async (enterpriseId) => {
    const influencers = await prisma_1.prisma.influencer.findMany({
        where: { enterpriseId },
        orderBy: { createAt: 'desc' },
        select: influencerSelect
    });
    if (influencers.length === 0) {
        return influencers;
    }
    try {
        const pipeline = redis_1.redis.pipeline();
        influencers.forEach(influencer => {
            pipeline.get(`influencer_clicks:${enterpriseId}:${influencer.id}`);
        });
        const results = await pipeline.exec();
        if (results) {
            influencers.forEach((influencer, index) => {
                const [err, redisClicks] = results[index];
                if (!err && redisClicks) {
                    influencer.counterEntries += parseInt(redisClicks, 10);
                }
            });
        }
    }
    catch (error) {
        console.error("Erro ao buscar cliques no Redis para influenciadores:", error);
    }
    return influencers;
};
exports.getInfluencers = getInfluencers;
const getInfluencerById = async (id, enterpriseId) => {
    const influencer = await prisma_1.prisma.influencer.findFirst({
        where: { id, enterpriseId },
        select: influencerSelect
    });
    if (!influencer) {
        throw new appError_1.AppError("Influenciador não encontrado ou acesso negado", 404);
    }
    try {
        const redisClicks = await redis_1.redis.get(`influencer_clicks:${enterpriseId}:${influencer.id}`);
        if (redisClicks) {
            influencer.counterEntries += parseInt(redisClicks, 10);
        }
    }
    catch (error) {
        console.error(`Erro ao buscar cliques no Redis para influenciador ${id}:`, error);
    }
    return influencer;
};
exports.getInfluencerById = getInfluencerById;
const updateInfluencer = async (id, enterpriseId, data, baseUrl) => {
    const currentInfluencer = await (0, exports.getInfluencerById)(id, enterpriseId); // Valida se existe e pertence ao tenant
    if (data.slug && data.slug !== currentInfluencer.slug) {
        const existingInfluencer = await prisma_1.prisma.influencer.findFirst({
            where: {
                slug: data.slug,
                enterpriseId,
                id: { not: id }
            }
        });
        if (existingInfluencer && existingInfluencer.id !== id) {
            throw new appError_1.AppError("Já existe um influenciador com este slug nesta empresa.", 409);
        }
    }
    if (data.email && data.email !== currentInfluencer.email) {
        const existingEmail = await prisma_1.prisma.influencer.findFirst({
            where: {
                email: data.email,
                enterpriseId,
                id: { not: id }
            }
        });
        if (existingEmail && existingEmail.id !== id) {
            throw new appError_1.AppError("Já existe um influenciador com este e-mail nesta empresa.", 409);
        }
    }
    try {
        const personalUrl = data.slug ? `${baseUrl}/${data.slug}` : currentInfluencer.personalUrl;
        const influencer = await prisma_1.prisma.influencer.update({
            where: { id },
            data: {
                name: data.name,
                slug: data.slug,
                email: data.email,
                personalUrl: personalUrl,
                urlImgProfile: data.urlImgProfile,
                imgKey: data.imgKey,
                updateAt: new Date(),
            },
            select: influencerSelect
        });
        return influencer;
    }
    catch (error) {
        handleUniqueConstraintError(error);
    }
};
exports.updateInfluencer = updateInfluencer;
const deleteInfluencer = async (id, enterpriseId) => {
    await (0, exports.getInfluencerById)(id, enterpriseId); // Valida se existe e pertence ao tenant
    await prisma_1.prisma.influencer.delete({
        where: { id }
    });
};
exports.deleteInfluencer = deleteInfluencer;
/** Janela de deduplicação de acessos por influenciador (mesma janela de 30 dias dos grupos). */
const INFLUENCER_ACCESS_DEDUP_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** Limite de influenciadores registrados na cookie (mesmo limite de 20 entradas dos grupos). */
const MAX_TRACKED_INFLUENCERS = 20;
const publicInfluencerSelect = {
    id: true,
    name: true,
    slug: true,
    personalUrl: true,
    urlImgProfile: true,
    imgKey: true
};
/**
 * Remove acessos expirados (>= 30 dias) ou inválidos, liberando nova contabilização.
 */
const keepActiveAccesses = (influencers, now) => {
    return Object.fromEntries(Object.entries(influencers).filter(([, timestamp]) => timestamp >= 0 && timestamp <= now && now - timestamp < INFLUENCER_ACCESS_DEDUP_WINDOW_MS));
};
/**
 * Mantém no máximo MAX_TRACKED_INFLUENCERS - 1 entradas (as mais recentes), abrindo espaço para o novo acesso.
 */
const keepMostRecentAccesses = (influencers) => {
    const entries = Object.entries(influencers);
    if (entries.length < MAX_TRACKED_INFLUENCERS)
        return influencers;
    entries.sort((a, b) => a[1] - b[1]);
    return Object.fromEntries(entries.slice(entries.length - MAX_TRACKED_INFLUENCERS + 1));
};
/**
 * Contabiliza o acesso do visitante à página pública do influenciador, deduplicando por
 * navegador (cookie exclusiva) e por influenciador durante a janela de 30 dias.
 *
 * Retorna o payload a ser persistido na cookie, ou `undefined` quando nada mudou.
 * Se o incremento no Redis falhar, o acesso não é marcado na cookie, permitindo nova tentativa.
 */
const registerInfluencerAccess = async (enterpriseId, influencerId, { shouldCountAccess, visitorPayload }) => {
    if (!shouldCountAccess || !visitorPayload)
        return undefined;
    const now = Date.now();
    const activeAccesses = keepActiveAccesses(visitorPayload.influencers, now);
    const removedExpired = Object.keys(activeAccesses).length !== Object.keys(visitorPayload.influencers).length;
    const cleanedPayload = removedExpired ? { id: visitorPayload.id, influencers: activeAccesses } : undefined;
    if (activeAccesses[influencerId] !== undefined) {
        return cleanedPayload;
    }
    try {
        await redis_1.redis.incr(`influencer_clicks:${enterpriseId}:${influencerId}`);
    }
    catch (error) {
        console.error(`Erro ao contabilizar acesso do influenciador ${influencerId}:`, error);
        return cleanedPayload;
    }
    return {
        id: visitorPayload.id,
        influencers: { ...keepMostRecentAccesses(activeAccesses), [influencerId]: now }
    };
};
const getPublicInfluencerBySlug = async (slug, domain, accessOptions) => {
    if (!slug || typeof slug !== "string" || slug.trim() === "") {
        throw new appError_1.AppError("Slug inválido ou não informado.", 400);
    }
    const app = await prisma_1.prisma.application.findUnique({
        where: { domain }
    });
    if (!app) {
        throw new appError_1.AppError("Aplicação não encontrada para este domínio.", 403);
    }
    const record = await prisma_1.prisma.influencer.findFirst({
        where: {
            slug,
            enterprise: {
                applicationId: app.id
            }
        },
        select: { ...publicInfluencerSelect, enterpriseId: true }
    });
    if (!record) {
        throw new appError_1.AppError("Influenciador não encontrado.", 404);
    }
    // enterpriseId é usado apenas para compor a chave Redis e nunca é exposto na resposta pública
    const { enterpriseId, ...influencer } = record;
    const updatedVisitorPayload = await registerInfluencerAccess(enterpriseId, influencer.id, accessOptions);
    return { influencer, updatedVisitorPayload };
};
exports.getPublicInfluencerBySlug = getPublicInfluencerBySlug;
