import { Router } from "express";
import { authenticate } from "../../shared/middlewares/authenticate";
import { getDashboardController } from "./dashboard.controller";
import { hasRole } from "../../shared/middlewares"
import { UserRole } from "@prisma/client";

export const dashboardRouter = Router();

dashboardRouter.use(hasRole(UserRole.ADMIN, UserRole.OWNER));

dashboardRouter.get(
    "/",
    authenticate,
    getDashboardController
);
