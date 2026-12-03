import { Router } from "express";
import { authenticate } from "../../shared/middlewares/authenticate";
import { getDashboardController } from "./dashboard.controller";
import { hasRole } from "../../shared/middlewares"
import { UserRole } from "@prisma/client";

export const dashboardRouter = Router();

// authenticate deve vir antes de hasRole: hasRole depende de req.user já preenchido
dashboardRouter.use(authenticate);
dashboardRouter.use(hasRole(UserRole.ADMIN, UserRole.OWNER));

dashboardRouter.get(
    "/",
    getDashboardController
);
