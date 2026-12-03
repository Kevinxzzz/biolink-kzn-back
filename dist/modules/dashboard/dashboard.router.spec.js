"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const supertest_1 = __importDefault(require("supertest"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const client_1 = require("@prisma/client");
const dashboard_router_1 = require("./dashboard.router");
const errorHandler_1 = require("../../shared/middlewares/errorHandler");
const prisma_1 = require("../../shared/database/prisma");
const env_1 = require("../../shared/config/env");
const dashboardService = __importStar(require("./dashboard.service"));
jest.mock("../../shared/database/prisma", () => ({
    prisma: {
        application: { findUnique: jest.fn() },
        user: { findUnique: jest.fn() }
    }
}));
jest.mock("./dashboard.service", () => ({
    getDashboardService: jest.fn()
}));
const APP_ID = "app-id-1";
const ENTERPRISE_ID = "enterprise-id-1";
const DOMAIN = "localhost";
const buildApp = () => {
    const app = (0, express_1.default)();
    app.use("/dashboard", dashboard_router_1.dashboardRouter);
    app.use(errorHandler_1.errorHandler);
    return app;
};
const signToken = (role) => jsonwebtoken_1.default.sign({ sub: "user-id-1", accountType: "USER", role, applicationId: APP_ID }, env_1.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "7d" });
describe("Dashboard Router (ordem de autenticação e autorização)", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        prisma_1.prisma.application.findUnique.mockResolvedValue({ id: APP_ID, domain: DOMAIN });
        prisma_1.prisma.user.findUnique.mockImplementation(async ({ where }) => ({
            id: where.id,
            email: "dev@gmail.com",
            enterpriseId: ENTERPRISE_ID,
            enterprise: { applicationId: APP_ID },
            role: { role: client_1.UserRole.OWNER }
        }));
        dashboardService.getDashboardService.mockResolvedValue({ status: { totalClicks: 0, clicksToday: 0 } });
    });
    it("deve responder 200 para OWNER autenticado (token válido no header Authorization)", async () => {
        const response = await (0, supertest_1.default)(buildApp())
            .get("/dashboard?period=dia")
            .set("Host", DOMAIN)
            .set("Origin", `http://${DOMAIN}:8080`)
            .set("Authorization", `Bearer ${signToken(client_1.UserRole.OWNER)}`);
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ status: { totalClicks: 0, clicksToday: 0 } });
        expect(dashboardService.getDashboardService).toHaveBeenCalledWith(ENTERPRISE_ID, {
            period: "dia",
            linkId: undefined,
            influencerId: undefined
        });
    });
    it("deve responder 200 para ADMIN autenticado", async () => {
        const response = await (0, supertest_1.default)(buildApp())
            .get("/dashboard?period=mes")
            .set("Host", DOMAIN)
            .set("Origin", `http://${DOMAIN}:8080`)
            .set("Authorization", `Bearer ${signToken(client_1.UserRole.ADMIN)}`);
        expect(response.status).toBe(200);
    });
    it("deve responder 401 sem token (não autenticado)", async () => {
        const response = await (0, supertest_1.default)(buildApp())
            .get("/dashboard?period=dia")
            .set("Host", DOMAIN)
            .set("Origin", `http://${DOMAIN}:8080`);
        expect(response.status).toBe(401);
        expect(response.body.message).toBe("Token não fornecido");
        expect(dashboardService.getDashboardService).not.toHaveBeenCalled();
    });
});
