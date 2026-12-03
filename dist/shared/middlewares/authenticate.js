"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.authenticate = void 0;
exports.resolveUserAuth = resolveUserAuth;
exports.isAuthenticatedByCookie = isAuthenticatedByCookie;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const env_1 = require("../config/env");
const prisma_1 = require("../database/prisma");
const appError_1 = require("../errors/appError");
const domain_1 = require("../utils/domain");
const cookie_1 = require("../utils/cookie");
/**
 * Tenta resolver e validar as credenciais de um token JWT presente na requisição.
 *
 * Realiza todas as validações completas: assinatura JWT, accountType, tenant (applicationId,
 * enterpriseId) e existência do usuário no banco de dados.
 *
 * @param token - String bruta do JWT a ser verificado.
 * @param requestDomain - Domínio extraído da requisição, usado para validação de tenant.
 * @returns `AuthenticatedUser` se o token for válido e o usuário existir, ou `null` caso
 *          o token esteja ausente. Lança `AppError` se o token for inválido ou o tenant
 *          não corresponder.
 */
async function resolveUserAuth(token, requestDomain) {
    let payload;
    try {
        payload = jsonwebtoken_1.default.verify(token, env_1.env.JWT_SECRET, {
            algorithms: ["HS256"]
        });
    }
    catch {
        throw new appError_1.AppError("Token expirado ou inválido", 401);
    }
    if (payload.accountType !== "USER" && payload.accountType !== "INFLUENCER") {
        throw new appError_1.AppError("Token inválido", 401);
    }
    if (!requestDomain) {
        throw new appError_1.AppError("Aplicação não identificada.", 403);
    }
    const currentApp = await prisma_1.prisma.application.findUnique({
        where: { domain: requestDomain }
    });
    if (!currentApp) {
        throw new appError_1.AppError("Aplicação não encontrada ou não autorizada.", 403);
    }
    if (!payload.applicationId || payload.applicationId !== currentApp.id) {
        throw new appError_1.AppError("Acesso não permitido para esta aplicação.", 403);
    }
    if (payload.accountType === "USER") {
        const user = await prisma_1.prisma.user.findUnique({
            where: { id: payload.sub },
            select: {
                id: true,
                email: true,
                enterpriseId: true,
                enterprise: { select: { applicationId: true } },
                role: { select: { role: true } }
            }
        });
        if (!user)
            throw new appError_1.AppError("Usuário não encontrado", 401);
        if (!user.enterprise?.applicationId || user.enterprise.applicationId !== currentApp.id) {
            throw new appError_1.AppError("Acesso não permitido para esta aplicação.", 403);
        }
        return {
            id: user.id,
            email: user.email,
            enterpriseId: user.enterpriseId,
            applicationId: user.enterprise.applicationId,
            accountType: "USER",
            role: user.role.role
        };
    }
    // accountType === "INFLUENCER"
    const influencer = await prisma_1.prisma.influencer.findUnique({
        where: { id: payload.sub },
        select: {
            id: true,
            email: true,
            enterpriseId: true,
            enterprise: { select: { applicationId: true } }
        }
    });
    if (!influencer)
        throw new appError_1.AppError("Usuário não encontrado", 401);
    if (!influencer.enterprise?.applicationId || influencer.enterprise.applicationId !== currentApp.id) {
        throw new appError_1.AppError("Acesso não permitido para esta aplicação.", 403);
    }
    return {
        id: influencer.id,
        email: influencer.email || "",
        enterpriseId: influencer.enterpriseId,
        applicationId: influencer.enterprise.applicationId,
        accountType: "INFLUENCER"
    };
}
/**
 * Verifica, de forma silenciosa, se a requisição pertence a um usuário autenticado pelo
 * cookie `kzn_auth_token` (navegações diretas e chamadas públicas com `withCredentials`).
 *
 * Usado pelos fluxos públicos de métricas, que nunca contabilizam usuários autenticados.
 * Cookie ausente, token inválido/expirado ou tenant divergente → `false` (tratado como visitante),
 * sem nunca lançar erro.
 */
async function isAuthenticatedByCookie(req) {
    const authToken = (0, cookie_1.readAuthCookie)(req);
    if (!authToken)
        return false;
    try {
        const user = await resolveUserAuth(authToken, (0, domain_1.extractDomain)(req));
        return user !== null;
    }
    catch {
        return false;
    }
}
/**
 * Middleware de autenticação para rotas protegidas.
 * Exige o token JWT no header Authorization: Bearer <token>.
 * Lança 401/403 se as credenciais forem inválidas ou o tenant não corresponder.
 */
const authenticate = async (req, _res, next) => {
    try {
        const authHeader = req.headers?.authorization;
        if (!authHeader) {
            throw new appError_1.AppError("Token não fornecido", 401);
        }
        const [, token] = authHeader.split(" ");
        if (!token) {
            throw new appError_1.AppError("Token inválido", 401);
        }
        const requestDomain = (0, domain_1.extractDomain)(req);
        const userRecord = await resolveUserAuth(token, requestDomain);
        if (!userRecord) {
            throw new appError_1.AppError("Usuário não encontrado", 401);
        }
        req.user = userRecord;
        return next();
    }
    catch (error) {
        return next(error);
    }
};
exports.authenticate = authenticate;
