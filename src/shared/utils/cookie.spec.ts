import { Request, Response } from "express";
import {
    INFLUENCER_VISITOR_COOKIE_NAME,
    VISITOR_COOKIE_NAME,
    InfluencerVisitorCookiePayload,
    parseInfluencerVisitorPayload,
    readInfluencerVisitorCookie,
    setInfluencerVisitorCookie,
    setVisitorCookie,
} from "./cookie";

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64");

describe("Cookie de deduplicação de acessos aos influenciadores", () => {
    describe("readInfluencerVisitorCookie", () => {
        it("deve ler apenas a cookie exclusiva dos influenciadores, ignorando a cookie dos grupos", () => {
            const req = {
                headers: { cookie: `${VISITOR_COOKIE_NAME}=grupos; ${INFLUENCER_VISITOR_COOKIE_NAME}=influenciadores` }
            } as Request;

            expect(INFLUENCER_VISITOR_COOKIE_NAME).not.toBe(VISITOR_COOKIE_NAME);
            expect(readInfluencerVisitorCookie(req)).toBe("influenciadores");
        });

        it("deve retornar null quando apenas a cookie dos grupos existir", () => {
            const req = { headers: { cookie: `${VISITOR_COOKIE_NAME}=grupos` } } as Request;

            expect(readInfluencerVisitorCookie(req)).toBeNull();
        });
    });

    describe("parseInfluencerVisitorPayload", () => {
        it("deve retornar null quando a cookie estiver ausente", () => {
            expect(parseInfluencerVisitorPayload(null)).toBeNull();
        });

        it("deve retornar null para Base64/JSON inválido", () => {
            expect(parseInfluencerVisitorPayload("%%%nao-e-base64%%%")).toBeNull();
            expect(parseInfluencerVisitorPayload(Buffer.from("{quebrado").toString("base64"))).toBeNull();
        });

        it("deve retornar null quando o formato não corresponder ao payload dos influenciadores", () => {
            expect(parseInfluencerVisitorPayload(encode({ id: "v1", categories: {} }))).toBeNull();
            expect(parseInfluencerVisitorPayload(encode({ id: 123, influencers: {} }))).toBeNull();
            expect(parseInfluencerVisitorPayload(encode({ id: "v1", influencers: [] }))).toBeNull();
            expect(parseInfluencerVisitorPayload(encode({ id: "v1", influencers: null }))).toBeNull();
        });

        it("deve manter apenas timestamps válidos (descarta negativos, futuros e não numéricos)", () => {
            const now = Date.now();
            const raw = encode({
                id: "v1",
                influencers: { valido: now - 1000, negativo: -1, futuro: now + 60_000, texto: "123", infinito: null }
            });

            expect(parseInfluencerVisitorPayload(raw)).toEqual({ id: "v1", influencers: { valido: now - 1000 } });
        });
    });

    describe("setInfluencerVisitorCookie", () => {
        it("deve gravar a cookie exclusiva com os mesmos atributos e a mesma expiração da cookie dos grupos", () => {
            const influencerRes = { cookie: jest.fn() };
            const groupRes = { cookie: jest.fn() };
            const payload: InfluencerVisitorCookiePayload = { id: "v1", influencers: { inf1: 1000 } };

            setInfluencerVisitorCookie(influencerRes as unknown as Response, payload);
            setVisitorCookie(groupRes as unknown as Response, { id: "v1", categories: {} });

            const [name, value, options] = influencerRes.cookie.mock.calls[0];
            const [, , groupOptions] = groupRes.cookie.mock.calls[0];

            expect(name).toBe(INFLUENCER_VISITOR_COOKIE_NAME);
            expect(parseInfluencerVisitorPayload(value)).toEqual(payload);
            expect(options).toEqual(groupOptions);
            expect(options).toMatchObject({ httpOnly: true, path: "/", maxAge: ONE_YEAR_MS });
        });
    });
});
