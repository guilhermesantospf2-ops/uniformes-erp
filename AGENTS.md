# Diretrizes Obrigatórias de Segurança e Integridade — Texfy ERP Têxtil

Estas regras são permanentes e valem para todas as alterações futuras neste repositório.

## 1. Proteção de Banco de Dados e Isolamento de Produção
- **NUNCA** execute comandos destrutivos no banco de dados (`DROP`, `TRUNCATE`, `RESET`, deletes amplos sem filtro por ID único + `tenant_id`, nem `POST` com `Prefer: resolution=merge-duplicates` enviando `db: {}` para `erp_tenants`).
- **NUNCA** execute scripts locais ou testes contra o banco de produção. Todo script local deve ler `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` de variáveis de ambiente e abortar se apontar para produção sem `ALLOW_PROD_SCRIPT=true`.
- **NUNCA** modifique `.env` nem exponha credenciais reais em código, logs ou respostas.

## 2. Proibição Total de Segredos e Hardcodes de Clientes
- **NUNCA** faça hardcode de chaves de API, senhas, certificados (`.pfx`), tokens em Base64, `SERVICE_ROLE_KEY` ou URLs/anonKeys de produção no front-end, backend ou scripts. Leia segredos exclusivamente de `process.env` / variáveis de ambiente.
- **NUNCA** faça hardcode de regras, patches, `companyId`, `taxId`, CNPJs, IEs ou IDs de pedidos/notas de um cliente específico no código-fonte. Toda configuração fiscal/empresarial deve vir do registro autenticado do tenant.

## 3. Preservação de Dados em Edições e Sincronização (Merge Seguro)
- **NUNCA** sobrescreva objetos inteiros ao editar pedido, Ordem de Serviço (Sub-OS), nota fiscal ou configurações (`configFiscal` / `empresa`). Faça sempre merge preservando todas as propriedades existentes e mantenha travas de idempotência (ex.: `estoqueJaDeduzido`).
- **SEMPRE** atualize `ultimaModificacaoMs = Date.now()` no registro editado em todos os fluxos de criação/edição antes de salvar ou sincronizar.
- Em `sync_tenant`, **SEMPRE** faça merge por ID em todas as coleções e merge profundo em objetos de configuração; registros locais sem `ultimaModificacaoMs` (`0`/ausente) nunca podem vencer registros mais novos da nuvem.

## 4. Exclusões Rastreadas
- **SEMPRE** registre os IDs excluídos/revertidos em `db.registrosExcluidosIds` (usando `registrarExclusaoDb`) antes de salvar o estado local ou enviar para a nuvem, impedindo que itens removidos ressuscitem no próximo sync.

## 5. Autenticação e Segurança de Endpoints e Webhooks
- **SEMPRE** exija `verifySessionToken` válido e valide o isolamento multi-tenant (`tokenPayload.tenant_id`) em todas as rotas privadas, administrativas e fiscais (`api/erp-security.js`).
- **SEMPRE** exija validação de assinatura criptográfica (HMAC / `crypto.timingSafeEqual`) em todos os webhooks (`webhook-cakto`, `webhook-stripe`, `webhook-infinitepay`, `webhook-asaas`, etc.), retornando `401` se ausente ou inválida.
- Nunca permita redefinição de senha sem verificação de posse nem alteração pública de pedidos que já estejam em produção, faturados ou finalizados.

## 6. Fluxo Obrigatório de Aprovação Antes de Editar
- Antes de aplicar qualquer alteração em banco, migrations, regras de sync ou rotas de salvamento/exclusão, apresente primeiro ao usuário o **resumo exato do diff planejado** (arquivos, linhas e efeito esperado) e **aguarde aprovação explícita** antes de editar.
