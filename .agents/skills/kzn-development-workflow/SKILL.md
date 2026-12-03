---
name: kzn-development-workflow
description: >-
  Define o fluxo operacional obrigatório em 5 etapas (compreensão, plano com aprovação,
  implementação, validação e documentação) e a obrigatoriedade de uso das Skills no
  projeto KZN. Deve ser carregada em toda tarefa de implementação, correção ou refatoração.
---

# KZN — Workflow Obrigatório de Desenvolvimento

## 1. Obrigatoriedade de Uso das Skills

As Skills em `.agents/skills/kzn-*` são **instruções operacionais obrigatórias**, não material opcional:

1. **Identifique e leia antes de agir:** consulte [kzn-project-overview](../kzn-project-overview/SKILL.md) para carregar apenas as Skills e referências aplicáveis ao escopo da tarefa.
2. **Proibido contornar regras:** não ignore regras documentadas por conveniência e não contradiga regras marcadas como `[REGRA CONFIRMADA]`.
3. **Conflito entre tarefa e Skill:** se uma instrução do usuário conflitar com uma regra documentada, aponte o conflito explicitamente e solicite decisão antes de implementar.
4. **Skill desatualizada ou incompleta:** se o código real divergir da Skill, reporte a divergência explicitamente em vez de assumir comportamentos não confirmados.

---

## 2. Fluxo Obrigatório em 5 Etapas

### Etapa 1 — Compreensão da Tarefa
Antes de propor ou alterar qualquer arquivo:
- Entenda o problema e os critérios de aceite;
- Consulte as Skills aplicáveis ao domínio;
- Inspecione a implementação atual relevante no backend e/ou frontend;
- Mapeie dependências entre módulos (ver mapa em [kzn-business-rules](../kzn-business-rules/SKILL.md));
- Se houver dúvida crítica de regra de negócio ou comportamento marcado como `[PRECISA DE VALIDAÇÃO]`, pergunte antes de implementar.

### Etapa 2 — Plano de Ação Obrigatório (Gate de Aprovação)
Antes de modificar qualquer arquivo, apresente um plano contendo todos os 11 itens abaixo (use "Sem impacto" quando não aplicável):
1. **Problema identificado**;
2. **Causa raiz** (quando aplicável);
3. **Solução proposta**;
4. **Arquivos que precisarão ser alterados**;
5. **Responsabilidade de cada alteração**;
6. **Impactos no backend**;
7. **Impactos no frontend**;
8. **Impactos no banco de dados**;
9. **Impactos nas integrações** (contratos HTTP, Redis, cookies, domínios);
10. **Testes necessários** (unitários e/ou integração);
11. **Possíveis riscos e regressões**.

**Regra rígida:** aguarde aprovação explícita do usuário antes de iniciar a Etapa 3.

### Etapa 3 — Implementação
Após aprovação explícita do plano:
- Siga rigorosamente as Skills carregadas e os padrões em [kzn-coding-standards](../kzn-coding-standards/SKILL.md);
- Aplique **TDD** quando pertinente (ver [kzn-testing-and-tdd](../kzn-testing-and-tdd/SKILL.md));
- Preserve escopo estrito: não refatore código não relacionado e não altere filtros/fluxos que já funcionam;
- Preserve contratos HTTP existentes (ver [kzn-api-contracts](../kzn-api-contracts/SKILL.md));
- Mantenha tipagem estrita em TypeScript; não duplique regras de negócio; não adicione dependências sem aprovação;
- Se surgir necessidade de mudança relevante fora do plano aprovado, **interrompa e solicite aprovação**.

### Etapa 4 — Validação
Após implementar, execute as verificações reais compatíveis com o escopo alterado:
- **Backend (`biolink-back`):**
  1. `npm run build` (`prisma generate && tsc`);
  2. Testes relacionados: `npx jest dist/modules/<modulo>/<arquivo>.spec.js --runInBand`;
  3. Suíte completa: `npx jest --runInBand` (requer PostgreSQL e Redis ativos para os testes de integração).
- **Frontend (`biolink-kzn-front`):**
  1. `npm run lint`;
  2. `npx tsc --noEmit`;
  3. `npm run build`.
- Caso qualquer comando falhe por mudança introduzida, corrija e reexecute todas as verificações aplicáveis.
- **Nunca** afirme que um teste/verificação passou se o comando não foi executado ou se a infraestrutura estava indisponível; informe explicitamente qualquer limitação.

### Etapa 5 — Documentação da Implementação (Change Log / Relatório Final)
Ao concluir, apresente relatório objetivo cobrindo:
1. O que foi alterado;
2. Por que foi alterado;
3. Como foi implementado;
4. Arquivos modificados;
5. Regras de negócio afetadas;
6. Decisões técnicas tomadas;
7. Testes criados ou atualizados;
8. Resultado real dos testes, typecheck, lint e build executados;
9. Eventuais limitações ou pendências não validadas;
10. Eventuais atualizações necessárias nas Skills.

**Regra de atualização das Skills:** se a tarefa alterar ou revelar uma nova regra de negócio, só atualize o arquivo correspondente em `.agents/skills/` **após confirmar que a nova regra foi aprovada pelo usuário**.
