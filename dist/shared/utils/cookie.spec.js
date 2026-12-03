"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const cookie_1 = require("./cookie");
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64");
describe("Cookie de deduplicação de acessos aos influenciadores", () => {
    describe("readInfluencerVisitorCookie", () => {
        it("deve ler apenas a cookie exclusiva dos influenciadores, ignorando a cookie dos grupos", () => {
            const req = {
                headers: { cookie: `${cookie_1.VISITOR_COOKIE_NAME}=grupos; ${cookie_1.INFLUENCER_VISITOR_COOKIE_NAME}=influenciadores` }
            };
            expect(cookie_1.INFLUENCER_VISITOR_COOKIE_NAME).not.toBe(cookie_1.VISITOR_COOKIE_NAME);
            expect((0, cookie_1.readInfluencerVisitorCookie)(req)).toBe("influenciadores");
        });
        it("deve retornar null quando apenas a cookie dos grupos existir", () => {
            const req = { headers: { cookie: `${cookie_1.VISITOR_COOKIE_NAME}=grupos` } };
            expect((0, cookie_1.readInfluencerVisitorCookie)(req)).toBeNull();
        });
    });
    describe("parseInfluencerVisitorPayload", () => {
        it("deve retornar null quando a cookie estiver ausente", () => {
            expect((0, cookie_1.parseInfluencerVisitorPayload)(null)).toBeNull();
        });
        it("deve retornar null para Base64/JSON inválido", () => {
            expect((0, cookie_1.parseInfluencerVisitorPayload)("%%%nao-e-base64%%%")).toBeNull();
            expect((0, cookie_1.parseInfluencerVisitorPayload)(Buffer.from("{quebrado").toString("base64"))).toBeNull();
        });
        it("deve retornar null quando o formato não corresponder ao payload dos influenciadores", () => {
            expect((0, cookie_1.parseInfluencerVisitorPayload)(encode({ id: "v1", categories: {} }))).toBeNull();
            expect((0, cookie_1.parseInfluencerVisitorPayload)(encode({ id: 123, influencers: {} }))).toBeNull();
            expect((0, cookie_1.parseInfluencerVisitorPayload)(encode({ id: "v1", influencers: [] }))).toBeNull();
            expect((0, cookie_1.parseInfluencerVisitorPayload)(encode({ id: "v1", influencers: null }))).toBeNull();
        });
        it("deve manter apenas timestamps válidos (descarta negativos, futuros e não numéricos)", () => {
            const now = Date.now();
            const raw = encode({
                id: "v1",
                influencers: { valido: now - 1000, negativo: -1, futuro: now + 60_000, texto: "123", infinito: null }
            });
            expect((0, cookie_1.parseInfluencerVisitorPayload)(raw)).toEqual({ id: "v1", influencers: { valido: now - 1000 } });
        });
    });
    describe("setInfluencerVisitorCookie", () => {
        it("deve gravar a cookie exclusiva com os mesmos atributos e a mesma expiração da cookie dos grupos", () => {
            const influencerRes = { cookie: jest.fn() };
            const groupRes = { cookie: jest.fn() };
            const payload = { id: "v1", influencers: { inf1: 1000 } };
            (0, cookie_1.setInfluencerVisitorCookie)(influencerRes, payload);
            (0, cookie_1.setVisitorCookie)(groupRes, { id: "v1", categories: {} });
            const [name, value, options] = influencerRes.cookie.mock.calls[0];
            const [, , groupOptions] = groupRes.cookie.mock.calls[0];
            expect(name).toBe(cookie_1.INFLUENCER_VISITOR_COOKIE_NAME);
            expect((0, cookie_1.parseInfluencerVisitorPayload)(value)).toEqual(payload);
            expect(options).toEqual(groupOptions);
            expect(options).toMatchObject({ httpOnly: true, path: "/", maxAge: ONE_YEAR_MS });
        });
    });
});
