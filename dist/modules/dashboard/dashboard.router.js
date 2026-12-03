"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dashboardRouter = void 0;
const express_1 = require("express");
const authenticate_1 = require("../../shared/middlewares/authenticate");
const dashboard_controller_1 = require("./dashboard.controller");
const middlewares_1 = require("../../shared/middlewares");
const client_1 = require("@prisma/client");
exports.dashboardRouter = (0, express_1.Router)();
// authenticate deve vir antes de hasRole: hasRole depende de req.user já preenchido
exports.dashboardRouter.use(authenticate_1.authenticate);
exports.dashboardRouter.use((0, middlewares_1.hasRole)(client_1.UserRole.ADMIN, client_1.UserRole.OWNER));
exports.dashboardRouter.get("/", dashboard_controller_1.getDashboardController);
