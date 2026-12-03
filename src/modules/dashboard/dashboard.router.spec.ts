import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import { UserRole } from "@prisma/client";
import { dashboardRouter } from "./dashboard.router";
import { errorHandler } from "../../shared/middlewares/errorHandler";
import { prisma } from "../../shared/database/prisma";
import { env } from "../../shared/config/env";
import * as dashboardService from "./dashboard.service";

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
    const app = express();
    app.use("/dashboard", dashboardRouter);
    app.use(errorHandler);
    return app;
};

const signToken = (role: UserRole) =>
    jwt.sign(
        { sub: "user-id-1", accountType: "USER", role, applicationId: APP_ID },
        env.JWT_SECRET!,
        { algorithm: "HS256", expiresIn: "7d" }
    );

describe("Dashboard Router (ordem de autenticação e autorização)", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        (prisma.application.findUnique as jest.Mock).mockResolvedValue({ id: APP_ID, domain: DOMAIN });
        (prisma.user.findUnique as jest.Mock).mockImplementation(async ({ where }: { where: { id: string } }) => ({
            id: where.id,
            email: "dev@gmail.com",
            enterpriseId: ENTERPRISE_ID,
            enterprise: { applicationId: APP_ID },
            role: { role: UserRole.OWNER }
        }));
        (dashboardService.getDashboardService as jest.Mock).mockResolvedValue({ status: { totalClicks: 0, clicksToday: 0 } });
    });

    it("deve responder 200 para OWNER autenticado (token válido no header Authorization)", async () => {
        const response = await request(buildApp())
            .get("/dashboard?period=dia")
            .set("Host", DOMAIN)
            .set("Origin", `http://${DOMAIN}:8080`)
            .set("Authorization", `Bearer ${signToken(UserRole.OWNER)}`);

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ status: { totalClicks: 0, clicksToday: 0 } });
        expect(dashboardService.getDashboardService).toHaveBeenCalledWith(ENTERPRISE_ID, {
            period: "dia",
            linkId: undefined,
            influencerId: undefined
        });
    });

    it("deve responder 200 para ADMIN autenticado", async () => {
        const response = await request(buildApp())
            .get("/dashboard?period=mes")
            .set("Host", DOMAIN)
            .set("Origin", `http://${DOMAIN}:8080`)
            .set("Authorization", `Bearer ${signToken(UserRole.ADMIN)}`);

        expect(response.status).toBe(200);
    });

    it("deve responder 401 sem token (não autenticado)", async () => {
        const response = await request(buildApp())
            .get("/dashboard?period=dia")
            .set("Host", DOMAIN)
            .set("Origin", `http://${DOMAIN}:8080`);

        expect(response.status).toBe(401);
        expect(response.body.message).toBe("Token não fornecido");
        expect(dashboardService.getDashboardService).not.toHaveBeenCalled();
    });
});
