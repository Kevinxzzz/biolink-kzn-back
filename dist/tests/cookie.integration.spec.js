"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const supertest_1 = __importDefault(require("supertest"));
const app_1 = __importDefault(require("../app"));
const prisma_1 = require("../shared/database/prisma");
const redis_1 = require("../shared/database/redis");
const INFLUENCER_COOKIE_NAME = "kzn_influencer_visitor_id";
const VISITOR_COOKIE_NAME = "kzn_visitor_id";
const ONE_YEAR_IN_SECONDS = 365 * 24 * 60 * 60;
function findSetCookie(response, name) {
    const rawSetCookie = response.header["set-cookie"];
    const setCookies = Array.isArray(rawSetCookie) ? rawSetCookie : rawSetCookie ? [rawSetCookie] : [];
    return setCookies.find((cookie) => cookie.startsWith(`${name}=`));
}
function toCookiePair(setCookie) {
    if (!setCookie)
        throw new Error("Set-Cookie esperado não foi enviado.");
    return setCookie.split(";")[0];
}
describe("HTTP Flow: Click Deduplication & Authentication", () => {
    let enterpriseId;
    let categoryId;
    let linkAId;
    let applicationId;
    let domain = "cookie-test.com";
    let token;
    let influencerSlug = "test-influencer";
    let influencerId;
    let influencerSlug2 = "test-influencer-2";
    let influencerId2;
    beforeAll(async () => {
        // Limpeza prévia
        const oldApp = await prisma_1.prisma.application.findUnique({ where: { domain } });
        if (oldApp) {
            await prisma_1.prisma.enterprise.deleteMany({ where: { applicationId: oldApp.id } });
            await prisma_1.prisma.application.delete({ where: { id: oldApp.id } });
        }
        // Setup 
        const appRecord = await prisma_1.prisma.application.create({
            data: { domain, name: "Cookie Test App", createAt: new Date(), updateAt: new Date() }
        });
        applicationId = appRecord.id;
        const enterprise = await prisma_1.prisma.enterprise.create({
            data: { name: "Test Enterprise", email: "cookie@ent.com", phoneNumber: "99999", applicationId, createAt: new Date(), updateAt: new Date() }
        });
        enterpriseId = enterprise.id;
        const role = await prisma_1.prisma.role.findFirst({ where: { role: "OWNER" } });
        const user = await prisma_1.prisma.user.create({
            data: { name: "Tester", email: "tester@ent.com", password: "hashed", enterpriseId, roleId: role.id, createAt: new Date(), updateAt: new Date() }
        });
        // Gerar token válido
        const { sign } = require("jsonwebtoken");
        const { env } = require("../shared/config/env");
        token = sign({ sub: user.id, accountType: "USER", applicationId, id: user.id, email: user.email, enterpriseId: user.enterpriseId, role: role.role }, env.JWT_SECRET, { expiresIn: "7d" });
        const category = await prisma_1.prisma.enterpriseCategory.create({
            data: { enterpriseId, name: "cat_cookie", createAt: new Date(), updateAt: new Date() }
        });
        categoryId = category.id;
        const linkA = await prisma_1.prisma.enterpriseUrl.create({
            data: { enterpriseId, categoryId, title: "Link A", countClicks: 0, url: "http://linka.com", active: true, order: 1, createAt: new Date(), updateAt: new Date() }
        });
        linkAId = linkA.id;
        const influencer = await prisma_1.prisma.influencer.create({
            data: { enterpriseId, name: "Influencer", slug: influencerSlug, personalUrl: "", counterEntries: 0, createAt: new Date(), updateAt: new Date() }
        });
        influencerId = influencer.id;
        const influencer2 = await prisma_1.prisma.influencer.create({
            data: { enterpriseId, name: "Influencer 2", slug: influencerSlug2, personalUrl: `http://${domain}/${influencerSlug2}`, counterEntries: 0, createAt: new Date(), updateAt: new Date() }
        });
        influencerId2 = influencer2.id;
        await prisma_1.prisma.categoryRotation.create({
            data: { categoryId, toggleType: "MANUAL", updateAt: new Date() }
        });
    });
    afterAll(async () => {
        await prisma_1.prisma.influencer.deleteMany({ where: { enterpriseId } });
        await prisma_1.prisma.enterpriseUrl.deleteMany({ where: { enterpriseId } });
        await prisma_1.prisma.categoryRotation.deleteMany({ where: { categoryId } });
        await prisma_1.prisma.enterpriseCategory.deleteMany({ where: { enterpriseId } });
        await prisma_1.prisma.user.deleteMany({ where: { enterpriseId } });
        await prisma_1.prisma.enterprise.deleteMany({ where: { id: enterpriseId } });
        await prisma_1.prisma.application.delete({ where: { id: applicationId } });
        await prisma_1.prisma.$disconnect();
        await prisma_1.pool.end();
        await redis_1.redis.quit();
    });
    beforeEach(async () => {
        await redis_1.redis.flushall();
        await prisma_1.prisma.enterpriseUrl.update({
            where: { id: linkAId },
            data: { countClicks: 0 }
        });
    });
    it("Visitante SEM cookie: deve gerar visitor cookie e contabilizar apenas o clique da Categoria (influenciador não é contado no redirect)", async () => {
        const response = await (0, supertest_1.default)(app_1.default)
            .get(`/links/redirect/${categoryId}?influencer=${influencerSlug}`)
            .set("Host", domain)
            .expect(302); // Redirect
        expect(response.header["set-cookie"]).toBeDefined();
        const setCookie = response.header["set-cookie"][0];
        expect(setCookie).toMatch(/kzn_visitor_id=.[^;]+/);
        const redisCount = await redis_1.redis.get(`clicks:${enterpriseId}:${categoryId}`);
        expect(parseInt(redisCount || "0", 10)).toBe(1);
        // O redirect não incrementa mais o influenciador (contabilizado apenas na página pública)
        const influencerCount = await redis_1.redis.get(`influencer_clicks:${enterpriseId}:${influencerId}`);
        expect(influencerCount).toBeNull();
    });
    it("Visitante COM cookie: deve reaproveitar ID e NÃO contabilizar segundo clique", async () => {
        const firstResponse = await (0, supertest_1.default)(app_1.default)
            .get(`/links/redirect/${categoryId}`)
            .set("Host", domain)
            .expect(302);
        const visitorCookie = firstResponse.header["set-cookie"][0].split(";")[0]; // extract kzn_visitor_id=...
        const redisCount1 = await redis_1.redis.get(`clicks:${enterpriseId}:${categoryId}`);
        expect(parseInt(redisCount1 || "0", 10)).toBe(1);
        // Segunda requisição COM o mesmo cookie
        await (0, supertest_1.default)(app_1.default)
            .get(`/links/redirect/${categoryId}?influencer=${influencerSlug}`)
            .set("Host", domain)
            .set("Cookie", visitorCookie) // envia o cookie
            .expect(302);
        // Contagem NÃO deve subir para a categoria
        const redisCount2 = await redis_1.redis.get(`clicks:${enterpriseId}:${categoryId}`);
        expect(parseInt(redisCount2 || "0", 10)).toBe(1);
        // Contagem NÃO deve subir para o influenciador (mesmo enviando o slug agora)
        const influencerCount = await redis_1.redis.get(`influencer_clicks:${enterpriseId}:${influencerId}`);
        expect(influencerCount).toBeNull(); // Nunca contabilizou influenciador para este visitante
    });
    it("Usuário AUTENTICADO: deve ignorar deduplicação, NÃO deve contabilizar clique, nem influenciador", async () => {
        const authCookie = `kzn_auth_token=${token}`;
        const response = await (0, supertest_1.default)(app_1.default)
            .get(`/links/redirect/${categoryId}?influencer=${influencerSlug}`)
            .set("Host", domain)
            .set("Cookie", authCookie)
            .expect(302);
        // Como é autenticado, NÃO gera visitor cookie
        expect(response.header["set-cookie"]).toBeUndefined();
        const redisCount = await redis_1.redis.get(`clicks:${enterpriseId}:${categoryId}`);
        expect(redisCount).toBeNull();
        const influencerCount = await redis_1.redis.get(`influencer_clicks:${enterpriseId}:${influencerId}`);
        expect(influencerCount).toBeNull();
    });
    it("Usuário com token INVÁLIDO: deve ser tratado como Visitante e contabilizar", async () => {
        const invalidAuthCookie = `kzn_auth_token=this-is-not-a-valid-jwt`;
        const response = await (0, supertest_1.default)(app_1.default)
            .get(`/links/redirect/${categoryId}`)
            .set("Host", domain)
            .set("Cookie", invalidAuthCookie)
            .expect(302);
        // Foi tratado como visitante: deve ter gerado um visitor cookie
        expect(response.header["set-cookie"]).toBeDefined();
        expect(response.header["set-cookie"][0]).toMatch(/kzn_visitor_id=.[^;]+/);
        // Deve ter contabilizado
        const redisCount = await redis_1.redis.get(`clicks:${enterpriseId}:${categoryId}`);
        expect(parseInt(redisCount || "0", 10)).toBe(1);
    });
    it("Logout: deve enviar cabeçalho de limpeza de cookie correto", async () => {
        const response = await (0, supertest_1.default)(app_1.default)
            .post(`/auth/logout`)
            .set("Host", domain)
            .expect(200);
        expect(response.header["set-cookie"]).toBeDefined();
        const setCookie = response.header["set-cookie"][0];
        // Deve conter o nome e ser invalidado
        expect(setCookie).toContain("kzn_auth_token=;");
        expect(setCookie).toContain("Path=/");
        expect(setCookie).toContain("HttpOnly");
        // Expires na epoch indica limpeza
        expect(setCookie).toMatch(/Expires=Thu, 01 Jan 1970 00:00:00 GMT/);
    });
    describe("Página pública do influenciador (GET /influencers/public/:slug)", () => {
        const influencerKey = () => `influencer_clicks:${enterpriseId}:${influencerId}`;
        const influencerKey2 = () => `influencer_clicks:${enterpriseId}:${influencerId2}`;
        const categoryKey = () => `clicks:${enterpriseId}:${categoryId}`;
        const readCount = async (key) => parseInt((await redis_1.redis.get(key)) ?? "0", 10);
        const visitInfluencerPage = (slug, cookie) => {
            const req = (0, supertest_1.default)(app_1.default).get(`/influencers/public/${slug}`).set("Host", domain);
            return cookie ? req.set("Cookie", cookie) : req;
        };
        it("Visitante SEM cookie: deve contabilizar o acesso e gravar a cookie exclusiva dos influenciadores", async () => {
            const response = await visitInfluencerPage(influencerSlug).expect(200);
            expect(response.body.data).toMatchObject({ id: influencerId, slug: influencerSlug });
            expect(response.body.data).not.toHaveProperty("enterpriseId");
            expect(response.body.data).not.toHaveProperty("counterEntries");
            const influencerCookie = findSetCookie(response, INFLUENCER_COOKIE_NAME);
            expect(influencerCookie).toBeDefined();
            expect(influencerCookie).toContain("HttpOnly");
            expect(influencerCookie).toContain("Path=/");
            // A página do influenciador não cria nem altera a cookie de deduplicação dos grupos
            expect(findSetCookie(response, VISITOR_COOKIE_NAME)).toBeUndefined();
            expect(await readCount(influencerKey())).toBe(1);
            // A métrica dos grupos não é afetada pela visita à página
            expect(await redis_1.redis.get(categoryKey())).toBeNull();
        });
        it("Visitante COM cookie: acessos repetidos ao mesmo influenciador NÃO devem incrementar novamente", async () => {
            const first = await visitInfluencerPage(influencerSlug).expect(200);
            const cookie = toCookiePair(findSetCookie(first, INFLUENCER_COOKIE_NAME));
            const second = await visitInfluencerPage(influencerSlug, cookie).expect(200);
            await visitInfluencerPage(influencerSlug, cookie).expect(200);
            expect(findSetCookie(second, INFLUENCER_COOKIE_NAME)).toBeUndefined();
            expect(await readCount(influencerKey())).toBe(1);
        });
        it("Influenciadores diferentes: cada um deve ser contabilizado de forma independente no mesmo navegador", async () => {
            const first = await visitInfluencerPage(influencerSlug).expect(200);
            const cookieAfterFirst = toCookiePair(findSetCookie(first, INFLUENCER_COOKIE_NAME));
            const second = await visitInfluencerPage(influencerSlug2, cookieAfterFirst).expect(200);
            const cookieAfterSecond = toCookiePair(findSetCookie(second, INFLUENCER_COOKIE_NAME));
            expect(await readCount(influencerKey())).toBe(1);
            expect(await readCount(influencerKey2())).toBe(1);
            // Com a cookie atualizada, nenhum dos dois volta a contar
            await visitInfluencerPage(influencerSlug, cookieAfterSecond).expect(200);
            await visitInfluencerPage(influencerSlug2, cookieAfterSecond).expect(200);
            expect(await readCount(influencerKey())).toBe(1);
            expect(await readCount(influencerKey2())).toBe(1);
        });
        it("Cookie dos grupos NÃO deve interferir: visitante que já clicou em grupo ainda tem o acesso ao influenciador contabilizado", async () => {
            const redirect = await (0, supertest_1.default)(app_1.default).get(`/links/redirect/${categoryId}`).set("Host", domain).expect(302);
            const groupCookie = toCookiePair(findSetCookie(redirect, VISITOR_COOKIE_NAME));
            const response = await visitInfluencerPage(influencerSlug, groupCookie).expect(200);
            expect(findSetCookie(response, INFLUENCER_COOKIE_NAME)).toBeDefined();
            expect(findSetCookie(response, VISITOR_COOKIE_NAME)).toBeUndefined();
            expect(await readCount(influencerKey())).toBe(1);
            expect(await readCount(categoryKey())).toBe(1);
        });
        it("Cookie dos influenciadores NÃO deve interferir: visitante da página ainda tem o clique no grupo contabilizado", async () => {
            const page = await visitInfluencerPage(influencerSlug).expect(200);
            const influencerCookie = toCookiePair(findSetCookie(page, INFLUENCER_COOKIE_NAME));
            const redirect = await (0, supertest_1.default)(app_1.default)
                .get(`/links/redirect/${categoryId}?influencer=${influencerSlug}`)
                .set("Host", domain)
                .set("Cookie", influencerCookie)
                .expect(302);
            expect(findSetCookie(redirect, VISITOR_COOKIE_NAME)).toBeDefined();
            expect(findSetCookie(redirect, INFLUENCER_COOKIE_NAME)).toBeUndefined();
            expect(await readCount(categoryKey())).toBe(1);
            // O redirect não incrementa novamente o influenciador
            expect(await readCount(influencerKey())).toBe(1);
        });
        it("Fluxo completo: visita à página + clique no grupo deve contar 1 acesso ao influenciador e 1 clique na categoria", async () => {
            const page = await visitInfluencerPage(influencerSlug).expect(200);
            const influencerCookie = toCookiePair(findSetCookie(page, INFLUENCER_COOKIE_NAME));
            await (0, supertest_1.default)(app_1.default)
                .get(`/links/redirect/${categoryId}?influencer=${influencerSlug}`)
                .set("Host", domain)
                .set("Cookie", influencerCookie)
                .expect(302);
            expect(await readCount(influencerKey())).toBe(1);
            expect(await readCount(categoryKey())).toBe(1);
        });
        it("Usuário AUTENTICADO: NÃO deve contabilizar o acesso nem receber cookie", async () => {
            const response = await visitInfluencerPage(influencerSlug, `kzn_auth_token=${token}`).expect(200);
            expect(response.body.data).toMatchObject({ id: influencerId });
            expect(response.header["set-cookie"]).toBeUndefined();
            expect(await redis_1.redis.get(influencerKey())).toBeNull();
        });
        it("Usuário com token INVÁLIDO: deve ser tratado como visitante e contabilizar", async () => {
            const response = await visitInfluencerPage(influencerSlug, "kzn_auth_token=this-is-not-a-valid-jwt").expect(200);
            expect(findSetCookie(response, INFLUENCER_COOKIE_NAME)).toBeDefined();
            expect(await readCount(influencerKey())).toBe(1);
        });
        it("Slug inexistente: deve retornar 404 sem gravar cookie nem contabilizar", async () => {
            const response = await visitInfluencerPage("slug-que-nao-existe").expect(404);
            expect(response.header["set-cookie"]).toBeUndefined();
            expect(await redis_1.redis.get(influencerKey())).toBeNull();
            expect(await redis_1.redis.get(influencerKey2())).toBeNull();
        });
        it("Expiração: a cookie dos influenciadores deve usar o mesmo Max-Age da cookie dos grupos (1 ano)", async () => {
            const page = await visitInfluencerPage(influencerSlug).expect(200);
            const redirect = await (0, supertest_1.default)(app_1.default).get(`/links/redirect/${categoryId}`).set("Host", domain).expect(302);
            const influencerCookie = findSetCookie(page, INFLUENCER_COOKIE_NAME);
            const groupCookie = findSetCookie(redirect, VISITOR_COOKIE_NAME);
            expect(influencerCookie).toContain(`Max-Age=${ONE_YEAR_IN_SECONDS}`);
            expect(groupCookie).toContain(`Max-Age=${ONE_YEAR_IN_SECONDS}`);
        });
        it("ACEITO: requisições simultâneas do mesmo navegador antes da cookie ser gravada contabilizam individualmente (limitação arquitetural)", async () => {
            const concurrentVisits = 5;
            await Promise.all(Array.from({ length: concurrentVisits }, () => visitInfluencerPage(influencerSlug).expect(200)));
            // Mesmo comportamento já aceito e documentado para os grupos: não há trava SET NX por visitante
            expect(await readCount(influencerKey())).toBe(concurrentVisits);
        });
    });
});
