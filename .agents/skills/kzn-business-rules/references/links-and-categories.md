---
title: Links e Categorias
---

# Links e Categorias

## 1. Objetivo da Funcionalidade
Organizar os links de destino de cada empresa por categorias públicas (`EnterpriseCategory`), mantendo ordenação, controle de participação no pool de rotação (`inRotationPool`) e ativação exclusiva de um único link ativo por categoria.

## 2. Conceitos Envolvidos
- **`enterpriseCategory`**: agrupamento lógico de links dentro de uma empresa; possui relação 1:1 com `categoryRotation`.
- **`enterpriseUrl`**: link pertencente a uma categoria e a uma empresa, com `order`, `active`, `countClicks` e `inRotationPool`.
- **`inRotationPool`**: boolean (default `true`) que indica se o link participa da rotação automática e pode ser ativado manualmente.
- **Categoria `"efootball"`**: categoria padrão criada nas seeds e usada pelos endpoints especiais `/links/efootball/alecio` e `/links/change-next-group`.

## 3. Regras de Negócio
- **[REGRA CONFIRMADA]** Apenas `OWNER` e `ADMIN` gerenciam links e categorias autenticados.
- **[REGRA CONFIRMADA]** Nome de categoria é único por empresa (`@@unique([name, enterpriseId])`). URL de link é única por empresa (`@@unique([url, enterpriseId])`).
- **[REGRA CONFIRMADA]** Ao criar uma categoria (`createCategory`), cria-se automaticamente uma `categoryRotation` vinculada em transação: se a empresa já possuir outra categoria com `toggleType !== "MANUAL"`, herda esse `toggleType`; caso contrário inicia como `"MANUAL"`.
- **[REGRA CONFIRMADA]** `GET /categories/public` retorna apenas categorias da `Application` do domínio atual que tenham **pelo menos 1 link ativo** (`enterpriseUrl: { some: { active: true } }`), ordenadas por `name ASC`.
- **[REGRA CONFIRMADA]** Ao criar um link (`createLink`), ele nasce sempre com `active: false`, `countClicks: 0`, `inRotationPool: true`, e `order = maxOrderInCategory + 1` (protegido por `FOR UPDATE` na linha da `enterprise`).
- **[REGRA CONFIRMADA]** Na listagem (`GET /links`), links com `active: true` exibem `countClicks + redisPending` (`clicks:${enterpriseId}:${link.categoryId}`); links inativos exibem apenas `countClicks` do PostgreSQL.
- **[REGRA CONFIRMADA]** Ativação manual (`PATCH /links/:id/activate`):
  - Exige `inRotationPool === true` (caso contrário HTTP `400`).
  - Adquire lock `FOR UPDATE` em `enterprise_category`.
  - Se houver outro link ativo na mesma categoria e cliques pendentes no Redis (`pending > 0`), consolida `pending` no link antigo (`countClicks += pending`, `active: false`), em `enterpriseCountDailyClicks` e em `urlCountDailyClicks`, e decrementa o Redis via `DECR_LUA_SCRIPT` (com compensação `incrby` se a transação falhar).
  - Ativa o novo link **zerando `countClicks: 0`** (comportamento intencional para contagem do novo ciclo/limite).
- **[REGRA CONFIRMADA]** Reordenação (`PATCH /links/reorder`): lock `FOR UPDATE` em `enterprise`; exige que o payload contenha **todos** os links da categoria alvo, sem `id` nem `order` duplicados.
- **[COMPORTAMENTO NO CÓDIGO][REGRA CONFIRMADA]** `GET /links/efootball/alecio` (`getEfootballManagerData`) e `PUT /links/change-next-group` (`simulateEfootballClick`) buscam especificamente uma categoria chamada `"efootball"` da empresa autenticada.
- **[REGRA CONFIRMADA]** `getRotationType(enterpriseId)` consulta exclusivamente a `categoryRotation` da empresa autenticada (retornando `null` caso não possua categorias).

## 4. Comportamentos Esperados
- **Exclusão em cascata**: deletar uma `enterpriseCategory` remove em cascata `categoryRotation` e todos os `enterpriseUrl` da categoria (e seus `urlSchedule` / `urlCountDailyClicks`). A UI exibe aviso explícito no `ConfirmDialog` de `categories/page.tsx`.
- **Drag-and-drop no Frontend (`links/page.tsx`)**: `@dnd-kit` aplica reordenação otimista em `localLinks`, envia `PATCH /links/reorder` apenas com os IDs da categoria movida e faz rollback para `previousOrder` em caso de erro.

## 5. Exceções
- Categoria ou link não encontrado / de outra empresa: HTTP `404`.
- Nome de categoria duplicado na empresa: HTTP `409`.
- URL duplicada na empresa: HTTP `400`.
- Reordenação com IDs/ordens duplicadas ou quantidade diferente do total da categoria: HTTP `400`.
- Ativação manual de link com `inRotationPool: false`: HTTP `400`.

## 6. Restrições
- `category.name`: 1–100 chars; `link.title`: 1–100 chars; `link.url`: URL válida até 500 chars; `categoryId`: UUID.
- **[COMPORTAMENTO NO CÓDIGO]** Apesar de `createLinkZod` aceitar `categoryId`, `updateLinkZod` também permite alterar `categoryId`, porém `updateLink` não recalcula `order` na nova categoria e não valida se a nova `categoryId` pertence à empresa antes do update (confia no UUID). `[SUGESTÃO DE MELHORIA]`

## 7. Relacionamentos com Outras Funcionalidades
- **Cliques e Rotação**: só é possível redirecionar para categorias com um link `active: true`; `activateLink` interage com o mesmo lock e chave Redis de `cronIncrement` e `cronTemporalRotation`.
- **Agendamentos**: um link com `inRotationPool: false` não pode ser ativado manualmente nem por `LIMITCLICKS`/`TIMER`, mas pode ser ativado por `SCHEDULE`.

## 8. Fluxo de Execução (E2E)
1. **Criação de Categoria e Link**: Usuário cria categoria (`POST /categories`) → cria `enterpriseCategory` + `categoryRotation` → cria links (`POST /links`, nascem inativos) → ativa o primeiro link (`PATCH /links/:id/activate`) → categoria passa a aparecer em `GET /categories/public` e no modal da página pública.
2. **Troca manual de Link ativo**: Usuário clica em ativar outro link → `activateLink` trava categoria, desativa o atual consolidando cliques pendentes do Redis no PG (`enterpriseUrl`, `enterpriseCountDailyClicks`, `urlCountDailyClicks`), e ativa o novo com `countClicks = 0`.

## 9. Arquivos Envolvidos
- **Backend:**
  - `src/modules/category/{category.router,category.controller,category.service,category.spec}.ts`
  - `src/modules/links/{links.router,links.controller,links.service,links.spec}.ts`
  - `src/shared/zod/{category,links}.zod.ts`, `src/shared/utils/linkUtils.ts`
- **Frontend (`biolink-kzn-front`):**
  - `src/app/(dashboard)/dashboard/{categories,links}/page.tsx`
  - `src/components/ComponentsPage/{categoriesPage,linksPage}/*`
  - `src/components/ComponentsPage/homePage/CategorySelectionModal/index.tsx`
  - `src/hooks/{category,link}/*`, `src/service/{categoryService,linkService}.ts`, `src/types/{categoryType,linkType}.ts`

## 10. Endpoints Relacionados
- Categorias: `GET /categories/public`, `POST /categories`, `GET /categories`, `GET /categories/:id`, `PATCH /categories/:id`, `DELETE /categories/:id`
- Links: `POST /links`, `GET /links`, `GET /links/:id`, `PATCH /links/reorder`, `PATCH /links/:id`, `DELETE /links/:id`, `PATCH /links/:id/activate`, `GET /links/efootball/alecio`, `PUT /links/change-next-group`

## 11. Models e Relacionamentos Envolvidos
- `enterpriseCategory` (N:1 `enterprise`, 1:1 `categoryRotation`, 1:N `enterpriseUrl`)
- `enterpriseUrl` (N:1 `enterprise`, N:1 `enterpriseCategory`, 1:N `urlSchedule`, 1:N `urlCountDailyClicks`)

## 12. Testes Existentes
- `src/modules/category/category.spec.ts`
- `src/modules/links/links.spec.ts`

## 13. Cuidados ao Realizar Alterações
- Em `links.router.ts`, manter rotas estáticas (`/efootball/alecio`, `/change-next-group`, `/reorder`) registradas **antes** de `/:id` para evitar captura de path param.
- Sempre adquirir lock `FOR UPDATE` em `enterprise_category` antes de alternar links ativos ou ler/zerar a chave Redis `clicks:${enterpriseId}:${categoryId}`.
- Nunca remover `DECR_LUA_SCRIPT` + rollback `incrby` ao consolidar cliques na troca de link ativo.
