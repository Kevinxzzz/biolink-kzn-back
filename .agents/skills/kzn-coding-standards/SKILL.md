---
name: kzn-coding-standards
description: >-
  Define os padrões reais de código do projeto KZN (KISS, Clean Code, SOLID, SRP,
  DRY pragmático e TypeScript strict) com receitas práticas para criar módulos no
  backend e páginas/hooks/serviços/estilos no frontend. Use antes de escrever código.
---

# KZN — Padrões de Desenvolvimento e Qualidade de Código

## 1. Princípios Aplicados no KZN

- **KISS & DRY Pragmático:** extraia helpers pequenos e puros apenas quando eliminam duplicação real ou risco de divergência (ex.: `getTodayBRTReferenceDate`, `getNextEligibleLink`, `formatEvolutionKey` em `dashboard.service.ts`), sem criar camadas/repositórios genéricos desnecessários.
- **SRP & Separação de Camadas:**
  - Backend: `router` (wiring HTTP + auth/role) → `controller` (parse Zod + extração de tenant/params + resposta HTTP) → `service` (regra de negócio + Prisma/Redis).
  - Frontend: `service/` (chamadas Axios + adaptação de contrato) → `hooks/` (React Query + invalidação) → `components/ComponentsPage/<page>/` (UI) → `app/` (orquestração da rota).
- **TypeScript Estrito (`strict: true` nos dois repos):** derive tipos de entrada a partir dos schemas Zod (`z.infer<typeof schema>` em `src/shared/zod/*`), evite `any` em novos contratos e preserve interfaces explícitas em `src/types/*Type.ts` no frontend.

---

## 2. Receita Prática — Backend (`biolink-back`)

1. **Criar/editar validações em `src/shared/zod/<recurso>.zod.ts`:**
   - Use `.strict()` nos payloads de criação/edição para rejeitar campos inesperados e exporte `type ...Input = z.infer<typeof ...>`.
2. **Router (`src/modules/<recurso>/<recurso>.router.ts`):**
   - Registre rotas públicas **antes** de `router.use(authenticate)` e `router.use(hasRole(...))`.
   - Registre rotas estáticas (ex.: `/reorder`, `/rotation`) **antes** de rotas dinâmicas (`/:id`).
3. **Controller (`src/modules/<recurso>/<recurso>.controller.ts`):**
   - Sempre leia `enterpriseId` de `req.user!.enterpriseId` (nunca de `req.body` ou `req.query`).
   - Converta `ZodError` para `next(new AppError(error.issues?.[0]?.message || "Os dados informados são inválidos.", 400))` e encaminhe demais erros com `next(error)`.
4. **Service (`src/modules/<recurso>/<recurso>.service.ts`):**
   - Toda consulta ou mutação deve filtrar por `enterpriseId` (ou validar posse antes de alterar/excluir).
   - Use `select` explícito (ex.: `linkSelect`, `categorySelect`, `influencerSelect`, `scheduleSelect`) para nunca expor campos sensíveis como `password`.
   - Para operações concorrentes/atômicas, use `prisma.$transaction` + `SELECT ... FOR UPDATE` (ver [kzn-database-and-prisma](../kzn-database-and-prisma/SKILL.md)).
   - Nunca crie imports circulares: `shared/` não pode importar `modules/`.

---

## 3. Receita Prática — Frontend (`biolink-kzn-front`)

1. **Tipos (`src/types/<dominio>Type.ts`) e Service (`src/service/<dominio>Service.ts`):**
   - Utilize `httpClient` de `@/service/httpClient` (nunca `axios` avulso ou `fetch` sem motivo).
   - Siga o contrato de envelope da rota (ver [kzn-api-contracts](../kzn-api-contracts/SKILL.md)).
   - Para mensagens amigáveis em UI/toast, use `getErrorMessage(error)` ou `err instanceof Error ? err.message : fallback`.
2. **Hooks (`src/hooks/<dominio>/`):**
   - Separe queries (`use<Recurso>.ts`) de mutations (`use<Recurso>Mutations.ts`).
   - Em `useMutation`, invalide as `queryKey` afetadas em `onSuccess` (`queryClient.invalidateQueries({ queryKey: [...] })`).
3. **Páginas e Componentes (`src/app/` + `src/components/`):**
   - Use `"use client"` apenas quando houver hooks/interatividade.
   - Reutilize componentes de `src/components/ui/` (`SharedModal`, `ConfirmDialog`, `EmptyState`, `Input`, `Select`, `StatCard`, `Toast`, `Toggle`).
   - Exiba feedbacks via `toast.success(...)` / `toast.error(...)`.
4. **Estilos (SCSS Modules + Design Tokens):**
   - Crie `<Componente>.module.scss` importando `@use` de `src/styles/` (`_tokens.scss`, `_mixins.scss`, `_typography.scss`, etc.) quando necessário e usando sempre CSS custom properties (`var(--bg-primary)`, `var(--bg-elevated)`, `var(--text-primary)`, `var(--text-secondary)`, `var(--accent-primary)`, `var(--border-subtle)`) para suportar os temas `dark` e `light`.
