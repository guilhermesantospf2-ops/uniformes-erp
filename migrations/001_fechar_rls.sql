-- ============================================================================
-- MIGRATION 001: FECHAR ROW LEVEL SECURITY (RLS) NO SUPABASE
-- ============================================================================
-- ATENÇÃO: NÃO EXECUTADO AUTOMATICAMENTE.
-- Execute este script manualmente no SQL Editor do Supabase SOMENTE APÓS:
-- 1. Confirmar na Vercel todas as variáveis de ambiente (SUPABASE_URL,
--    SUPABASE_SERVICE_ROLE_KEY, NFEIO_API_KEY, ADMIN_MASTER_PASSWORD, etc.).
-- 2. Realizar o deploy do backend atualizado (/api/erp-security e webhooks).
--
-- EFEITO:
-- - Remove as políticas permissivas (using (true) with check (true)) das
--   tabelas erp_tenants, erp_subscriptions e erp_tokens.
-- - Bloqueia 100% do acesso direto (SELECT, INSERT, UPDATE, DELETE) feito
--   com a chave pública anonKey pelo navegador (roles anon e authenticated).
-- - As Serverless Functions na Vercel continuam operando normalmente porque
--   usam SUPABASE_SERVICE_ROLE_KEY, que ignora RLS no PostgreSQL/Supabase.
-- ============================================================================

-- 1. Garante RLS habilitado nas tabelas sensíveis
alter table if exists public.erp_tenants enable row level security;
alter table if exists public.erp_subscriptions enable row level security;
alter table if exists public.erp_tokens enable row level security;

-- 2. Remove políticas abertas existentes (incluindo nomes legados)
drop policy if exists "Acesso seguro tenants" on public.erp_tenants;
drop policy if exists "Acesso livre anonimo ao ERP" on public.erp_tenants;
drop policy if exists "Acesso seguro assinaturas" on public.erp_subscriptions;
drop policy if exists "Acesso seguro tokens de ativacao" on public.erp_tokens;

-- 3. Remove políticas de bloqueio anteriores caso re-executado (idempotência)
drop policy if exists "Bloquear acesso direto anon tenants" on public.erp_tenants;
drop policy if exists "Bloquear acesso direto anon assinaturas" on public.erp_subscriptions;
drop policy if exists "Bloquear acesso direto anon tokens" on public.erp_tokens;

-- 4. Bloqueia leitura, escrita e exclusão direta via anon/authenticated
create policy "Bloquear acesso direto anon tenants"
on public.erp_tenants
for all
to anon, authenticated
using (false)
with check (false);

create policy "Bloquear acesso direto anon assinaturas"
on public.erp_subscriptions
for all
to anon, authenticated
using (false)
with check (false);

create policy "Bloquear acesso direto anon tokens"
on public.erp_tokens
for all
to anon, authenticated
using (false)
with check (false);
