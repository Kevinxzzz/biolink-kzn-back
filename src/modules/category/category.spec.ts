import { createCategory, getCategories, getCategoryById, updateCategory, deleteCategory, getCategoryRotationConfig, updateCategoryRotationConfig, updateAllCategoriesRotationConfig, getRotationType } from "./category.service";
import { prisma } from "../../shared/database/prisma";
import { createCategoryZod } from "../../shared/zod/category.zod";

jest.mock("../../shared/database/prisma", () => ({
    prisma: {
        $transaction: jest.fn(),
        enterpriseCategory: {
            create: jest.fn(),
            findMany: jest.fn(),
            findFirst: jest.fn(),
            update: jest.fn(),
            delete: jest.fn()
        },
        categoryRotation: {
            create: jest.fn(),
            findFirst: jest.fn(),
            update: jest.fn(),
            updateMany: jest.fn()
        }
    }
}));

describe("Category Module", () => {
    let mockTx: any;

    beforeEach(() => {
        mockTx = {
            $queryRaw: jest.fn(),
            enterpriseCategory: {
                create: jest.fn(),
                findMany: jest.fn(),
                findFirst: jest.fn(),
                update: jest.fn(),
                delete: jest.fn()
            },
            categoryRotation: {
                create: jest.fn(),
                findFirst: jest.fn(),
                update: jest.fn(),
                updateMany: jest.fn()
            },
            urlSchedule: {
                updateMany: jest.fn()
            }
        };

        (prisma.$transaction as jest.Mock).mockImplementation(async (cb) => {
            return await cb(mockTx);
        });

        jest.clearAllMocks();
    });

    describe("CRUD", () => {
        it("1. deve criar categoria com sucesso", async () => {
            mockTx.enterpriseCategory.create.mockResolvedValue({ id: "cat1", name: "Free Fire" });
            mockTx.categoryRotation.create.mockResolvedValue({ id: "rot1", categoryId: "cat1" });

            const result = await createCategory("ent1", { name: "Free Fire" });

            expect(mockTx.enterpriseCategory.create).toHaveBeenCalledWith({
                data: expect.objectContaining({ name: "Free Fire", enterpriseId: "ent1" }),
                select: expect.any(Object)
            });
            expect(mockTx.categoryRotation.create).toHaveBeenCalledWith({
                data: expect.objectContaining({ categoryId: "cat1" })
            });
            expect(result.id).toBe("cat1");
        });

        it("2. deve impedir criação inválida pelo Zod", () => {
            const emptyName = createCategoryZod.safeParse({ name: "" });
            expect(emptyName.success).toBe(false);

            const extraFields = createCategoryZod.safeParse({ name: "Test", id: "123" });
            expect(extraFields.success).toBe(false); // due to .strict()
        });

        it("3. deve listar categorias restritas à empresa autenticada", async () => {
            (prisma.enterpriseCategory.findMany as jest.Mock).mockResolvedValue([{ id: "cat1" }]);

            const result = await getCategories("ent1");

            expect(prisma.enterpriseCategory.findMany).toHaveBeenCalledWith({
                where: { enterpriseId: "ent1" },
                select: expect.any(Object),
                orderBy: { name: 'asc' }
            });
            expect(result.length).toBe(1);
        });

        it("4. deve buscar categoria existente da empresa", async () => {
            (prisma.enterpriseCategory.findFirst as jest.Mock).mockResolvedValue({ id: "cat1" });

            const result = await getCategoryById("cat1", "ent1");

            expect(prisma.enterpriseCategory.findFirst).toHaveBeenCalledWith({
                where: { id: "cat1", enterpriseId: "ent1" },
                select: expect.any(Object)
            });
            expect(result.id).toBe("cat1");
        });

        it("5. deve impedir acesso a categoria inexistente ou de outra empresa", async () => {
            (prisma.enterpriseCategory.findFirst as jest.Mock).mockResolvedValue(null);

            await expect(getCategoryById("cat1", "ent2")).rejects.toMatchObject({
                statusCode: 404,
                message: "Categoria não encontrada"
            });
        });

        it("6. deve atualizar categoria da empresa", async () => {
            (prisma.enterpriseCategory.findFirst as jest.Mock).mockResolvedValue({ id: "cat1" });
            (prisma.enterpriseCategory.update as jest.Mock).mockResolvedValue({ id: "cat1", name: "Novo Nome" });

            const result = await updateCategory("cat1", "ent1", { name: "Novo Nome" });

            expect(prisma.enterpriseCategory.update).toHaveBeenCalledWith({
                where: { id: "cat1" },
                data: expect.objectContaining({ name: "Novo Nome" }),
                select: expect.any(Object)
            });
            expect(result.name).toBe("Novo Nome");
        });

        it("7. deve impedir atualização de categoria indevida", async () => {
            (prisma.enterpriseCategory.findFirst as jest.Mock).mockResolvedValue(null);

            await expect(updateCategory("cat1", "ent2", { name: "Nome" })).rejects.toMatchObject({
                statusCode: 404,
                message: "Categoria não encontrada ou acesso negado"
            });
        });

        it("8. deve excluir categoria com sucesso (confiando no cascade do banco)", async () => {
            (prisma.enterpriseCategory.findFirst as jest.Mock).mockResolvedValue({ id: "cat1" });
            (prisma.enterpriseCategory.delete as jest.Mock).mockResolvedValue({ id: "cat1" });

            await deleteCategory("cat1", "ent1");

            expect(prisma.enterpriseCategory.findFirst).toHaveBeenCalledWith({
                where: { id: "cat1", enterpriseId: "ent1" }
            });
            expect(prisma.enterpriseCategory.delete).toHaveBeenCalledWith({
                where: { id: "cat1" }
            });
        });

        it("9. deve impedir exclusão de categoria indevida", async () => {
            (prisma.enterpriseCategory.findFirst as jest.Mock).mockResolvedValue(null);

            await expect(deleteCategory("cat1", "ent2")).rejects.toMatchObject({
                statusCode: 404,
                message: "Categoria não encontrada ou acesso negado"
            });
        });

        it("10. deve retornar conflito caso crie com nome duplicado na mesma empresa", async () => {
            const p2002Error = new Error("Unique constraint");
            (p2002Error as any).code = "P2002";
            mockTx.enterpriseCategory.create.mockRejectedValue(p2002Error);

            await expect(createCategory("ent1", { name: "Free Fire" })).rejects.toMatchObject({
                statusCode: 409,
                message: "Já existe uma categoria com este nome na sua empresa"
            });
        });
    });

    describe("Category Rotation Module", () => {
        it("11. getCategoryRotationConfig deve retornar a configuração corretamente", async () => {
            const mockCategory = {
                id: "cat1",
                enterpriseId: "ent1",
                categoryRotation: { id: "rot1", toggleType: "MANUAL" }
            };
            (prisma.enterpriseCategory.findFirst as jest.Mock).mockResolvedValue(mockCategory);

            const result = await getCategoryRotationConfig("cat1", "ent1");

            expect(prisma.enterpriseCategory.findFirst).toHaveBeenCalledWith({
                where: { id: "cat1", enterpriseId: "ent1" },
                include: { categoryRotation: true }
            });
            expect(result).toEqual(mockCategory.categoryRotation);
        });

        it("12. getCategoryRotationConfig deve retornar 404 se tentar acessar outra empresa ou inexistente", async () => {
            (prisma.enterpriseCategory.findFirst as jest.Mock).mockResolvedValue(null);

            await expect(getCategoryRotationConfig("cat2", "ent1")).rejects.toMatchObject({
                statusCode: 404,
                message: "Categoria não encontrada ou acesso negado"
            });
        });

        it("13. updateCategoryRotationConfig deve sanitizar estado para TIMER corretamente", async () => {
            mockTx.$queryRaw.mockResolvedValue([{ id: "cat1" }]);
            mockTx.categoryRotation.update.mockResolvedValue({ toggleType: "TIMER", timerInMinutes: 30 });

            await updateCategoryRotationConfig("cat1", "ent1", {
                toggleType: "TIMER",
                timerInMinutes: 30
            });

            expect(mockTx.$queryRaw).toHaveBeenCalled();
            expect(mockTx.urlSchedule.updateMany).not.toHaveBeenCalled();
            expect(mockTx.categoryRotation.update).toHaveBeenCalledWith({
                where: { categoryId: "cat1" },
                data: expect.objectContaining({
                    toggleType: "TIMER",
                    timerInMinutes: 30,
                    limitClicks: null,
                    timerStartedAt: expect.any(Date)
                })
            });
        });

        it("14. updateCategoryRotationConfig deve sanitizar estado para MANUAL corretamente", async () => {
            mockTx.$queryRaw.mockResolvedValue([{ id: "cat1" }]);

            await updateCategoryRotationConfig("cat1", "ent1", {
                toggleType: "MANUAL"
            });

            expect(mockTx.urlSchedule.updateMany).not.toHaveBeenCalled();
            expect(mockTx.categoryRotation.update).toHaveBeenCalledWith({
                where: { categoryId: "cat1" },
                data: expect.objectContaining({
                    toggleType: "MANUAL",
                    limitClicks: null,
                    timerInMinutes: null,
                    timerStartedAt: null
                })
            });
        });

        it("15. updateCategoryRotationConfig deve retornar 404 para categoria inexistente", async () => {
            mockTx.$queryRaw.mockResolvedValue([]);

            await expect(updateCategoryRotationConfig("cat1", "ent1", { toggleType: "MANUAL" })).rejects.toMatchObject({
                statusCode: 404,
                message: "Categoria não encontrada ou acesso negado"
            });
        });

        it("16. updateAllCategoriesRotationConfig deve atualizar em massa corretamente e retornar contagem", async () => {
            mockTx.$queryRaw.mockResolvedValue([{ id: "cat1" }, { id: "cat2" }]);
            mockTx.categoryRotation.updateMany.mockResolvedValue({ count: 2 });

            const result = await updateAllCategoriesRotationConfig("ent1", {
                toggleType: "TIMER",
                timerInMinutes: 60
            });

            expect(mockTx.$queryRaw).toHaveBeenCalled();
            expect(mockTx.categoryRotation.updateMany).toHaveBeenCalledWith({
                where: { categoryId: { in: ["cat1", "cat2"] } },
                data: expect.objectContaining({
                    toggleType: "TIMER",
                    timerInMinutes: 60,
                    limitClicks: null,
                    timerStartedAt: expect.any(Date)
                })
            });
            expect(result).toEqual({ count: 2 });
        });

        it("17. updateAllCategoriesRotationConfig deve retornar 0 se a empresa não tiver categorias", async () => {
            mockTx.$queryRaw.mockResolvedValue([]);

            const result = await updateAllCategoriesRotationConfig("ent2", { toggleType: "MANUAL" });

            expect(mockTx.$queryRaw).toHaveBeenCalled();
            expect(mockTx.categoryRotation.updateMany).not.toHaveBeenCalled();
            expect(result).toEqual({ count: 0 });
        });

        it("18. getRotationType deve retornar o toggleType configurado", async () => {
            (prisma.categoryRotation.findFirst as jest.Mock).mockResolvedValue({ toggleType: "TIMER" });

            const result = await getRotationType("ent1");

            expect(prisma.categoryRotation.findFirst).toHaveBeenCalledWith({
                where: { enterpriseCategory: { enterpriseId: "ent1" } },
                select: {
                    toggleType: true,
                    limitClicks: true,
                    timerInMinutes: true,
                    timerStartedAt: true
                }
            });
            expect(result).toEqual({ toggleType: "TIMER" });
        });

        it("19. getRotationType deve retornar null quando nenhum registro for encontrado para a empresa (sem fallback cross-tenant)", async () => {
            (prisma.categoryRotation.findFirst as jest.Mock).mockResolvedValue(null);

            const result = await getRotationType("ent1");

            expect(prisma.categoryRotation.findFirst).toHaveBeenCalledTimes(1);
            expect(prisma.categoryRotation.findFirst).toHaveBeenCalledWith({
                where: { enterpriseCategory: { enterpriseId: "ent1" } },
                select: {
                    toggleType: true,
                    limitClicks: true,
                    timerInMinutes: true,
                    timerStartedAt: true
                }
            });
            expect(result).toBeNull();
        });

        it("20. updateCategoryRotationConfig deve desativar agendamentos vencidos ao ativar SCHEDULE", async () => {
            mockTx.$queryRaw.mockResolvedValue([{ id: "cat1" }]);
            mockTx.categoryRotation.update.mockResolvedValue({ toggleType: "SCHEDULE" });

            await updateCategoryRotationConfig("cat1", "ent1", {
                toggleType: "SCHEDULE"
            });

            expect(mockTx.urlSchedule.updateMany).toHaveBeenCalledWith({
                where: {
                    active: true,
                    dateTime: { lte: expect.any(Date) },
                    enterpriseUrl: { categoryId: "cat1" }
                },
                data: {
                    active: false,
                    updateAt: expect.any(Date)
                }
            });
            expect(mockTx.categoryRotation.update).toHaveBeenCalledWith({
                where: { categoryId: "cat1" },
                data: expect.objectContaining({
                    toggleType: "SCHEDULE",
                    limitClicks: null,
                    timerInMinutes: null,
                    timerStartedAt: null
                })
            });
        });

        it("21. updateAllCategoriesRotationConfig deve desativar agendamentos vencidos de todas as categorias ao ativar SCHEDULE", async () => {
            mockTx.$queryRaw.mockResolvedValue([{ id: "cat1" }, { id: "cat2" }]);
            mockTx.categoryRotation.updateMany.mockResolvedValue({ count: 2 });

            const result = await updateAllCategoriesRotationConfig("ent1", {
                toggleType: "SCHEDULE"
            });

            expect(mockTx.urlSchedule.updateMany).toHaveBeenCalledWith({
                where: {
                    active: true,
                    dateTime: { lte: expect.any(Date) },
                    enterpriseUrl: { categoryId: { in: ["cat1", "cat2"] } }
                },
                data: {
                    active: false,
                    updateAt: expect.any(Date)
                }
            });
            expect(mockTx.categoryRotation.updateMany).toHaveBeenCalledWith({
                where: { categoryId: { in: ["cat1", "cat2"] } },
                data: expect.objectContaining({
                    toggleType: "SCHEDULE",
                    limitClicks: null,
                    timerInMinutes: null,
                    timerStartedAt: null
                })
            });
            expect(result).toEqual({ count: 2 });
        });
    });
});
