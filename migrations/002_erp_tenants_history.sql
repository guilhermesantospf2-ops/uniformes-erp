-- ============================================================================
-- MIGRATION 002: ATIVAÇÃO DO HISTÓRICO IMUTÁVEL DE TENANTS (erp_tenants_history)
-- ============================================================================
-- ATENÇÃO: NÃO EXECUTADO AUTOMATICAMENTE.
-- Execute este script manualmente no SQL Editor do Supabase.
--
-- EFEITO:
-- - Cria a tabela public.erp_tenants_history + índice composto (tenant_id, snapshot_em desc).
-- - Configura o trigger public.fn_erp_tenants_backup() otimizado para não impactar
--   a performance do sync automático:
--     * Grava snapshot IMEDIATAMENTE em qualquer DELETE ou UPDATE onde a quantidade
--       de pedidos diminuir (proteção total contra perda acidental).
--     * Em UPDATEs rotineiros, aplica janela mínima de 15 minutos por tenant.
--     * Mantém os últimos 100 snapshots por tenant para evitar crescimento ilimitado.
-- - Habilita RLS e bloqueia 100% do acesso direto via anon/authenticated
--   (alinhado à Migration 001; apenas service_role e o trigger SECURITY DEFINER operam).
-- ============================================================================

-- 1. Tabela de snapshots de auditoria
create table if not exists public.erp_tenants_history (
  id uuid default gen_random_uuid() primary key,
  tenant_id text not null,
  db jsonb not null,
  empresa jsonb,
  versao_erp text,
  snapshot_em timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 2. Índice composto para consulta rápida da janela de throttle e retenção por tenant
create index if not exists idx_erp_tenants_history_tenant_snapshot
  on public.erp_tenants_history (tenant_id, snapshot_em desc);

-- 3. Função de backup otimizada (sem travar syncs frequentes)
create or replace function public.fn_erp_tenants_backup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_pedidos_count int := 0;
  new_pedidos_count int := 0;
  deve_gravar boolean := false;
begin
  if tg_op = 'DELETE' then
    insert into public.erp_tenants_history (tenant_id, db, empresa, versao_erp, snapshot_em)
    values (old.tenant_id, old.db, old.empresa, old.versao_erp, now());
    return old;
  end if;

  old_pedidos_count := case
    when old.db is not null and jsonb_typeof(old.db->'pedidos') = 'array'
      then jsonb_array_length(old.db->'pedidos')
    else 0
  end;

  new_pedidos_count := case
    when new.db is not null and jsonb_typeof(new.db->'pedidos') = 'array'
      then jsonb_array_length(new.db->'pedidos')
    else 0
  end;

  if new_pedidos_count < old_pedidos_count then
    deve_gravar := true;
  elsif not exists (
    select 1
    from public.erp_tenants_history h
    where h.tenant_id = old.tenant_id
      and h.snapshot_em > now() - interval '15 minutes'
  ) then
    deve_gravar := true;
  end if;

  if deve_gravar then
    insert into public.erp_tenants_history (tenant_id, db, empresa, versao_erp, snapshot_em)
    values (old.tenant_id, old.db, old.empresa, old.versao_erp, now());

    delete from public.erp_tenants_history
    where id in (
      select id
      from public.erp_tenants_history
      where tenant_id = old.tenant_id
      order by snapshot_em desc
      offset 100
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_erp_tenants_backup on public.erp_tenants;
create trigger trg_erp_tenants_backup
before update or delete on public.erp_tenants
for each row execute function public.fn_erp_tenants_backup();

-- 4. RLS blindado (bloqueia acesso direto via anon/authenticated)
alter table public.erp_tenants_history enable row level security;

drop policy if exists "Historico restrito a auditoria" on public.erp_tenants_history;
drop policy if exists "Bloquear acesso direto anon historico" on public.erp_tenants_history;

create policy "Bloquear acesso direto anon historico"
on public.erp_tenants_history
for all
to anon, authenticated
using (false)
with check (false);
